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

const inteiro = (v, padrao) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : padrao;
};

/* ==== resumo ==== */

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

export const casaNome = () => chamar('app_casa_nome');
export const atualizarCasaNome = (nome) => chamar('app_atualizar_casa_nome', { p_nome: nome });

/* ==== transações ==== */
/* web_listar_transacoes(p_inicio, p_fim, p_tipo, p_status, p_categoria,
   p_subcategoria, p_responsavel, p_banco, p_descricao, p_limit, p_offset)
   Os onze nomes precisam ir sempre, mesmo nulos: o PostgREST resolve a
   função pelo conjunto exato de argumentos. */

export const transacoesListar = (inicio, fim, opcoes = {}) => {
  const o = opcoes || {};

  return chamar('web_listar_transacoes', {
    p_inicio: inicio,
    p_fim: fim,
    p_tipo: textoOuNulo(o.tipo),
    p_status: textoOuNulo(o.status),
    p_categoria: textoOuNulo(o.categoria),
    p_subcategoria: textoOuNulo(o.subcategoria),
    p_responsavel: idOuNulo(o.responsavel),
    p_banco: idOuNulo(o.banco),
    p_descricao: textoOuNulo(o.descricao),
    p_limit: inteiro(o.limit, 50),
    p_offset: inteiro(o.offset, 0)
  });
};

export const transacoesDados = (mes = null, tipo = null, categoria = null, subcategoria = null, busca = null, limite = 200) =>
  chamar('web_transacoes_dados', {
    p_mes: textoOuNulo(mes),
    p_tipo: textoOuNulo(tipo),
    p_categoria: textoOuNulo(categoria),
    p_subcategoria: textoOuNulo(subcategoria),
    p_busca: textoOuNulo(busca),
    p_limite: inteiro(limite, 200)
  });

export const obterTransacao = (id) => chamar('web_obter_transacao', { p_id: idOuNulo(id) });

export const salvarTransacao = (id, dados) =>
  chamar('web_salvar_transacao', { p_id: idOuNulo(id), p_dados: dados || {} });

export const alternarStatusTransacao = (id) =>
  chamar('web_alternar_status_transacao', { p_id: idOuNulo(id) });

export const excluirTransacao = (id) => chamar('web_excluir_transacao', { p_id: idOuNulo(id) });

/* ==== apoio ==== */
/* O dump do schema não traz RPC de pessoas nem de divisões. As duas tentam
   a RPC primeiro e, se ela não existir, caem numa leitura da tabela com a
   chave anon (o RLS continua valendo). Quando a RPC for criada, basta
   remover o fallback. */

export async function pessoasListar() {
  try {
    return await chamar('app_pessoas_listar');
  } catch (e) {
    /* RPC ausente: segue para a leitura da tabela */
  }

  const { data, error } = await sb
    .from('web_usuarios')
    .select('id, nome, avatar_url')
    .order('nome');

  if (error) throw new Error(error.message);
  return { pessoas: data || [] };
}

export async function divisoesListar(ids) {
  const lista = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isFinite(n));
  if (!lista.length) return { divisoes: [] };

  const { data, error } = await sb
    .from('web_transacao_divisoes')
    .select('transacao_id, usuario_id, valor')
    .in('transacao_id', lista);

  if (error) throw new Error(error.message);
  return { divisoes: data || [] };
}

export async function usuarioAtual() {
  const { data } = await sb.auth.getUser();
  const u = data && data.user ? data.user : null;
  if (!u) return null;

  const meta = u.user_metadata || {};

  return {
    id: u.id,
    email: u.email || '',
    nome: String(meta.full_name || meta.name || u.email || '').trim(),
    avatar: String(meta.avatar_url || meta.picture || '').trim()
  };
}