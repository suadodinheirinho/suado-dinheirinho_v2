// public/js/dados.js
// Ponte única entre o frontend e as RPCs do Supabase.
// Nenhuma consulta direta em tabela: tudo passa por sb.rpc().
import { sb } from './supabase.js';

async function chamar(nome, params = {}) {
  const { data, error } = await sb.rpc(nome, params);
  if (error) throw new Error(error.message);
  return data;
}

export const resumoPeriodo    = (inicio, fim) => chamar('app_resumo_periodo',    { p_inicio: inicio, p_fim: fim });
export const resumoCategorias = (inicio, fim) => chamar('app_resumo_categorias', { p_inicio: inicio, p_fim: fim });
export const resumoTendencia  = (inicio, fim) => chamar('app_resumo_tendencia',  { p_inicio: inicio, p_fim: fim });
export const resumoDiario     = (inicio, fim, bancoId = null) =>
  chamar('app_resumo_diario', {
    p_inicio: inicio,
    p_fim: fim,
    p_banco_id: bancoId === null || bancoId === '' ? null : Number(bancoId)
  });
export const contasSaldos     = ()             => chamar('app_contas_saldos');
export const cartoesUso       = ()             => chamar('app_cartoes_uso');
export const casaNome         = ()             => chamar('app_casa_nome');
export const atualizarCasaNome = (nome)        => chamar('app_atualizar_casa_nome', { p_nome: nome });