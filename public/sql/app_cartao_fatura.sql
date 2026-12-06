-- =========================================================
-- Fatura do cartão: lançamentos do ciclo e baixa da fatura
-- Idempotente: pode rodar mais de uma vez.
-- =========================================================

create or replace function public.app_cartao_fatura_lancamentos(
  p_cartao_id integer,
  p_inicio    date,
  p_fim       date
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
           jsonb_agg(x order by (x->>'data') desc, (x->>'id') desc),
           '[]'::jsonb
         )
  from (
    select jsonb_build_object(
             'id',              t.id,
             'data',            to_char(t.data_transacao, 'YYYY-MM-DD'),
             'descricao',       t.descricao,
             'categoria',       t.categoria_text,
             'subcategoria',    t.subcategoria_text,
             'valor',           t.valor_total,
             'status',          t.status,
             'parcelas_total',  t.parcelas_total,
             'forma_pagamento', t.forma_pagamento
           ) as x
      from public.web_transacoes t
     where t.codigo_casa = public.app_casa()
       and t.cartao_id   = p_cartao_id
       and t.data_transacao between p_inicio and p_fim
  ) s;
$$;

create or replace function public.app_cartao_fatura_pagar(
  p_cartao_id integer,
  p_inicio    date,
  p_fim       date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_casa  text := public.app_casa();
  v_qtd   integer := 0;
  v_total numeric := 0;
begin
  if v_casa is null then
    raise exception 'Sessão sem vínculo de usuário.' using errcode = '28000';
  end if;

  if p_cartao_id is null or p_inicio is null or p_fim is null then
    raise exception 'Informe o cartão e o ciclo da fatura.' using errcode = '22023';
  end if;

  select count(*), coalesce(sum(t.valor_total), 0)
    into v_qtd, v_total
    from public.web_transacoes t
   where t.codigo_casa = v_casa
     and t.cartao_id   = p_cartao_id
     and t.data_transacao between p_inicio and p_fim
     and coalesce(t.status, 'previsto') <> 'realizado';

  update public.web_transacoes t
     set status = 'realizado'
   where t.codigo_casa = v_casa
     and t.cartao_id   = p_cartao_id
     and t.data_transacao between p_inicio and p_fim
     and coalesce(t.status, 'previsto') <> 'realizado';

  return jsonb_build_object(
    'quantidade', v_qtd,
    'total',      v_total,
    'status',     'realizado'
  );
end;
$$;

grant execute on function public.app_cartao_fatura_lancamentos(integer, date, date) to authenticated;
grant execute on function public.app_cartao_fatura_pagar(integer, date, date) to authenticated;