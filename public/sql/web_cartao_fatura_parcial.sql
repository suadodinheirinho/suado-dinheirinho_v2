-- =========================================================
-- Pagamento parcial de fatura de cartão
-- Idempotente: pode rodar mais de uma vez.
-- =========================================================

create table if not exists public.web_cartao_fatura_pagamentos (
  id           bigserial primary key,
  codigo_casa  text not null,
  cartao_id    integer not null,
  ciclo_inicio date not null,
  ciclo_fim    date not null,
  valor        numeric(14,2) not null,
  criado_por   integer,
  criado_em    timestamptz not null default now(),
  constraint web_cartao_fatura_pagamentos_valor_pos check (valor > 0)
);

create index if not exists web_cartao_fatura_pagamentos_idx
  on public.web_cartao_fatura_pagamentos (codigo_casa, cartao_id, ciclo_inicio, ciclo_fim);

alter table public.web_cartao_fatura_pagamentos enable row level security;

revoke all on public.web_cartao_fatura_pagamentos from anon, authenticated;
revoke all on sequence public.web_cartao_fatura_pagamentos_id_seq from anon, authenticated;

-- ---------------------------------------------------------
-- Total do ciclo (soma das compras do cartão no período)
-- ---------------------------------------------------------
create or replace function public.app_cartao_fatura_total(
  p_cartao_id integer,
  p_inicio date,
  p_fim date
)
returns numeric
language sql
security definer
set search_path = public
as $$
  select coalesce(sum(abs(t.valor_total)), 0)
    from public.web_transacoes t
   where t.codigo_casa = public.app_casa()
     and t.cartao_id = p_cartao_id
     and t.data_transacao between p_inicio and p_fim
     and coalesce(t.tipo, 'despesa') not in ('receita', 'transferencia');
$$;

-- ---------------------------------------------------------
-- Situação da fatura: total, pago, restante, quitado
-- ---------------------------------------------------------
create or replace function public.app_cartao_fatura_pagamentos(
  p_cartao_id integer,
  p_inicio date,
  p_fim date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_casa    text := public.app_casa();
  v_total   numeric;
  v_pago    numeric;
  v_itens   jsonb;
begin
  if v_casa is null then
    raise exception 'Sessão sem vínculo de casa.' using errcode = '28000';
  end if;

  select coalesce(sum(p.valor), 0) into v_pago
    from public.web_cartao_fatura_pagamentos p
   where p.codigo_casa = v_casa
     and p.cartao_id = p_cartao_id
     and p.ciclo_inicio = p_inicio
     and p.ciclo_fim = p_fim;

  v_total := public.app_cartao_fatura_total(p_cartao_id, p_inicio, p_fim);

  select coalesce(
           jsonb_agg(
             jsonb_build_object('id', p.id, 'valor', p.valor, 'em', p.criado_em)
             order by p.id
           ), '[]'::jsonb)
    into v_itens
    from public.web_cartao_fatura_pagamentos p
   where p.codigo_casa = v_casa
     and p.cartao_id = p_cartao_id
     and p.ciclo_inicio = p_inicio
     and p.ciclo_fim = p_fim;

  return jsonb_build_object(
    'cartao_id', p_cartao_id,
    'inicio', p_inicio,
    'fim', p_fim,
    'total', v_total,
    'pago', v_pago,
    'restante', greatest(round(v_total - v_pago, 2), 0),
    'quitado', v_total > 0 and v_pago >= v_total - 0.01,
    'itens', v_itens
  );
end;
$$;

-- ---------------------------------------------------------
-- Pagamento parcial: acumula e quita quando fecha o total
-- ---------------------------------------------------------
create or replace function public.app_cartao_fatura_pagar_parcial(
  p_cartao_id integer,
  p_inicio date,
  p_fim date,
  p_valor numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_casa     text := public.app_casa();
  v_uid      integer := public.app_uid();
  v_total    numeric;
  v_pago     numeric;
  v_restante numeric;
  v_valor    numeric := round(coalesce(p_valor, 0), 2);
begin
  if v_casa is null or v_uid is null then
    raise exception 'Sessão sem vínculo de usuário.' using errcode = '28000';
  end if;

  if v_valor <= 0 then
    raise exception 'Informe um valor maior que zero.' using errcode = '22023';
  end if;

  v_total := public.app_cartao_fatura_total(p_cartao_id, p_inicio, p_fim);

  if v_total <= 0 then
    raise exception 'Esta fatura não tem lançamentos no ciclo.' using errcode = '22023';
  end if;

  select coalesce(sum(p.valor), 0) into v_pago
    from public.web_cartao_fatura_pagamentos p
   where p.codigo_casa = v_casa
     and p.cartao_id = p_cartao_id
     and p.ciclo_inicio = p_inicio
     and p.ciclo_fim = p_fim;

  v_restante := round(v_total - v_pago, 2);

  if v_restante <= 0 then
    raise exception 'Esta fatura já está quitada.' using errcode = '22023';
  end if;

  if v_valor > v_restante + 0.01 then
    raise exception 'O valor informado (%) é maior que o restante da fatura (%).',
      v_valor, v_restante using errcode = '22023';
  end if;

  insert into public.web_cartao_fatura_pagamentos
    (codigo_casa, cartao_id, ciclo_inicio, ciclo_fim, valor, criado_por)
  values
    (v_casa, p_cartao_id, p_inicio, p_fim, v_valor, v_uid);

  if v_pago + v_valor >= v_total - 0.01 then
    update public.web_transacoes t
       set status = 'realizado'
     where t.codigo_casa = v_casa
       and t.cartao_id = p_cartao_id
       and t.data_transacao between p_inicio and p_fim
       and coalesce(t.tipo, 'despesa') not in ('receita', 'transferencia')
       and coalesce(t.status, '') <> 'realizado';
  end if;

  return public.app_cartao_fatura_pagamentos(p_cartao_id, p_inicio, p_fim);
end;
$$;

-- ---------------------------------------------------------
-- Desfazer o último pagamento registrado no ciclo
-- ---------------------------------------------------------
create or replace function public.app_cartao_fatura_desfazer_parcial(
  p_cartao_id integer,
  p_inicio date,
  p_fim date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_casa  text := public.app_casa();
  v_id    bigint;
  v_total numeric;
  v_pago  numeric;
begin
  if v_casa is null then
    raise exception 'Sessão sem vínculo de casa.' using errcode = '28000';
  end if;

  select p.id into v_id
    from public.web_cartao_fatura_pagamentos p
   where p.codigo_casa = v_casa
     and p.cartao_id = p_cartao_id
     and p.ciclo_inicio = p_inicio
     and p.ciclo_fim = p_fim
   order by p.id desc
   limit 1;

  if v_id is null then
    raise exception 'Não há pagamento registrado nesta fatura.' using errcode = '22023';
  end if;

  delete from public.web_cartao_fatura_pagamentos
   where id = v_id and codigo_casa = v_casa;

  v_total := public.app_cartao_fatura_total(p_cartao_id, p_inicio, p_fim);

  select coalesce(sum(p.valor), 0) into v_pago
    from public.web_cartao_fatura_pagamentos p
   where p.codigo_casa = v_casa
     and p.cartao_id = p_cartao_id
     and p.ciclo_inicio = p_inicio
     and p.ciclo_fim = p_fim;

  if v_pago < v_total - 0.01 then
    update public.web_transacoes t
       set status = 'previsto'
     where t.codigo_casa = v_casa
       and t.cartao_id = p_cartao_id
       and t.data_transacao between p_inicio and p_fim
       and coalesce(t.tipo, 'despesa') not in ('receita', 'transferencia')
       and t.status = 'realizado';
  end if;

  return public.app_cartao_fatura_pagamentos(p_cartao_id, p_inicio, p_fim);
end;
$$;

grant execute on function public.app_cartao_fatura_total(integer, date, date) to anon;
grant execute on function public.app_cartao_fatura_pagamentos(integer, date, date) to anon;
grant execute on function public.app_cartao_fatura_pagar_parcial(integer, date, date, numeric) to anon;
grant execute on function public.app_cartao_fatura_desfazer_parcial(integer, date, date) to anon;

notify pgrst, 'reload schema';