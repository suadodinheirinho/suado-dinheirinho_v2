// public/js/resumo.js
// Tela de Resumo. Consome apenas as RPCs expostas em dados.js.
import {
  resumoPeriodo,
  resumoCategorias,
  resumoTendencia,
  contasSaldos,
  cartoesUso
} from './dados.js';

/* ================= utilidades ================= */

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

function objeto(dado) {
  if (Array.isArray(dado)) return dado[0] || {};
  return dado && typeof dado === 'object' ? dado : {};
}

/* ================= período ================= */

const MODOS = [
  { id: 'mes', rotulo: 'Mês' },
  { id: '3m', rotulo: '3 meses' },
  { id: '6m', rotulo: '6 meses' },
  { id: 'ano', rotulo: 'Ano' }
];

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const estado = { modo: 'mes', deslocamento: 0 };

function iso(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + dia;
}

function brData(d) {
  return String(d.getDate()).padStart(2, '0') + '/' +
    String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

function periodoAtual() {
  const hoje = new Date();
  const y = hoje.getFullYear();
  const m = hoje.getMonth();

  if (estado.modo === 'ano') {
    const ano = y + estado.deslocamento;
    const ini = new Date(ano, 0, 1);
    const fim = new Date(ano, 11, 31);
    return {
      inicio: iso(ini),
      fim: iso(fim),
      rotulo: String(ano),
      sub: brData(ini) + ' – ' + brData(fim),
      dias: 365
    };
  }

  const meses = estado.modo === '3m' ? 3 : estado.modo === '6m' ? 6 : 1;
  const fim = new Date(y, m + estado.deslocamento + 1, 0);
  const ini = new Date(fim.getFullYear(), fim.getMonth() - (meses - 1), 1);
  const dias = Math.round((fim - ini) / 86400000) + 1;

  const nomeMes = MESES[ini.getMonth()];
  const rotulo = meses === 1
    ? nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1) + ' de ' + ini.getFullYear()
    : meses + ' meses';

  return { inicio: iso(ini), fim: iso(fim), rotulo, sub: brData(ini) + ' – ' + brData(fim), dias };
}

/* ================= pedaços de interface ================= */

function trilhoHtml() {
  return MODOS.map((m) =>
    '<button type="button" data-modo="' + m.id + '" aria-pressed="' +
    (estado.modo === m.id) + '">' + m.rotulo + '</button>'
  ).join('');
}

function navegadorHtml(p) {
  return `
    <div class="navegador">
      <button class="navegador__seta" type="button" data-nav="prev" aria-label="Período anterior">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
      </button>
      <div class="navegador__centro">
        <span class="navegador__rotulo">${esc(p.rotulo)}</span>
        <span class="navegador__sub">${esc(p.sub)}</span>
      </div>
      <button class="navegador__seta" type="button" data-nav="next" aria-label="Período seguinte"${estado.deslocamento >= 0 ? ' disabled' : ''}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </button>
    </div>
    ${estado.deslocamento !== 0 ? '<button class="navegador__hoje" type="button" data-nav="hoje">Voltar para o período atual</button>' : ''}
  `;
}

function secaoTopo(titulo, direita) {
  return '<div class="secao-topo"><h2>' + esc(titulo) + '</h2>' +
    (direita ? '<span class="eyebrow">' + direita + '</span>' : '') + '</div>';
}

function heroHtml(saldo, receitas, despesas, p) {
  return `
    <div class="hero">
      <p class="hero__rotulo">Saldo do período</p>
      <p class="hero__valor${saldo < 0 ? ' negativo' : ''}">${brl(saldo)}</p>
      <p class="hero__meta">${esc(p.sub)}</p>
      <div class="hero__chips">
        <div class="hero__chip"><span>Receitas</span><strong class="receita">${brl(receitas)}</strong></div>
        <div class="hero__chip"><span>Despesas</span><strong class="despesa">${brl(despesas)}</strong></div>
      </div>
    </div>`;
}

function painelHtml(itens) {
  return '<div class="resumo-painel">' + itens.map((i) => `
    <div>
      <span class="rotulo">${esc(i.rotulo)}</span>
      <span class="valor ${i.classe || ''}">${i.valor}</span>
    </div>`).join('') + '</div>';
}

function blocoCategorias(categorias, total) {
  if (!categorias.length) {
    return secaoTopo('Para onde foi') + `
      <div class="vazio">
        <p class="vazio__titulo">Nenhuma despesa no período</p>
        <p class="vazio__texto">Quando houver lançamentos, cada categoria aparece aqui com o peso que teve.</p>
      </div>`;
  }

  const linhas = categorias.map((c) => {
    const pct = c.percentual !== null ? num(c.percentual) : (total > 0 ? (c.valor / total) * 100 : 0);
    const largura = Math.max(2, Math.min(100, pct));
    const classe = pct >= 100 ? ' cat--estouro' : pct >= 75 ? ' cat--alerta' : '';
    return `
      <div class="cat${classe}">
        <div class="cat__topo">
          <span class="cat__nome">${esc(c.nome)}</span>
          <span class="cat__valor">${brl(c.valor)}</span>
        </div>
        <div class="progresso"><span style="width:${largura.toFixed(1)}%"></span></div>
        <div class="cat__pe"><span>${pct.toFixed(0)}% das despesas</span></div>
      </div>`;
  }).join('');

  return secaoTopo('Para onde foi', esc(brl(total))) +
    '<div class="bloco"><div class="cat-lista">' + linhas + '</div></div>';
}

function blocoTendencia(tendencia) {
  if (!tendencia.length) {
    return secaoTopo('Tendência') + `
      <div class="vazio">
        <p class="vazio__titulo">Sem histórico no período</p>
        <p class="vazio__texto">A tendência aparece quando houver mais de um mês com lançamentos.</p>
      </div>`;
  }

  const maximo = Math.max(1, ...tendencia.map((t) => Math.max(t.receitas, t.despesas)));

  const colunas = tendencia.map((t) => {
    const hRec = Math.max(2, Math.round((t.receitas / maximo) * 88));
    const hDes = Math.max(2, Math.round((t.despesas / maximo) * 88));
    return `
      <div class="tendencia__col">
        <div class="tendencia__barras">
          <span class="tendencia__barra tendencia__barra--rec" style="height:${hRec}px" title="Receitas ${brl(t.receitas)}"></span>
          <span class="tendencia__barra tendencia__barra--des" style="height:${hDes}px" title="Despesas ${brl(t.despesas)}"></span>
        </div>
        <span class="tendencia__mes">${esc(t.rotulo)}</span>
      </div>`;
  }).join('');

  return secaoTopo('Tendência') + `
    <div class="bloco">
      <div class="tendencia">${colunas}</div>
      <div class="legenda">
        <span><i style="background:var(--verde)"></i>Receitas</span>
        <span><i style="background:var(--vermelho)"></i>Despesas</span>
      </div>
    </div>`;
}

function tokenStatus(status) {
  const s = String(status || '').toLowerCase().replace(/[\s_-]/g, '');
  if (!s) return '';
  if (s.indexOf('vencid') >= 0 || s.indexOf('atras') >= 0) return '<span class="token token--vencido">Vencido</span>';
  if (s.indexOf('proxim') >= 0 || s.indexOf('avencer') >= 0 || s.indexOf('aberto') >= 0) return '<span class="token token--proximo">A vencer</span>';
  if (s.indexOf('emdia') >= 0 || s.indexOf('pago') >= 0 || s.indexOf('fechad') >= 0) return '<span class="token token--emdia">Em dia</span>';
  return '';
}

function blocoCartoes(cartoes) {
  if (!cartoes.length) {
    return secaoTopo('Cartões') + `
      <div class="vazio">
        <p class="vazio__titulo">Nenhum cartão cadastrado</p>
        <p class="vazio__texto">Cadastre um cartão para acompanhar limite usado e fatura do período.</p>
      </div>`;
  }

  const itens = cartoes.map((c) => {
    const pct = c.limite > 0 ? Math.min(100, (c.usado / c.limite) * 100) : 0;
    const classe = pct >= 90 ? ' cat--estouro' : pct >= 70 ? ' cat--alerta' : '';
    return `
      <div class="cartao-uso__item${classe}">
        <div class="cartao-uso__topo">
          <span class="cartao-uso__nome">${esc(c.nome)}</span>
          ${tokenStatus(c.status)}
        </div>
        <div class="progresso"><span style="width:${Math.max(2, pct).toFixed(1)}%"></span></div>
        <div class="cartao-uso__pe">
          <span>${brl(c.usado)} de ${brl(c.limite)}</span>
          <span>Fatura ${brl(c.fatura)}</span>
        </div>
      </div>`;
  }).join('');

  const totalFaturas = cartoes.reduce((s, c) => s + c.fatura, 0);
  return secaoTopo('Cartões', esc(brl(totalFaturas) + ' em faturas')) +
    '<div class="bloco"><div class="cartao-uso">' + itens + '</div></div>';
}

function blocoContas(contas) {
  if (!contas.length) {
    return secaoTopo('Contas') + `
      <div class="vazio">
        <p class="vazio__titulo">Nenhuma conta cadastrada</p>
        <p class="vazio__texto">Cadastre contas para ver o saldo consolidado da casa.</p>
      </div>`;
  }

  const linhas = contas.map((c) => `
    <tr>
      <td>
        <span class="celula-titulo">${esc(c.nome)}</span>
        ${c.tipo ? '<span class="celula-meta">' + esc(c.tipo) + '</span>' : ''}
      </td>
      <td class="num ${c.saldo < 0 ? 'valor-neg' : 'valor-pos'}">${brl(c.saldo)}</td>
    </tr>`).join('');

  const total = contas.reduce((s, c) => s + c.saldo, 0);
  return secaoTopo('Contas', esc(brl(total))) + `
    <div class="bloco">
      <div class="tabela-wrap"><table><tbody>${linhas}</tbody></table></div>
    </div>`;
}

/* ================= rotas ================= */

const ROTAS = ['dashboard', 'faturas', 'transacoes', 'contas', 'orcamentos'];
const NOMES = { faturas: 'Cartões', transacoes: 'Transações', contas: 'Contas', orcamentos: 'Orçamentos' };

function rotaAtual() {
  const h = String(window.location.hash || '').replace('#', '').trim();
  return ROTAS.indexOf(h) >= 0 ? h : 'dashboard';
}

function marcarNav() {
  const rota = rotaAtual();
  document.querySelectorAll('[data-rota]').forEach((a) => {
    if (a.dataset.rota === rota) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

function placeholder(rota) {
  const nome = NOMES[rota] || 'Módulo';
  return `
    <section class="pagina">
      <p class="eyebrow">${esc(nome)}</p>
      <h1 class="titulo titulo--menor">${esc(nome)}</h1>
      <p class="sub">Este módulo ainda não foi migrado para as RPCs.</p>
      <div class="vazio">
        <p class="vazio__titulo">Em construção</p>
        <p class="vazio__texto">O Resumo já lê os dados reais da casa. As demais telas entram nos próximos passos.</p>
      </div>
    </section>`;
}

/* ================= controles ================= */

function ligarControles() {
  const raiz = document.getElementById('view');
  if (!raiz) return;

  raiz.querySelectorAll('[data-modo]').forEach((b) => {
    b.addEventListener('click', () => {
      if (estado.modo === b.dataset.modo) return;
      estado.modo = b.dataset.modo;
      estado.deslocamento = 0;
      renderizar();
    });
  });

  raiz.querySelectorAll('[data-nav]').forEach((b) => {
    b.addEventListener('click', () => {
      const acao = b.dataset.nav;
      if (acao === 'prev') estado.deslocamento -= 1;
      else if (acao === 'next') {
        if (estado.deslocamento >= 0) return;
        estado.deslocamento += 1;
      } else estado.deslocamento = 0;
      renderizar();
    });
  });
}

/* ================= render ================= */

export async function renderizar() {
  const alvo = document.getElementById('view');
  if (!alvo) return;

  marcarNav();

  const rota = rotaAtual();
  if (rota !== 'dashboard') {
    alvo.innerHTML = placeholder(rota);
    return;
  }

  const p = periodoAtual();

  alvo.innerHTML = `
    <section class="pagina">
      <p class="eyebrow">Resumo</p>
      <h1 class="titulo">Resumo</h1>
      <p class="sub">O que entrou, o que saiu e o que sobrou na casa neste período.</p>
      <div class="trilho" role="group" aria-label="Período">${trilhoHtml()}</div>
      ${navegadorHtml(p)}
      <div id="resumo-corpo"><p class="carregando">Carregando…</p></div>
    </section>`;

  ligarControles();

  const corpo = document.getElementById('resumo-corpo');
  if (!corpo) return;

  const [per, cat, ten, ctr, cts] = await Promise.allSettled([
    resumoPeriodo(p.inicio, p.fim),
    resumoCategorias(p.inicio, p.fim),
    resumoTendencia(p.inicio, p.fim),
    cartoesUso(),
    contasSaldos()
  ]);

  const periodo = per.status === 'fulfilled' ? objeto(per.value) : {};
  const receitas = num(pegar(periodo, ['receitas', 'receita', 'total_receitas', 'entradas', 'total_entradas'], 0));
  const despesas = num(pegar(periodo, ['despesas', 'despesa', 'total_despesas', 'saidas', 'total_saidas'], 0));
  const saldo = num(pegar(periodo, ['saldo', 'saldo_periodo', 'resultado', 'total_saldo'], receitas - despesas));
  const faturas = num(pegar(periodo, ['faturas', 'fatura', 'total_faturas', 'faturas_periodo'], 0));
  const lancamentos = pegar(periodo, ['lancamentos', 'quantidade', 'qtd', 'total_lancamentos', 'transacoes'], null);

  const categorias = (cat.status === 'fulfilled' ? lista(cat.value, ['categorias', 'itens', 'dados', 'resumo']) : [])
    .map((c) => ({
      nome: String(pegar(c, ['categoria', 'nome', 'name', 'descricao', 'label'], 'Sem categoria')),
      valor: num(pegar(c, ['total', 'valor', 'soma', 'amount'], 0)),
      percentual: pegar(c, ['percentual', 'porcentagem', 'percent', 'pct'], null)
    }))
    .filter((c) => c.valor > 0)
    .sort((a, b) => b.valor - a.valor);

  const totalCategorias = categorias.reduce((s, c) => s + c.valor, 0) || despesas;

  const tendencia = (ten.status === 'fulfilled' ? lista(ten.value, ['meses', 'tendencia', 'itens', 'dados', 'serie']) : [])
    .map((t) => ({
      rotulo: String(pegar(t, ['mes', 'mes_ref', 'rotulo', 'periodo', 'label', 'nome'], '')),
      receitas: num(pegar(t, ['receitas', 'receita', 'total_receitas', 'entradas'], 0)),
      despesas: num(pegar(t, ['despesas', 'despesa', 'total_despesas', 'saidas'], 0))
    }));

  const cartoes = (ctr.status === 'fulfilled' ? lista(ctr.value, ['cartoes', 'itens', 'dados']) : [])
    .map((c) => ({
      nome: String(pegar(c, ['nome', 'cartao', 'name', 'apelido'], 'Cartão')),
      limite: num(pegar(c, ['limite', 'limite_total', 'limitetotal'], 0)),
      usado: num(pegar(c, ['usado', 'utilizado', 'limite_usado', 'uso'], 0)),
      fatura: num(pegar(c, ['fatura', 'fatura_atual', 'total_fatura', 'valor_fatura'], 0)),
      status: pegar(c, ['status', 'situacao'], null)
    }));

  const contas = (cts.status === 'fulfilled' ? lista(cts.value, ['contas', 'itens', 'dados']) : [])
    .map((c) => ({
      nome: String(pegar(c, ['nome', 'conta', 'name', 'descricao'], 'Conta')),
      tipo: String(pegar(c, ['tipo', 'categoria', 'banco'], '') || ''),
      saldo: num(pegar(c, ['saldo', 'saldo_atual', 'valor'], 0))
    }));

  const partes = [];

  if (per.status === 'rejected') {
    const msg = per.reason && per.reason.message ? per.reason.message : String(per.reason);
    partes.push('<div class="aviso aviso--erro">Não foi possível carregar o resumo do período: ' + esc(msg) + '</div>');
  }

  partes.push(heroHtml(saldo, receitas, despesas, p));

  partes.push(painelHtml([
    { rotulo: 'Faturas', valor: brl(faturas) },
    { rotulo: 'Lançamentos', valor: lancamentos === null ? '—' : String(lancamentos) },
    { rotulo: 'Maior gasto', valor: categorias.length ? brl(categorias[0].valor) : brl(0) },
    { rotulo: 'Média por dia', valor: brl(despesas / Math.max(1, p.dias)) }
  ]));

  partes.push(blocoCategorias(categorias, totalCategorias));
  partes.push(blocoTendencia(tendencia));
  partes.push(blocoCartoes(cartoes));
  partes.push(blocoContas(contas));

  corpo.innerHTML = partes.join('');
}

window.renderizar = renderizar;
window.addEventListener('hashchange', () => { renderizar(); });