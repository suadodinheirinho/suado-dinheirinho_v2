-- =========================================================
-- Suado Dinheirinho v2 — núcleo de autenticação, casa e resumo
-- Idempotente: pode rodar mais de uma vez.
-- =========================================================

create extension if not exists pgcrypto;

create table if not exists public.web_casas (
  id        bigserial primary key,
  codigo    text not null unique,
  nome      text not null default 'Minha Casa',
  criado_em timestamptz not null default now()
);

create table if not exists public.web_usuarios (
  id          bigserial primary key,
  auth_id     uuid not null unique,
  nome        text,
  email       text,
  avatar      text,
  codigo_casa text references public.web_casas (codigo)
                 on update cascade on delete set null,
  criado_em   timestamptz not null default now()
);

create index if not exists web_usuarios_casa_idx on public.web_usuarios (codigo_casa);
create index if not exists web_usuarios_auth_idx on public.web_usuarios (auth_id);

-- ---------------------------------------------------------
-- Helpers de sessão
-- ---------------------------------------------------------
create or replace function public.app_uid()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select id from public.web_usuarios where auth_id = auth.uid() limit 1;
$$;

create or replace function public.app_casa()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select codigo_casa from public.web_usuarios where auth_id = auth.uid() limit 1;
$$;

-- ---------------------------------------------------------
-- Registro idempotente: cria a casa no primeiro acesso
-- ---------------------------------------------------------
create or replace function public.app_registrar_usuario(p_nome text default null)
returns table (codigo_casa text, nome_casa text, nome_usuario text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text;
  v_nome   text;
  v_avatar text;
  v_casa   text;
  v_codigo text;
begin
  if v_uid is null then
    raise exception 'Sessão inválida.';
  end if;

  select
    u.email,
    coalesce(
      nullif(btrim(p_nome), ''),
      u.raw_user_meta_data ->> 'full_name',
      u.raw_user_meta_data ->> 'name',
      split_part(coalesce(u.email, 'você'), '@', 1)
    ),
    coalesce(
      u.raw_user_meta_data ->> 'avatar_url',
      u.raw_user_meta_data ->> 'picture'
    )
  into v_email, v_nome, v_avatar
  from auth.users u
  where u.id = v_uid;

  select w.codigo_casa into v_casa
  from public.web_usuarios w
  where w.auth_id = v_uid;

  if v_casa is null then
    v_codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

    insert into public.web_casas (codigo, nome)
    values (v_codigo, 'Casa de ' || split_part(coalesce(v_nome, 'você'), ' ', 1))
    returning codigo into v_codigo;

    v_casa := v_codigo;
  end if;

  insert into public.web_usuarios (auth_id, nome, email, avatar, codigo_casa)
  values (v_uid, v_nome, v_email, v_avatar, v_casa)
  on conflict (auth_id) do update
    set nome        = coalesce(excluded.nome, public.web_usuarios.nome),
        email       = coalesce(excluded.email, public.web_usuarios.email),
        avatar      = coalesce(excluded.avatar, public.web_usuarios.avatar),
        codigo_casa = coalesce(public.web_usuarios.codigo_casa, excluded.codigo_casa);

  return query
    select w.codigo_casa, c.nome, w.nome
    from public.web_usuarios w
    join public.web_casas c on c.codigo = w.codigo_casa
    where w.auth_id = v_uid;
end;
$$;

-- ---------------------------------------------------------
-- Dados da casa do usuário logado
-- ---------------------------------------------------------
create or replace function public.app_minha_casa()
returns table (codigo_casa text, nome_casa text, nome_usuario text, email text, avatar text)
language sql
stable
security definer
set search_path = public
as $$
  select w.codigo_casa, c.nome, w.nome, w.email, w.avatar
  from public.web_usuarios w
  join public.web_casas c on c.codigo = w.codigo_casa
  where w.auth_id = auth.uid()
  limit 1;
$$;

-- ---------------------------------------------------------
-- Totais do Resumo por período
-- Placeholder: devolve zeros até o módulo de transações existir.
-- A assinatura já é a definitiva, então o front não muda depois.
-- ---------------------------------------------------------
create or replace function public.app_resumo_periodo(p_de date, p_ate date)
returns table (
  receitas    numeric,
  despesas    numeric,
  saldo       numeric,
  faturas     numeric,
  lancamentos integer
)
language sql
stable
security definer
set search_path = public
as $$
  select 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0
  where public.app_casa() is not null
    and p_de is not null
    and p_ate is not null
    and p_ate >= p_de;
$$;

-- ---------------------------------------------------------
-- RLS
-- ---------------------------------------------------------
alter table public.web_casas    enable row level security;
alter table public.web_usuarios enable row level security;

drop policy if exists casas_select on public.web_casas;
create policy casas_select on public.web_casas
  for select to authenticated
  using (codigo = public.app_casa());

drop policy if exists usuarios_select on public.web_usuarios;
create policy usuarios_select on public.web_usuarios
  for select to authenticated
  using (codigo_casa = public.app_casa());

drop policy if exists usuarios_update on public.web_usuarios;
create policy usuarios_update on public.web_usuarios
  for update to authenticated
  using (auth_id = auth.uid())
  with check (auth_id = auth.uid());

-- ---------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant execute on function public.app_uid() to anon, authenticated;
grant execute on function public.app_casa() to anon, authenticated;
grant execute on function public.app_minha_casa() to authenticated;
grant execute on function public.app_registrar_usuario(text) to authenticated;
grant execute on function public.app_resumo_periodo(date, date) to authenticated;