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

function rpcAusente(msg) {
  const s = String(msg || '').toLowerCase();
  return s.indexOf('could not find the function') >= 0 ||
    s.indexOf('schema cache') >= 0 ||
    s.indexOf('pgrst202') >= 0;
}

function primeira(obj, chaves) {
  if (!obj || typeof obj !== 'object') return null;
  for (let i = 0; i < chaves.length; i += 1) {
    const v = obj[chaves[i]];
    if (v !== null && v !== undefined && v !== '') return v;
  }
  return null;
}

function extrairLista(dado) {
  if (Array.isArray(dado)) return dado;
  if (!dado || typeof dado !== 'object') return [];
  const candidatos = ['transacoes', 'transferencias', 'itens', 'dados', 'registros', 'rows'];
  for (let i = 0; i < candidatos.length; i += 1) {
    const v = dado[candidatos[i]];
    if (Array.isArray(v)) return v;
  }
  return [];
}

function paraTransferencia(t) {
  return {
    id: primeira(t, ['id', 'transacao_id', 'transferencia_id']),
    data: String(primeira(t, ['data', 'data_ref', 'data_transferencia', 'dia']) || '').slice(0, 10),
    valor: primeira(t, ['valor', 'valor_total', 'minha_parte_valor', 'total']),
    descricao: primeira(t, ['descricao', 'historico', 'observacao']),
    categoria: primeira(t, ['categoria_text', 'categoria', 'categoria_nome']),
    status: primeira(t, ['status', 'situacao']),

    origem_id: primeira(t, ['banco_id', 'conta_id', 'origem_id', 'banco_origem_id']),
    origem_nome: primeira(t, ['banco_nome', 'banco', 'conta_nome', 'origem_nome', 'banco_origem_nome']),
    origem_logo: primeira(t, ['banco_logo', 'origem_logo']),
    origem_icone: primeira(t, ['banco_icone', 'origem_icone']),
    origem_cor: primeira(t, ['banco_cor', 'origem_cor']),

    destino_id: primeira(t, ['banco_destino_id', 'destino_id', 'conta_destino_id', 'destino_banco_id']),
    destino_nome: primeira(t, ['banco_destino_nome', 'destino_nome', 'conta_destino_nome', 'banco_destino', 'destino_banco_nome']),
    destino_logo: primeira(t, ['banco_destino_logo', 'destino_logo']),
    destino_icone: primeira(t, ['banco_destino_icone', 'destino_icone']),
    destino_cor: primeira(t, ['banco_destino_cor', 'destino_cor'])
  };
}

export const resumoPeriodo = (inicio, fim) => chamar('app_resumo_periodo', { p_inicio: inicio, p_fim: fim });
export const resumoCategorias = (inicio, fim) => chamar('app_resumo_categorias', { p_inicio: inicio, p_fim: fim });
export const resumoTendencia = (inicio, fim) => chamar('app_resumo_tendencia', { p_inicio: inicio, p_fim: fim });

export const resumoDiario = (inicio, fim, bancoId = null) =>
  chamar('app_resumo_diario', { p_inicio: inicio, p_fim: fim, p_banco_id: idOuNulo(bancoId) });

export const resumoDiaDetalhe = (dia, bancoId = null) =>
  chamar('app_resumo_dia_detalhe', { p_dia: dia, p_banco_id: idOuNulo(bancoId) });

export const contasSaldos = () => chamar('app_contas_saldos');
export const cartoesUso = () => chamar('app_cartoes_uso');

export const cartoesListar = () => chamar('app_cartoes_listar');

export const cartaoSalvar = (id, dados) =>
  chamar('app_cartao_salvar', { p_id: id ? Number(id) : null, p_dados: dados });

export const cartaoExcluir = (id) => chamar('app_cartao_excluir', { p_id: Number(id) });

export const cartaoFaturas = (id, meses = 6) =>
  chamar('app_cartao_faturas', { p_cartao_id: Number(id), p_meses: Number(meses) || 6 });

export const cartaoFaturaLancamentos = (id, inicio, fim, faturaRef = '') =>
  chamar('app_cartao_fatura_lancamentos', {
    p_cartao_id: Number(id),
    p_inicio: inicio,
    p_fim: fim,
    ...(faturaRef ? { p_fatura_ref: String(faturaRef).slice(0, 7) } : {})
  });

export const cartaoFaturaPagar = (id, inicio, fim) =>
  chamar('app_cartao_fatura_pagar', {
    p_cartao_id: Number(id),
    p_inicio: inicio,
    p_fim: fim
  });

export const cartaoFaturaPagamentos = (id, inicio, fim) =>
  chamar('app_cartao_fatura_pagamentos', {
    p_cartao_id: Number(id),
    p_inicio: inicio,
    p_fim: fim
  });

export const cartaoFaturaPagarParcial = (id, inicio, fim, valor, bancoId = null, data = null) =>
  chamar('app_cartao_fatura_pagar_parcial', {
    p_cartao_id: Number(id),
    p_inicio: inicio,
    p_fim: fim,
    p_valor: Number(valor),
    p_banco_id: idOuNulo(bancoId),
    p_data: data || null
  });

export const cartaoFaturaDesfazerParcial = (id, inicio, fim) =>
  chamar('app_cartao_fatura_desfazer_parcial', {
    p_cartao_id: Number(id),
    p_inicio: inicio,
    p_fim: fim
  });

export const cartaoRemaperarPagamentos = (id, meses = 24) =>
  chamar('app_cartao_remapear_pagamentos', {
    p_cartao_id: Number(id),
    p_meses: Number(meses) || 24
  });

export const cartaoCiclosCongelar = (id) =>
  chamar('app_cartao_ciclos_congelar', { p_cartao_id: Number(id) });

export const transacoesListar = (inicio, fim, filtros = {}) =>
  chamar('web_listar_transacoes', {
    p_inicio: inicio,
    p_fim: fim,
    p_tipo: filtros.tipo || null,
    p_status: filtros.status || null,
    p_categoria: filtros.categoria || null,
    p_subcategoria: filtros.subcategoria || null,
    p_responsavel: idOuNulo(filtros.responsavel),
    p_banco: idOuNulo(filtros.banco),
    p_descricao: filtros.descricao || null,
    p_limit: filtros.limit || 200,
    p_offset: filtros.offset || 0
  });

export const transacaoObter = (id) => chamar('web_obter_transacao', { p_id: Number(id) });

export const transacaoSalvar = (id, dados) =>
  chamar('web_salvar_transacao', { p_id: id ? Number(id) : null, p_dados: dados });

export const transacaoSalvarParcelada = (id, dados) =>
  chamar('web_salvar_lancamento', { p_id: id ? Number(id) : null, p_dados: dados });

export const transacaoAlternarStatus = (id) =>
  chamar('web_alternar_status_transacao', { p_id: Number(id) });

export const transacaoExcluir = (id) => chamar('web_excluir_transacao', { p_id: Number(id) });

export async function transferenciasListar(inicio, fim, bancoId = null) {
  try {
    const dado = await chamar('app_transferencias_listar', {
      p_inicio: inicio,
      p_fim: fim,
      p_banco_id: idOuNulo(bancoId)
    });
    return dado;
  } catch (e) {
    if (!rpcAusente(e && e.message)) throw e;
  }

  const dado = await chamar('web_listar_transacoes', {
    p_inicio: inicio,
    p_fim: fim,
    p_tipo: 'transferencia',
    p_banco: idOuNulo(bancoId),
    p_limit: 500,
    p_offset: 0
  });

  return { transferencias: extrairLista(dado).map(paraTransferencia) };
}

// Rateio (web_transacao_divisoes) dos lançamentos listados.
export async function divisoesListar(ids) {
  const lista = (ids || []).map(Number).filter((n) => Number.isFinite(n));
  if (!lista.length) return null;

  const tentativas = [
    ['web_transacoes_responsaveis', { p_ids: lista }],
    ['app_transacoes_responsaveis', { p_ids: lista }],
    ['web_transacao_divisoes_listar', { p_ids: lista }]
  ];

  for (let i = 0; i < tentativas.length; i += 1) {
    try {
      return await chamar(tentativas[i][0], tentativas[i][1]);
    } catch (e) {
      if (!rpcAusente(e && e.message)) throw e;
    }
  }

  return null;
}

// Pessoas da casa: nome + avatar. web_pessoas_listar descobre sozinha a
// tabela de usuários e devolve [{ id, nome, avatar }].
export async function pessoasListar() {
  const tentativas = [
    ['web_pessoas_listar', {}],
    ['app_membros_listar', {}],
    ['web_membros_listar', {}],
    ['app_usuarios_listar', {}],
    ['web_usuarios_listar', {}],
    ['app_pessoas_listar', {}],
    ['app_casa_membros', {}]
  ];

  for (let i = 0; i < tentativas.length; i += 1) {
    try {
      return await chamar(tentativas[i][0], tentativas[i][1]);
    } catch (e) {
      if (!rpcAusente(e && e.message)) throw e;
    }
  }

  return null;
}

function paraPessoa(u) {
  const m = u && u.user_metadata ? u.user_metadata : {};
  const email = u && u.email ? u.email : '';
  const nome = m.full_name || m.name || m.nome || m.display_name ||
    (email ? email.split('@')[0] : '');
  const avatar = m.avatar_url || m.picture || m.avatar || m.foto || '';

  return { id: u && u.id ? u.id : '', email, nome, avatar };
}

// Usuário logado: traz o avatar do Google quando o login foi por OAuth.
export async function usuarioAtual() {
  try {
    const { data } = await sb.auth.getSession();
    const sessao = data && data.session ? data.session.user : null;
    if (sessao) return paraPessoa(sessao);
  } catch (e) {
    /* segue para getUser */
  }

  try {
    const { data } = await sb.auth.getUser();
    if (data && data.user) return paraPessoa(data.user);
  } catch (e) {
    /* sem sessão */
  }

  return null;
}

export const casaNome = () => chamar('app_casa_nome');
export const atualizarCasaNome = (nome) => chamar('app_atualizar_casa_nome', { p_nome: nome });

export const casaDetalhe = () => chamar('app_casa_detalhe');

export const casaRenomear = (nome) =>
  chamar('app_casa_renomear', { p_nome: String(nome || '') });

export const casaConviteCriar = (dias = 7) =>
  chamar('app_casa_convite_criar', { p_dias: Number(dias) || 7 });

export const casaConviteRevogar = (id) =>
  chamar('app_casa_convite_revogar', { p_id: Number(id) });

export const casaMembroRemover = (usuarioId) =>
  chamar('app_casa_membro_remover', { p_usuario_id: Number(usuarioId) });

export const casaSair = () => chamar('app_casa_sair');

export const casaEntrarPorConvite = (token, forcar = false) =>
  chamar('app_casa_entrar_por_convite', {
    p_token: String(token || ''),
    p_forcar: Boolean(forcar)
  });