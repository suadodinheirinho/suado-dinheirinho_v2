// public/js/fatura_lancamentos.js
// Lançamentos de um ciclo de fatura com edição e exclusão dentro do modal do cartão.
// A edição abre o mesmo formulário de lançamento usado em Transações (formulario.js).
// A exclusão usa app_excluir_lancamento_cartao (com escopo por parcela) e cai
// para web_excluir_transacao quando a RPC não existe no banco.
// Mostra o rateio da fatura por responsável e, em cada linha, o valor total e a
// parte do usuário logado.
import { sb } from './supabase.js';
import { transacaoExcluir, divisoesListar, pessoasListar, usuarioAtual } from './dados.js';
import { abrirFormulario } from './formulario.js';

/* ==== utilidades ==== */

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => MOEDA.format(Number(v) || 0);

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ENTIDADES[c]);

function pegar(obj, chaves, padrao) {
  const alvo = padrao === undefined ? null : padrao;
  if (!obj || typeof obj !== 'object') return alvo;
  const mapa = new Map(Object.keys(obj).map((k) => [k.toLowerCase(), k]));
  for (let i = 0; i < chaves.length; i += 1) {
    const real = mapa.get(String(chaves[i]).toLowerCase());
    if (real !== undefined) {
      const v = obj[real];
      if (v !== null && v !== undefined && v !== '') return v;
    }
  }
  return alvo;
}

function lista(dado, chaves) {
  if (Array.isArray(dado)) return dado;
  const v = pegar(dado, chaves, []);
  return Array.isArray(v) ? v : [];
}

function iniciaisDe(nome) {
  const partes = String(nome === null || nome === undefined ? '' : nome).trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase('pt-BR');
  return (partes[0].charAt(0) + partes[partes.length - 1].charAt(0)).toLocaleUpperCase('pt-BR');
}

function normalizarNome(s) {
  return String(s === null || s === undefined ? '' : s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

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
  ref: null,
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

  return bruto.map((t) => {
    const minha = num(t.valor === undefined || t.valor === null ? t.valor_total : t.valor);
    const total = num(t.valor_total === undefined || t.valor_total === null ? t.valor : t.valor_total);

    return {
      id: String(t.id === null || t.id === undefined ? '' : t.id),
      descricao: String(t.descricao || 'Lançamento'),
      categoria: String(t.categoria || t.categoria_text || ''),
      data: String(t.data || t.data_transacao || '').slice(0, 10),
      vencimento: String(t.vencimento || t.data_vencimento || '').slice(0, 10),
      valor: minha,
      valorTotal: total || minha,
      parcelas: num(t.parcelas_total || t.parcelas || 1) || 1,
      status: String(t.status || ''),
      statusParte: String(t.status_parte || ''),
      faturaRef: String(t.fatura_ref || '').slice(0, 7),
      divisoes: []
    };
  }).filter((t) => t.id);
}

/* ==== rateio ==== */

function marcarEu(divisoes, eu) {
  if (!eu) return;

  const meuId = String(eu.id || '');
  const meuEmail = String(eu.email || '').toLowerCase();
  const meuNome = normalizarNome(eu.nome);

  divisoes.forEach((d) => {
    if (meuId && d.id === meuId) { d.eu = true; return; }
    if (meuEmail && d.id && d.id.toLowerCase() === meuEmail) { d.eu = true; return; }
    if (meuNome && d.nome && normalizarNome(d.nome) === meuNome) d.eu = true;
  });
}

async function carregarRateio(itens) {
  const ids = itens.map((t) => t.id).filter(Boolean);
  if (!ids.length) return;

  const [divisoes, pessoas, eu] = await Promise.all([
    divisoesListar(ids).catch(() => null),
    pessoasListar().catch(() => null),
    usuarioAtual().catch(() => null)
  ]);

  const mapaPessoas = new Map();
  lista(pessoas, ['pessoas', 'membros', 'usuarios', 'itens', 'dados', 'registros', 'rows'])
    .forEach((p) => {
      const id = String(pegar(p, ['id', 'usuario_id', 'membro_id', 'user_id'], '') || '');
      if (!id) return;
      mapaPessoas.set(id, {
        nome: String(pegar(p, ['nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido', 'email'], '') || ''),
        avatar: String(pegar(p, ['avatar', 'avatar_url', 'foto', 'foto_url', 'picture', 'imagem', 'url_foto'], '') || '')
      });
    });

  const porTransacao = new Map();

  lista(divisoes, ['divisoes', 'responsaveis', 'itens', 'dados', 'registros', 'rows'])
    .forEach((d) => {
      const tid = String(pegar(d, ['transacao_id', 'id_transacao', 'transacao'], '') || '');
      if (!tid) return;

      const id = String(pegar(d, ['usuario_id', 'id', 'membro_id', 'user_id', 'pessoa_id'], '') || '');
      const nome = String(pegar(d, [
        'nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido',
        'usuario_nome', 'responsavel_nome', 'email'
      ], '') || '');
      const valor = num(pegar(d, ['valor_responsavel', 'valor', 'valor_divisao', 'parte', 'share'], 0));
      const pago = Boolean(pegar(d, ['pago', 'quitado', 'status_pago'], false));

      if (!porTransacao.has(tid)) porTransacao.set(tid, []);
      porTransacao.get(tid).push({ id, nome, avatar: '', valor, pago, eu: false });
    });

  itens.forEach((t) => {
    const achado = porTransacao.get(t.id);

    if (!achado || !achado.length) {
      t.divisoes = [{ id: '', nome: '', avatar: '', valor: t.valor, pago: false, eu: true }];
      return;
    }

    achado.forEach((d) => {
      const daBase = d.id ? mapaPessoas.get(d.id) : null;
      if (daBase) {
        if (!d.nome && daBase.nome) d.nome = daBase.nome;
        if (!d.avatar && daBase.avatar) d.avatar = daBase.avatar;
      }
    });

    marcarEu(achado, eu);
    t.divisoes = achado;
  });
}

// Soma por responsável em toda a fatura.
function resumoRateio() {
  const mapa = new Map();

  estado.itens.forEach((t) => {
    (t.divisoes || []).forEach((d) => {
      const chave = d.id || ('nome:' + normalizarNome(d.nome));
      if (!mapa.has(chave)) {
        mapa.set(chave, { id: d.id, nome: d.nome, avatar: d.avatar, valor: 0, pago: 0, eu: false });
      }

      const reg = mapa.get(chave);
      reg.valor += d.valor;
      if (d.pago) reg.pago += d.valor;
      if (d.eu) reg.eu = true;
      if (!reg.nome && d.nome) reg.nome = d.nome;
      if (!reg.avatar && d.avatar) reg.avatar = d.avatar;
    });
  });

  return Array.from(mapa.values()).sort((a, b) => b.valor - a.valor);
}

function avatarHtml(d) {
  const letra = iniciaisDe(d.nome) || '👤';
  const img = d.avatar
    ? '<img class="conta-avatar__img" src="' + esc(d.avatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="conta-avatar conta-avatar--pessoa" aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
}

function rateioHtml() {
  const linhas = resumoRateio();
  if (linhas.length < 2) return '';

  const itens = linhas.map((d) => {
    const nome = d.nome || 'Responsável';
    const rotulo = d.eu ? nome + ' (você)' : nome;
    const selo = d.pago >= d.valor - 0.01
      ? '<span class="pill pill--ok">Pago</span>'
      : d.pago > 0
        ? '<span class="pill pill--warn">Parcial</span>'
        : '<span class="pill pill--neutro">Pendente</span>';

    return '<li class="fatura-lanc__rateio-item">' +
      avatarHtml(d) +
      '<span class="fatura-lanc__rateio-nome">' + esc(rotulo) + '</span>' +
      '<span class="fatura-lanc__rateio-valor">' + brl(d.valor) + '</span>' +
      selo +
      '</li>';
  }).join('');

  return '<div class="fatura-lanc__rateio">' +
    '<p class="fatura-lanc__rateio-titulo">Rateio da fatura</p>' +
    '<ul class="fatura-lanc__rateio-lista">' + itens + '</ul>' +
    '</div>';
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

  const multi = (t.divisoes || []).length > 1;
  const parte = multi && Math.abs(t.valorTotal - t.valor) > 0.01
    ? '<span class="fatura-lanc__parte">Sua parte ' + brl(t.valor) + '</span>'
    : '';

  return `
    <li class="fatura-lanc__item">
      <div class="fatura-lanc__texto">
        <span class="fatura-lanc__nome">${esc(t.descricao)}</span>
        <span class="fatura-lanc__meta">${esc(meta || 'Sem categoria')}</span>
      </div>
      <div class="fatura-lanc__lado">
        <span class="fatura-lanc__valor">${brl(t.valorTotal)}</span>
        ${parte}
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

  const total = estado.itens.reduce((s, t) => s + t.valorTotal, 0);

  return `
    <div class="fatura-lanc__topo">
      ${voltar}
      <span class="pill pill--neutro">${estado.itens.length} ${estado.itens.length === 1 ? 'lançamento' : 'lançamentos'}</span>
    </div>
    ${rateioHtml()}
    <ul class="fatura-lanc__lista">${estado.itens.map(itemHtml).join('')}</ul>
    <div class="fatura-lanc__total">
      <span>Total da fatura</span>
      <strong>${brl(total)}</strong>
    </div>`;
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
      <p class="fatura-lanc__meta">${brl(t.valorTotal)} · ${esc(brData(t.data))}</p>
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
  const base = {
    p_cartao_id: Number(estado.cartaoId),
    p_ciclo_inicio: estado.inicio,
    p_ciclo_fim: estado.fim
  };

  if (estado.ref) {
    const comRef = await sb.rpc('app_fatura_lancamentos', {
      ...base,
      p_fatura_ref: estado.ref
    });
    if (!comRef.error) return normalizarLista(comRef.data);
    if (!rpcAusente(comRef.error.message)) throw new Error(comRef.error.message);
  }

  const { data, error } = await sb.rpc('app_fatura_lancamentos', base);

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
    await carregarRateio(estado.itens);
  } catch (e) {
    estado.itens = [];
    estado.erro = e && e.message ? e.message : String(e);
  }

  estado.carregando = false;
  pintar();
}

/* ==== edição pelo formulário de lançamento ==== */

function itemParaFormulario(t) {
  return {
    id: t.id,
    tipo: 'despesa',
    data: t.data,
    valor: t.valorTotal,
    descricao: t.descricao,
    categoria: t.categoria,
    status: t.status || 'previsto',
    parcelas_total: t.parcelas,
    fatura_ref: t.faturaRef || ''
  };
}

// O formulário é um modal próprio; garante que ele fique acima do modal do cartão
// mesmo quando já estava montado no DOM antes dele.
function trazerFormularioParaFrente() {
  const form = document.getElementById('form-transacao');
  if (form) form.style.zIndex = '9999';
}

// Ao fechar o formulário, o formulario.js remove a trava de rolagem do body.
// Como o modal do cartão continua aberto, a trava é reposta aqui.
function vigiarFormulario() {
  const form = document.getElementById('form-transacao');
  if (!form || form.dataset.flVigiado === '1') return;
  form.dataset.flVigiado = '1';

  const observador = new MutationObserver(() => {
    if (!form.hidden) return;
    const modal = document.getElementById('cartao-modal');
    if (modal && !modal.hidden) document.body.classList.add('sem-rolagem');
  });

  observador.observe(form, { attributes: true, attributeFilter: ['hidden'] });
}

function editar(t) {
  if (!t) return;

  const promessa = abrirFormulario({
    item: itemParaFormulario(t),
    onSalvo: async () => {
      const modal = document.getElementById('cartao-modal');
      if (modal && !modal.hidden) document.body.classList.add('sem-rolagem');
      await carregar();
      if (typeof estado.aoAtualizar === 'function') estado.aoAtualizar();
    }
  });

  trazerFormularioParaFrente();
  vigiarFormulario();

  if (promessa && typeof promessa.catch === 'function') {
    promessa.catch((e) => {
      const corpo = corpoEl();
      if (corpo) {
        corpo.innerHTML = '<div class="aviso aviso--erro">' +
          esc(e && e.message ? e.message : String(e)) + '</div>';
      }
    });
  }
}

/* ==== exclusão ==== */

async function confirmarExclusao(id) {
  const painel = document.querySelector('#cartao-modal [data-fl-exclusao]');
  const erroEl = painel ? painel.querySelector('[data-fl-erro]') : null;
  const marcado = document.querySelector('#cartao-modal input[name="fl-escopo"]:checked');
  const escopo = marcado ? marcado.value : 'parcela';

  const { error } = await sb.rpc('app_excluir_lancamento_cartao', {
    p_id: Number(id),
    p_escopo: escopo
  });

  if (!error) {
    estado.tela = 'lista';
    estado.alvo = null;
    await carregar();
    if (typeof estado.aoAtualizar === 'function') estado.aoAtualizar();
    return;
  }

  if (!rpcAusente(error.message) || escopo !== 'parcela') {
    mostrarErro(erroEl, error.message);
    return;
  }

  try {
    await transacaoExcluir(id);
  } catch (e) {
    mostrarErro(erroEl, e && e.message ? e.message : String(e));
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
      editar(item);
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
}

/* ==== entrada ==== */

export async function abrirLancamentosFatura({ cartaoId, cartaoNome, inicio, fim, ref = null, aoAtualizar, aoVoltar }) {
  const modal = document.getElementById('cartao-modal');
  if (!modal) return;

  estado.cartaoId = cartaoId;
  estado.cartaoNome = cartaoNome || '';
  estado.inicio = inicio;
  estado.fim = fim;
  estado.ref = ref ? String(ref).slice(0, 7) : null;
  estado.aoAtualizar = typeof aoAtualizar === 'function' ? aoAtualizar : null;
  estado.aoVoltar = typeof aoVoltar === 'function' ? aoVoltar : null;
  estado.tela = 'lista';
  estado.alvo = null;
  estado.itens = [];
  estado.erro = null;

  const titulo = modal.querySelector('#cartao-modal-titulo');
  const sub = modal.querySelector('[data-cartao-sub]');
  if (titulo) titulo.textContent = 'Lançamentos da fatura';
  if (sub) sub.textContent = estado.cartaoNome + ' · ' + brData(inicio) + ' – ' + brData(fim) +
    (estado.ref ? ' · ref ' + estado.ref : '');

  modal.hidden = false;
  document.body.classList.add('sem-rolagem');

  ligarEventos();
  await carregar();
}