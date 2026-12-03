// public/js/dados.js
// Ponte única entre o frontend e as RPCs do Supabase.
// Nenhuma consulta direta em tabela: tudo passa por sb.rpc().
import { sb } from './supabase.js';

async function chamar(nome, params = {}) {
  const { data, error } = await sb.rpc(nome, params);
  if (error) throw new Error(error.message);
  return data;
}

const idOuNulo = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const textoOuNulo = (v) => {
  const s = String(v === null || v === undefined ? '' : v).trim();
  return s ? s : null;
};

export const resumoPeriodo = (inicio, fim) => chamar('app_resumo_periodo', { p_inicio: inicio, p_fim: fim });
export const resumoCategorias = (inicio, fim) => chamar('app_resumo_categorias', { p_inicio: inicio, p_fim: fim });
export const resumoTendencia = (inicio, fim) => chamar('app_resumo_tendencia', { p_inicio: inicio, p_fim: fim });

export const resumoDiario = (inicio, fim, bancoId = null) =>
  chamar('app_resumo_diario', { p_inicio: inicio, p_fim: fim, p_banco_id: idOuNulo(bancoId) });

export const resumoDiaDetalhe = (dia, bancoId = null) =>
  chamar('app_resumo_dia_detalhe', { p_dia: dia, p_banco_id: idOuNulo(bancoId) });

export const contasSaldos = () => chamar('app_contas_saldos');
export const cartoesUso = () => chamar('app_cartoes_uso');

export const transferenciasListar = (inicio, fim, bancoId = null) =>
  chamar('app_transferencias_listar', { p_inicio: inicio, p_fim: fim, p_banco_id: idOuNulo(bancoId) });

// web_listar_transacoes(p_inicio, p_fim, p_tipo, p_status, p_categoria,
// p_subcategoria, p_responsavel, p_banco, p_descricao, p_limit, p_offset) → jsonb
export const transacoesListar = (params = {}) =>
  chamar('web_listar_transacoes', {
    p_inicio: params.inicio,
    p_fim: params.fim,
    p_tipo: textoOuNulo(params.tipo),
    p_status: textoOuNulo(params.status),
    p_categoria: textoOuNulo(params.categoria),
    p_subcategoria: textoOuNulo(params.subcategoria),
    p_responsavel: idOuNulo(params.responsavel),
    p_banco: idOuNulo(params.banco),
    p_descricao: textoOuNulo(params.descricao),
    p_limit: Number.isFinite(Number(params.limit)) ? Number(params.limit) : 200,
    p_offset: Number.isFinite(Number(params.offset)) ? Number(params.offset) : 0
  });

export const casaNome = () => chamar('app_casa_nome');
export const atualizarCasaNome = (nome) => chamar('app_atualizar_casa_nome', { p_nome: nome });