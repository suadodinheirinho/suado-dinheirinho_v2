// public/js/fatura_lancamentos.js
// Lançamentos de um ciclo de fatura com edição e exclusão dentro do modal do cartão.
// Consome app_fatura_lancamentos, app_atualizar_lancamento_cartao e app_excluir_lancamento_cartao.
import { sb } from './supabase.js';

/* ==== utilidades ==== */

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => MOEDA.format(Number(v) || 0);

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ENTIDADES[c]);

function brData(iso) {
  const p = String(iso || '').slice(0, 10).split('-');
  if (p.length < 3) return '';
  return p[2] + '/' + p[1] + '/' + p[0];
}

const ICONE = {
  editar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  excluir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>'
};

/* ==== estado ==== */

const estado = {
  cartaoId: null,
  cartaoNome: '',
  inicio: null,
  fim: null,
  itens: [],
  carregando: false,
  erro: null,
  tela: 'lista',
  alvo: null,
  aoAtualizar: null,
  aoVoltar: null
};

/* ==== normalização ==== */

function normalizarLista(dado) {
  let bruto = [];
  if (Array.isArray(dado)) bruto = dado;
  else if (dado && Array.isArray(dado.lancamentos)) bruto = dado.lancamentos;
  else if (dado && Array.isArray(dado.transacoes)) bruto = dado.transacoes;
  else if (dado && Array.isArray(dado.itens)) bruto = dado.itens;

  return bruto.map((t) => ({
    id: String(t.id === null || t.id === undefined ? '' : t.id),
    descricao: String(t.descricao || 'Lançamento'),
    categoria: String(t.categoria || t.categoria_text || ''),
    data: String(t.data || t.data_transacao || '').slice(0, 10),
    vencimento: String(t.vencimento || t.data_vencimento || '').slice(0, 10),
    valor: num(t.valor === undefined || t.valor === null ? t.valor_total : t.valor),
    valorTotal: num(t.valor_total === undefined || t.valor_total === null ? t.valor : t.valor_total),
    parcelas: num(t.parcelas_total || t.parcelas || 1) || 1,
    status: String(t.status || ''),
    statusParte: String(t.status_parte || '')
  })).filter((t) => t.id);
}

/* ==== selos ==== */

function seloParte(s) {
  if (s === 'pago') return '<span class="pill pill--ok">Pago</span>';
  if (s === 'parcial') return '<span class="pill pill--warn">Parcial</span>';
  if (s === 'sem_parte') return '<span class="pill pill--neutro">Sem parte</span>';
  if (s === 'em_aberto') return '<span class="pill pill--bad">Em aberto</span>';
  return '';
}

/* ==== lista ==== */

function itemHtml(t) {
  const meta = [
    t.data ? brData(t.data) : '',
    t.categoria,
    t.parcelas > 1 ? t.parcelas + 'x' : ''
  ].filter(Boolean).join(' · ');

  return `
    <li class="fatura-lanc__item">
      <div class="fatura-lanc__texto">
        <span class="fatura-lanc__nome">${esc(t.descricao)}</span>
        <span class="fatura-lanc__meta">${esc(meta || 'Sem categoria')}</span>
      </div>
      <div class="fatura-lanc__lado">
        <span class="fatura-lanc__valor">${brl(t.valor)}</span>
        ${seloParte(t.statusParte)}
        <div style="display:flex;gap:6px;margin-top:6px;justify-content:flex-end">
          <button class="btn-acao" type="button" data-fl-acao="editar" data-id="${esc(t.id)}" title="Editar lançamento" aria-label="Editar lançamento">${ICONE.editar}</button>
          <button class="btn-acao btn-acao--perigo" type="button" data-fl-acao="excluir" data-id="${esc(t.id)}" title="Excluir lançamento" aria-label="Excluir lançamento">${ICONE.excluir}</button>
        </div>
      </div>
    </li>`;
}

function listaHtml() {
  const voltar = '<button type="button" class="btn btn--pequeno" data-fl-acao="voltar">Voltar</button>';

  if (estado.erro) {
    return `<div class="fatura-lanc__topo">${voltar}</div>
      <div class="aviso aviso--erro">${esc(estado.erro)}</div>`;
  }

  if (!estado.itens.length) {
    return `<div class="fatura-lanc__topo">${voltar}</div>
      <p class="dia-vazio">Nenhum lançamento nesta fatura.</p>`;
  }

  const total = estado.itens.reduce((s, t) => s + t.valor, 0);

  return `
    <div class="fatura-lanc__topo">
      ${voltar}
      <span class="pill pill--neutro">${estado.itens.length} ${estado.itens.length === 1 ? 'lançamento' : 'lançamentos'}</span>
    </div>
    <ul class="fatura-lanc__lista">${estado.itens.map(itemHtml).join('')}</ul>
    <div class="fatura-lanc__total">
      <span>Total da fatura</span>
      <strong>${brl(total)}</strong>
    </div>`;
}

/* ==== edição ==== */

function formHtml(t) {
  return `
    <form class="cartao-form" data-fl-form data-id="${esc(t.id)}" novalidate>
      <label class="campo">
        <span class="campo__rotulo">Descrição</span>
        <input type="text" name="descricao" maxlength="80" value="${esc(t.descricao)}">
      </label>

      <div class="cartao-form__linha">
        <label class="campo">
          <span class="campo__rotulo">Categoria</span>
          <input type="text" name="categoria_text" maxlength="40" value="${esc(t.categoria)}">
        </label>
        <label class="campo">
          <span class="campo__rotulo">Data</span>
          <input type="date" name="data_transacao" value="${esc(t.data)}">
        </label>
      </div>

      <div class="cartao-form__linha">
        <label class="campo">
          <span class="campo__rotulo">Valor total</span>
          <input type="number" name="valor_total" min="0.01" step="0.01" value="${t.valorTotal.toFixed(2)}">
        </label>
        <label class="campo">
          <span class="campo__rotulo">Status</span>
          <select name="status">
            <option value="realizado"${t.status === 'realizado' ? ' selected' : ''}>Realizado</option>
            <option value="previsto"${t.status === 'previsto' ? ' selected' : ''}>Previsto</option>
          </select>
        </label>
      </div>

      <p class="cartao-form__erro" data-fl-erro hidden></p>
      <p class="fatura-lanc__meta">Ao alterar o valor total, as divisões entre responsáveis são reajustadas na mesma proporção.</p>

      <div class="cartao-form__acoes">
        <button class="btn-secundario" type="button" data-fl-acao="cancelar">Cancelar</button>
        <button class="btn-primario" type="submit" data-fl-salvar>Salvar</button>
      </div>
    </form>`;
}

/* ==== exclusão ==== */

function exclusaoHtml(t) {
  const grupo = t.parcelas > 1;

  const escopos = grupo ? `
    <label class="campo campo--check">
      <input type="radio" name="fl-escopo" value="parcela" checked>
      <span>Somente esta parcela</span>
    </label>
    <label class="campo campo--check">
      <input type="radio" name="fl-escopo" value="grupo">
      <span>Todas as ${t.parcelas} parcelas</span>
    </label>` : '';

  return `
    <div class="cartao-form" data-fl-exclusao data-id="${esc(t.id)}">
      <p class="fatura-lanc__nome">${esc(t.descricao)}</p>
      <p class="fatura-lanc__meta">${brl(t.valor)} · ${esc(brData(t.data))}</p>
      ${escopos}
      <p class="cartao-form__erro" data-fl-erro hidden></p>
      <div class="cartao-form__acoes">
        <button class="btn-secundario" type="button" data-fl-acao="cancelar">Cancelar</button>
        <button class="btn-primario" type="button" data-fl-acao="confirmar-exclusao" data-id="${esc(t.id)}" style="background:#be123c">Excluir</button>
      </div>
    </div>`;
}

/* ==== pintura ==== */

function corpoEl() {
  return document.querySelector('#cartao-modal [data-cartao-corpo]');
}

function pintar() {
  const corpo = corpoEl();
  if (!corpo) return;

  if (estado.carregando) {
    corpo.innerHTML = '<p class="carregando">Carregando…</p>';
    return;
  }

  if (estado.tela === 'editar' && estado.alvo) {
    corpo.innerHTML = formHtml(estado.alvo);
    return;
  }

  if (estado.tela === 'excluir' && estado.alvo) {
    corpo.innerHTML = exclusaoHtml(estado.alvo);
    return;
  }

  corpo.innerHTML = listaHtml();
}

function mostrarErro(el, msg) {
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
}

/* ==== carga ==== */

function rpcAusente(msg) {
  const s = String(msg || '').toLowerCase();
  return s.indexOf('could not find the function') >= 0 ||
    s.indexOf('schema cache') >= 0 ||
    s.indexOf('pgrst202') >= 0;
}

async function buscar() {
  const { data, error } = await sb.rpc('app_fatura_lancamentos', {
    p_cartao_id: Number(estado.cartaoId),
    p_ciclo_inicio: estado.inicio,
    p_ciclo_fim: estado.fim
  });

  if (!error) return normalizarLista(data);

  if (!rpcAusente(error.message)) throw new Error(error.message);

  const alt = await sb.rpc('app_cartao_fatura_lancamentos', {
    p_cartao_id: Number(estado.cartaoId),
    p_inicio: estado.inicio,
    p_fim: estado.fim
  });

  if (alt.error) throw new Error(alt.error.message);
  return normalizarLista(alt.data);
}

async function carregar() {
  estado.carregando = true;
  estado.erro = null;
  pintar();

  try {
    estado.itens = await buscar();
  } catch (e) {
    estado.itens = [];
    estado.erro = e && e.message ? e.message : String(e);
  }

  estado.carregando = false;
  pintar();
}

/* ==== ações ==== */

async function salvar(form) {
  const dados = new FormData(form);
  const id = Number(form.dataset.id || 0);
  const erroEl = form.querySelector('[data-fl-erro]');
  const btn = form.querySelector('[data-fl-salvar]');
  const valor = num(String(dados.get('valor_total') || '0').replace(',', '.'));

  if (!id) return;

  if (valor <= 0) {
    mostrarErro(erroEl, 'Informe um valor maior que zero.');
    return;
  }

  const payload = {
    descricao: String(dados.get('descricao') || '').trim(),
    categoria_text: String(dados.get('categoria_text') || '').trim(),
    data_transacao: String(dados.get('data_transacao') || ''),
    valor_total: valor,
    status: String(dados.get('status') || '')
  };

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Salvando…';
  }

  const { error } = await sb.rpc('app_atualizar_lancamento_cartao', { p_id: id, p_dados: payload });

  if (error) {
    mostrarErro(erroEl, error.message);
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Salvar';
    }
    return;
  }

  estado.tela = 'lista';
  estado.alvo = null;
  await carregar();
  if (typeof estado.aoAtualizar === 'function') estado.aoAtualizar();
}

async function confirmarExclusao(id) {
  const painel = document.querySelector('#cartao-modal [data-fl-exclusao]');
  const erroEl = painel ? painel.querySelector('[data-fl-erro]') : null;
  const marcado = document.querySelector('#cartao-modal input[name="fl-escopo"]:checked');
  const escopo = marcado ? marcado.value : 'parcela';

  const { error } = await sb.rpc('app_excluir_lancamento_cartao', {
    p_id: Number(id),
    p_escopo: escopo
  });

  if (error) {
    mostrarErro(erroEl, error.message);
    return;
  }

  estado.tela = 'lista';
  estado.alvo = null;
  await carregar();
  if (typeof estado.aoAtualizar === 'function') estado.aoAtualizar();
}

/* ==== eventos ==== */

function ligarEventos() {
  const modal = document.getElementById('cartao-modal');
  if (!modal || modal.dataset.flLigado === '1') return;
  modal.dataset.flLigado = '1';

  modal.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const btn = alvo.closest('[data-fl-acao]');
    if (!btn) return;

    ev.preventDefault();

    const acao = btn.dataset.flAcao;
    const id = btn.dataset.id || '';

    if (acao === 'voltar') {
      estado.tela = 'lista';
      estado.alvo = null;
      if (typeof estado.aoVoltar === 'function') estado.aoVoltar();
      else pintar();
      return;
    }

    if (acao === 'cancelar') {
      estado.tela = 'lista';
      estado.alvo = null;
      pintar();
      return;
    }

    if (acao === 'editar') {
      const item = estado.itens.find((t) => t.id === String(id));
      if (!item) return;
      estado.alvo = item;
      estado.tela = 'editar';
      pintar();
      const primeiro = document.querySelector('#cartao-modal [data-fl-form] input[name="descricao"]');
      if (primeiro) primeiro.focus();
      return;
    }

    if (acao === 'excluir') {
      const item = estado.itens.find((t) => t.id === String(id));
      if (!item) return;
      estado.alvo = item;
      estado.tela = 'excluir';
      pintar();
      return;
    }

    if (acao === 'confirmar-exclusao') confirmarExclusao(id);
  });

  modal.addEventListener('submit', async (ev) => {
    const form = ev.target instanceof Element ? ev.target.closest('[data-fl-form]') : null;
    if (!form) return;
    ev.preventDefault();
    await salvar(form);
  });
}

/* ==== entrada ==== */

export async function abrirLancamentosFatura({ cartaoId, cartaoNome, inicio, fim, aoAtualizar, aoVoltar }) {
  const modal = document.getElementById('cartao-modal');
  if (!modal) return;

  estado.cartaoId = cartaoId;
  estado.cartaoNome = cartaoNome || '';
  estado.inicio = inicio;
  estado.fim = fim;
  estado.aoAtualizar = typeof aoAtualizar === 'function' ? aoAtualizar : null;
  estado.aoVoltar = typeof aoVoltar === 'function' ? aoVoltar : null;
  estado.tela = 'lista';
  estado.alvo = null;
  estado.itens = [];
  estado.erro = null;

  const titulo = modal.querySelector('#cartao-modal-titulo');
  const sub = modal.querySelector('[data-cartao-sub]');
  if (titulo) titulo.textContent = 'Lançamentos da fatura';
  if (sub) sub.textContent = estado.cartaoNome + ' · ' + brData(inicio) + ' – ' + brData(fim);

  modal.hidden = false;
  document.body.classList.add('sem-rolagem');

  ligarEventos();
  await carregar();
}

export async function recarregarLancamentos() {
  if (!estado.cartaoId) return;
  await carregar();
}