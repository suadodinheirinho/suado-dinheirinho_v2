// public/js/resumo.js
// Tela de Resumo. Consome apenas as RPCs expostas em dados.js.
import { sb } from './supabase.js';
import {
  resumoPeriodo,
  resumoCategorias,
  resumoTendencia,
  resumoDiario,
  resumoDiaDetalhe,
  contasSaldos,
  cartoesUso
} from './dados.js';
import { renderTransferencias, fecharDetalhe } from './transferencias.js';
import { caminhoLogo } from './presets.js';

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

function iniciaisDe(nome) {
  const partes = String(nome === null || nome === undefined ? '' : nome).trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase('pt-BR');
  return (partes[0].charAt(0) + partes[partes.length - 1].charAt(0)).toLocaleUpperCase('pt-BR');
}

/* ================= categorias ================= */

const CATEGORIAS = {
  rendimentos_do_trabalho_assalariado: { rotulo: 'Rendimentos do trabalho assalariado', icone: '💼' },
  rendimentos_do_trabalho_autonomo_e_prestacao_servicos: { rotulo: 'Trabalho autônomo e serviços', icone: '🛠️' },
  rendimentos_de_atividade_empresarial: { rotulo: 'Atividade empresarial', icone: '🏢' },
  receita_de_assinatura_saas_recorrente: { rotulo: 'Assinatura SaaS recorrente', icone: '🔄' },
  investimentos_financeiros: { rotulo: 'Investimentos financeiros', icone: '📈' },
  ganhos_de_capital: { rotulo: 'Ganhos de capital', icone: '💰' },
  locacao: { rotulo: 'Locação', icone: '🏠' },
  aposentadoria_beneficios_governamentais: { rotulo: 'Aposentadoria e benefícios', icone: '👴' },
  bolsas_auxilios_subsidios: { rotulo: 'Bolsas, auxílios e subsídios', icone: '🎓' },
  receitas_eventuais: { rotulo: 'Receitas eventuais', icone: '🎰' },
  receitas_digitais_e_conteudo: { rotulo: 'Receitas digitais e conteúdo', icone: '📱' },
  royalties_licencas_franquias: { rotulo: 'Royalties, licenças e franquias', icone: '📜' },
  receitas_financeiras_ativas: { rotulo: 'Receitas financeiras ativas', icone: '🏦' },
  outras_receitas: { rotulo: 'Outras receitas', icone: '🟩' },
  moradia: { rotulo: 'Moradia', icone: '🏠' },
  utilidades_e_servicos: { rotulo: 'Utilidades e serviços', icone: '🔌' },
  alimentacao: { rotulo: 'Alimentação', icone: '🍕' },
  transporte: { rotulo: 'Transporte', icone: '🚗' },
  saude: { rotulo: 'Saúde', icone: '🏥' },
  seguros: { rotulo: 'Seguros', icone: '🛡️' },
  educacao: { rotulo: 'Educação', icone: '📚' },
  familia_e_dependentes: { rotulo: 'Família e dependentes', icone: '👨‍👩‍👧' },
  lazer_entretenimento: { rotulo: 'Lazer e entretenimento', icone: '🍿' },
  cuidados_pessoais: { rotulo: 'Cuidados pessoais', icone: '✨' },
  pets: { rotulo: 'Pets', icone: '🐾' },
  assinaturas_e_softwares: { rotulo: 'Assinaturas e softwares', icone: '🖥️' },
  impostos_taxas_e_contribuicoes: { rotulo: 'Impostos, taxas e contribuições', icone: '💸' },
  servicos_financeiros: { rotulo: 'Serviços financeiros', icone: '💳' },
  investimentos_e_poupanca: { rotulo: 'Investimentos e poupança', icone: '🐷' },
  doacoes_contribuicoes: { rotulo: 'Doações e contribuições', icone: '🤝' },
  manutencao_reparos_servicos_domesticos: { rotulo: 'Manutenção e serviços domésticos', icone: '🔨' },
  compras_e_bens_duraveis: { rotulo: 'Compras e bens duráveis', icone: '🛍️' },
  parcelamentos_e_financiamentos: { rotulo: 'Parcelamentos e financiamentos', icone: '📑' },
  multas_penalidades_e_juros: { rotulo: 'Multas, penalidades e juros', icone: '⚠️' },
  despesas_trabalho_empresariais: { rotulo: 'Despesas de trabalho', icone: '🏭' },
  outras_despesas: { rotulo: 'Outras despesas', icone: '🟥' },
  transferencias: { rotulo: 'Transferências', icone: '🔄' },
  sem_categoria: { rotulo: 'Sem categoria', icone: '🏷️' }
};

function normalizarSlug(v) {
  return String(v === null || v === undefined ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function tituloDeSlug(slug) {
  return slug.split('_').filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function categoriaInfo(valor) {
  const bruto = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!bruto) return { nome: 'Sem categoria', icone: '🏷️' };

  const chave = normalizarSlug(bruto);
  const achado = CATEGORIAS[chave];
  if (achado) return { nome: achado.rotulo, icone: achado.icone };

  if (/\s/.test(bruto) || /[A-ZÀ-Ý]/.test(bruto)) {
    return { nome: bruto, icone: '🏷️' };
  }

  return { nome: tituloDeSlug(chave), icone: '🏷️' };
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

function dataLonga(chave) {
  const d = parseISO(chave);
  if (isNaN(d.getTime())) return chave;
  return capitalizar(DIAS_LONGOS[d.getDay()]) + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()] + ' de ' + d.getFullYear();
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
  bancos: [],
  diaAberto: null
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

function heroLinha(nome, valor, classe) {
  return '<div class="hero__linha"><span>' + esc(nome) + '</span>' +
    '<strong class="' + classe + '">' + brl(valor) + '</strong></div>';
}

function heroBloco(titulo, receitas, despesas, saldo) {
  return `
    <div class="hero__bloco">
      <p class="hero__bloco-titulo">${esc(titulo)}</p>
      ${heroLinha('Receitas', receitas, 'receita')}
      ${heroLinha('Despesas', despesas, 'despesa')}
      <div class="hero__linha hero__linha--total">
        <span>Saldo</span>
        <strong class="${saldo < 0 ? 'valor-neg' : 'valor-pos'}">${brl(saldo)}</strong>
      </div>
    </div>`;
}

function heroHtml(h, p, banco) {
  const rotulo = banco ? 'Saldo do período · ' + esc(banco) : 'Saldo do período';
  const total = h.saldoRealizado + h.saldoPendente;

  return `
    <div class="hero">
      <p class="hero__rotulo">${rotulo}</p>
      <p class="hero__valor${total < 0 ? ' negativo' : ''}">${brl(total)}</p>
      <p class="hero__meta">${esc(p.sub)}</p>
      <div class="hero__comparativo">
        ${heroBloco('Realizado', h.receitasRealizadas, h.despesasRealizadas, h.saldoRealizado)}
        ${heroBloco('Previsto', h.receitasPrevistas, h.despesasPrevistas, h.saldoPendente)}
      </div>
      <p class="hero__nota">Previsto = lançamentos ainda não pagos.</p>
    </div>`;
}

function painelHtml(itens, classe) {
  return '<div class="resumo-painel' + (classe ? ' ' + classe : '') + '">' + itens.map((i) => `
    <div>
      <span class="rotulo">${esc(i.rotulo)}</span>
      <span class="valor ${i.classe || ''}">${i.valor}</span>
    </div>`).join('') + '</div>';
}

/* ================= avatar do usuário ================= */

let avatarFeito = false;

async function pintarAvatarUsuario() {
  if (avatarFeito) return;

  const alvo = document.getElementById('user-avatar');
  if (!alvo) return;

  let nome = '';
  let url = '';

  try {
    const { data } = await sb.auth.getUser();
    const usuario = data && data.user ? data.user : null;
    const meta = (usuario && usuario.user_metadata) || {};
    nome = String(meta.full_name || meta.name || '').trim();
    url = String(meta.avatar_url || meta.picture || '').trim();
  } catch (e) {
    /* sem sessão ou sem metadata: segue para o perfil */
  }

  if (!url || !nome) {
    try {
      const { perfilAtual } = await import('./auth.js');
      const perfil = await perfilAtual();
      if (perfil) {
        nome = nome || String(perfil.nome || '').trim();
        url = url || String(perfil.avatar_url || '').trim();
      }
    } catch (e) {
      /* perfil indisponível: cai nas iniciais */
    }
  }

  const letra = iniciaisDe(nome) || '👤';

  const fallback = () => {
    const span = document.createElement('span');
    span.id = 'user-avatar';
    span.className = 'avatar-letra';
    span.textContent = letra;
    return span;
  };

  if (url) {
    const img = document.createElement('img');
    img.id = 'user-avatar';
    img.className = 'avatar-img';
    img.src = url;
    img.alt = nome || 'Avatar do usuário';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { img.replaceWith(fallback()); };
    alvo.replaceWith(img);
  } else {
    alvo.replaceWith(fallback());
  }

  avatarFeito = true;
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
      const temPrev = Boolean(reg && reg.quantidadePrevista > 0);

      const classes = ['cal__dia'];
      if (!dentro) classes.push('fora');
      if (tem) classes.push('ativo');
      if (tem && reg.acumulado > 0) classes.push('pos');
      if (tem && reg.acumulado < 0) classes.push('neg');
      if (!tem && temPrev) classes.push('prev');
      if (chave === hojeIso) classes.push('hoje');

      const partes = [brData(data)];
      if (tem) {
        partes.push('Saldo acumulado ' + brl(reg.acumulado));
        partes.push('No dia ' + brl(reg.saldoDia));
        partes.push('Receitas ' + brl(reg.receitas));
        partes.push('Despesas ' + brl(reg.despesas));
      } else {
        partes.push('sem movimento efetuado');
      }
      if (temPrev) {
        partes.push('Previsto ' + brl(reg.previstoSaldo));
      }
      const titulo = partes.join(' · ');

      const valor = tem
        ? '<span class="cal__saldo">' + (reg.acumulado < 0 ? '-' : '') + compacto(Math.abs(reg.acumulado)) + '</span>'
        : temPrev
          ? '<span class="cal__ponto" aria-hidden="true"></span>'
          : '';

      const interativo = dentro
        ? ' data-dia="' + chave + '" role="button" tabindex="0"'
        : '';

      celulas.push(
        '<div class="' + classes.join(' ') + '"' + interativo +
        ' title="' + esc(titulo) + '" aria-label="' + esc(titulo) + '">' +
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
      <span><i class="cal__legenda-ponto"></i>Só previsto</span>
    </div>`;
}

/* ================= detalhe do dia ================= */

function linhaTransacao(t) {
  const dados = t && t.dados && typeof t.dados === 'object' ? t.dados : {};
  const desc = String(pegar(dados, ['descricao', 'titulo', 'nome', 'historico', 'estabelecimento', 'observacao', 'memo'], 'Lançamento'));
  const cat = String(pegar(dados, ['categoria', 'categoria_nome', 'plano_conta', 'grupo', 'subcategoria'], '') || '');
  const banco = String(pegar(t, ['banco', 'conta', 'banco_nome'], '') || '');
  const valor = num(pegar(t, ['valor', 'valor_responsavel', 'total'], 0));
  const receita = String(pegar(t, ['tipo'], '')).toLowerCase() === 'receita';
  const status = pegar(t, ['status', 'situacao'], null);

  const meta = [cat, banco].filter(Boolean).join(' · ');

  return `
    <li class="dia-item">
      <div class="dia-item__marca ${receita ? 'receita' : 'despesa'}" aria-hidden="true"></div>
      <div class="dia-item__texto">
        <span class="dia-item__nome">${esc(desc)}</span>
        <span class="dia-item__meta">${esc(meta || (receita ? 'Receita' : 'Despesa'))}</span>
      </div>
      <div class="dia-item__lado">
        <span class="dia-item__valor ${receita ? 'valor-pos' : 'valor-neg'}">${receita ? '+' : '-'}${brl(Math.abs(valor))}</span>
        ${tokenStatus(status)}
      </div>
    </li>`;
}

function listaTransacoes(itens, vazioTexto) {
  if (!itens.length) {
    return '<p class="dia-vazio">' + esc(vazioTexto) + '</p>';
  }
  return '<ul class="dia-lista">' + itens.map(linhaTransacao).join('') + '</ul>';
}

function diaConteudoHtml(d, banco) {
  const saldoAnterior = num(pegar(d, ['saldo_anterior', 'saldo_inicial', 'abertura'], 0));
  const receitas = num(pegar(d, ['receitas'], 0));
  const despesas = num(pegar(d, ['despesas'], 0));
  const saldoDia = num(pegar(d, ['saldo_dia'], receitas - despesas));
  const saldoFinal = num(pegar(d, ['saldo_final', 'saldo_acumulado'], saldoAnterior + saldoDia));
  const quantidade = num(pegar(d, ['quantidade'], 0));

  const prevRec = num(pegar(d, ['previsto_receitas'], 0));
  const prevDes = num(pegar(d, ['previsto_despesas'], 0));
  const prevSaldo = num(pegar(d, ['previsto_saldo'], prevRec - prevDes));
  const prevQtd = num(pegar(d, ['previsto_quantidade'], 0));

  const transacoes = lista(d, ['transacoes']);
  const previstas = lista(d, ['previstas']);

  const escopo = banco ? ' · ' + esc(banco) : '';

  const blocoPrevisto = (prevQtd > 0 || prevRec > 0 || prevDes > 0)
    ? `
      <div class="dia-secao">
        <div class="dia-secao__topo">
          <span class="dia-secao__titulo">Previstos${escopo}</span>
          <span class="dia-secao__meta">${prevQtd} ${prevQtd === 1 ? 'lançamento' : 'lançamentos'}</span>
        </div>
        <div class="dia-kpis dia-kpis--prev">
          <div><span>Receitas</span><strong class="valor-pos">${brl(prevRec)}</strong></div>
          <div><span>Despesas</span><strong class="valor-neg">${brl(prevDes)}</strong></div>
          <div><span>Saldo previsto</span><strong class="${prevSaldo < 0 ? 'valor-neg' : 'valor-pos'}">${brl(prevSaldo)}</strong></div>
        </div>
        ${listaTransacoes(previstas, 'Nenhum lançamento previsto para este dia.')}
      </div>`
    : '';

  return `
    <div class="dia-kpis">
      <div><span>Saldo anterior</span><strong>${brl(saldoAnterior)}</strong></div>
      <div><span>Receitas</span><strong class="valor-pos">${brl(receitas)}</strong></div>
      <div><span>Despesas</span><strong class="valor-neg">${brl(despesas)}</strong></div>
      <div><span>Saldo do dia</span><strong class="${saldoDia < 0 ? 'valor-neg' : 'valor-pos'}">${brl(saldoDia)}</strong></div>
    </div>

    <div class="dia-fecho">
      <span>Saldo ao fim do dia</span>
      <strong class="${saldoFinal < 0 ? 'valor-neg' : ''}">${brl(saldoFinal)}</strong>
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Transações efetuadas${escopo}</span>
        <span class="dia-secao__meta">${quantidade} ${quantidade === 1 ? 'lançamento' : 'lançamentos'}</span>
      </div>
      ${listaTransacoes(transacoes, 'Nenhuma transação efetuada neste dia.')}
    </div>

    ${blocoPrevisto}`;
}

function diaModalShell() {
  let el = document.getElementById('dia-modal');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'dia-modal';
  el.className = 'dia-modal';
  el.hidden = true;
  el.innerHTML = `
    <div class="dia-modal__fundo" data-fechar-dia></div>
    <div class="dia-modal__painel" role="dialog" aria-modal="true" aria-labelledby="dia-modal-titulo">
      <header class="dia-modal__topo">
        <div class="dia-modal__cabeca">
          <p class="eyebrow" id="dia-modal-titulo">Detalhe do dia</p>
          <p class="dia-modal__data" data-dia-data></p>
        </div>
        <button class="btn-icone" type="button" data-fechar-dia aria-label="Fechar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="dia-modal__corpo" data-dia-corpo><p class="carregando">Carregando…</p></div>
    </div>`;

  document.body.appendChild(el);

  el.querySelectorAll('[data-fechar-dia]').forEach((b) => {
    b.addEventListener('click', fecharDia);
  });

  return el;
}

function fecharDia() {
  const el = document.getElementById('dia-modal');
  if (el) el.hidden = true;
  estado.diaAberto = null;
  document.body.classList.remove('sem-rolagem');
}

async function abrirDia(chave) {
  if (!chave) return;

  estado.diaAberto = chave;
  const el = diaModalShell();
  const dataEl = el.querySelector('[data-dia-data]');
  const corpo = el.querySelector('[data-dia-corpo]');

  if (dataEl) dataEl.textContent = dataLonga(chave);
  if (corpo) corpo.innerHTML = '<p class="carregando">Carregando…</p>';

  el.hidden = false;
  document.body.classList.add('sem-rolagem');

  const bancoSel = estado.bancos.find((b) => b.id === estado.bancoId) || null;

  try {
    const dado = await resumoDiaDetalhe(chave, estado.bancoId);
    if (estado.diaAberto !== chave) return;
    if (corpo) corpo.innerHTML = diaConteudoHtml(objeto(dado), bancoSel ? bancoSel.nome : null);
  } catch (e) {
    if (estado.diaAberto !== chave) return;
    const msg = e && e.message ? e.message : String(e);
    if (corpo) corpo.innerHTML = '<div class="aviso aviso--erro">Não foi possível carregar o dia: ' + esc(msg) + '</div>';
  }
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
          <span class="cat__nome">
            <span class="cat__icone" aria-hidden="true">${esc(c.icone)}</span>
            <span class="cat__texto">${esc(c.nome)}</span>
          </span>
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
  if (s.indexOf('pendent') >= 0 || s.indexOf('previst') >= 0 || s.indexOf('agendad') >= 0) return '<span class="token token--proximo">Previsto</span>';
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

function contaAvatarHtml(c) {
  const logo = caminhoLogo(c.logo);
  const icone = String(c.icone || '').trim();
  const cor = String(c.cor || '').trim();
  const letra = icone || iniciaisDe(c.nome) || '🏦';

  const classes = 'conta-avatar' + (cor ? ' conta-avatar--cor' : '');
  const estilo = cor ? ' style="background:' + esc(cor) + '"' : '';

  const img = logo
    ? '<img class="conta-avatar__img" src="' + esc(logo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="' + classes + '"' + estilo + ' aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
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
        <div class="conta-linha">
          ${contaAvatarHtml(c)}
          <div class="conta-texto">
            <span class="celula-titulo">${esc(c.nome)}</span>
            ${c.tipo ? '<span class="celula-meta">' + esc(c.tipo) + '</span>' : ''}
          </div>
        </div>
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

const ROTAS = ['dashboard', 'faturas', 'transferencias', 'transacoes', 'contas', 'orcamentos'];
const NOMES = { faturas: 'Cartões', transferencias: 'Transferências', transacoes: 'Transações', contas: 'Contas', orcamentos: 'Orçamentos' };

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

async function carregarBancos() {
  if (estado.bancos.length) return;
  try {
    const dado = await contasSaldos();
    estado.bancos = lista(dado, ['contas', 'itens', 'dados'])
      .map((c) => ({
        id: String(pegar(c, ['id', 'conta_id', 'banco_id', 'uuid'], '') || ''),
        nome: String(pegar(c, ['nome', 'conta', 'banco', 'name', 'descricao'], 'Conta'))
      }))
      .filter((b) => b.id);
  } catch (e) {
    estado.bancos = [];
  }
}

function shellTransferencias(p) {
  return `
    <section class="pagina">
      <p class="eyebrow">Transferências</p>
      <h1 class="titulo">Transferências</h1>
      <p class="sub">Movimentações entre contas da casa no período selecionado.</p>
      <div class="filtros">
        ${bancoHtml()}
        <div class="trilho" role="group" aria-label="Período">${trilhoHtml()}</div>
        ${navegadorHtml(p)}
        ${livreHtml(p)}
      </div>
      <div id="transf-corpo"><p class="carregando">Carregando…</p></div>
    </section>`;
}

/* ================= controles ================= */
/* Delegacao unica no #view: o elemento sobrevive aos innerHTML,
   entao os handlers sao ligados uma vez so e nao acumulam. */

let controlesLigados = false;

function ligarControles() {
  if (controlesLigados) return;

  const raiz = document.getElementById('view');
  if (!raiz) return;

  controlesLigados = true;

  raiz.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const modo = alvo.closest('[data-modo]');
    if (modo) {
      ev.preventDefault();
      const novo = modo.dataset.modo;
      if (estado.modo === novo) return;

      if (novo === 'livre' && (!estado.livreInicio || !estado.livreFim)) {
        const atual = periodoAtual();
        estado.livreInicio = atual.inicio;
        estado.livreFim = atual.fim;
      }

      estado.modo = novo;
      estado.deslocamento = 0;
      renderizar();
      return;
    }

    const nav = alvo.closest('[data-nav]');
    if (nav) {
      ev.preventDefault();
      if (nav.disabled) return;

      const acao = nav.dataset.nav;
      if (acao === 'prev') estado.deslocamento -= 1;
      else if (acao === 'next') {
        if (estado.deslocamento >= 0) return;
        estado.deslocamento += 1;
      } else estado.deslocamento = 0;

      renderizar();
      return;
    }

    const dia = alvo.closest('[data-dia]');
    if (dia) {
      ev.preventDefault();
      abrirDia(dia.dataset.dia);
    }
  });

  raiz.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.matches('[data-banco]')) {
      estado.bancoId = alvo.value || null;
      renderizar();
      return;
    }

    if (alvo.matches('[data-livre]')) {
      const v = alvo.value || null;
      if (alvo.dataset.livre === 'inicio') estado.livreInicio = v;
      else estado.livreFim = v;
      renderizar();
    }
  });

  raiz.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const dia = alvo.closest('[data-dia]');
    if (!dia) return;

    ev.preventDefault();
    abrirDia(dia.dataset.dia);
  });
}

/* ================= render ================= */

let renderSeq = 0;

export async function renderizar() {
  const alvo = document.getElementById('view');
  if (!alvo) return;

  pintarAvatarUsuario();

  const seq = ++renderSeq;

  marcarNav();

  const rota = rotaAtual();

  if (rota !== 'dashboard' && rota !== 'transferencias') {
    alvo.innerHTML = placeholder(rota);
    return;
  }

  const p = periodoAtual();

  if (rota === 'transferencias') {
    await carregarBancos();
    if (seq !== renderSeq) return;

    alvo.innerHTML = shellTransferencias(p);
    ligarControles();

    const bancoSel = estado.bancos.find((b) => b.id === estado.bancoId) || null;

    await renderTransferencias({
      inicio: p.inicio,
      fim: p.fim,
      bancoId: estado.bancoId,
      bancoNome: bancoSel ? bancoSel.nome : null,
      sub: p.sub
    });
    return;
  }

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
        <div class="resumo-lado">
          <div id="hero-slot"></div>
          <div id="contas-slot" class="lado-contas"></div>
        </div>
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

  if (seq !== renderSeq) return;

  const periodo = per.status === 'fulfilled' ? objeto(per.value) : {};
  const receitas = num(pegar(periodo, ['receitas', 'receita', 'total_receitas', 'entradas', 'total_entradas'], 0));
  const despesas = num(pegar(periodo, ['despesas', 'despesa', 'total_despesas', 'saidas', 'total_saidas'], 0));

  const receitasRealizadas = num(pegar(periodo, ['receitas_realizadas', 'receita_realizada', 'receitas_pagas'], 0));
  const receitasPrevistas = num(pegar(periodo, ['receitas_previstas', 'receita_prevista', 'receitas_pendentes'], 0));
  const despesasRealizadas = num(pegar(periodo, ['despesas_realizadas', 'despesa_realizada', 'despesas_pagas'], 0));
  const despesasPrevistas = num(pegar(periodo, ['despesas_previstas', 'despesa_prevista', 'despesas_pendentes'], 0));
  const saldoRealizado = num(pegar(periodo, ['saldo_realizado'], receitasRealizadas - despesasRealizadas));
  const saldoPendente = num(pegar(periodo, ['saldo_pendente'], receitasPrevistas - despesasPrevistas));

  const categorias = (cat.status === 'fulfilled' ? lista(cat.value, ['categorias', 'itens', 'dados', 'resumo']) : [])
    .map((c) => {
      const bruto = pegar(c, ['categoria', 'nome', 'name', 'descricao', 'label', 'slug'], 'Sem categoria');
      const info = categoriaInfo(bruto);
      return {
        nome: info.nome,
        icone: info.icone,
        valor: num(pegar(c, ['total', 'valor', 'soma', 'amount'], 0)),
        percentual: pegar(c, ['percentual', 'porcentagem', 'percent', 'pct'], null)
      };
    })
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
        quantidade: num(pegar(d, ['quantidade', 'qtd', 'lancamentos', 'count'], 0)),
        previstoReceitas: num(pegar(d, ['previsto_receitas', 'receitas_previstas'], 0)),
        previstoDespesas: num(pegar(d, ['previsto_despesas', 'despesas_previstas'], 0)),
        previstoSaldo: num(pegar(d, ['previsto_saldo', 'previsto'], 0)),
        quantidadePrevista: num(pegar(d, ['quantidade_prevista', 'previsto_quantidade'], 0))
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
      cor: String(pegar(c, ['cor', 'color'], '') || ''),
      icone: String(pegar(c, ['icone', 'icone_nome', 'icon'], '') || ''),
      logo: String(pegar(c, ['logo', 'logo_url', 'imagem'], '') || ''),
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

  const hero = {
    receitasRealizadas,
    receitasPrevistas,
    despesasRealizadas,
    despesasPrevistas,
    saldoRealizado,
    saldoPendente
  };

  if (bancoSel && dia.status === 'fulfilled') {
    hero.receitasRealizadas = diario.reduce((s, d) => s + d.receitas, 0);
    hero.despesasRealizadas = diario.reduce((s, d) => s + d.despesas, 0);
    hero.receitasPrevistas = diario.reduce((s, d) => s + d.previstoReceitas, 0);
    hero.despesasPrevistas = diario.reduce((s, d) => s + d.previstoDespesas, 0);
    hero.saldoRealizado = hero.receitasRealizadas - hero.despesasRealizadas;
    hero.saldoPendente = hero.receitasPrevistas - hero.despesasPrevistas;
  }

  const despesasHero = hero.despesasRealizadas + hero.despesasPrevistas;

  const heroSlot = document.getElementById('hero-slot');
  if (heroSlot) heroSlot.innerHTML = heroHtml(hero, p, bancoSel ? bancoSel.nome : null);

  const contasSlot = document.getElementById('contas-slot');
  if (contasSlot) contasSlot.innerHTML = blocoContas(contas);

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
    { rotulo: 'Média por dia', valor: brl(despesasHero / Math.max(1, p.dias)) }
  ], 'resumo-painel--unico'));

  partes.push(blocoCategorias(categorias, totalCategorias));
  partes.push(blocoTendencia(tendencia));
  partes.push(blocoCartoes(cartoes));

  corpo.innerHTML = partes.join('');
}

window.renderizar = renderizar;
window.addEventListener('hashchange', () => { renderizar(); });
window.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (estado.diaAberto) fecharDia();
  fecharDetalhe();
});