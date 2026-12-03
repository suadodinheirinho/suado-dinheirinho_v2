// public/js/resumo.js
// Tela de Resumo. Consome apenas as RPCs expostas em dados.js.
import {
  resumoPeriodo,
  resumoCategorias,
  resumoTendencia,
  resumoDiario,
  contasSaldos,
  cartoesUso
} from './dados.js';

/* ================= utilidades ================= */

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => MOEDA.format(Number(v) || 0);

const COMPACTO = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const compacto = (v) => COMPACTO.format(Number(v) || 0);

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

/* ================= datas ================= */

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const DIAS_CURTOS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

const DIAS_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
  'quinta-feira', 'sexta-feira', 'sábado'];

const capitalizar = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function iso(d) {
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function brData(d) {
  return String(d.getDate()).padStart(2, '0') + '/' +
    String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

function parseISO(s) {
  const p = String(s || '').split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function addDias(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

function inicioSemana(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return addDias(x, -((x.getDay() + 6) % 7));
}

function diasEntre(a, b) {
  return Math.round((b - a) / 86400000) + 1;
}

/* ================= período ================= */

const MODOS = [
  { id: 'dia', rotulo: 'Dia' },
  { id: 'semana', rotulo: 'Semana' },
  { id: 'mes', rotulo: 'Mês' },
  { id: '3m', rotulo: '3 meses' },
  { id: '6m', rotulo: '6 meses' },
  { id: 'ano', rotulo: 'Ano' },
  { id: 'livre', rotulo: 'Livre' }
];

const estado = {
  modo: 'mes',
  deslocamento: 0,
  livreInicio: null,
  livreFim: null,
  bancoId: null,
  bancos: []
};

function periodoAtual() {
  const hoje = new Date();
  const m = estado.modo;

  if (m === 'livre') {
    let a = estado.livreInicio ? parseISO(estado.livreInicio) : new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    let b = estado.livreFim ? parseISO(estado.livreFim) : new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    if (isNaN(a.getTime())) a = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    if (isNaN(b.getTime())) b = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    if (a > b) { const t = a; a = b; b = t; }
    return {
      inicio: iso(a),
      fim: iso(b),
      rotulo: 'Período livre',
      sub: brData(a) + ' – ' + brData(b),
      dias: diasEntre(a, b),
      livre: true
    };
  }

  if (m === 'dia') {
    const alvo = addDias(hoje, estado.deslocamento);
    return {
      inicio: iso(alvo),
      fim: iso(alvo),
      rotulo: capitalizar(DIAS_LONGOS[alvo.getDay()]) + ', ' + alvo.getDate() + ' de ' + MESES[alvo.getMonth()],
      sub: brData(alvo),
      dias: 1
    };
  }

  if (m === 'semana') {
    const ini = addDias(inicioSemana(hoje), estado.deslocamento * 7);
    const fim = addDias(ini, 6);
    return {
      inicio: iso(ini),
      fim: iso(fim),
      rotulo: 'Semana de ' + brData(ini),
      sub: brData(ini) + ' – ' + brData(fim),
      dias: 7
    };
  }

  if (m === 'mes') {
    const base = new Date(hoje.getFullYear(), hoje.getMonth() + estado.deslocamento, 1);
    const fim = new Date(base.getFullYear(), base.getMonth() + 1, 0);
    return {
      inicio: iso(base),
      fim: iso(fim),
      rotulo: capitalizar(MESES[base.getMonth()]) + ' de ' + base.getFullYear(),
      sub: brData(base) + ' – ' + brData(fim),
      dias: fim.getDate()
    };
  }

  if (m === '3m' || m === '6m') {
    const n = m === '3m' ? 3 : 6;
    const fimBase = new Date(hoje.getFullYear(), hoje.getMonth() + estado.deslocamento + 1, 0);
    const ini = new Date(fimBase.getFullYear(), fimBase.getMonth() - (n - 1), 1);
    return {
      inicio: iso(ini),
      fim: iso(fimBase),
      rotulo: n + ' meses',
      sub: brData(ini) + ' – ' + brData(fimBase),
      dias: diasEntre(ini, fimBase)
    };
  }

  const ano = hoje.getFullYear() + estado.deslocamento;
  const ini = new Date(ano, 0, 1);
  const fim = new Date(ano, 11, 31);
  return {
    inicio: iso(ini),
    fim: iso(fim),
    rotulo: String(ano),
    sub: brData(ini) + ' – ' + brData(fim),
    dias: diasEntre(ini, fim)
  };
}

/* ================= pedaços de interface ================= */

function trilhoHtml() {
  return MODOS.map((m) =>
    '<button type="button" data-modo="' + m.id + '" aria-pressed="' +
    (estado.modo === m.id) + '">' + m.rotulo + '</button>'
  ).join('');
}

function bancoHtml() {
  const opcoes = ['<option value="">Todos os bancos</option>'].concat(
    estado.bancos.map((b) =>
      '<option value="' + esc(b.id) + '"' +
      (estado.bancoId === b.id ? ' selected' : '') + '>' + esc(b.nome) + '</option>')
  ).join('');

  return `
    <div class="filtros__linha">
      <label class="campo campo--inline">
        <span class="campo__rotulo">Banco</span>
        <select data-banco>${opcoes}</select>
      </label>
    </div>`;
}

function navegadorHtml(p) {
  const travado = estado.modo === 'livre';
  const podeProximo = !travado && estado.deslocamento < 0;

  return `
    <div class="navegador">
      <button class="navegador__seta" type="button" data-nav="prev" aria-label="Período anterior"${travado ? ' disabled' : ''}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
      </button>
      <div class="navegador__centro">
        <span class="navegador__rotulo">${esc(p.rotulo)}</span>
        <span class="navegador__sub">${esc(p.sub)}</span>
      </div>
      <button class="navegador__seta" type="button" data-nav="next" aria-label="Período seguinte"${podeProximo ? '' : ' disabled'}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </button>
    </div>
    ${!travado && estado.deslocamento !== 0 ? '<button class="navegador__hoje" type="button" data-nav="hoje">Voltar para o período atual</button>' : ''}
  `;
}

function livreHtml(p) {
  if (estado.modo !== 'livre') return '';
  const ini = estado.livreInicio || p.inicio;
  const fim = estado.livreFim || p.fim;
  return `
    <div class="livre">
      <label class="campo">
        <span class="campo__rotulo">De</span>
        <input type="date" data-livre="inicio" value="${esc(ini)}">
      </label>
      <label class="campo">
        <span class="campo__rotulo">Até</span>
        <input type="date" data-livre="fim" value="${esc(fim)}">
      </label>
    </div>`;
}

function secaoTopo(titulo, direita) {
  return '<div class="secao-topo"><h2>' + esc(titulo) + '</h2>' +
    (direita ? '<span class="eyebrow">' + direita + '</span>' : '') + '</div>';
}

function heroHtml(saldo, receitas, despesas, p, banco) {
  const rotulo = banco ? 'Saldo do período · ' + esc(banco) : 'Saldo do período';
  return `
    <div class="hero">
      <p class="hero__rotulo">${rotulo}</p>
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

/* ================= calendário ================= */

function mesesDoPeriodo(inicio, fim) {
  const a = parseISO(inicio);
  const b = parseISO(fim);
  const out = [];
  let y = a.getFullYear();
  let m = a.getMonth();
  const yb = b.getFullYear();
  const mb = b.getMonth();
  let guarda = 0;

  while ((y < yb || (y === yb && m <= mb)) && guarda < 60) {
    out.push({ ano: y, mes: m });
    m += 1;
    if (m > 11) { m = 0; y += 1; }
    guarda += 1;
  }

  return out;
}

function calendarioHtml(p, diario, erro, banco) {
  const mapa = new Map(diario.map((d) => [d.dia, d]));
  const todos = mesesDoPeriodo(p.inicio, p.fim);
  const meses = todos.slice(0, 6);
  const hojeIso = iso(new Date());

  const blocos = meses.map(({ ano, mes }) => {
    const primeiro = new Date(ano, mes, 1);
    const totalDias = new Date(ano, mes + 1, 0).getDate();
    const offset = primeiro.getDay();
    const celulas = [];

    for (let i = 0; i < offset; i += 1) {
      celulas.push('<span class="cal__vazio" aria-hidden="true"></span>');
    }

    for (let d = 1; d <= totalDias; d += 1) {
      const data = new Date(ano, mes, d);
      const chave = iso(data);
      const dentro = chave >= p.inicio && chave <= p.fim;
      const reg = mapa.get(chave);
      const tem = Boolean(reg && reg.quantidade > 0);

      const classes = ['cal__dia'];
      if (!dentro) classes.push('fora');
      if (tem) classes.push('ativo');
      if (tem && reg.acumulado > 0) classes.push('pos');
      if (tem && reg.acumulado < 0) classes.push('neg');
      if (chave === hojeIso) classes.push('hoje');

      const titulo = tem
        ? brData(data) + ' · Saldo acumulado ' + brl(reg.acumulado) +
          ' · No dia ' + brl(reg.saldoDia) +
          ' · Receitas ' + brl(reg.receitas) + ' · Despesas ' + brl(reg.despesas)
        : brData(data) + ' · sem movimento';

      const valor = tem
        ? '<span class="cal__saldo">' + (reg.acumulado < 0 ? '-' : '') + compacto(Math.abs(reg.acumulado)) + '</span>'
        : '';

      celulas.push(
        '<div class="' + classes.join(' ') + '" title="' + esc(titulo) + '" aria-label="' + esc(titulo) + '">' +
        '<span class="cal__num">' + d + '</span>' + valor + '</div>'
      );
    }

    return `
      <div class="cal">
        <div class="cal__cabecalho">
          <span class="cal__titulo">${esc(capitalizar(MESES[mes]) + ' de ' + ano)}</span>
        </div>
        <div class="cal__grade">
          ${DIAS_CURTOS.map((s) => '<span class="cal__semana">' + s + '</span>').join('')}
          ${celulas.join('')}
        </div>
      </div>`;
  }).join('');

  const comMovimento = diario.filter((d) => d.quantidade > 0).length;
  const primeiroReg = diario.length ? diario[0] : null;
  const ultimoReg = diario.length ? diario[diario.length - 1] : null;
  const abertura = primeiroReg ? primeiroReg.acumulado - primeiroReg.saldoDia : 0;
  const fechamento = ultimoReg ? ultimoReg.acumulado : abertura;

  const nota = todos.length > meses.length
    ? '<p class="cal__nota">Mostrando ' + meses.length + ' de ' + todos.length + ' meses do período.</p>'
    : '';

  const aviso = erro
    ? '<div class="aviso aviso--erro">Não foi possível carregar o saldo por dia: ' + esc(erro) + '</div>'
    : '';

  const vazio = !erro && !diario.length
    ? '<p class="cal__nota">Nenhum movimento neste período.</p>'
    : '';

  const resumo = erro ? '' : `
    <div class="cal-resumo">
      <div><span>Abertura</span><strong>${brl(abertura)}</strong></div>
      <div><span>Fechamento</span><strong>${brl(fechamento)}</strong></div>
    </div>`;

  const escopo = banco ? ' · ' + esc(banco) : '';

  return `
    <div class="cal-topo">
      <span class="cal-topo__titulo">Saldo acumulado por dia${escopo}</span>
      <span class="cal-topo__meta">${comMovimento} ${comMovimento === 1 ? 'dia com movimento' : 'dias com movimento'}</span>
    </div>
    ${aviso}
    ${resumo}
    ${blocos}
    ${nota}
    ${vazio}
    <div class="cal__legenda">
      <span><i style="background:var(--verde)"></i>Acumulado positivo</span>
      <span><i style="background:var(--vermelho)"></i>Acumulado negativo</span>
    </div>`;
}

/* ================= blocos ================= */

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
      const novo = b.dataset.modo;
      if (estado.modo === novo) return;

      if (novo === 'livre' && (!estado.livreInicio || !estado.livreFim)) {
        const atual = periodoAtual();
        estado.livreInicio = atual.inicio;
        estado.livreFim = atual.fim;
      }

      estado.modo = novo;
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

  raiz.querySelectorAll('[data-livre]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const v = inp.value || null;
      if (inp.dataset.livre === 'inicio') estado.livreInicio = v;
      else estado.livreFim = v;
      renderizar();
    });
  });

  raiz.querySelectorAll('[data-banco]').forEach((sel) => {
    sel.addEventListener('change', () => {
      estado.bancoId = sel.value || null;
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
      <div class="resumo-topo">
        <div class="filtros">
          ${bancoHtml()}
          <div class="trilho" role="group" aria-label="Período">${trilhoHtml()}</div>
          ${navegadorHtml(p)}
          ${livreHtml(p)}
          <div id="calendario" class="cal-wrap"><p class="carregando">Carregando…</p></div>
        </div>
        <div id="hero-slot"></div>
      </div>
      <div id="resumo-corpo"><p class="carregando">Carregando…</p></div>
    </section>`;

  ligarControles();

  const [per, cat, ten, dia, ctr, cts] = await Promise.allSettled([
    resumoPeriodo(p.inicio, p.fim),
    resumoCategorias(p.inicio, p.fim),
    resumoTendencia(p.inicio, p.fim),
    resumoDiario(p.inicio, p.fim, estado.bancoId),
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

  const diario = (dia.status === 'fulfilled' ? lista(dia.value, ['dias', 'itens', 'dados']) : [])
    .map((d) => {
      const saldoDia = num(pegar(d, ['saldo_dia', 'saldo', 'resultado', 'liquido'], 0));
      const acumulado = pegar(d, ['saldo_acumulado', 'acumulado', 'saldo_total'], null);
      return {
        dia: String(pegar(d, ['dia', 'data', 'date'], '')).slice(0, 10),
        receitas: num(pegar(d, ['receitas', 'receita', 'entradas'], 0)),
        despesas: num(pegar(d, ['despesas', 'despesa', 'saidas'], 0)),
        saldoDia,
        acumulado: acumulado === null ? saldoDia : num(acumulado),
        quantidade: num(pegar(d, ['quantidade', 'qtd', 'lancamentos', 'count'], 0))
      };
    })
    .filter((d) => d.dia)
    .sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0));

  const erroDiario = dia.status === 'rejected'
    ? (dia.reason && dia.reason.message ? dia.reason.message : String(dia.reason))
    : null;

  const cartoes = (ctr.status === 'fulfilled' ? lista(ctr.value, ['cartoes', 'itens', 'dados']) : [])
    .map((c) => {
      const limite = num(pegar(c, ['limite', 'limite_total', 'limitetotal'], 0));
      const disponivel = pegar(c, ['disponivel', 'limite_disponivel'], null);
      let usado = pegar(c, ['usado', 'utilizado', 'limite_usado', 'uso'], null);
      if (usado === null && disponivel !== null) usado = limite - num(disponivel);

      const venc = pegar(c, ['vencimento_atual', 'vencimento', 'data_vencimento'], null);
      let status = pegar(c, ['status', 'situacao'], null);
      if (!status && venc) {
        status = String(venc).slice(0, 10) < iso(new Date()) ? 'vencido' : 'a vencer';
      }

      return {
        nome: String(pegar(c, ['nome', 'cartao', 'name', 'apelido'], 'Cartão')),
        limite,
        usado: num(usado),
        fatura: num(pegar(c, ['fatura', 'fatura_atual', 'total_fatura', 'valor_fatura'], 0)),
        status
      };
    });

  const contas = (cts.status === 'fulfilled' ? lista(cts.value, ['contas', 'itens', 'dados']) : [])
    .map((c) => ({
      id: String(pegar(c, ['id', 'conta_id', 'banco_id', 'uuid'], '') || ''),
      nome: String(pegar(c, ['nome', 'conta', 'banco', 'name', 'descricao'], 'Conta')),
      tipo: String(pegar(c, ['tipo', 'categoria'], '') || ''),
      saldo: num(pegar(c, ['saldo', 'saldo_atual', 'valor'], 0))
    }));

  if (!estado.bancos.length && contas.length) {
    estado.bancos = contas.filter((c) => c.id).map((c) => ({ id: c.id, nome: c.nome }));
    const sel = document.querySelector('[data-banco]');
    if (sel) {
      sel.innerHTML = ['<option value="">Todos os bancos</option>']
        .concat(estado.bancos.map((b) =>
          '<option value="' + esc(b.id) + '">' + esc(b.nome) + '</option>'))
        .join('');
      if (estado.bancoId) sel.value = estado.bancoId;
    }
  }

  const bancoSel = estado.bancos.find((b) => b.id === estado.bancoId) || null;

  let receitasHero = receitas;
  let despesasHero = despesas;
  let saldoHero = saldo;

  if (bancoSel && dia.status === 'fulfilled') {
    receitasHero = diario.reduce((s, d) => s + d.receitas, 0);
    despesasHero = diario.reduce((s, d) => s + d.despesas, 0);
    saldoHero = receitasHero - despesasHero;
  }

  const heroSlot = document.getElementById('hero-slot');
  if (heroSlot) heroSlot.innerHTML = heroHtml(saldoHero, receitasHero, despesasHero, p, bancoSel ? bancoSel.nome : null);

  const calSlot = document.getElementById('calendario');
  if (calSlot) calSlot.innerHTML = calendarioHtml(p, diario, erroDiario, bancoSel ? bancoSel.nome : null);

  const corpo = document.getElementById('resumo-corpo');
  if (!corpo) return;

  const partes = [];

  if (per.status === 'rejected') {
    const msg = per.reason && per.reason.message ? per.reason.message : String(per.reason);
    partes.push('<div class="aviso aviso--erro">Não foi possível carregar o resumo do período: ' + esc(msg) + '</div>');
  }

  partes.push(painelHtml([
    { rotulo: 'Faturas', valor: brl(faturas) },
    { rotulo: 'Lançamentos', valor: lancamentos === null ? '—' : String(lancamentos) },
    { rotulo: 'Maior gasto', valor: categorias.length ? brl(categorias[0].valor) : brl(0) },
    { rotulo: 'Média por dia', valor: brl(despesasHero / Math.max(1, p.dias)) }
  ]));

  partes.push(blocoCategorias(categorias, totalCategorias));
  partes.push(blocoTendencia(tendencia));
  partes.push(blocoCartoes(cartoes));
  partes.push(blocoContas(contas));

  corpo.innerHTML = partes.join('');
}

window.renderizar = renderizar;
window.addEventListener('hashchange', () => { renderizar(); });