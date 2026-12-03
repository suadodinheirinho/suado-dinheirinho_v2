-- sql/app_transferencias_listar.sql
-- Lista as transferências da casa no período, opcionalmente filtradas por banco.
--
-- CONTRATO ASSUMIDO (confirme com \d web_transferencias):
--   web_transferencias(id, codigo_casa, data, valor, descricao, status,
--                      banco_origem_id, banco_destino_id, categoria, observacao, criado_em)
-- Se os nomes forem outros, ajuste apenas o bloco "base".

create or replace function public.app_transferencias_listar(
  p_inicio date,
  p_fim date,
  p_banco_id integer default null
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with base as (
    select
      t.*,
      bo.nome  as origem_nome,
      bo.logo  as origem_logo,
      bo.icone as origem_icone,
      bo.cor   as origem_cor,
      bd.nome  as destino_nome,
      bd.logo  as destino_logo,
      bd.icone as destino_icone,
      bd.cor   as destino_cor
    from public.web_transferencias t
    left join public.web_bancos bo on bo.id = t.banco_origem_id
    left join public.web_bancos bd on bd.id = t.banco_destino_id
    where t.codigo_casa = public.app_casa()
      and t.data >= p_inicio
      and t.data <= p_fim
      and (
        p_banco_id is null
        or t.banco_origem_id = p_banco_id
        or t.banco_destino_id = p_banco_id
      )
  )
  select coalesce(
    jsonb_agg(to_jsonb(base) order by base.data desc, base.id desc),
    '[]'::jsonb
  )
  from base;
$$;

grant execute on function public.app_transferencias_listar(date, date, integer) to anon, authenticated;