-- =========================================================
-- Lançamento com parcelamento e cartão de crédito
-- Idempotente: pode rodar mais de uma vez.
-- =========================================================

create or replace function public.web_salvar_lancamento(p_id integer, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parcelas   integer := greatest(1, coalesce(nullif(p_dados->>'parcelas_total','')::integer, 1));
  v_modo       text    := coalesce(nullif(p_dados->>'valor_modo',''), 'total');
  v_informado  numeric := coalesce(nullif(p_dados->>'valor_total','')::numeric, 0);
  v_total      numeric;
  v_cent_total bigint;
  v_cent_base  bigint;
  v_resto      bigint;
  v_data       date := coalesce(nullif(p_dados->>'data_transacao','')::date, current_date);
  v_dia_venc   integer := nullif(p_dados->>'dia_vencimento','')::integer;
  v_div        jsonb := coalesce(p_dados->'divisoes', '[]'::jsonb);
  v_soma_div   numeric;
  v_ids        integer[] := '{}';
  v_id         integer;
  v_valor      numeric;
  v_venc       date;
  v_payload    jsonb;
  v_divs       jsonb;
  v_acum       numeric;
  v_parte      numeric;
  v_elem       jsonb;
  v_qtd_div    integer;
  i            integer;
  k            integer;
begin
  if v_informado <= 0 then
    raise exception 'Informe um valor maior que zero.' using errcode = '22023';
  end if;

  -- edição: altera somente o registro apontado, sem gerar parcelas novas
  if p_id is not null then
    v_id := public.web_salvar_transacao(p_id, p_dados - 'valor_modo');
    return jsonb_build_object(
      'ids', to_jsonb(array[v_id]),
      'quantidade', 1,
      'total', v_informado,
      'valor_parcela', v_informado
    );
  end if;

  if v_modo = 'parcela' and v_parcelas > 1 then
    v_total := round(v_informado * v_parcelas, 2);
  else
    v_total := round(v_informado, 2);
  end if;

  v_cent_total := round(v_total * 100)::bigint;
  v_cent_base  := v_cent_total / v_parcelas;
  v_resto      := v_cent_total - (v_cent_base * v_parcelas);

  select coalesce(sum((x->>'valor')::numeric), 0) into v_soma_div
    from jsonb_array_elements(v_div) x;

  v_qtd_div := jsonb_array_length(v_div);

  for i in 1..v_parcelas loop
    v_valor := (v_cent_base + case when i <= v_resto then 1 else 0 end)::numeric / 100;

    v_venc := null;
    if v_dia_venc is not null then
      v_venc := (
        date_trunc('month', v_data)
        + ((i - 1) || ' month')::interval
        + ((least(greatest(v_dia_venc, 1), 28) - 1) || ' day')::interval
      )::date;
    end if;

    v_divs := '[]'::jsonb;
    if v_qtd_div > 0 and v_soma_div > 0 then
      v_acum := 0;
      for k in 0..v_qtd_div - 1 loop
        v_elem := v_div->k;
        if k = v_qtd_div - 1 then
          v_parte := round(v_valor - v_acum, 2);
        else
          v_parte := round(((v_elem->>'valor')::numeric * v_valor) / v_soma_div, 2);
          v_acum  := v_acum + v_parte;
        end if;
        v_divs := v_divs || jsonb_build_array(
          jsonb_build_object(
            'usuario_id', (v_elem->>'usuario_id')::integer,
            'valor', v_parte
          )
        );
      end loop;
    end if;

    v_payload := (p_dados - 'divisoes' - 'parcelas_total' - 'valor_modo' - 'dia_vencimento')
      || jsonb_build_object(
           'valor_total', v_valor,
           'parcelas_total', v_parcelas,
           'data_transacao', to_char(v_data + ((i - 1) || ' month')::interval, 'YYYY-MM-DD'),
           'data_vencimento', case when v_venc is null then null else to_char(v_venc, 'YYYY-MM-DD') end,
           'divisoes', v_divs
         );

    if v_parcelas > 1 then
      v_payload := v_payload || jsonb_build_object(
        'descricao', coalesce(p_dados->>'descricao', '') || ' (' || i || '/' || v_parcelas || ')'
      );
    end if;

    v_id := public.web_salvar_transacao(null, v_payload);
    v_ids := v_ids || v_id;
  end loop;

  return jsonb_build_object(
    'ids', to_jsonb(v_ids),
    'quantidade', v_parcelas,
    'total', v_total,
    'valor_parcela', round(v_total / v_parcelas, 2)
  );
end;
$$;

grant execute on function public.web_salvar_lancamento(integer, jsonb) to authenticated;