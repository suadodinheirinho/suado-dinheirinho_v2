// public/js/cartoes.js
// Tela de Cartões: visão geral, fatura do ciclo atual e histórico por cartão.
// Consome app_cartoes_listar, app_cartao_salvar, app_cartao_excluir e app_cartao_faturas.
import {
  cartoesListar,
  cartaoSalvar,
  cartaoExcluir,
  cartaoFaturas,
  cartaoFaturaLancamentos,
  cartaoFaturaPagar
} from './dados.js';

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

function brData(iso) {
  const p = String(iso || '').split('-');
  if (p.length < 3) return '';
  return p[2].slice(0, 2) + '/' + p[1] + '/' + p[0];
}

function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.dataset.visivel = 'true';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.dataset.visivel = 'false'; }, 3200);
}

/* ==== estado ==== */

const estado = {
  cartoes: [],
  carregando: true,
  erro: null,
  ocupado: null
};

/* ==== normalização ==== */

function normalizarCartao(c) {
  const limite = num(pegar(c, ['limite', 'limite_total', 'limite_credito'], 0));
  const usado = num(pegar(c, ['usado', 'usado_total', 'utilizado'], 0));
  const disponivelBruto = pegar(c, ['disponivel', 'limite_disponivel'], null);

  return {
    id: String(pegar(c, ['id', 'cartao_id'], '') || ''),
    nome: String(pegar(c, ['nome', 'apelido', 'name', 'descricao'], 'Cartão') || 'Cartão'),
    bandeira: String(pegar(c, ['bandeira', 'brand', 'operadora'], '') || ''),
    tipo: String(pegar(c, ['tipo', 'type'], 'credito') || 'credito'),
    limite,
    usado,
    disponivel: disponivelBruto === null ? limite - usado : num(disponivelBruto),
    diaFechamento: num(pegar(c, ['dia_fechamento', 'fechamento'], 0)),
    diaVencimento: num(pegar(c, ['dia_vencimento', 'vencimento'], 0)),
    cor: String(pegar(c, ['cor', 'color'], '') || ''),
    icone: String(pegar(c, ['icone', 'icon'], '') || ''),
    logo: String(pegar(c, ['logo', 'logo_url', 'imagem'], '') || ''),
    ativo: pegar(c, ['ativo', 'active'], true) !== false,
    cicloInicio: String(pegar(c, ['ciclo_inicio'], '') || '').slice(0, 10),
    cicloFim: String(pegar(c, ['ciclo_fim'], '') || '').slice(0, 10),
    vencimento: String(pegar(c, ['vencimento'], '') || '').slice(0, 10),
    faturaTotal: num(pegar(c, ['fatura_total', 'fatura'], 0)),
    faturaPaga: num(pegar(c, ['fatura_paga', 'pago'], 0)),
    faturaQuantidade: num(pegar(c, ['fatura_quantidade', 'quantidade'], 0))
  };
}

function normalizarFatura(f) {
  return {
    ref: String(pegar(f, ['ref'], '') || '').slice(0, 10),
    inicio: String(pegar(f, ['inicio'], '') || '').slice(0, 10),
    fim: String(pegar(f, ['fim'], '') || '').slice(0, 10),
    vencimento: String(pegar(f, ['vencimento'], '') || '').slice(0, 10),
    total: num(pegar(f, ['total'], 0)),
    pago: num(pegar(f, ['pago'], 0)),
    quantidade: num(pegar(f, ['quantidade'], 0)),
    aberta: pegar(f, ['aberta'], false) === true
  };
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function rotuloMesFatura(f) {
  const base = String((f && (f.vencimento || f.ref)) || '').slice(0, 10);
  const p = base.split('-');
  if (p.length < 3) return 'Fatura do ciclo';
  const nome = MESES[Number(p[1]) - 1] || '';
  return 'Fatura de ' + nome + ' de ' + p[0];
}

function classeSelo(texto) {
  const s = String(texto || '').toLowerCase();
  if (s === 'paga') return 'pill--ok';
  if (s === 'parcial') return 'pill--warn';
  if (s === 'em aberto') return 'pill--bad';
  return 'pill--neutro';
}

function tokenStatusTexto(s) {
  const v = String(s || '').toLowerCase();
  if (!v) return '';
  if (v.indexOf('realiz') >= 0 || v.indexOf('pago') >= 0 || v.indexOf('quit') >= 0) return 'Pago';
  if (v.indexOf('parcial') >= 0) return 'Parcial';
  if (v.indexOf('previst') >= 0 || v.indexOf('aberto') >= 0 || v.indexOf('pendent') >= 0) return 'Em aberto';
  return String(s);
}

function normalizarLancamento(t) {
  return {
    id: String(pegar(t, ['id', 'transacao_id'], '') || ''),
    data: String(pegar(t, ['data', 'data_transacao', 'dia'], '') || '').slice(0, 10),
    descricao: String(pegar(t, ['descricao', 'historico', 'nome'], 'Lançamento') || 'Lançamento'),
    categoria: String(pegar(t, ['categoria', 'categoria_text', 'categoria_nome'], '') || ''),
    subcategoria: String(pegar(t, ['subcategoria', 'subcategoria_text'], '') || ''),
    valor: num(pegar(t, ['valor', 'valor_total', 'total'], 0)),
    status: String(pegar(t, ['status', 'situacao'], '') || ''),
    parcelas: num(pegar(t, ['parcelas_total', 'parcelas'], 1)) || 1,
    forma: String(pegar(t, ['forma_pagamento', 'forma'], '') || '')
  };
}

/* ==== selos ==== */

function seloFatura(c) {
  if (c.faturaTotal <= 0) {
    return '<span class="status-pagamento status-pagamento--em_aberto">Sem fatura</span>';
  }
  if (c.faturaPaga >= c.faturaTotal - 0.01) {
    return '<span class="status-pagamento status-pagamento--pago">Paga</span>';
  }
  if (c.faturaPaga > 0) {
    return '<span class="status-pagamento status-pagamento--parcial">Parcial</span>';
  }
  return '<span class="status-pagamento status-pagamento--em_aberto">Em aberto</span>';
}

function seloFaturaItem(f) {
  if (f.total <= 0) {
    return '<span class="status-pagamento status-pagamento--em_aberto">Sem fatura</span>';
  }
  if (f.pago >= f.total - 0.01) {
    return '<span class="status-pagamento status-pagamento--pago">Paga</span>';
  }
  if (f.pago > 0) {
    return '<span class="status-pagamento status-pagamento--parcial">Parcial</span>';
  }
  return '<span class="status-pagamento status-pagamento--em_aberto">Em aberto</span>';
}

/* ==== cartão visual ==== */

function cartaoVisualHtml(c) {
  const cor = c.cor || '#14284B';
  const pct = c.limite > 0 ? Math.min(100, Math.max(0, (c.usado / c.limite) * 100)) : 0;
  const ocupado = estado.ocupado === c.id;
  const letra = c.icone || iniciaisDe(c.nome) || '💳';

  const logo = c.logo
    ? '<img class="cartao-visual__logo" src="' + esc(c.logo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return `
    <article class="cartao-visual${ocupado ? ' cartao-visual--ocupado' : ''}" style="background:linear-gradient(135deg, ${esc(cor)}, #0b1a33)">
      <div class="cartao-visual__topo">
        <div>
          <p class="cartao-visual__nome">${esc(c.nome)}</p>
          <p class="cartao-visual__bandeira">${esc(c.bandeira || 'Cartão de crédito')}</p>
        </div>
        <span class="cartao-visual__icone" aria-hidden="true">${esc(letra)}</span>
        ${logo}
      </div>

      <div>
        <p class="cartao-visual__rotulo">Limite disponível</p>
        <p class="cartao-visual__limite">${brl(c.disponivel)}</p>
        <div class="cartao-visual__barra"><span style="width:${pct.toFixed(1)}%"></span></div>
        <p class="cartao-visual__meta">${brl(c.usado)} de ${brl(c.limite)} usados</p>
      </div>

      <div class="cartao-visual__pe">
        <div class="cartao-visual__meta">
          Fecha dia ${c.diaFechamento || '—'}<br>
          Vence ${c.vencimento ? brData(c.vencimento) : 'dia ' + (c.diaVencimento || '—')}
        </div>
        <div class="cartao-visual__fatura">
          <span class="cartao-visual__rotulo">Fatura atual</span>
          <strong>${brl(c.faturaTotal)}</strong>
        </div>
      </div>

      <div class="cartao-visual__acoes">
        <button class="btn-acao" type="button" data-cartao-acao="faturas" data-id="${esc(c.id)}" title="Ver faturas" aria-label="Ver faturas">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z"/><path d="M4 10h16"/></svg>
        </button>
        <button class="btn-acao" type="button" data-cartao-acao="editar" data-id="${esc(c.id)}" title="Editar" aria-label="Editar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>
        </button>
        <button class="btn-acao btn-acao--perigo" type="button" data-cartao-acao="excluir" data-id="${esc(c.id)}" title="Excluir" aria-label="Excluir">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>
        </button>
      </div>
    </article>`;
}

/* ==== tabela ==== */

function tabelaHtml() {
  const linhas = estado.cartoes.map((c) => {
    const ocupado = estado.ocupado === c.id;
    const mes = rotuloMesFatura({ vencimento: c.vencimento, ref: c.cicloFim });
    const selo = seloFatura(c);
    const pago = c.faturaTotal > 0 && c.faturaPaga >= c.faturaTotal - 0.01;
    const podePagar = c.faturaTotal > 0 && !pago && c.cicloInicio && c.cicloFim;
    return `
      <tr class="${ocupado ? 'lanc-linha--ocupada' : ''}">
        <td>
          <span class="celula-titulo">${esc(c.nome)}</span>
          <span class="celula-meta">${esc(c.bandeira || 'Cartão')}</span>
        </td>
        <td class="col-data">${c.cicloInicio ? esc(brData(c.cicloInicio)) + ' – ' + esc(brData(c.cicloFim)) : '—'}</td>
        <td class="col-data">${c.vencimento ? esc(brData(c.vencimento)) : '—'}</td>
        <td>
          <span class="celula-titulo">${brl(c.faturaTotal)}</span>
          <span class="celula-meta">${esc(mes)}</span>
        </td>
        <td class="num">${brl(c.faturaPaga)}</td>
        <td><span class="pill ${classeSelo(selo)}">${esc(selo)}</span></td>
        <td class="num">${brl(c.disponivel)}</td>
        <td class="col-acoes">
          ${podePagar ? `<button type="button" class="btn-acao" data-cartao-acao="pagar" data-id="${esc(c.id)}" data-inicio="${esc(c.cicloInicio)}" data-fim="${esc(c.cicloFim)}" title="Pagar ${esc(mes)}" aria-label="Pagar ${esc(mes)}"><svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg></button>` : ''}
          <button type="button" class="btn-acao" data-cartao-acao="faturas" data-id="${esc(c.id)}" title="Ver faturas" aria-label="Ver faturas"><svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg></button>
          <button type="button" class="btn-acao" data-cartao-acao="editar" data-id="${esc(c.id)}" title="Editar" aria-label="Editar"><svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
          <button type="button" class="btn-acao btn-acao--perigo" data-cartao-acao="excluir" data-id="${esc(c.id)}" title="Excluir" aria-label="Excluir"><svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg></button>
        </td>
      </tr>`;
  }).join('');

  return `
    <section class="lanc-bloco">
      <div class="lanc-topo">
        <div>
          <p class="eyebrow">Faturas</p>
          <h2 class="lanc-titulo">Ciclo atual por cartão</h2>
        </div>
        <span class="pill pill--neutro">${estado.cartoes.length} ${estado.cartoes.length === 1 ? 'cartão' : 'cartões'}</span>
      </div>
      <div class="tabela-rolagem">
        <table class="lanc-tabela">
          <thead>
            <tr>
              <th>Cartão</th>
              <th>Ciclo</th>
              <th>Vencimento</th>
              <th>Fatura</th>
              <th class="num">Pago</th>
              <th>Status</th>
              <th class="num">Disponível</th>
              <th class="col-acoes"></th>
            </tr>
          </thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>
    </section>`;
}

/* ==== pintura ==== */

function vazioHtml() {
  return `
    <div class="vazio">
      <p class="vazio__titulo">Nenhum cartão cadastrado</p>
      <p class="vazio__texto">Cadastre um cartão para acompanhar limite, fatura do ciclo e histórico.</p>
      <button class="btn-primario" type="button" data-cartao-acao="novo">+ Cadastrar cartão</button>
    </div>`;
}

function pintar() {
  const corpo = document.getElementById('cartoes-corpo');
  if (!corpo) return;

  if (estado.carregando) {
    corpo.innerHTML = '<p class="carregando">Carregando…</p>';
    return;
  }

  if (estado.erro) {
    corpo.innerHTML = `
      <div class="aviso aviso--erro">
        <p class="aviso__titulo">Não foi possível carregar os cartões</p>
        <p class="aviso__texto">${esc(estado.erro)}</p>
        <button class="btn-secundario" type="button" data-cartao-acao="recarregar">Tentar de novo</button>
      </div>`;
    return;
  }

  if (!estado.cartoes.length) {
    corpo.innerHTML = vazioHtml();
    return;
  }

  corpo.innerHTML =
    '<div class="cartoes-grade">' + estado.cartoes.map(cartaoVisualHtml).join('') + '</div>' +
    tabelaHtml();
}

/* ==== carga ==== */

async function carregar() {
  estado.carregando = true;
  estado.erro = null;
  pintar();

  try {
    const dado = await cartoesListar();
    estado.cartoes = lista(dado, ['cartoes', 'itens', 'dados'])
      .map(normalizarCartao)
      .filter((c) => c.id);
  } catch (e) {
    estado.cartoes = [];
    estado.erro = e && e.message ? e.message : String(e);
  }

  estado.carregando = false;
  pintar();
}

/* ==== modal ==== */

function modalShell() {
  let el = document.getElementById('cartao-modal');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'cartao-modal';
  el.className = 'dia-modal';
  el.hidden = true;
  el.innerHTML = `
    <div class="dia-modal__fundo" data-cartao-fechar></div>
    <div class="dia-modal__painel" role="dialog" aria-modal="true" aria-labelledby="cartao-modal-titulo">
      <header class="dia-modal__topo">
        <div class="dia-modal__cabeca">
          <p class="eyebrow" id="cartao-modal-titulo">Cartão</p>
          <p class="dia-modal__data" data-cartao-sub></p>
        </div>
        <button class="btn-icone" type="button" data-cartao-fechar aria-label="Fechar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="dia-modal__corpo" data-cartao-corpo></div>
    </div>`;

  document.body.appendChild(el);

  el.querySelectorAll('[data-cartao-fechar]').forEach((b) => {
    b.addEventListener('click', fecharCartaoModal);
  });

  el.addEventListener('submit', async (ev) => {
    const form = ev.target instanceof Element ? ev.target.closest('[data-cartao-form]') : null;
    if (!form) return;
    ev.preventDefault();
    await salvar(form);
  });

  el.querySelectorAll('[data-cartao-fechar]').forEach((b) => {
    b.addEventListener('click', fecharCartaoModal);
  });
  ligarControles(el);
  return el;

}

export function fecharCartaoModal() {
  const el = document.getElementById('cartao-modal');
  if (el) el.hidden = true;
  document.body.classList.remove('sem-rolagem');
}

/* ==== formulário ==== */

function formHtml(c) {
  const item = c || {};
  return `
    <form class="cartao-form" data-cartao-form novalidate>
      <input type="hidden" name="id" value="${esc(item.id || '')}">

      <label class="campo">
        <span class="campo__rotulo">Nome</span>
        <input type="text" name="nome" maxlength="40" required value="${esc(item.nome || '')}" placeholder="Ex.: Nubank Roxinho">
      </label>

      <div class="cartao-form__linha">
        <label class="campo">
          <span class="campo__rotulo">Bandeira</span>
          <input type="text" name="bandeira" maxlength="20" value="${esc(item.bandeira || '')}" placeholder="Visa, Master…">
        </label>
        <label class="campo">
          <span class="campo__rotulo">Limite</span>
          <input type="number" name="limite" min="0" step="0.01" value="${item.limite ? item.limite.toFixed(2) : ''}" placeholder="0,00">
        </label>
      </div>

      <div class="cartao-form__linha">
        <label class="campo">
          <span class="campo__rotulo">Dia de fechamento</span>
          <input type="number" name="dia_fechamento" min="1" max="28" value="${item.diaFechamento || 1}">
        </label>
        <label class="campo">
          <span class="campo__rotulo">Dia de vencimento</span>
          <input type="number" name="dia_vencimento" min="1" max="28" value="${item.diaVencimento || 10}">
        </label>
      </div>

      <div class="cartao-form__linha">
        <label class="campo">
          <span class="campo__rotulo">Cor</span>
          <input type="color" name="cor" value="${esc(item.cor || '#14284B')}">
        </label>
        <label class="campo campo--check">
          <input type="checkbox" name="ativo" ${item.ativo === false ? '' : 'checked'}>
          <span>Cartão ativo</span>
        </label>
      </div>

      <p class="cartao-form__erro" data-cartao-erro hidden></p>

      <div class="cartao-form__acoes">
        <button class="btn-secundario" type="button" data-cartao-fechar>Cancelar</button>
        <button class="btn-primario" type="submit" data-cartao-salvar>Salvar</button>
      </div>
    </form>`;
}

function abrirFormulario(c) {
  const el = modalShell();
  const titulo = el.querySelector('#cartao-modal-titulo');
  const sub = el.querySelector('[data-cartao-sub]');
  const corpo = el.querySelector('[data-cartao-corpo]');

  if (titulo) titulo.textContent = c ? 'Editar cartão' : 'Novo cartão';
  if (sub) sub.textContent = c ? c.nome : 'Preencha os dados do cartão';
  if (corpo) corpo.innerHTML = formHtml(c);

  el.hidden = false;
  document.body.classList.add('sem-rolagem');

  const primeiro = el.querySelector('[data-cartao-form] input[name="nome"]');
  if (primeiro) primeiro.focus();
}

function mostrarErro(el, msg) {
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
}

async function salvar(form) {
  const dados = new FormData(form);
  const id = String(dados.get('id') || '');
  const nome = String(dados.get('nome') || '').trim();
  const erroEl = form.querySelector('[data-cartao-erro]');
  const btn = form.querySelector('[data-cartao-salvar]');

  if (nome.length < 2) {
    mostrarErro(erroEl, 'Informe um nome com pelo menos 2 caracteres.');
    return;
  }

  const payload = {
    nome,
    bandeira: String(dados.get('bandeira') || '').trim(),
    tipo: 'credito',
    limite: num(String(dados.get('limite') || '0').replace(',', '.')),
    dia_fechamento: num(dados.get('dia_fechamento')) || 1,
    dia_vencimento: num(dados.get('dia_vencimento')) || 10,
    cor: String(dados.get('cor') || ''),
    ativo: dados.get('ativo') === 'on'
  };

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Salvando…';
  }

  try {
    await cartaoSalvar(id || null, payload);
    fecharCartaoModal();
    toast(id ? 'Cartão atualizado.' : 'Cartão cadastrado.');
    await carregar();
  } catch (e) {
    mostrarErro(erroEl, e && e.message ? e.message : String(e));
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Salvar';
    }
  }
}

/* ==== faturas ==== */

function faturasHtml(faturas, cartao) {
  if (!faturas.length) {
    return '<p class="dia-vazio">Nenhuma fatura encontrada para este cartão.</p>';
  }
  const linhas = faturas.map((f) => {
    const mes = rotuloMesFatura(f);
    const selo = seloFaturaItem(f);
    const pago = f.total > 0 && f.pago >= f.total - 0.01;
    const podePagar = f.total > 0 && !pago && f.inicio && f.fim;
    return `
      <article class="fatura-item">
        <div class="fatura-item__topo">
          <div class="fatura-item__texto">
            <strong class="fatura-item__mes">${esc(mes)}</strong>
            <span class="fatura-item__ciclo">${f.inicio ? esc(brData(f.inicio)) + ' – ' + esc(brData(f.fim)) : '—'}</span>
          </div>
          <span class="pill ${classeSelo(selo)}">${esc(selo)}</span>
        </div>
        <dl class="fatura-item__valores">
          <div><dt>Fatura</dt><dd>${brl(f.total)}</dd></div>
          <div><dt>Pago</dt><dd>${brl(f.pago)}</dd></div>
          <div><dt>Vencimento</dt><dd>${f.vencimento ? esc(brData(f.vencimento)) : '—'}</dd></div>
          <div><dt>Lançamentos</dt><dd>${f.quantidade}</dd></div>
        </dl>
        <div class="fatura-item__acoes">
          <button type="button" class="btn btn--pequeno" data-cartao-acao="lancamentos" data-id="${esc(cartao.id)}" data-inicio="${esc(f.inicio)}" data-fim="${esc(f.fim)}">Ver lançamentos</button>
          ${podePagar ? `<button type="button" class="btn btn--pequeno btn--branco" data-cartao-acao="pagar" data-id="${esc(cartao.id)}" data-inicio="${esc(f.inicio)}" data-fim="${esc(f.fim)}">Pagar fatura</button>` : ''}
        </div>
      </article>`;
  }).join('');
  return `<div class="fatura-lista">${linhas}</div>`;
}

async function abrirFaturas(c) {
  if (!c) return;
  const el = modalShell();
  const titulo = el.querySelector('#cartao-modal-titulo');
  const sub = el.querySelector('[data-cartao-sub]');
  const corpo = el.querySelector('[data-cartao-corpo]');
  if (titulo) titulo.textContent = 'Faturas';
  if (sub) sub.textContent = c.nome;
  if (corpo) corpo.innerHTML = '<p class="carregando">Carregando…</p>';
  el.hidden = false;
  document.body.classList.add('sem-rolagem');
  try {
    const dado = await cartaoFaturas(c.id, 6);
    const faturas = lista(dado, ['faturas', 'itens', 'dados']).map(normalizarFatura);
    if (corpo) corpo.innerHTML = faturasHtml(faturas, c);
  } catch (e) {
    if (corpo) {
      corpo.innerHTML = '<div class="aviso aviso--erro">' +
        esc(e && e.message ? e.message : String(e)) + '</div>';
    }
  }
}

function lancamentosHtml(itens, cartao, inicio, fim) {
  const voltar = `<button type="button" class="btn btn--pequeno" data-cartao-acao="voltar-faturas" data-id="${esc(cartao.id)}">Voltar</button>`;
  if (!itens.length) {
    return `<div class="fatura-lanc__topo">${voltar}</div>
      <p class="dia-vazio">Nenhum lançamento nesta fatura.</p>`;
  }
  const total = itens.reduce((s, t) => s + t.valor, 0);
  const linhas = itens.map((t) => {
    const meta = [
      t.data ? brData(t.data) : '',
      t.categoria,
      t.parcelas > 1 ? t.parcelas + 'x' : ''
    ].filter(Boolean).join(' · ');
    const selo = tokenStatusTexto(t.status);
    return `
      <li class="fatura-lanc__item">
        <div class="fatura-lanc__texto">
          <span class="fatura-lanc__nome">${esc(t.descricao)}</span>
          <span class="fatura-lanc__meta">${esc(meta || 'Sem categoria')}</span>
        </div>
        <div class="fatura-lanc__lado">
          <span class="fatura-lanc__valor">${brl(t.valor)}</span>
          ${selo ? `<span class="pill ${classeSelo(selo)}">${esc(selo)}</span>` : ''}
        </div>
      </li>`;
  }).join('');
  return `
    <div class="fatura-lanc__topo">
      ${voltar}
      <span class="pill pill--neutro">${itens.length} ${itens.length === 1 ? 'lançamento' : 'lançamentos'}</span>
    </div>
    <ul class="fatura-lanc__lista">${linhas}</ul>
    <div class="fatura-lanc__total">
      <span>Total da fatura</span>
      <strong>${brl(total)}</strong>
    </div>`;
}

async function abrirLancamentos(c, inicio, fim) {
  if (!c || !inicio || !fim) {
    toast('Ciclo da fatura indisponível.');
    return;
  }
  const el = modalShell();
  const titulo = el.querySelector('#cartao-modal-titulo');
  const sub = el.querySelector('[data-cartao-sub]');
  const corpo = el.querySelector('[data-cartao-corpo]');
  if (titulo) titulo.textContent = 'Lançamentos da fatura';
  if (sub) sub.textContent = c.nome + ' · ' + brData(inicio) + ' – ' + brData(fim);
  if (corpo) corpo.innerHTML = '<p class="carregando">Carregando…</p>';
  el.hidden = false;
  document.body.classList.add('sem-rolagem');
  try {
    const dado = await cartaoFaturaLancamentos(c.id, inicio, fim);
    const itens = lista(dado, ['lancamentos', 'transacoes', 'itens', 'dados'])
      .map(normalizarLancamento);
    if (corpo) corpo.innerHTML = lancamentosHtml(itens, c, inicio, fim);
  } catch (e) {
    if (corpo) {
      corpo.innerHTML = '<div class="aviso aviso--erro">' +
        esc(e && e.message ? e.message : String(e)) + '</div>';
    }
  }
}

async function pagarFatura(id, inicio, fim) {
  const c = estado.cartoes.find((x) => x.id === id);
  if (!c || estado.ocupado) return;
  if (!inicio || !fim) {
    toast('Ciclo da fatura indisponível.');
    return;
  }
  const mes = rotuloMesFatura({ vencimento: c.vencimento, ref: fim });
  if (!window.confirm('Marcar a ' + mes.toLowerCase() +
    ' como paga? Os lançamentos do ciclo serão marcados como realizados.')) return;
  estado.ocupado = id;
  pintar();
  try {
    const r = await cartaoFaturaPagar(id, inicio, fim);
    const qtd = num(pegar(r, ['quantidade'], 0));
    toast(qtd
      ? qtd + (qtd === 1 ? ' lançamento quitado.' : ' lançamentos quitados.')
      : 'Esta fatura já estava paga.');
    await carregar();
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
  } finally {
    estado.ocupado = null;
    pintar();
  }
}

/* ==== exclusão ==== */

async function excluir(id) {
  const c = estado.cartoes.find((x) => x.id === id);
  if (!c || estado.ocupado) return;

  if (!window.confirm('Excluir o cartão "' + c.nome + '"? Esta ação não pode ser desfeita.')) return;

  estado.ocupado = id;
  pintar();

  try {
    await cartaoExcluir(id);
    estado.cartoes = estado.cartoes.filter((x) => x.id !== id);
    toast('Cartão excluído.');
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
  } finally {
    estado.ocupado = null;
    pintar();
  }
}

/* ==== controles ==== */

function ligarControles(raiz) {
  if (!raiz || raiz.dataset.cartoesLigado === '1') return;
  raiz.dataset.cartoesLigado = '1';
  raiz.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;
    const btn = alvo.closest('[data-cartao-acao]');
    if (!btn) return;
    ev.preventDefault();
    const acao = btn.dataset.cartaoAcao;
    const id = btn.dataset.id || '';
    const inicio = btn.dataset.inicio || '';
    const fim = btn.dataset.fim || '';
    const cartao = estado.cartoes.find((c) => c.id === id) || null;
    if (acao === 'novo') abrirFormulario(null);
    else if (acao === 'recarregar') carregar();
    else if (acao === 'editar') abrirFormulario(cartao);
    else if (acao === 'excluir') excluir(id);
    else if (acao === 'faturas') abrirFaturas(cartao);
    else if (acao === 'lancamentos') abrirLancamentos(cartao, inicio, fim);
    else if (acao === 'pagar') pagarFatura(id, inicio, fim);
    else if (acao === 'voltar-faturas') abrirFaturas(cartao);
  });
}

/* ==== entrada ==== */

function shellHtml() {
  return `
    <section class="pagina">
      <div class="cartoes-topo">
        <div>
          <p class="eyebrow">Cartões</p>
          <h1 class="titulo">Cartões</h1>
          <p class="sub">Limite, fatura do ciclo atual e histórico de cada cartão.</p>
        </div>
        <button class="lanc-novo" type="button" data-cartao-acao="novo">+ Novo cartão</button>
      </div>
      <div id="cartoes-corpo"><p class="carregando">Carregando…</p></div>
    </section>`;
}

export async function renderCartoes() {
  const alvo = document.getElementById('view');
  if (!alvo) return;

  alvo.innerHTML = shellHtml();
  ligarControles(alvo);

  await carregar();
}