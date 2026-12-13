// public/js/transferencias.js
// Tabela única de lançamentos: transações, transferências e pagamentos de fatura.
// Sem agrupamento por data. Suporta múltiplos responsáveis (rateio).
// A barra de filtros é renderizada no nível da página (filtrosLancamentosHtml).
// O botão "Filtros" mostra/esconde a barra: no celular ela começa oculta e a
// escolha do usuário fica em sessionStorage (sd.filtros.lanc.abertos.v1).
// O controle de período vive só no cartão do topo da página: o cabeçalho da
// tabela mostra apenas o título e os pills de contagem e saldo.
// Paginação fixa de 10 registros por página.
// O switch da linha paga a parte do usuário logado quando há mais de um responsável.
// O selo do valor segue a regra: switch ligado + responsável único = Finalizado;
// switch ligado + vários responsáveis = Em aberto até todos quitarem.
// Notifica ouvintes a cada mudança de filtro para os agregados da página.
// As faturas são montadas a partir de app_cartao_faturas (mesma fonte da aba
// Cartões), e não dependem de cartao_id no retorno de web_listar_transacoes.
// A data da linha da fatura é SEMPRE o vencimento do ciclo: pagar, pagar em
// parte ou desfazer pagamento não move a linha de lugar. O dia do pagamento
// aparece apenas como "pago em" no detalhe e na lista de pagamentos.
// O switch da fatura abre o modal de pagamento parcial: aceita valor livre,
// conta de origem e data do pagamento, acumula em web_cartao_fatura_pagamentos
// e só quita o ciclo quando a soma alcança o total. O saldo desconta o que já
// foi pago.
// O limite usado do cartão é o que ainda está em aberto nas faturas do ciclo,
// e não o acumulado histórico: cada pagamento devolve limite na proporção paga.
// Categoria e subcategoria são comparadas por chaveCategoria(), que ignora
// acento, caixa, espaço e "_": o valor gravado no lançamento não precisa ser
// idêntico ao rótulo da opção para casar no filtro e no formulário.
// No formulário, o value de cada opção é o ID da categoria (ou da subcategoria)
// e o texto é "ícone + descrição". A lista de subcategorias é filtrada pelo id
// da categoria escolhida e vem de quatro fontes somadas: a árvore de categorias
// (presets.js ou categorias.json), o histórico de pares colhido dos lançamentos
// dos últimos 24 meses, o cache local de pares já vistos e as opções que o
// formulario.js montou. Nenhuma fonte sozinha zera a lista, nenhum resultado
// vazio é cacheado para sempre e o select nunca é apagado quando todas falham.
// categorias.json é lido no formato agrupado
// { receitas: { icon, categorias: { slug: { icon, subcategorias: [...] } } } }:
// normalizarArvore() desce em "categorias" de cada grupo, usa o slug como id,
// humaniza o slug para o rótulo e aproveita o "icon" do próprio arquivo.
// Fatura de referência (fatura_ref): o ciclo guarda a ref devolvida pela RPC
// ('YYYY-MM'). Os itens vêm da RPC com p_fatura_ref, e um lançamento com
// referência explícita de outro mês nunca volta como extra do ciclo antigo.
import {
  transacoesListar,
  transacaoAlternarStatus,
  transacaoExcluir,
  divisoesListar,
  pessoasListar,
  usuarioAtual,
  cartoesListar,
  cartaoFaturas,
  cartaoFaturaLancamentos,
  cartaoFaturaPagamentos,
  cartaoFaturaPagarParcial,
  cartaoFaturaDesfazerParcial,
  contasSaldos
} from './dados.js';
import { bancoPreset, caminhoLogo, iconeCategoria, rotuloCategoria } from './presets.js';
import { minhaParte, temMarcacao } from './agregados.js';
import { abrirFormulario } from './formulario.js';
import { sb } from './supabase.js';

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

// Converte um valor escalar em texto. Objetos e arrays viram ''.
function escalar(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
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

function ehRpcAusente(msg) {
  const s = String(msg || '').toLowerCase();
  return s.indexOf('could not find the function') >= 0 ||
    s.indexOf('schema cache') >= 0 ||
    s.indexOf('pgrst202') >= 0;
}

function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.dataset.visivel = 'true';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.dataset.visivel = 'false'; }, 3200);
}

/* ==== datas ==== */

const DIAS_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
  'quinta-feira', 'sexta-feira', 'sábado'];

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const capitalizar = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function parseISO(s) {
  const p = String(s || '').split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function iso(d) {
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function somarDias(chave, dias) {
  const d = parseISO(chave);
  if (isNaN(d.getTime())) return String(chave || '');
  d.setDate(d.getDate() + dias);
  return iso(d);
}

function brDataCurta(chave) {
  const d = parseISO(chave);
  if (isNaN(d.getTime())) return String(chave || '');
  return String(d.getDate()).padStart(2, '0') + '/' +
    String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

function dataLonga(chave) {
  const d = parseISO(chave);
  if (isNaN(d.getTime())) return String(chave || '');
  return brDataCurta(chave) + ' · ' + DIAS_LONGOS[d.getDay()];
}

// Data local em ISO, sem passar por UTC (que adianta um dia à noite no Brasil).
function dataHoje() {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mes + '-' + dia;
}

/* ==== estado ==== */

const POR_PAGINA = 10;

// Busca em lotes: o p_limit da RPC truncava a lista em períodos cheios.
const LOTE = 200;
const MAX_LOTES = 60;

const estado = {
  ctx: null,
  periodo: null,
  itens: [],
  faturas: [],
  linhas: [],
  cartaoItens: [],
  busca: '',
  tipo: '',
  status: '',
  categoria: '',
  subcategoria: '',
  responsavel: '',
  banco: '',
  ordem: 'data-desc',
  pagina: 1,
  porPagina: POR_PAGINA,
  lote: LOTE,
  carregando: false,
  erro: null,
  erroCodigo: null,
  pagamentos: {},
  quitacoes: {},
  pagamentosFatura: {},
  contas: [],
  pagamentoBanco: '',
  pagamentoData: '',
  faturaPagando: null,
  faturaDetalhe: null,
  faturaVoltar: null,
  itemOcupado: null,
  ocupado: null
};

/* ==== período ==== */

function chaveMes(chave) {
  const p = String(chave || '').slice(0, 10).split('-');
  if (p.length < 2 || !p[0] || !p[1]) return '';
  return p[0] + '-' + p[1];
}

function limitesDoMes(ano, mes) {
  const a = Number(ano);
  const m = Number(mes);
  if (!Number.isFinite(a) || !Number.isFinite(m) || m < 1 || m > 12) return null;
  const ultimo = new Date(a, m, 0).getDate();
  const mm = String(m).padStart(2, '0');
  return {
    inicio: a + '-' + mm + '-01',
    fim: a + '-' + mm + '-' + String(ultimo).padStart(2, '0')
  };
}

function periodoVigente() {
  if (estado.periodo && estado.periodo.inicio && estado.periodo.fim) return estado.periodo;
  if (estado.ctx && estado.ctx.inicio && estado.ctx.fim) {
    return {
      inicio: String(estado.ctx.inicio).slice(0, 10),
      fim: String(estado.ctx.fim).slice(0, 10)
    };
  }
  return null;
}

function rotuloMesAno(chave) {
  const p = String(chave || '').slice(0, 10).split('-');
  const nome = MESES[Number(p[1]) - 1];
  if (!nome || !p[0]) return '—';
  return capitalizar(nome) + ' de ' + p[0];
}

function sincronizarPeriodoUI() {
  const p = periodoVigente();

  const rotulo = document.querySelector('[data-lanc-periodo-rotulo]');
  if (rotulo) rotulo.textContent = p ? rotuloMesAno(p.inicio) : '—';

  const faixa = document.querySelector('[data-lanc-periodo-faixa]');
  if (faixa) faixa.textContent = p ? brDataCurta(p.inicio) + ' – ' + brDataCurta(p.fim) : '';

  const campoMes = document.querySelector('[data-lanc-mes]');
  if (campoMes) campoMes.value = p ? chaveMes(p.inicio) : '';
}

function irParaPeriodo(inicio, fim) {
  const ini = String(inicio || '').slice(0, 10);
  const f = String(fim || '').slice(0, 10);
  if (!ini || !f) return;

  const atual = periodoVigente();
  if (atual && atual.inicio === ini && atual.fim === f) return;

  estado.periodo = { inicio: ini, fim: f };

  const base = estado.ctx && typeof estado.ctx === 'object' ? estado.ctx : {};
  renderTransferencias({ ...base, inicio: ini, fim: f });
}

function irParaMes(deslocamento) {
  const p = periodoVigente();
  const base = p ? parseISO(p.inicio) : new Date();
  const d = new Date(base.getFullYear(), base.getMonth() + deslocamento, 1);
  const lim = limitesDoMes(d.getFullYear(), d.getMonth() + 1);
  if (lim) irParaPeriodo(lim.inicio, lim.fim);
}

function irParaMesChave(chave) {
  const p = String(chave || '').split('-');
  const lim = limitesDoMes(p[0], p[1]);
  if (lim) irParaPeriodo(lim.inicio, lim.fim);
}

/* ==== ouvintes de filtro ==== */

const ouvintes = [];
let notificando = false;

export function aoMudarFiltro(fn) {
  if (typeof fn === 'function' && ouvintes.indexOf(fn) < 0) ouvintes.push(fn);
}

function notificar() {
  if (notificando) return;
  notificando = true;
  try {
    ouvintes.forEach((fn) => {
      try { fn(); } catch (e) { /* ouvinte isolado não derruba a tabela */ }
    });
  } finally {
    notificando = false;
  }
}

export function itensFiltrados() {
  return filtrar();
}

export function filtrosAtivos() {
  return {
    busca: estado.busca,
    tipo: estado.tipo,
    status: estado.status,
    categoria: estado.categoria,
    subcategoria: estado.subcategoria,
    responsavel: estado.responsavel,
    banco: estado.banco,
    extra: Boolean(estado.busca.trim() || estado.tipo || estado.status ||
      estado.categoria || estado.subcategoria || estado.responsavel)
  };
}

/* ==== normalização ==== */

function campo(t, chaves, padrao) {
  const v = pegar(t, chaves, null);
  if (v !== null && v !== undefined && v !== '') return v;
  const d = t && t.dados && typeof t.dados === 'object' ? t.dados
    : (t && t.bruto && typeof t.bruto === 'object' ? t.bruto : null);
  if (d) {
    const w = pegar(d, chaves, null);
    if (w !== null && w !== undefined && w !== '') return w;
  }
  return padrao === undefined ? null : padrao;
}

function chaveTipo(v) {
  return String(v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s_-]/g, '');
}

// Chave de comparação de categoria e subcategoria: ignora acento, caixa,
// espaço e "_". É o que faz "Alimentação", "alimentacao" e "ALIMENTACAO"
// caírem na mesma opção, tanto no filtro quanto no formulário.
function chaveCategoria(v) {
  return String(v === null || v === undefined ? '' : v)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s_-]+/g, '')
    .trim();
}

/* ---- cache local de pares categoria → subcategoria ---- */

// Todo par visto em qualquer lançamento carregado entra aqui e é persistido.
// É a fonte que sobrevive a uma árvore que não carrega e a um período sem
// lançamentos daquela categoria: uma vez visto, o par fica disponível.
const CHAVE_PARES = 'sd.pares.cat.sub.v1';

let paresVivos = null;
let salvarParesTimer = null;

function carregarParesVivos() {
  if (paresVivos) return paresVivos;

  paresVivos = new Map();

  try {
    const bruto = window.localStorage.getItem(CHAVE_PARES);
    if (!bruto) return paresVivos;

    const obj = JSON.parse(bruto);
    Object.keys(obj || {}).forEach((k) => {
      const arr = Array.isArray(obj[k]) ? obj[k] : [];
      const limpos = arr
        .map((s) => ({ id: String((s && s.id) || ''), nome: String((s && s.nome) || '') }))
        .filter((s) => s.nome);

      if (limpos.length) paresVivos.set(k, limpos);
    });
  } catch (e) {
    /* sem cache: começa vazio */
  }

  return paresVivos;
}

function salvarParesVivos() {
  if (!paresVivos) return;

  clearTimeout(salvarParesTimer);
  salvarParesTimer = setTimeout(() => {
    try {
      const obj = {};
      paresVivos.forEach((v, k) => { obj[k] = v; });
      window.localStorage.setItem(CHAVE_PARES, JSON.stringify(obj));
    } catch (e) {
      /* storage cheio ou bloqueado */
    }
  }, 400);
}

function registrarPar(cat, sub, subId) {
  const k = chaveCategoria(cat);
  const nome = String(sub || '').trim();
  if (!k || !nome) return false;

  const mapa = carregarParesVivos();
  if (!mapa.has(k)) mapa.set(k, []);

  const arr = mapa.get(k);
  if (arr.some((s) => chaveCategoria(s.nome) === chaveCategoria(nome))) return false;

  arr.push({ id: String(subId || nome), nome });
  salvarParesVivos();
  return true;
}

function tipoDe(v) {
  const s = chaveTipo(v);
  if (!s) return 'despesa';
  if (s.indexOf('transfer') >= 0) return 'transferencia';
  if (s.indexOf('fatura') >= 0 || s.indexOf('cartao') >= 0 || s.indexOf('pagamentofatura') >= 0) return 'fatura';
  if (s.indexOf('receita') >= 0 || s.indexOf('entrada') >= 0 || s.indexOf('credito') >= 0) return 'receita';
  return 'despesa';
}

function rotuloTipo(tipo) {
  if (tipo === 'receita') return 'Receita';
  if (tipo === 'transferencia') return 'Transferência';
  if (tipo === 'fatura') return 'Fatura';
  return 'Despesa';
}

function bancoLado(t, chaves) {
  const bruto = campo(t, chaves.nome, '');
  let nome = '';
  if (bruto && typeof bruto === 'object') nome = String(pegar(bruto, ['nome', 'name', 'banco'], '') || '');
  else nome = String(bruto || '');

  const preset = bancoPreset(nome);

  return {
    id: String(campo(t, chaves.id, '') || ''),
    nome: nome || '',
    logo: caminhoLogo(campo(t, chaves.logo, '') || (preset && preset.logo) || ''),
    icone: String(campo(t, chaves.icone, '') || (preset && preset.icone) || ''),
    cor: String(campo(t, chaves.cor, '') || (preset && preset.cor) || '')
  };
}

function pessoaDe(bruto) {
  const id = String(pegar(bruto, ['usuario_id', 'id', 'membro_id', 'user_id', 'pessoa_id'], '') || '');
  const nome = String(pegar(bruto, [
    'nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido',
    'usuario_nome', 'responsavel_nome', 'email'
  ], '') || '');
  const avatar = String(pegar(bruto, [
    'avatar', 'avatar_url', 'foto', 'foto_url', 'picture', 'imagem', 'url_foto',
    'usuario_avatar', 'responsavel_avatar'
  ], '') || '');
  const valor = num(pegar(bruto, ['valor_responsavel', 'valor', 'valor_divisao', 'parte', 'share'], 0));

  return { id, nome, avatar, valor, eu: false };
}

function responsaveisLado(t) {
  const bruto = campo(t, [
    'divisoes', 'divisoes_usuarios', 'responsaveis', 'participantes',
    'rateio', 'split', 'divisao'
  ], null);

  const out = [];

  if (Array.isArray(bruto)) {
    bruto.forEach((d) => {
      const p = pessoaDe(d);
      if (!p.id && !p.nome) return;
      out.push(p);
    });
  }

  if (!out.length) {
    const unico = pessoaDe({
      usuario_id: campo(t, ['responsavel_id', 'usuario_id', 'membro_id', 'user_id'], ''),
      nome: campo(t, ['responsavel_nome', 'usuario_nome', 'membro_nome', 'responsavel'], ''),
      avatar: campo(t, ['responsavel_avatar', 'usuario_avatar', 'avatar_url'], ''),
      valor: campo(t, ['valor', 'valor_total', 'minha_parte_valor', 'total'], 0)
    });
    if (unico.id || unico.nome || unico.avatar) out.push(unico);
  }

  return out;
}

const CHAVES_BANCO = {
  nome: ['banco_nome', 'banco', 'conta_nome', 'conta', 'banco_origem_nome'],
  id: ['banco_id', 'conta_id', 'banco_origem_id'],
  logo: ['banco_logo', 'banco_logo_url', 'conta_logo'],
  icone: ['banco_icone', 'conta_icone'],
  cor: ['banco_cor', 'conta_cor']
};

const CHAVES_DESTINO = {
  nome: ['banco_destino_nome', 'destino_nome', 'conta_destino_nome', 'banco_destino', 'destino_banco_nome'],
  id: ['banco_destino_id', 'destino_id', 'conta_destino_id', 'destino_banco_id'],
  logo: ['banco_destino_logo', 'destino_logo'],
  icone: ['banco_destino_icone', 'destino_icone'],
  cor: ['banco_destino_cor', 'destino_cor']
};

function mapaPessoas(dado) {
  const mapa = new Map();

  lista(dado, ['pessoas', 'membros', 'usuarios', 'itens', 'dados', 'registros', 'rows'])
    .forEach((p) => {
      const id = String(pegar(p, ['id', 'usuario_id', 'membro_id', 'user_id', 'uuid'], '') || '');
      if (!id) return;

      const nome = String(pegar(p, [
        'nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido', 'email'
      ], '') || '');

      const avatar = String(pegar(p, [
        'avatar', 'avatar_url', 'foto', 'foto_url', 'picture', 'imagem', 'url_foto'
      ], '') || '');

      mapa.set(id, { nome, avatar });
    });

  return mapa;
}

function normalizar(dado) {
  return lista(dado, ['transacoes', 'transferencias', 'itens', 'dados', 'registros', 'rows'])
    .map((t) => {
      const tipo = tipoDe(campo(t, ['tipo', 'natureza', 'tipo_transacao'], 'despesa'));

      const categoria = String(campo(t, ['categoria_text', 'categoria', 'categoria_nome', 'plano_conta'], '') || '');
      const subcategoria = String(campo(t, ['subcategoria_text', 'subcategoria', 'subcategoria_nome'], '') || '');

      // Alimenta o cache local: qualquer par visto fica disponível para o
      // formulário, mesmo fora do período aberto na tela.
      if (categoria && subcategoria) {
        registrarPar(categoria, subcategoria, campo(t, ['subcategoria_id'], ''));
      }

      return {
        id: String(campo(t, ['id', 'transacao_id', 'uuid'], '') || ''),
        data: String(campo(t, ['data', 'data_ref', 'data_transacao', 'dia', 'date'], '')).slice(0, 10),
        descricao: String(campo(t, ['descricao', 'historico', 'titulo', 'observacao'], '') || ''),
        tipo,
        status: campo(t, ['status', 'situacao'], null),
        valor: num(campo(t, ['valor', 'valor_total', 'minha_parte_valor', 'total', 'amount'], 0)),
        valorTotal: num(campo(t, ['valor_total', 'total_transacao', 'valor_bruto'], 0)) ||
          num(campo(t, ['valor', 'valor_total', 'minha_parte_valor', 'total', 'amount'], 0)),
        categoria,
        subcategoria,
        cartao_id: String(campo(t, ['cartao_id', 'card_id'], '') || ''),
        cartao_nome: String(campo(t, ['cartao_nome', 'cartao_apelido'], '') || ''),
        forma_pagamento: String(campo(t, ['forma_pagamento', 'forma_pgto', 'payment_method'], '') || ''),
        fatura_ref: String(campo(t, ['fatura_ref'], '') || '').slice(0, 7),
        banco: bancoLado(t, CHAVES_BANCO),
        destino: bancoLado(t, CHAVES_DESTINO),
        responsaveis: responsaveisLado(t),
        responsavel: null
      };
    })
    .filter((t) => t.id)
    .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
}

// Sobrepõe o rateio vindo de web_transacoes_responsaveis.
function aplicarDivisoes(itens, dado) {
  if (!dado) return;

  const mapa = new Map();

  lista(dado, ['divisoes', 'responsaveis', 'itens', 'dados', 'registros', 'rows'])
    .forEach((d) => {
      const tid = String(pegar(d, ['transacao_id', 'id_transacao', 'transacao'], '') || '');
      if (!tid) return;

      const p = pessoaDe(d);
      if (!p.id && !p.nome) return;

      if (!mapa.has(tid)) mapa.set(tid, []);
      mapa.get(tid).push(p);
    });

  if (!mapa.size) return;

  itens.forEach((t) => {
    const achado = mapa.get(t.id);
    if (!achado || !achado.length) return;
    t.responsaveis = achado;
  });
}

// Marca qual linha do rateio é o usuário logado.
function marcarEu(itens, eu) {
  if (!eu) return;

  const meuId = String(eu.id || '');
  const meuEmail = String(eu.email || '').toLowerCase();
  const meuNome = normalizarNome(eu.nome);
  const primeiro = meuNome.split(' ')[0] || '';

  itens.forEach((t) => {
    let achou = false;

    t.responsaveis.forEach((r) => {
      const id = String(r.id || '');
      const nome = normalizarNome(r.nome);

      if (id && meuId && id === meuId) { r.eu = true; achou = true; return; }
      if (id && meuEmail && id.toLowerCase() === meuEmail) { r.eu = true; achou = true; return; }
      if (nome && meuNome && nome === meuNome) { r.eu = true; achou = true; }
    });

    if (achou || !primeiro) return;

    const candidatos = t.responsaveis.filter((r) =>
      normalizarNome(r.nome).split(' ')[0] === primeiro);

    if (candidatos.length === 1) candidatos[0].eu = true;
  });
}

function resolverResponsaveis(itens, mapa, eu) {
  itens.forEach((t) => {
    if (!t.responsaveis.length) {
      t.responsaveis.push({ id: '', nome: '', avatar: '', valor: 0, eu: false });
    }

    t.responsaveis.forEach((r) => {
      const chave = String(r.id || '');
      const daBase = chave ? mapa.get(chave) : null;

      if (daBase) {
        if (!r.nome && daBase.nome) r.nome = daBase.nome;
        if (!r.avatar && daBase.avatar) r.avatar = daBase.avatar;
      }

      const ehEu = Boolean(eu) && (
        (chave && (chave === String(eu.id || '') || chave === String(eu.email || ''))) ||
        (!chave && !r.nome)
      );

      if (ehEu) {
        if (!r.nome && eu.nome) r.nome = eu.nome;
        if (!r.avatar && eu.avatar) r.avatar = eu.avatar;
      }
    });

    if (t.responsaveis.length === 1 && !t.responsaveis[0].nome && mapa.size === 1) {
      const unico = Array.from(mapa.values())[0];
      if (unico.nome) t.responsaveis[0].nome = unico.nome;
      if (!t.responsaveis[0].avatar && unico.avatar) t.responsaveis[0].avatar = unico.avatar;
    }

    t.responsavel = t.responsaveis[0];
  });

  marcarEu(itens, eu);
}

/* ==== status ==== */

function chaveStatus(status) {
  return String(status || '').toLowerCase().replace(/[\s_-]/g, '');
}

function ehRealizado(status) {
  const s = chaveStatus(status);
  if (!s) return false;
  return s.indexOf('conclu') >= 0 || s.indexOf('efetiv') >= 0 ||
    s.indexOf('pago') >= 0 || s.indexOf('realiz') >= 0;
}

function rotuloStatus(status) {
  const s = chaveStatus(status);
  if (!s) return '—';
  if (ehRealizado(status)) return 'Realizado';
  if (s.indexOf('cancel') >= 0) return 'Cancelado';
  if (s.indexOf('estorn') >= 0) return 'Estornado';
  if (s.indexOf('agendad') >= 0) return 'Agendado';
  if (s.indexOf('pendent') >= 0) return 'Pendente';
  if (s.indexOf('previst') >= 0) return 'Previsto';
  return capitalizar(String(status));
}

/* ==== pedaços ==== */

function avatarBancoHtml(l) {
  const letra = l.icone || iniciaisDe(l.nome) || '🏦';
  const estilo = l.cor ? ' style="background:' + esc(l.cor) + '"' : '';
  const img = l.logo
    ? '<img class="conta-avatar__img" src="' + esc(l.logo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="conta-avatar' + (l.cor ? ' conta-avatar--cor' : '') + '"' + estilo + ' aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
}

function avatarPessoaHtml(r) {
  const letra = iniciaisDe(r.nome) || '👤';
  const titulo = r.nome ? ' title="' + esc(r.nome) + '"' : '';
  const img = r.avatar
    ? '<img class="conta-avatar__img" src="' + esc(r.avatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="conta-avatar conta-avatar--pessoa"' + titulo + ' aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
}

function avataresPessoaHtml(listaPessoas) {
  if (!listaPessoas.length) {
    return '<span class="conta-avatar conta-avatar--pessoa" aria-hidden="true">' +
      '<span class="conta-avatar__letra">👤</span></span>';
  }

  const visiveis = listaPessoas.slice(0, 3);
  const resto = listaPessoas.length - visiveis.length;
  const nomes = listaPessoas.map((r) => r.nome).filter(Boolean).join(', ');

  return '<span class="resp-grupo"' + (nomes ? ' title="' + esc(nomes) + '"' : '') + '>' +
    visiveis.map(avatarPessoaHtml).join('') +
    (resto > 0
      ? '<span class="conta-avatar conta-avatar--pessoa resp-grupo__mais" aria-hidden="true">' +
        '<span class="conta-avatar__letra">+' + resto + '</span></span>'
      : '') +
    '</span>';
}

function responsavelCelula(t) {
  const listaPessoas = t.responsaveis;
  const nomes = listaPessoas.map((r) => r.nome).filter(Boolean);

  let rotulo = '—';
  if (nomes.length === 1) rotulo = nomes[0];
  else if (nomes.length > 1) rotulo = nomes[0] + ' +' + (nomes.length - 1);
  else if (listaPessoas.length === 1 && listaPessoas[0].id) rotulo = '#' + listaPessoas[0].id;

  return '<div class="conta-linha">' +
    avataresPessoaHtml(listaPessoas) +
    '<span class="conta-nome">' + esc(rotulo) + '</span>' +
    '</div>';
}

function bancoCelula(t) {
  if (t.tipo === 'transferencia' && t.destino.nome) {
    return '<span class="celula-meta lanc-rota">' +
      esc(t.banco.nome || '—') + ' <span aria-hidden="true">→</span> ' + esc(t.destino.nome) +
      '</span>';
  }
  if (!t.banco.nome) return '';
  return '<span class="celula-meta">' + esc(t.banco.nome) + '</span>';
}

function categoriaCelula(t) {
  if (!t.categoria) {
    return '<span class="celula-meta">' + esc(rotuloTipo(t.tipo)) + '</span>';
  }

  const rotulo = rotuloCategoria(t.categoria);
  const icone = iconeCategoria(t.categoria);
  const sub = t.subcategoria ? rotuloCategoria(t.subcategoria) : '';

  return '<span class="celula-titulo lanc-cat">' +
    '<span class="lanc-cat__icone" aria-hidden="true">' + esc(icone) + '</span>' +
    esc(rotulo) + '</span>' +
    '<span class="celula-meta">' + esc(sub || rotuloTipo(t.tipo)) + '</span>';
}

// Valor da minha linha do rateio, quando existe.
function minhaParteCelula(t) {
  if (!t.responsaveis || t.responsaveis.length < 2) return null;
  const eu = t.responsaveis.find((r) => r.eu && r.valor > 0);
  return eu ? eu.valor : null;
}

/* ==== pagamento da minha parte ==== */

function pagamentoDe(t) {
  return estado.pagamentos[String(t.id)] || null;
}

function quitacaoDe(t) {
  return estado.quitacoes[String(t.id)] || null;
}

function minhaPartePaga(t) {
  const info = pagamentoDe(t);
  if (!info || !info.status || info.status === 'sem_parte') return null;
  const parte = num(info.minha_parte);
  const pago = num(info.pago);
  return parte > 0 && pago >= parte - 0.01;
}

/* ==== pagamento da fatura ==== */

// Quanto já foi pago nesta fatura. Lê o cache de pagamentos e, na falta dele,
// o campo pago que veio da RPC do ciclo.
function pagoFatura(t) {
  const info = estado.pagamentosFatura[String(t.id)];
  if (info) return num(info.pago);
  return num(t.fatura && t.fatura.pago);
}

function restanteFatura(t) {
  const total = num(t.fatura && t.fatura.total);
  return Math.max(0, total - pagoFatura(t));
}

function faturaQuitada(t) {
  const info = estado.pagamentosFatura[String(t.id)];
  if (info && typeof info.quitado === 'boolean') return info.quitado;
  const total = num(t.fatura && t.fatura.total);
  return total > 0 && pagoFatura(t) >= total - 0.01;
}

// Último pagamento registrado da fatura. Serve só para o "pago em" do detalhe:
// a data da linha na tabela é sempre o vencimento.
function dataPagamentoFatura(t) {
  const info = estado.pagamentosFatura[String(t.id)];
  const listaPag = (info && info.pagamentos) || (t.fatura && t.fatura.pagamentos) || [];

  const dias = listaPag
    .map((p) => String((p && p.data) || '').slice(0, 10))
    .filter(Boolean)
    .sort();

  return dias.length ? dias[dias.length - 1] : '';
}

function aplicarPagamentoFatura(t, dado) {
  const bruto = dado && typeof dado === 'object' ? dado : {};
  const total = num(pegar(bruto, ['total'], 0)) || num(t.fatura && t.fatura.total);
  const pago = num(pegar(bruto, ['pago'], 0));
  const restante = num(pegar(bruto, ['restante'], Math.max(0, total - pago)));
  const quitado = Boolean(pegar(bruto, ['quitado'], total > 0 && pago >= total - 0.01));

  const pagamentos = lista(bruto, ['pagamentos', 'itens', 'dados'])
    .map((p) => ({
      id: String(pegar(p, ['id'], '') || ''),
      valor: num(pegar(p, ['valor'], 0)),
      banco_id: String(pegar(p, ['banco_id'], '') || ''),
      data: String(pegar(p, ['data_pagamento', 'data'], '') || '').slice(0, 10)
    }))
    .filter((p) => p.id || p.valor > 0 || p.data);

  estado.pagamentosFatura[String(t.id)] = { total, pago, restante, quitado, pagamentos };

  if (t.fatura) {
    t.fatura.total = total;
    t.fatura.pago = pago;
    t.fatura.pagamentos = pagamentos;
  }

  t.status = quitado ? 'realizado' : 'previsto';
}

async function carregarPagamentosFaturas(faturas) {
  estado.pagamentosFatura = {};
  if (!faturas.length) return;

  await Promise.all(faturas.map(async (t) => {
    try {
      const dado = await cartaoFaturaPagamentos(t.fatura.cartaoId, t.fatura.inicio, t.fatura.fim);
      aplicarPagamentoFatura(t, dado);
    } catch (e) {
      aplicarPagamentoFatura(t, {
        total: t.fatura.total,
        pago: t.fatura.pago,
        restante: Math.max(0, num(t.fatura.total) - num(t.fatura.pago)),
        quitado: num(t.fatura.total) > 0 && num(t.fatura.pago) >= num(t.fatura.total) - 0.01
      });
    }
  }));
}

function marcadoDe(t) {
  if (t.fatura) return faturaQuitada(t);
  if (t.responsaveis && t.responsaveis.length > 1) {
    const pago = minhaPartePaga(t);
    if (pago !== null) return pago;
  }
  return ehRealizado(t.status);
}

function rotuloAlternar(t, marcado) {
  if (t.fatura) return marcado ? 'Fatura quitada' : 'Pagar a fatura';
  if (t.responsaveis && t.responsaveis.length > 1) {
    return marcado ? 'Desfazer o pagamento da minha parte' : 'Pagar a minha parte';
  }
  return marcado ? 'Marcar como previsto' : 'Marcar como realizado';
}

// Regra do selo:
// switch ligado + responsável único = Finalizado
// switch ligado + vários responsáveis = Em aberto até todos quitarem
function seloPagamento(t) {
  if (t.fatura) {
    const total = num(t.fatura.total);
    const pago = pagoFatura(t);

    if (total > 0 && pago >= total - 0.01) {
      return '<span class="status-pagamento status-pagamento--pago">Finalizado</span>';
    }
    if (pago > 0) {
      return '<span class="status-pagamento status-pagamento--parcial">Pago ' +
        brl(pago) + ' de ' + brl(total) + '</span>';
    }
    return '<span class="status-pagamento status-pagamento--em_aberto">Em aberto</span>';
  }

  const multi = t.responsaveis && t.responsaveis.length > 1;
  const marcado = marcadoDe(t);

  if (!multi) {
    return marcado
      ? '<span class="status-pagamento status-pagamento--pago">Finalizado</span>'
      : '<span class="status-pagamento status-pagamento--em_aberto">Em aberto</span>';
  }

  const q = quitacaoDe(t);
  if (q && q.quitado) {
    return '<span class="status-pagamento status-pagamento--pago">Finalizado</span>';
  }

  const info = pagamentoDe(t);
  const pago = info ? num(info.pago) : 0;
  const parte = info ? num(info.minha_parte) : 0;

  if (marcado) {
    return '<span class="status-pagamento status-pagamento--parcial">Sua parte paga</span>';
  }

  if (pago > 0 && parte > 0) {
    return '<span class="status-pagamento status-pagamento--parcial">Pago ' + brl(pago) + ' de ' + brl(parte) + '</span>';
  }

  return '<span class="status-pagamento status-pagamento--em_aberto">Em aberto</span>';
}

async function carregarPagamentos(itens) {
  const ids = (itens || []).map((t) => t.id).filter(Boolean);

  if (!ids.length) {
    estado.pagamentos = {};
    estado.quitacoes = {};
    return;
  }

  const tarefas = [];

  if (window.Pagamentos && typeof window.Pagamentos.statusPagamento === 'function') {
    tarefas.push(
      window.Pagamentos.statusPagamento(ids).then((r) => { estado.pagamentos = r || {}; })
    );
  } else {
    estado.pagamentos = {};
  }

  if (window.Pagamentos && typeof window.Pagamentos.quitacoes === 'function') {
    tarefas.push(
      window.Pagamentos.quitacoes(ids).then((r) => { estado.quitacoes = r || {}; })
    );
  } else {
    estado.quitacoes = {};
  }

  await Promise.all(tarefas);
}

function valorCelula(t) {
  try {
    const minha = Math.abs(num(t.valor));
    const total = Math.abs(num(t.valorTotal)) || minha;
    const responsaveis = Array.isArray(t.responsaveis) ? t.responsaveis : [];
    const multi = responsaveis.length > 1;
    const v = multi ? total : minha;

    const classe = t.tipo === 'receita'
      ? 'lanc-valor--pos'
      : t.tipo === 'transferencia'
        ? 'lanc-valor--neutro'
        : 'lanc-valor--neg';
    const sinal = t.tipo === 'receita' ? '+ ' : t.tipo === 'transferencia' ? '' : '- ';

    const principal = '<span class="lanc-valor ' + classe + '">' + sinal + brl(v) + '</span>';

    const selo = seloPagamento(t);
    const marca = selo ? '<span class="lanc-selo">' + selo + '</span>' : '';

    if (t.fatura && typeof t.fatura === 'object') {
      const totalFatura = num(t.fatura.total);
      const pago = num(pagoFatura(t));
      const linha = pago > 0 && totalFatura > 0 && pago < totalFatura - 0.01
        ? '<span class="lanc-parte">Pago ' + brl(pago) + ' de ' + brl(totalFatura) + '</span>'
        : '';
      return principal + linha + marca;
    }

    const parte = minhaParteCelula(t);
    if (parte !== null && parte !== undefined && Number.isFinite(Number(parte))) {
      return principal + '<span class="lanc-parte">Sua parte ' + brl(parte) + '</span>' + marca;
    }

    if (responsaveis.length > 1) {
      return principal + '<span class="lanc-parte">' + responsaveis.length + ' responsáveis</span>' + marca;
    }

    return principal + marca;
  } catch (e) {
    console.error('[transferencias] valorCelula', e, t);
    return '<span class="lanc-valor">' + brl(num(t && t.valor)) + '</span>';
  }
}

function valorCartao(t) {
  try {
    const minha = Math.abs(num(t.valor));
    const total = Math.abs(num(t.valorTotal)) || minha;
    const responsaveis = Array.isArray(t.responsaveis) ? t.responsaveis : [];
    const multi = responsaveis.length > 1;
    const v = multi ? total : minha;

    const classe = t.tipo === 'receita'
      ? 'lanc-valor--pos'
      : t.tipo === 'transferencia'
        ? 'lanc-valor--neutro'
        : 'lanc-valor--neg';
    const sinal = t.tipo === 'receita' ? '+ ' : t.tipo === 'transferencia' ? '' : '- ';

    return '<span class="lanc-cartao__valor lanc-valor ' + classe + '">' +
      sinal + brl(v) + '</span>';
  } catch (e) {
    console.error('[transferencias] valorCartao', e, t);
    return '<span class="lanc-cartao__valor lanc-valor">' + brl(num(t && t.valor)) + '</span>';
  }
}

/* ==== ações da linha ==== */

const ICONE_ACAO = {
  ver: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  editar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  excluir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>'
};

function acoesHtml(t) {
  const id = esc(t && t.id ? t.id : '');
  const ocupado = Boolean(t) && estado.ocupado === t.id;
  const trava = ocupado ? ' disabled' : '';

  const ver = '<button class="btn-acao" type="button" data-acao="ver" data-id="' + id +
    '" title="Ver detalhe" aria-label="Ver detalhe"' + trava + '>' +
    ICONE_ACAO.ver + '</button>';

  if (t && t.fatura) {
    return '<span class="lanc-acoes">' + ver + '</span>';
  }

  const editar = '<button class="btn-acao" type="button" data-acao="editar" data-id="' + id +
    '" title="Editar" aria-label="Editar"' + trava + '>' +
    ICONE_ACAO.editar + '</button>';

  const excluir = '<button class="btn-acao btn-acao--perigo" type="button" data-acao="excluir" data-id="' + id +
    '" title="Excluir" aria-label="Excluir"' + trava + '>' +
    ICONE_ACAO.excluir + '</button>';

  return '<span class="lanc-acoes">' + ver + editar + excluir + '</span>';
}

function cartaoHtml(t) {
  const marcado = marcadoDe(t);
  const ocupado = estado.ocupado === t.id;
  const parte = minhaParteCelula(t);
  const selo = seloPagamento(t);

  const conta = t.tipo === 'transferencia' && t.destino.nome
    ? esc(t.banco.nome || '—') + ' → ' + esc(t.destino.nome)
    : esc(t.banco.nome || '—');

  const categoria = t.categoria
    ? '<span class="lanc-cat">' +
        '<span class="lanc-cat__icone">' + esc(iconeCategoria(t.categoria)) + '</span>' +
        esc(rotuloCategoria(t.categoria)) +
      '</span>'
    : '<span class="lanc-cartao__tipo">' + esc(rotuloTipo(t.tipo)) + '</span>';

  const rodape = t.fatura
    ? 'Pago ' + brl(pagoFatura(t)) + ' de ' + brl(num(t.fatura.total))
    : parte !== null
      ? 'Sua parte ' + brl(parte)
      : (t.responsaveis.length > 1 ? t.responsaveis.length + ' responsáveis' : '');

  return `
    <tr class="lanc-card${ocupado ? ' lanc-linha--ocupada' : ''}">
      <td colspan="7">
        <article class="lanc-cartao">
          <div class="lanc-cartao__topo">
            <button class="switch" type="button" data-acao="status" data-id="${esc(t.id)}"
              aria-checked="${marcado ? 'true' : 'false'}" aria-label="${rotuloAlternar(t, marcado)}"${ocupado ? ' disabled' : ''}>
              <span class="switch__bolinha"></span>
            </button>
            <span class="lanc-cartao__data">${esc(brDataCurta(t.data) || '—')}</span>
            ${valorCartao(t)}
          </div>

          <p class="lanc-cartao__titulo">${esc(t.descricao || rotuloTipo(t.tipo))}</p>

          <p class="lanc-cartao__meta">
            ${categoria}
            <span class="lanc-cartao__sep">·</span>
            <span class="lanc-cartao__conta">${conta}</span>
          </p>

          <div class="lanc-cartao__pe">
            ${avataresPessoaHtml(t.responsaveis)}
            <span class="lanc-cartao__parte">${rodape}${selo}</span>
            <span class="lanc-cartao__acoes">${acoesHtml(t)}</span>
          </div>
        </article>
      </td>
    </tr>`;
}

function modoCartoes() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(max-width: 720px)').matches
    : false;
}

function linhaHtml(t) {
  const marcado = marcadoDe(t);
  const ocupado = estado.ocupado === t.id;

  return `
    <tr data-linha="${esc(t.id)}"${ocupado ? ' class="lanc-linha--ocupada"' : ''}>
      <td class="col-status">
        <button class="switch" type="button" role="switch"
          aria-checked="${marcado}" data-acao="status" data-id="${esc(t.id)}"
          title="${rotuloAlternar(t, marcado)}"
          aria-label="${rotuloAlternar(t, marcado)}"
          ${ocupado ? 'disabled' : ''}>
          <span class="switch__bolinha"></span>
        </button>
      </td>
      <td class="col-data">${esc(brDataCurta(t.data) || '—')}</td>
      <td class="col-desc">
        <span class="celula-titulo">${esc(t.descricao || rotuloTipo(t.tipo))}</span>
        ${bancoCelula(t)}
      </td>
      <td class="col-cat">${categoriaCelula(t)}</td>
      <td class="col-resp">${responsavelCelula(t)}</td>
      <td class="num col-valor">${valorCelula(t)}</td>
      <td class="col-acoes">${acoesHtml(t)}</td>
    </tr>`;
}

/* ==== faturas de cartão ==== */

// Vencimento real da fatura. Quando o dia de vencimento do cartão é conhecido
// (configuração ou inferido dos próprios ciclos), ele manda: o vencimento é
// o dia do cartão aplicado depois do fechamento. O valor da RPC só vale
// quando não há dia conhecido — era ele que trazia o mês errado quando o SQL
// antigo devolvia o vencimento de outra fatura para o ciclo aberto.
function vencimentoDe(ciclo, cartao) {
  const bruto = String((ciclo && ciclo.vencimento) || '').slice(0, 10);
  const fim = String((ciclo && ciclo.fim) || '').slice(0, 10);
  const dia = cartao ? num(cartao.diaVencimento) : 0;

  if (!fim) return bruto || fim;

  if (dia > 0) {
    const p = fim.split('-');
    const ano = Number(p[0]);
    const mes = Number(p[1]);
    const diaFim = Number(p[2]);

    if (Number.isFinite(ano) && Number.isFinite(mes) && Number.isFinite(diaFim)) {
      // Vence no mesmo mês quando o dia do vencimento é maior que o do
      // fechamento; caso contrário, no mês seguinte.
      let alvoAno = ano;
      let alvoMes = mes - 1;
      if (dia <= diaFim) {
        alvoMes += 1;
        if (alvoMes > 11) { alvoMes = 0; alvoAno += 1; }
      }

      const ultimo = new Date(alvoAno, alvoMes + 1, 0).getDate();
      const d = Math.min(Math.max(Math.trunc(dia), 1), ultimo);
      return iso(new Date(alvoAno, alvoMes, d));
    }
  }

  if (bruto && bruto > fim) return bruto;
  return bruto || fim;
}

// Descobre o dia de vencimento quando a listagem de cartões não traz
// dia_vencimento: procura nos próprios ciclos do cartão um vencimento válido
// (depois do fechamento) e usa o dia dele. O ciclo fechado anterior costuma
// ter o vencimento certo, e é ele que informa o dia (15 no caso do PICPAY).
function inferirDiaVencimento(pares) {
  for (let i = 0; i < pares.length; i += 1) {
    const f = (pares[i] && pares[i].f) || {};
    const bruto = String(pegar(f, ['vencimento'], '') || '').slice(0, 10);
    const fim = String(pegar(f, ['fim'], '') || '').slice(0, 10);
    if (bruto && fim && bruto > fim) return Number(bruto.slice(8, 10));
  }
  return 0;
}

// O rótulo segue o mês do vencimento: compras de novembro com vencimento em
// dezembro aparecem como "Fatura Dezembro 2026".
function rotuloFatura(venc) {
  const p = String(venc || '').slice(0, 10).split('-');
  if (p.length < 3) return 'Fatura do ciclo';
  const nome = MESES[Number(p[1]) - 1] || '';
  return 'Fatura ' + capitalizar(nome) + ' ' + p[0];
}

// Faturas montadas a partir de app_cartao_faturas: não dependem de cartao_id
// no retorno de web_listar_transacoes, que era o que zerava a lista.
async function carregarFaturas() {
  estado.faturas = [];

  let cartoes = [];

  try {
    const dado = await cartoesListar();
    cartoes = lista(dado, ['cartoes', 'itens', 'dados'])
      .map((c) => ({
        id: String(pegar(c, ['id', 'cartao_id'], '') || ''),
        nome: String(pegar(c, ['nome', 'apelido', 'name'], 'Cartão') || 'Cartão'),
        bandeira: String(pegar(c, ['bandeira'], '') || ''),
        cor: String(pegar(c, ['cor'], '') || ''),
        icone: String(pegar(c, ['icone'], '') || ''),
        logo: caminhoLogo(pegar(c, ['logo', 'logo_url'], '') || ''),
        diaVencimento: num(pegar(c, ['dia_vencimento', 'diaVencimento', 'dia_venc', 'vencimento_dia'], 0))
      }))
      .filter((c) => c.id);
  } catch (e) {
    return;
  }

  if (!cartoes.length) return;

  const porCartao = await Promise.all(cartoes.map(async (c) => {
    try {
      const dado = await cartaoFaturas(c.id, 12);
      return lista(dado, ['faturas', 'itens', 'dados']).map((f) => ({ c, f }));
    } catch (e) {
      return [];
    }
  }));

  const saida = [];

  porCartao.forEach((pares) => {
    if (!pares.length) return;

    // O dia de vencimento vem da configuração do cartão; sem configuração,
    // é inferido dos próprios ciclos. É ele que define o mês do rótulo.
    const dia = num(pares[0].c.diaVencimento) || inferirDiaVencimento(pares);

    pares.forEach(({ c, f }) => {
      const inicio = String(pegar(f, ['inicio'], '') || '').slice(0, 10);
      const fim = String(pegar(f, ['fim'], '') || '').slice(0, 10);
      const bruto = String(pegar(f, ['vencimento'], '') || '').slice(0, 10);
      const total = num(pegar(f, ['total'], 0));
      const pago = num(pegar(f, ['pago'], 0));
      const quantidade = num(pegar(f, ['quantidade'], 0));
      // Referência do ciclo ('YYYY-MM'): a RPC devolve em "ref" (e pode
      // trazer "fatura_ref"). É ela que liga a fatura aos lançamentos que
      // apontam para o mês dela via p_fatura_ref.
      const refFatura = String(pegar(f, ['fatura_ref'], '') ||
                               pegar(f, ['ref'], '') || '').slice(0, 7);

      if (!inicio || !fim) return;
      if (!(total > 0) && !(quantidade > 0)) return;

      const venc = vencimentoDe({ inicio, fim, vencimento: bruto }, { diaVencimento: dia });
      if (!venc) return;

      const rotulo = rotuloFatura(venc);

      saida.push({
        id: 'fatura:' + c.id + '|' + inicio,
        data: venc,
        descricao: rotulo + ' (' + c.nome + ')',
        tipo: 'fatura',
        status: total > 0 && pago >= total - 0.01 ? 'realizado' : 'previsto',
        valor: total,
        categoria: '',
        subcategoria: '',
        cartao_id: c.id,
        cartao_nome: c.nome,
        banco: { id: '', nome: c.nome, logo: c.logo, icone: c.icone || '💳', cor: c.cor },
        destino: { id: '', nome: '', logo: '', icone: '', cor: '' },
        responsaveis: [],
        responsavel: null,
        fatura: {
          cartaoId: c.id,
          cartaoNome: c.nome,
          ref: refFatura,
          inicio,
          fim,
          vencimento: venc,
          rotulo,
          total,
          pago,
          quantidade,
          pagamentos: [],
          itens: []
        }
      });
    });
  });

  estado.faturas = saida;

  await carregarPagamentosFaturas(saida);

  // A data da linha permanece o vencimento: pagar ou desfazer pagamento não
  // move a fatura de lugar. O dia do pagamento fica só no detalhe.
  saida.forEach((t) => {
    t.data = t.fatura.vencimento;
  });
}

/* ==== barra de filtros (nível da página) ==== */

const TIPOS = [
  ['', 'Todos os tipos'],
  ['receita', 'Receitas'],
  ['despesa', 'Despesas'],
  ['transferencia', 'Transferências'],
  ['fatura', 'Faturas']
];

const ORDENS = [
  ['data-desc', 'Data (mais recente)'],
  ['data-asc', 'Data (mais antiga)'],
  ['valor-desc', 'Valor (maior)'],
  ['valor-asc', 'Valor (menor)']
];

function opcoesFixas(pares, atual) {
  return pares.map((p) =>
    '<option value="' + esc(p[0]) + '"' + (atual === p[0] ? ' selected' : '') + '>' +
    esc(p[1]) + '</option>').join('');
}

/* ---- botão "Filtros": barra ocultável ---- */

// Estado da barra: no celular ela começa oculta, no desktop visível.
// A escolha do usuário vale para a sessão inteira (troca de mês e de aba).
const CHAVE_FILTROS_ABERTOS = 'sd.filtros.lanc.abertos.v1';
const LIMITE_MOBILE_FILTROS = 768;

function telaMobileFiltros() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(max-width: ' + LIMITE_MOBILE_FILTROS + 'px)').matches
    : false;
}

function filtrosAbertos() {
  try {
    const bruto = window.sessionStorage.getItem(CHAVE_FILTROS_ABERTOS);
    if (bruto === '1') return true;
    if (bruto === '0') return false;
  } catch (e) {
    /* storage bloqueado: segue o padrão da tela */
  }
  return !telaMobileFiltros();
}

function salvarFiltrosAbertos(aberto) {
  try {
    window.sessionStorage.setItem(CHAVE_FILTROS_ABERTOS, aberto ? '1' : '0');
  } catch (e) {
    /* storage bloqueado: só não persiste */
  }
}

function alternarFiltrosBarra(forcar) {
  const barra = document.querySelector('[data-lanc-filtros-barra]');
  if (!barra) return;

  const botao = document.querySelector('[data-lanc-filtros-toggle]');
  const visivel = typeof forcar === 'boolean' ? forcar : barra.hidden;

  barra.hidden = !visivel;
  if (botao) botao.setAttribute('aria-expanded', visivel ? 'true' : 'false');

  salvarFiltrosAbertos(visivel);
}

// O botão fica adjacente à barra, sem embrulhá-la: o CSS original da
// .filtros-barra segue valendo sem nenhuma regressão de layout.
export function filtrosLancamentosHtml() {
  const aberto = filtrosAbertos();

  return `
    <button class="filtros-toggle" type="button" data-lanc-filtros-toggle
      aria-expanded="${aberto ? 'true' : 'false'}" aria-controls="lanc-filtros-barra">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
      <span>Filtros</span>
    </button>
    <div class="filtros-barra" id="lanc-filtros-barra" data-lanc-filtros-barra${aberto ? '' : ' hidden'}>
      <label class="busca">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" data-lanc-busca placeholder="Buscar por descrição, banco ou valor" value="${esc(estado.busca)}" autocomplete="off">
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Tipo</span>
        <select data-lanc-tipo>${opcoesFixas(TIPOS, estado.tipo)}</select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Status</span>
        <select data-lanc-status><option value="">Todos os status</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Categoria</span>
        <select data-lanc-categoria><option value="">Todas as categorias</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Subcategoria</span>
        <select data-lanc-subcategoria><option value="">Todas as subcategorias</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Responsável</span>
        <select data-lanc-responsavel><option value="">Todos</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Conta</span>
        <select data-lanc-banco><option value="">Todas as contas</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Ordenar</span>
        <select data-lanc-ordem>${opcoesFixas(ORDENS, estado.ordem)}</select>
      </label>
      <button class="btn-limpar" type="button" data-lanc-limpar>Limpar filtros</button>
    </div>`;
}

// Sincroniza o seletor de Conta da barra com o filtro de Banco da página.
export function definirBancoFiltro(id) {
  estado.banco = id ? String(id) : '';
  const sel = document.querySelector('[data-lanc-banco]');
  if (sel) sel.value = estado.banco;
}

function aplicar() {
  estado.pagina = 1;
  pintarTabela();
}

export function ligarFiltrosLancamentos(container, opcoes) {
  if (!container || container.dataset.ligado === '1') return;
  container.dataset.ligado = '1';

  const aoBanco = opcoes && typeof opcoes.onBanco === 'function' ? opcoes.onBanco : null;

  container.addEventListener('input', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo || !alvo.matches('[data-lanc-busca]')) return;
    estado.busca = alvo.value;
    aplicar();
  });

  // Botão dispara click, não change: a navegação de período tem de ficar aqui.
  container.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.closest('[data-lanc-filtros-toggle]')) {
      ev.preventDefault();
      ev.__lancFiltros = true;
      alternarFiltrosBarra();
      return;
    }

    if (!alvo.closest('[data-lanc-limpar]')) return;

    ev.preventDefault();
    estado.busca = '';
    estado.tipo = '';
    estado.status = '';
    estado.categoria = '';
    estado.subcategoria = '';
    estado.responsavel = '';
    estado.banco = '';
    estado.ordem = 'data-desc';

    const busca = container.querySelector('[data-lanc-busca]');
    if (busca) busca.value = '';
    const tipo = container.querySelector('[data-lanc-tipo]');
    if (tipo) tipo.value = '';
    const ordem = container.querySelector('[data-lanc-ordem]');
    if (ordem) ordem.value = 'data-desc';
    const banco = container.querySelector('[data-lanc-banco]');
    if (banco) banco.value = '';

    aplicar();
    if (aoBanco) aoBanco(null);
  });

  container.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.matches('[data-lanc-mes]')) { irParaMesChave(alvo.value); return; }
    if (alvo.matches('[data-lanc-tipo]')) { estado.tipo = alvo.value; aplicar(); return; }
    if (alvo.matches('[data-lanc-status]')) { estado.status = alvo.value; aplicar(); return; }

    if (alvo.matches('[data-lanc-categoria]')) {
      estado.categoria = alvo.value;
      estado.subcategoria = '';
      aplicar();
      return;
    }

    if (alvo.matches('[data-lanc-subcategoria]')) { estado.subcategoria = alvo.value; aplicar(); return; }
    if (alvo.matches('[data-lanc-responsavel]')) { estado.responsavel = alvo.value; aplicar(); return; }
    if (alvo.matches('[data-lanc-ordem]')) { estado.ordem = alvo.value; aplicar(); return; }

    if (alvo.matches('[data-lanc-banco]')) {
      estado.banco = alvo.value;
      aplicar();
      if (aoBanco) aoBanco(alvo.value || null);
    }
  });

  sincronizarPeriodoUI();
}

// Cabeçalho da tabela: só título, contagem e saldo. O controle de período
// existe uma única vez, no cartão principal do topo da página.
function shellHtml() {
  return `
    <div class="lanc-topo">
      <div class="transf-card__cabeca">
        <p class="eyebrow">Lançamentos</p>
        <h2 class="lanc-titulo">Transações, transferências e faturas</h2>
      </div>
      <div class="lanc-topo__dir">
        <div class="transf-topo__pills">
          <span class="pill pill--neutro" id="lanc-contagem">—</span>
          <span class="pill pill--ok" id="lanc-total">—</span>
        </div>
      </div>
    </div>
    <div class="lanc-bloco">
      <div class="tabela-wrap">
        <table class="lanc-tabela">
          <thead>
            <tr>
              <th class="col-status">Status</th>
              <th class="col-data">Data</th>
              <th class="col-desc">Descrição</th>
              <th class="col-cat">Categoria</th>
              <th class="col-resp">Responsável</th>
              <th class="num col-valor">Valor</th>
              <th class="col-acoes"></th>
            </tr>
          </thead>
          <tbody id="lanc-corpo"></tbody>
        </table>
      </div>
      <div id="lanc-rodape" class="lanc-rodape"></div>
    </div>`;
}

/* ==== filtros ==== */

// opcoes.ignorarBanco: usado nas faturas, porque compra de cartão não tem
// banco_id e o filtro de conta zeraria a lista.
function filtrarLista(itens, opcoes) {
  const termo = estado.busca.trim().toLowerCase();
  const ignorarBanco = Boolean(opcoes && opcoes.ignorarBanco);

  const saida = itens.filter((t) => {
    if (estado.tipo && t.tipo !== estado.tipo) {
      const viraFatura = estado.tipo === 'fatura' && Boolean(t.cartao_id);
      if (!viraFatura) return false;
    }
    // O status é comparado pelo rótulo: a opção "Realizado" pega também
    // "Pago", "Concluído" e todos os apelidos que caem no mesmo rótulo.
    if (estado.status && rotuloStatus(t.status) !== estado.status) return false;
    if (estado.categoria && chaveCategoria(t.categoria) !== chaveCategoria(estado.categoria)) return false;
    if (estado.subcategoria && chaveCategoria(t.subcategoria) !== chaveCategoria(estado.subcategoria)) return false;
    if (estado.responsavel && !t.responsaveis.some((r) => r.id === estado.responsavel)) return false;
    if (!ignorarBanco && estado.banco &&
      t.banco.id !== estado.banco && t.destino.id !== estado.banco) return false;
    if (!termo) return true;

    const texto = [
      t.descricao,
      rotuloCategoria(t.categoria),
      rotuloCategoria(t.subcategoria),
      rotuloTipo(t.tipo),
      t.banco.nome,
      t.destino.nome,
      t.responsaveis.map((r) => r.nome).join(' '),
      brl(t.valor),
      String(t.valor).replace('.', ','),
      brDataCurta(t.data)
    ].join(' ').toLowerCase();

    return texto.indexOf(termo) >= 0;
  });

  return ordenar(saida);
}

function filtrar() {
  return filtrarLista(estado.itens);
}

function ordenar(saida) {
  if (estado.ordem === 'data-asc') saida.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  else if (estado.ordem === 'valor-desc') saida.sort((a, b) => b.valor - a.valor);
  else if (estado.ordem === 'valor-asc') saida.sort((a, b) => a.valor - b.valor);
  else saida.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));

  return saida;
}

function dentroPeriodo(data) {
  const d = String(data || '').slice(0, 10);
  if (!d) return false;

  const ini = estado.ctx && estado.ctx.inicio ? String(estado.ctx.inicio).slice(0, 10) : '';
  const fim = estado.ctx && estado.ctx.fim ? String(estado.ctx.fim).slice(0, 10) : '';

  if (ini && d < ini) return false;
  if (fim && d > fim) return false;
  return true;
}

// Lista exibida na tabela: as faturas vêm de estado.faturas e entram no
// período pelo vencimento, que é a data da linha.
function filtrarTabela() {
  const agrupar = estado.tipo !== 'despesa' && estado.tipo !== 'receita';

  if (!agrupar) {
    let linhas = filtrarLista(estado.itens);
    if (estado.tipo) linhas = linhas.filter((t) => t.tipo === estado.tipo);
    estado.linhas = ordenar(linhas);
    return estado.linhas;
  }

  const comuns = estado.tipo === 'fatura'
    ? []
    : filtrarLista(estado.itens.filter((t) => !t.cartao_id));

  let faturas = [];
  if (estado.tipo !== 'transferencia') {
    faturas = filtrarLista(estado.faturas, { ignorarBanco: true })
      .filter((f) => dentroPeriodo(f.data));
  }

  let linhas = comuns.concat(faturas);
  if (estado.tipo) linhas = linhas.filter((t) => t.tipo === estado.tipo);

  estado.linhas = ordenar(linhas);
  return estado.linhas;
}

// Saldo da lista considerando apenas a parte do usuário logado.
// Quando as compras de cartão não vêm na listagem, a fatura entra no saldo
// apenas pelo que já foi efetivamente pago, para não contar duas vezes o
// mesmo gasto nem esconder o dinheiro que já saiu da conta.
function saldoDe(itens) {
  const marcado = temMarcacao(itens);
  const compraCartaoListada = estado.itens.some((t) => t.cartao_id);

  return itens.reduce((s, t) => {
    if (t.tipo === 'fatura') {
      if (compraCartaoListada) return s;
      return s - pagoFatura(t);
    }
    const v = minhaParte(t, marcado);
    if (t.tipo === 'receita') return s + v;
    if (t.tipo === 'transferencia') return s;
    return s - v;
  }, 0);
}

function preencherSelect(seletor, rotuloVazio, opcoes, valorAtual) {
  const el = document.querySelector(seletor);
  if (!el) return;

  el.innerHTML = ['<option value="">' + esc(rotuloVazio) + '</option>']
    .concat(opcoes.map((o) =>
      '<option value="' + esc(o.valor) + '">' + esc(o.rotulo) + '</option>'))
    .join('');

  el.value = valorAtual;
}

function atualizarOpcoes() {
  // O <option> não renderiza HTML: o ícone entra no texto da opção.
  const comIcone = (icone, rotulo) => (icone ? icone + ' ' + rotulo : rotulo);

  const vistos = (campo) => {
    const out = [];
    estado.itens.forEach((t) => {
      const item = campo(t);
      if (!item || !item.valor) return;
      if (out.some((o) => o.valor === item.valor)) return;
      out.push(item);
    });
    return out.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  };

  // Status deduplicado pelo rótulo: "pago" e "realizado" (ambos exibidos como
  // "Realizado") viram uma única opção. O value guardado é o próprio rótulo,
  // e o filtro compara pelo rótulo, então a opção pega todos os apelidos.
  const statusRotulos = [];
  estado.itens.forEach((t) => {
    if (!t.status) return;
    const rotulo = rotuloStatus(t.status);
    if (statusRotulos.some((o) => o.valor === rotulo)) return;
    statusRotulos.push({ valor: rotulo, rotulo });
  });
  statusRotulos.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));

  preencherSelect('[data-lanc-status]', 'Todos os status', statusRotulos, estado.status);

  preencherSelect('[data-lanc-categoria]', 'Todas as categorias',
    vistos((t) => (t.categoria
      ? {
          valor: t.categoria,
          rotulo: comIcone(iconeCategoria(t.categoria), rotuloCategoria(t.categoria))
        }
      : null)),
    estado.categoria);

  // A subcategoria só existe dentro de uma categoria: sem categoria escolhida
  // a lista fica vazia e o seletor desabilitado. A comparação usa
  // chaveCategoria() para não depender de acento, caixa, espaço ou "_".
  const listaSubs = [];

  if (estado.categoria) {
    const alvo = chaveCategoria(estado.categoria);

    estado.itens.forEach((t) => {
      if (!t.subcategoria) return;
      if (chaveCategoria(t.categoria) !== alvo) return;
      if (listaSubs.some((o) => chaveCategoria(o.valor) === chaveCategoria(t.subcategoria))) return;
      listaSubs.push({
        valor: t.subcategoria,
        rotulo: comIcone(iconeCategoria(t.subcategoria), rotuloCategoria(t.subcategoria))
      });
    });
  }

  listaSubs.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));

  // Uma subcategoria que não pertence mais à categoria escolhida é descartada
  // aqui, antes de filtrarTabela(), para não zerar a lista silenciosamente.
  const achado = listaSubs.find((o) => chaveCategoria(o.valor) === chaveCategoria(estado.subcategoria));
  const atualSub = achado ? achado.valor : '';
  estado.subcategoria = atualSub;

  preencherSelect('[data-lanc-subcategoria]',
    estado.categoria ? 'Todas as subcategorias' : 'Escolha uma categoria',
    listaSubs, atualSub);

  const selSub = document.querySelector('[data-lanc-subcategoria]');
  if (selSub) selSub.disabled = !estado.categoria || !listaSubs.length;

  const pessoas = [];
  estado.itens.forEach((t) => {
    t.responsaveis.forEach((r) => {
      if (!r.id) return;
      if (pessoas.some((o) => o.valor === r.id)) return;
      pessoas.push({ valor: r.id, rotulo: r.nome || 'Membro #' + r.id });
    });
  });
  pessoas.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));

  preencherSelect('[data-lanc-responsavel]', 'Todos', pessoas, estado.responsavel);

  const contas = [];
  estado.itens.forEach((t) => {
    [t.banco, t.destino].forEach((b) => {
      if (!b || !b.id) return;
      if (contas.some((o) => o.valor === b.id)) return;
      contas.push({ valor: b.id, rotulo: b.nome || 'Conta' });
    });
  });
  contas.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));

  preencherSelect('[data-lanc-banco]', 'Todas as contas', contas, estado.banco);
}

/* ==== formulário: categoria e subcategoria condicionadas ==== */

const ROTULO_SEM_CATEGORIA = 'Sem categoria';
const ROTULO_SEM_SUBCATEGORIA = 'Sem subcategoria';

const SEL_CAT_FORM = ['[data-form-categoria]', '[data-lanc-categoria-form]', 'select[name="categoria"]', '#form-categoria'];
const SEL_SUB_FORM = ['[data-form-subcategoria]', '[data-lanc-subcategoria-form]', 'select[name="subcategoria"]', '#form-subcategoria'];

// Chaves aceitas para o id de uma categoria, de uma subcategoria e do vínculo
// dela com a categoria dona.
const CHAVES_ID_CAT = ['id', 'categoria_id', 'cat_id', 'codigo', 'code', 'slug', 'key', 'chave', 'uuid'];
const CHAVES_ID_SUB = ['id', 'subcategoria_id', 'sub_id', 'codigo', 'code', 'slug', 'key', 'chave', 'uuid'];
const CHAVES_PAI = ['categoria_id', 'cat_id', 'pai_id', 'parent_id', 'categoria_pai_id', 'id_categoria', 'categoria'];

function idDe(obj, chaves) {
  if (!obj || typeof obj !== 'object') return '';
  return escalar(pegar(obj, chaves, ''));
}

// Localiza um select pelo texto do rótulo. É a rede de segurança para quando
// o formulario.js usa um atributo que não está nas listas acima: sem isso o
// código não achava o campo e a lista nunca era preenchida.
function acharSelectPorRotulo(raiz, texto) {
  if (!raiz) return null;

  const alvo = normalizarNome(texto);
  const labels = Array.from(raiz.querySelectorAll('label'));

  const controle = (lb) => {
    const dentro = lb.querySelector('select');
    if (dentro) return dentro;

    const id = lb.getAttribute('for');
    if (!id) return null;

    const el = raiz.querySelector('[id="' + String(id).replace(/"/g, '\\"') + '"]');
    return el && el.tagName === 'SELECT' ? el : null;
  };

  // Primeiro o rótulo exato, para "Categoria" não casar com "Subcategoria".
  for (let i = 0; i < labels.length; i += 1) {
    if (normalizarNome(labels[i].textContent) !== alvo) continue;
    const el = controle(labels[i]);
    if (el) return el;
  }

  for (let i = 0; i < labels.length; i += 1) {
    if (normalizarNome(labels[i].textContent).indexOf(alvo) < 0) continue;
    const el = controle(labels[i]);
    if (el) return el;
  }

  const sels = Array.from(raiz.querySelectorAll('select'));
  for (let i = 0; i < sels.length; i += 1) {
    const nome = normalizarNome(sels[i].getAttribute('name') || '');
    const id = normalizarNome(sels[i].id || '');
    if (nome.indexOf(alvo) >= 0 || id.indexOf(alvo) >= 0) return sels[i];
  }

  return null;
}

// Procura primeiro dentro do modal do formulário, para não confundir com os
// seletores da barra de filtros, que têm atributos parecidos.
function acharSelect(chaves, rotulo) {
  const raiz = document.getElementById('form-transacao');

  if (raiz) {
    for (let i = 0; i < chaves.length; i += 1) {
      const el = raiz.querySelector(chaves[i]);
      if (el) return el;
    }

    const porRotulo = acharSelectPorRotulo(raiz, rotulo);
    if (porRotulo) return porRotulo;
  }

  for (let i = 0; i < chaves.length; i += 1) {
    const el = document.querySelector(chaves[i]);
    if (el) return el;
  }

  return null;
}

function acharCategoriaSelect() {
  return acharSelect(SEL_CAT_FORM, 'Categoria');
}

function acharSubcategoriaSelect() {
  return acharSelect(SEL_SUB_FORM, 'Subcategoria');
}

function opcao(valor, rotulo, selecionado) {
  const o = document.createElement('option');
  o.value = valor;
  o.textContent = rotulo;
  if (selecionado) o.selected = true;
  return o;
}

// Trava de escrita: o MutationObserver do próprio select dispara com as nossas
// alterações. A flag é liberada no próximo tick, depois que os microtasks do
// observer já rodaram, então a escrita nunca se realimenta. Se uma repintura
// chega enquanto a trava está ativa, ela é ENFILEIRADA em vez de descartada —
// descartar era o que fazia a lista ficar vazia quando a árvore chegava
// durante uma escrita.
let escrevendoForm = false;
let pendenteForm = false;

function comTrava(fn) {
  if (escrevendoForm) {
    pendenteForm = true;
    return;
  }

  escrevendoForm = true;

  try {
    fn();
  } finally {
    setTimeout(() => {
      escrevendoForm = false;

      if (pendenteForm) {
        pendenteForm = false;
        comTrava(() => {
          preencherCategoriasForm();
          preencherSubcategoriasForm();
        });
      }
    }, 0);
  }
}

/* ---- árvore de categorias: fonte real das subcategorias ---- */

let arvoreCategorias = null;
let arvorePromessa = null;
let arvoreUltimaTentativa = 0;
let arvoreAvisada = false;

// Espera entre tentativas quando a árvore vem vazia. Um resultado vazio NUNCA
// é cacheado para sempre: era isso que congelava a lista em "Sem subcategoria".
const ARVORE_ESPERA = 4000;

function textoDe(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object') {
    return String(pegar(v, [
      'nome', 'name', 'titulo', 'title', 'label', 'rotulo', 'valor', 'value',
      'categoria', 'subcategoria', 'descricao'
    ], '') || '').trim();
  }
  return '';
}

// Ícone declarado no próprio nó ("icon" no categorias.json).
function iconeDe(no) {
  if (!no || typeof no !== 'object') return '';
  return String(pegar(no, ['icon', 'icone', 'emoji', 'icone_nome'], '') || '');
}

// Slug vira rótulo legível: "rendimentos_do_trabalho_assalariado" →
// "Rendimentos do trabalho assalariado". chaveCategoria() continua casando
// o rótulo com o slug, então o id segue sendo a chave de comparação.
function humanizarSlug(chave) {
  const s = String(chave === null || chave === undefined ? '' : chave)
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Subcategorias de um nó, já com id e com o id da categoria dona.
function subcategoriasDe(no, catId) {
  const bruto = pegar(no, [
    'subcategorias', 'subs', 'filhos', 'children', 'itens', 'subcategoria', 'sub'
  ], null);

  if (!bruto) return [];

  const arr = Array.isArray(bruto) ? bruto : [bruto];
  const out = [];

  arr.forEach((s) => {
    const nome = textoDe(s);
    if (!nome) return;

    const id = idDe(s, CHAVES_ID_SUB) || nome;
    const pai = idDe(s, CHAVES_PAI) || catId || '';

    out.push({ id, nome, categoriaId: String(pai), icone: iconeDe(s) });
  });

  return out;
}

function noDe(no) {
  if (!no) return null;
  const nome = textoDe(no);
  if (!nome) return null;

  const id = idDe(no, CHAVES_ID_CAT) || nome;
  return { id, nome, icone: iconeDe(no), subcategorias: subcategoriasDe(no, id) };
}

// Um mapa { slug: { icon, subcategorias: [...] } } vira uma lista de nós.
// É o formato de categorias.json: cada grupo (receitas/despesas) guarda as
// categorias dentro de "categorias", com o slug como chave e as subcategorias
// como lista de textos.
function categoriasDeMapa(mapa) {
  const out = [];
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) return out;

  Object.keys(mapa).forEach((chave) => {
    const v = mapa[chave];
    if (!v) return;

    if (Array.isArray(v)) {
      const subs = v.map((s) => {
        const nome = textoDe(s);
        if (!nome) return null;
        return { id: idDe(s, CHAVES_ID_SUB) || nome, nome, categoriaId: chave, icone: iconeDe(s) };
      }).filter(Boolean);

      if (subs.length) {
        out.push({ id: chave, nome: humanizarSlug(chave), icone: '', subcategorias: subs });
      }
      return;
    }

    if (typeof v === 'object') {
      const id = idDe(v, CHAVES_ID_CAT) || chave;
      const nome = textoDe(v) || humanizarSlug(chave);
      const subs = subcategoriasDe(v, id);
      if (subs.length) out.push({ id, nome, icone: iconeDe(v), subcategorias: subs });
    }
  });

  return out;
}

// Uma lista plana de subcategorias na raiz é distribuída para a categoria
// dona, casando pelo categoria_id. É o que permite filtrar a lista pelo id.
function distribuirSubs(categorias, raiz) {
  const flat = pegar(raiz, ['subcategorias', 'subs'], null);
  if (!Array.isArray(flat) || !flat.length) return categorias;

  flat.forEach((s) => {
    const nome = textoDe(s);
    if (!nome) return;

    const id = idDe(s, CHAVES_ID_SUB) || nome;
    const pai = idDe(s, CHAVES_PAI);
    if (!pai) return;

    const alvo = categorias.find((c) =>
      chaveCategoria(c.id) === chaveCategoria(pai) ||
      chaveCategoria(c.nome) === chaveCategoria(pai));

    if (!alvo) return;
    if (alvo.subcategorias.some((x) => chaveCategoria(x.nome) === chaveCategoria(nome))) return;

    alvo.subcategorias.push({ id, nome, categoriaId: alvo.id, icone: iconeDe(s) });
  });

  return categorias;
}

// Aceita quatro formatos:
//   [ { id, nome, subcategorias: [...] }, ... ]
//   { categorias: [ ... ], subcategorias: [ { categoria_id, ... } ] }
//   { categorias: { slug: { icon, subcategorias: [...] } } }
//   { receitas: { icon, categorias: {...} }, despesas: { icon, categorias: {...} } }
//   { "Alimentação": ["Mercado", ...], "Transporte": { id, nome, subs: [...] } }
function normalizarArvore(dado) {
  if (!dado) return [];

  if (Array.isArray(dado)) {
    return dado.map(noDe).filter(Boolean);
  }

  if (typeof dado !== 'object') return [];

  const direto = pegar(dado, ['categorias', 'arvore', 'tree', 'itens', 'dados', 'lista'], null);

  if (Array.isArray(direto)) {
    return distribuirSubs(direto.map(noDe).filter(Boolean), dado);
  }

  // { categorias: { slug: {...} } }
  if (direto && typeof direto === 'object') {
    const doMapa = categoriasDeMapa(direto);
    if (doMapa.length) return doMapa;
  }

  const saida = [];

  Object.keys(dado).forEach((chave) => {
    const v = dado[chave];
    if (!v || typeof v === 'object') return;

    // Grupo: { receitas: { icon, categorias: { slug: {...} } } }
    const grupo = pegar(v, ['categorias', 'arvore', 'tree'], null);

    if (Array.isArray(grupo)) {
      grupo.map(noDe).filter(Boolean).forEach((c) => saida.push(c));
      return;
    }

    if (grupo && typeof grupo === 'object') {
      categoriasDeMapa(grupo).forEach((c) => saida.push(c));
      return;
    }

    if (Array.isArray(v)) {
      const subs = v.map((s) => {
        const nome = textoDe(s);
        if (!nome) return null;
        return { id: idDe(s, CHAVES_ID_SUB) || nome, nome, categoriaId: chave, icone: iconeDe(s) };
      }).filter(Boolean);

      if (subs.length) {
        saida.push({ id: chave, nome: humanizarSlug(chave), icone: '', subcategorias: subs });
      }
      return;
    }

    const nome = textoDe(v) || humanizarSlug(chave);
    const id = idDe(v, CHAVES_ID_CAT) || chave;
    const subs = subcategoriasDe(v, id);
    if (subs.length) saida.push({ id, nome, icone: iconeDe(v), subcategorias: subs });
  });

  return saida;
}

function acharArvoreNoModulo(mod) {
  if (!mod) return [];

  const nomes = Object.keys(mod);

  for (let i = 0; i < nomes.length; i += 1) {
    let v;
    try { v = mod[nomes[i]]; } catch (e) { continue; }
    if (!v) continue;

    const arvore = normalizarArvore(v);
    if (arvore.length && arvore.some((c) => c.subcategorias.length)) return arvore;
  }

  return [];
}

const CAMINHOS_JSON = [
  'categorias.json',
  './categorias.json',
  '/categorias.json',
  'data/categorias.json',
  './data/categorias.json',
  '/data/categorias.json',
  'public/data/categorias.json',
  '/public/data/categorias.json',
  'public/categorias.json',
  '/public/categorias.json',
  '../categorias.json'
];

async function carregarArvore(forcar) {
  if (arvoreCategorias && arvoreCategorias.length) return arvoreCategorias;
  if (arvorePromessa) return arvorePromessa;

  const agora = Date.now();
  if (!forcar && arvoreUltimaTentativa && (agora - arvoreUltimaTentativa) < ARVORE_ESPERA) {
    return arvoreCategorias || [];
  }

  arvoreUltimaTentativa = agora;

  arvorePromessa = (async () => {
    let achada = [];

    // 1) Supabase: fonte primária. Uma requisição devolve a árvore inteira,
    // já com os ids compostos (categoria__slug) que o formulário usa.
    try {
      const mod = await import('./categorias-supabase.js');
      if (mod && typeof mod.carregarArvoreSupabase === 'function') {
        achada = normalizarArvore(await mod.carregarArvoreSupabase(forcar));
      }
    } catch (e) {
      achada = [];
    }

    // 2) presets.js: reserva. Só entra quando o Supabase não entregou nada.
    // Antes ele sobrescrevia o resultado do Supabase e, com o categorias.json
    // fora do ar, zerava a árvore inteira.
    if (!achada.length) {
      try {
        const mod = await import('./presets.js');

        if (mod && typeof mod.preCarregarPresets === 'function') {
          await mod.preCarregarPresets();
        }

        if (mod && typeof mod.arvorePlana === 'function') {
          achada = normalizarArvore(mod.arvorePlana());
        }

        if (!achada.length) achada = acharArvoreNoModulo(mod);
      } catch (e) {
        achada = [];
      }
    }

    // 3) categorias.json por fetch: última reserva.
    if (!achada.length) {
      for (let i = 0; i < CAMINHOS_JSON.length; i += 1) {
        try {
          const r = await fetch(CAMINHOS_JSON[i], { cache: 'no-store' });
          if (!r.ok) continue;
          const dado = await r.json();
          const arvore = normalizarArvore(dado);
          if (arvore.length) { achada = arvore; break; }
        } catch (e) {
          /* tenta o próximo caminho */
        }
      }
    }

    if (achada.length) {
      arvoreCategorias = achada;
      arvoreAvisada = false;
    } else {
      if (!arvoreCategorias) arvoreCategorias = [];

      if (!arvoreAvisada) {
        arvoreAvisada = true;
        console.warn('[transferencias] arvore de categorias vazia: Supabase, presets.js e categorias.json não entregaram categorias com subcategorias', {
          caminhos: CAMINHOS_JSON
        });
      }
    }

    return arvoreCategorias;
  })();

  try {
    return await arvorePromessa;
  } finally {
    arvorePromessa = null;
  }
}

// Aceita id ou nome: o value do select é o id, mas o lançamento em edição
// pode trazer o nome gravado.
function acharNoArvore(valor) {
  if (!arvoreCategorias || !arvoreCategorias.length || !valor) return null;
  const alvo = chaveCategoria(valor);

  return arvoreCategorias.find((c) =>
    chaveCategoria(c.id) === alvo || chaveCategoria(c.nome) === alvo) || null;
}

/* ---- histórico: pares categoria → subcategoria ---- */

// Mapa chaveCategoria(categoria) → [{ id, nome }]. Colhido dos lançamentos dos
// últimos 24 meses. Um resultado vazio não é cacheado para sempre.
let paresHistoricos = null;
let paresPromessa = null;
let paresUltimaTentativa = 0;

const PARES_ESPERA = 8000;

function colherPares(dado) {
  const mapa = new Map();

  lista(dado, ['transacoes', 'transferencias', 'itens', 'dados', 'registros', 'rows'])
    .forEach((t) => {
      const cat = String(pegar(t, ['categoria_text', 'categoria', 'categoria_nome'], '') || '');
      const sub = String(pegar(t, ['subcategoria_text', 'subcategoria', 'subcategoria_nome'], '') || '');
      if (!cat || !sub) return;

      const k = chaveCategoria(cat);
      if (!k) return;

      const subId = String(pegar(t, ['subcategoria_id'], '') || sub);
      registrarPar(cat, sub, subId);

      if (!mapa.has(k)) mapa.set(k, []);
      const arr = mapa.get(k);
      if (arr.some((s) => chaveCategoria(s.nome) === chaveCategoria(sub))) return;

      arr.push({ id: subId, nome: sub });
    });

  return mapa;
}

async function carregarParesHistoricos(forcar) {
  if (paresHistoricos && paresHistoricos.size) return paresHistoricos;
  if (paresPromessa) return paresPromessa;

  const agora = Date.now();
  if (!forcar && paresUltimaTentativa && (agora - paresUltimaTentativa) < PARES_ESPERA) {
    return paresHistoricos || new Map();
  }

  paresUltimaTentativa = agora;

  paresPromessa = (async () => {
    const mapa = new Map();

    try {
      const hoje = new Date();
      const fim = iso(hoje);
      const ini = iso(new Date(hoje.getFullYear() - 2, hoje.getMonth(), 1));
      const brutos = await carregarTodos(ini, fim);
      colherPares(brutos).forEach((v, k) => mapa.set(k, v));
    } catch (e) {
      /* sem histórico: seguem árvore, cache local e opções do formulário */
    }

    if (mapa.size) paresHistoricos = mapa;
    else if (!paresHistoricos) paresHistoricos = new Map();

    return paresHistoricos;
  })();

  try {
    return await paresPromessa;
  } finally {
    paresPromessa = null;
  }
}

/* ---- opções: texto "ícone + descrição", value = id ---- */

// Remove o ícone/emoji do começo do texto para recuperar a descrição.
function nomeLimpo(texto) {
  const s = String(texto === null || texto === undefined ? '' : texto).trim();
  if (!s) return '';
  const limpo = s.replace(/^[^\p{L}\p{N}]+/u, '').trim();
  return limpo || s;
}

function comIconeTexto(icone, rotulo) {
  const r = String(rotulo === null || rotulo === undefined ? '' : rotulo);
  if (!icone) return r;
  if (r.indexOf(icone) === 0) return r;
  return icone + ' ' + r;
}

function opcoesDe(sel) {
  return Array.from(sel.options).map((o) => ({
    valor: String(o.value || ''),
    rotulo: String(o.textContent || ''),
    nome: nomeLimpo(o.textContent) || String(o.dataset.nome || '')
  }));
}

function nomeDaOpcao(sel, valor) {
  if (!sel) return '';
  const alvo = String(valor === null || valor === undefined ? '' : valor);
  if (!alvo) return '';

  const op = Array.from(sel.options).find((o) => String(o.value) === alvo);
  if (!op) return '';

  return nomeLimpo(op.textContent) || String(op.dataset.nome || '') || alvo;
}

// Escolhe o valor a marcar: primeiro pelo id, depois pelo nome.
function escolherOpcao(desejado, atual, atualNome) {
  const alvoId = String(atual === null || atual === undefined ? '' : atual);
  if (alvoId && desejado.some((o) => o.valor === alvoId)) return alvoId;

  const chaves = [chaveCategoria(atualNome), chaveCategoria(atual)].filter(Boolean);

  for (let i = 0; i < chaves.length; i += 1) {
    const achado = desejado.find((o) => chaveCategoria(o.nome || o.rotulo) === chaves[i]);
    if (achado) return achado.valor;
  }

  return '';
}

// Guarda as opções que o formulario.js montou, antes de qualquer reescrita.
// É a última rede: se árvore, histórico e cache vierem vazios, mostramos estas.
function opcoesOriginais(selSub) {
  if (!selSub.dataset.baseOpcoes) {
    const arr = Array.from(selSub.options)
      .map((o) => ({ valor: String(o.value || ''), nome: nomeLimpo(o.textContent) }))
      .filter((o) => o.valor && o.nome &&
        chaveCategoria(o.nome) !== chaveCategoria(ROTULO_SEM_SUBCATEGORIA));

    selSub.dataset.baseOpcoes = JSON.stringify(arr);
  }

  try {
    return JSON.parse(selSub.dataset.baseOpcoes).map((o) => ({ id: o.valor, nome: o.nome }));
  } catch (e) {
    return [];
  }
}

// Recolhe as opções atuais do select quando quem escreveu foi o formulario.js.
function capturarBase(selSub) {
  if (!selSub) return;

  const arr = Array.from(selSub.options)
    .map((o) => ({ valor: String(o.value || ''), nome: nomeLimpo(o.textContent) }))
    .filter((o) => o.valor && o.nome &&
      chaveCategoria(o.nome) !== chaveCategoria(ROTULO_SEM_SUBCATEGORIA));

  if (!arr.length) return;

  selSub.dataset.baseOpcoes = JSON.stringify(arr);
}

// Categoria do formulário: value = id, texto = ícone + descrição.
// Parte das opções que o formulario.js já montou (para não perder categoria
// fora da árvore) e completa com a árvore, trocando nome por id.
function preencherCategoriasForm() {
  const sel = acharCategoriaSelect();
  if (!sel) return;

  const atual = String(sel.value || '');
  const atualNome = nomeDaOpcao(sel, atual);

  const entradas = [];

  const push = (id, nome, icone) => {
    const nomeFinal = String(nome || '').trim();
    if (!nomeFinal) return;

    const chave = chaveCategoria(nomeFinal);
    if (!chave) return;
    if (entradas.some((e) => chaveCategoria(e.nome) === chave)) return;

    entradas.push({ id: String(id || nomeFinal), nome: nomeFinal, icone: String(icone || '') });
  };

  opcoesDe(sel).forEach((o) => {
    if (!o.valor) return;
    const no = acharNoArvore(o.nome) || acharNoArvore(o.valor);
    push(no ? no.id : o.valor, no ? no.nome : o.nome, no ? no.icone : '');
  });

  (arvoreCategorias || []).forEach((c) => push(c.id, c.nome, c.icone));

  // Sem nada para montar, não toca no select: apagar aqui era o que deixava
  // o campo de categoria vazio quando a árvore não carregava.
  if (!entradas.length) return;

  entradas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const desejado = [{ valor: '', rotulo: ROTULO_SEM_CATEGORIA, nome: '' }]
    .concat(entradas.map((e) => ({
      valor: e.id,
      rotulo: comIconeTexto(e.icone || iconeCategoria(e.nome), e.nome),
      nome: e.nome
    })));

  const assinatura = desejado.map((o) => o.valor + '\u0000' + o.rotulo).join('\u0001');
  if (sel.dataset.assinaturaCat === assinatura) return;

  const escolhido = escolherOpcao(desejado, atual, atualNome);

  sel.innerHTML = '';
  desejado.forEach((o) => {
    const el = opcao(o.valor, o.rotulo, o.valor === escolhido);
    if (o.nome) el.dataset.nome = o.nome;
    sel.appendChild(el);
  });

  sel.value = escolhido;
  sel.dataset.assinaturaCat = assinatura;
}

// Subcategorias conhecidas de uma categoria, somando as quatro fontes.
function subcategoriasConhecidas(catId, catNome) {
  const out = [];
  const vistos = new Set();

  const push = (id, nome, icone) => {
    const n = String(nome || '').trim();
    if (!n) return;

    const k = chaveCategoria(n);
    if (!k || vistos.has(k)) return;

    vistos.add(k);
    out.push({ id: String(id || n), nome: n, icone: String(icone || '') });
  };

  const no = acharNoArvore(catId) || acharNoArvore(catNome);
  if (no) {
    no.subcategorias
      .filter((s) => !s.categoriaId || chaveCategoria(s.categoriaId) === chaveCategoria(no.id))
      .forEach((s) => push(s.id, s.nome, s.icone));
  }

  const chaves = [chaveCategoria(catId), chaveCategoria(catNome)].filter(Boolean);

  if (paresHistoricos) {
    chaves.forEach((k) => {
      const arr = paresHistoricos.get(k);
      if (arr) arr.forEach((s) => push(s.id, s.nome, s.icone));
    });
  }

  // Cache local: pares vistos em qualquer sessão ou período.
  const vivos = carregarParesVivos();
  chaves.forEach((k) => {
    const arr = vivos.get(k);
    if (arr) arr.forEach((s) => push(s.id, s.nome, s.icone));
  });

  if (catNome) {
    const alvo = chaveCategoria(catNome);

    estado.itens.forEach((t) => {
      if (!t.subcategoria) return;
      if (chaveCategoria(t.categoria) !== alvo) return;
      push(t.subcategoria, t.subcategoria, '');
    });
  }

  return out;
}

// Subcategorias do formulário: value = id da subcategoria, texto = ícone +
// descrição, e a lista é filtrada pelo id da categoria escolhida.
// Nunca apaga o select quando não há nada para montar.
function preencherSubcategoriasForm() {
  const selCat = acharCategoriaSelect();
  const selSub = acharSubcategoriaSelect();
  if (!selSub) return;

  const catId = selCat ? String(selCat.value || '') : '';
  const catNome = selCat ? nomeDaOpcao(selCat, catId) : '';

  const atual = String(selSub.value || '');
  const atualNome = nomeDaOpcao(selSub, atual);

  let lista = catId ? subcategoriasConhecidas(catId, catNome) : [];

  // Última rede: as opções que o formulario.js já tinha colocado no campo.
  if (catId && !lista.length) lista = opcoesOriginais(selSub);

  lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const desejado = [{ valor: '', rotulo: ROTULO_SEM_SUBCATEGORIA, nome: '' }]
    .concat(lista.map((s) => ({
      valor: s.id,
      rotulo: comIconeTexto(s.icone || iconeCategoria(s.nome), s.nome),
      nome: s.nome
    })));

  // A subcategoria do lançamento em edição é preservada mesmo fora da lista.
  if (atual && atualNome && !desejado.some((o) => o.valor === atual)) {
    desejado.push({
      valor: atual,
      rotulo: comIconeTexto(iconeCategoria(atualNome), atualNome),
      nome: atualNome
    });
  }

  const assinatura = desejado.map((o) => o.valor + '\u0000' + o.rotulo).join('\u0001');
  const desabilitado = !catId;

  if (selSub.dataset.assinatura === assinatura && selSub.disabled === desabilitado) return;

  const escolhido = escolherOpcao(desejado, atual, atualNome);

  selSub.innerHTML = '';
  desejado.forEach((o) => {
    const el = opcao(o.valor, o.rotulo, o.valor === escolhido);
    if (o.nome) el.dataset.nome = o.nome;
    selSub.appendChild(el);
  });

  selSub.value = escolhido;
  selSub.disabled = desabilitado;
  selSub.dataset.assinatura = assinatura;

  // Diagnóstico: sem nenhuma fonte, deixa rastro no console para saber qual
  // faltou (árvore, histórico, cache ou lançamentos do período).
  if (catId && lista.length === 0) {
    console.warn('[transferencias] sem subcategorias para', {
      catId,
      catNome,
      arvore: arvoreCategorias ? arvoreCategorias.length : 0,
      historico: paresHistoricos ? paresHistoricos.size : 0,
      cache: carregarParesVivos().size,
      itens: estado.itens.length
    });
  }
}

let obsCat = null;
let obsSub = null;

// Observa as opções dos dois selects. O formulario.js repovoa a categoria
// depois de abrir o modal, e é aqui que os values viram ids de novo.
function vigiarOpcoesForm() {
  const selCat = acharCategoriaSelect();
  const selSub = acharSubcategoriaSelect();

  if (selCat && (!obsCat || obsCat.__alvo !== selCat)) {
    if (obsCat) obsCat.disconnect();

    obsCat = new MutationObserver(() => {
      if (escrevendoForm) return;
      comTrava(() => {
        preencherCategoriasForm();
        preencherSubcategoriasForm();
      });
    });

    obsCat.__alvo = selCat;
    obsCat.observe(selCat, { childList: true, subtree: true, characterData: true });
  }

  if (selSub && (!obsSub || obsSub.__alvo !== selSub)) {
    if (obsSub) obsSub.disconnect();

    obsSub = new MutationObserver(() => {
      if (escrevendoForm) return;
      capturarBase(selSub);
      comTrava(preencherSubcategoriasForm);
    });

    obsSub.__alvo = selSub;
    obsSub.observe(selSub, { childList: true, subtree: true, characterData: true });
  }
}

// Dispara a leitura da árvore e do histórico e repinta os selects quando
// qualquer uma das duas chega. Uma fonte vazia volta a ser tentada.
function garantirFontes() {
  const repintar = () => {
    comTrava(() => {
      preencherCategoriasForm();
      preencherSubcategoriasForm();
    });
  };

  if (!arvoreCategorias || !arvoreCategorias.length) {
    carregarArvore()
      .then((a) => { if (a && a.length) repintar(); })
      .catch(() => { /* sem árvore: seguem histórico, cache e formulário */ });
  }

  if (!paresHistoricos || !paresHistoricos.size) {
    carregarParesHistoricos()
      .then((m) => { if (m && m.size) repintar(); })
      .catch(() => { /* sem histórico: seguem árvore, cache e formulário */ });
  }
}

// Liga o evento uma única vez e repinta as duas listas.
function ligarCategoriaForm() {
  const selCat = acharCategoriaSelect();

  if (selCat && selCat.dataset.ligado !== '1') {
    selCat.dataset.ligado = '1';
    selCat.addEventListener('change', () => {
      comTrava(preencherSubcategoriasForm);
    });
  }

  vigiarOpcoesForm();
  garantirFontes();

  comTrava(() => {
    preencherCategoriasForm();
    preencherSubcategoriasForm();
  });
}

// O formulário é criado e aberto por formulario.js, então o vínculo é feito
// quando o modal deixa de estar oculto.
let formCatAberto = false;
let formCatVigiado = false;

function vigiarFormularioCategoria() {
  if (formCatVigiado || typeof document === 'undefined') return;
  formCatVigiado = true;

  const tentar = () => {
    const form = document.getElementById('form-transacao');
    const aberto = Boolean(form) && !form.hidden;

    if (aberto) {
      formCatAberto = true;
      ligarCategoriaForm();
      setTimeout(ligarCategoriaForm, 120);
      setTimeout(ligarCategoriaForm, 400);
      setTimeout(ligarCategoriaForm, 900);
      return;
    }

    formCatAberto = false;
  };

  const observador = new MutationObserver(tentar);
  observador.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden']
  });

  tentar();
}

function atualizarContagem(itens) {
  const el = document.getElementById('lanc-contagem');
  if (el) {
    const n = itens.length;
    el.textContent = n + (n === 1 ? ' lançamento' : ' lançamentos');
  }

  const total = document.getElementById('lanc-total');
  if (total) total.textContent = brl(saldoDe(itens));
}

function paginacaoHtml(atual, total) {
  if (total <= 1) return '';

  const janela = 5;
  let ini = Math.max(1, atual - 2);
  let fim = Math.min(total, ini + janela - 1);
  ini = Math.max(1, fim - janela + 1);

  const botoes = [];

  botoes.push('<button class="pag__seta" type="button" data-pag="prev" aria-label="Página anterior"' +
    (atual <= 1 ? ' disabled' : '') + '>' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6-6"/></svg></button>');

  if (ini > 1) {
    botoes.push('<button class="pag__num" type="button" data-pag="1">1</button>');
    if (ini > 2) botoes.push('<span class="pag__reticencias" aria-hidden="true">…</span>');
  }

  for (let i = ini; i <= fim; i += 1) {
    const ativo = i === atual;
    botoes.push('<button class="pag__num' + (ativo ? ' pag__num--ativo' : '') +
      '" type="button" data-pag="' + i + '"' + (ativo ? ' aria-current="page"' : '') + '>' + i + '</button>');
  }

  if (fim < total) {
    if (fim < total - 1) botoes.push('<span class="pag__reticencias" aria-hidden="true">…</span>');
    botoes.push('<button class="pag__num" type="button" data-pag="' + total + '">' + total + '</button>');
  }

  botoes.push('<button class="pag__seta" type="button" data-pag="next" aria-label="Próxima página"' +
    (atual >= total ? ' disabled' : '') + '>' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>');

  return '<div class="pag" role="group" aria-label="Paginação">' + botoes.join('') + '</div>';
}

function pintarTabelaInterno() {
  const corpo = document.getElementById('lanc-corpo');
  const rodape = document.getElementById('lanc-rodape');
  if (!corpo || !rodape) return;

  atualizarOpcoes();

  if (estado.carregando) {
    corpo.innerHTML = '<tr><td colspan="7" class="lanc-vazio">Carregando…</td></tr>';
    rodape.innerHTML = '';
    atualizarContagem([]);
    return;
  }

  if (estado.erro) {
    const ausente = estado.erroCodigo === 'rpc-ausente';
    corpo.innerHTML = '<tr><td colspan="7" class="lanc-vazio">' +
      '<div class="aviso aviso--erro">' +
      '<p class="aviso__titulo">' + (ausente
        ? 'A RPC de lançamentos não está disponível'
        : 'Não foi possível carregar os lançamentos') + '</p>' +
      '<p class="aviso__texto">' + (ausente
        ? 'O banco não expõe <code>web_listar_transacoes</code> no schema cache do PostgREST.'
        : esc(estado.erro)) + '</p>' +
      (ausente ? '<p class="aviso__codigo">' + esc(estado.erro) + '</p>' : '') +
      '</div></td></tr>';
    rodape.innerHTML = '';
    atualizarContagem([]);
    return;
  }

  const itens = filtrarTabela();
  atualizarContagem(itens);

  if (!itens.length) {
    const temFiltro = Boolean(estado.busca.trim() || estado.tipo || estado.status ||
      estado.categoria || estado.subcategoria || estado.responsavel || estado.banco);

    corpo.innerHTML = '<tr><td colspan="7" class="lanc-vazio">' +
      '<p class="vazio__titulo">' + (temFiltro
        ? 'Nenhum lançamento com esses filtros'
        : 'Nenhum lançamento no período') + '</p>' +
      '<p class="vazio__texto">' + (temFiltro
        ? 'Ajuste a busca, o tipo, a categoria ou a conta para ver outros lançamentos.'
        : 'Quando houver movimentação, ela aparece aqui em uma única lista.') + '</p>' +
      '</td></tr>';
    rodape.innerHTML = '';
    return;
  }

  const totalPaginas = Math.max(1, Math.ceil(itens.length / estado.porPagina));
  if (estado.pagina > totalPaginas) estado.pagina = totalPaginas;
  if (estado.pagina < 1) estado.pagina = 1;

  const inicio = (estado.pagina - 1) * estado.porPagina;
  const pagina = itens.slice(inicio, inicio + estado.porPagina);

  const desenhar = modoCartoes() ? cartaoHtml : linhaHtml;

  corpo.innerHTML = pagina.map((t) => {
    try {
      return desenhar(t);
    } catch (e) {
      console.error('[transferencias] linha', e, t);
      return '<tr><td colspan="7" class="lanc-vazio">Não foi possível exibir este lançamento.</td></tr>';
    }
  }).join('');

  const saldo = saldoDe(itens);

  const de = inicio + 1;
  const ate = Math.min(inicio + estado.porPagina, itens.length);

  rodape.innerHTML = `
    <span class="lanc-rodape__meta">${de}–${ate} de ${itens.length} lançamentos</span>
    <div class="lanc-rodape__dir">
      <span class="lanc-rodape__saldo ${saldo < 0 ? 'valor-neg' : 'valor-pos'}">${brl(saldo)}</span>
      ${paginacaoHtml(estado.pagina, totalPaginas)}
    </div>`;
}

// Toda repintura da tabela avisa os agregados da página.
function pintarTabela() {
  pintarTabelaInterno();
  notificar();
}

/* ==== rateio da fatura ==== */

function marcarEuRateio(linhas, eu) {
  if (!eu) return;

  const meuId = String(eu.id || '');
  const meuEmail = String(eu.email || '').toLowerCase();
  const meuNome = normalizarNome(eu.nome);

  linhas.forEach((d) => {
    if (meuId && d.id === meuId) { d.eu = true; return; }
    if (meuEmail && d.id && d.id.toLowerCase() === meuEmail) { d.eu = true; return; }
    if (meuNome && d.nome && normalizarNome(d.nome) === meuNome) d.eu = true;
  });
}

// Soma o rateio de todos os lançamentos do ciclo por responsável.
async function carregarRateioFatura(t) {
  if (!t || !t.fatura) return;

  const f = t.fatura;
  f.rateio = [];

  const ids = (f.itens || []).map((i) => i.id).filter(Boolean);
  if (!ids.length) return;

  let divisoes = null;
  let pessoas = null;
  let eu = null;

  try {
    const r = await Promise.all([
      divisoesListar(ids).catch(() => null),
      pessoasListar().catch(() => null),
      usuarioAtual().catch(() => null)
    ]);
    divisoes = r[0];
    pessoas = r[1];
    eu = r[2];
  } catch (e) {
    return;
  }

  const mapaPessoas = new Map();

  lista(pessoas, ['pessoas', 'membros', 'usuarios', 'itens', 'dados', 'registros', 'rows'])
    .forEach((p) => {
      const id = String(pegar(p, ['id', 'usuario_id', 'membro_id', 'user_id', 'uuid'], '') || '');
      if (!id) return;
      mapaPessoas.set(id, {
        nome: String(pegar(p, ['nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido', 'email'], '') || ''),
        avatar: String(pegar(p, ['avatar', 'avatar_url', 'foto', 'foto_url', 'picture', 'imagem', 'url_foto'], '') || '')
      });
    });

  const mapa = new Map();

  lista(divisoes, ['divisoes', 'responsaveis', 'itens', 'dados', 'registros', 'rows'])
    .forEach((d) => {
      const id = String(pegar(d, ['usuario_id', 'id', 'membro_id', 'user_id', 'pessoa_id'], '') || '');
      const nome = String(pegar(d, [
        'nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido',
        'usuario_nome', 'responsavel_nome', 'email'
      ], '') || '');
      const valor = num(pegar(d, ['valor_responsavel', 'valor', 'valor_divisao', 'parte', 'share'], 0));

      if (!id && !nome) return;

      const chave = id || ('nome:' + normalizarNome(nome));
      if (!mapa.has(chave)) mapa.set(chave, { id, nome, avatar: '', valor: 0, eu: false });

      const reg = mapa.get(chave);
      reg.valor += valor;
      if (!reg.nome && nome) reg.nome = nome;
    });

  const linhas = Array.from(mapa.values());

  linhas.forEach((d) => {
    const daBase = d.id ? mapaPessoas.get(d.id) : null;
    if (!daBase) return;
    if (!d.nome && daBase.nome) d.nome = daBase.nome;
    if (!d.avatar && daBase.avatar) d.avatar = daBase.avatar;
  });

  marcarEuRateio(linhas, eu);

  f.rateio = linhas
    .filter((d) => d.valor > 0)
    .sort((a, b) => b.valor - a.valor);
}

function rateioFaturaHtml(t) {
  const f = t.fatura;
  const linhas = f && Array.isArray(f.rateio) ? f.rateio : [];
  if (linhas.length < 2) return '';

  const itens = linhas.map((d) => {
    const nome = d.nome || 'Responsável';
    const rotulo = d.eu ? nome + ' (você)' : nome;

    return '<div class="conta-linha resp-linha">' +
      avatarPessoaHtml(d) +
      '<span class="conta-nome">' + esc(rotulo) + '</span>' +
      '<span class="resp-linha__valor">' + brl(d.valor) + '</span>' +
      '</div>';
  }).join('');

  return `
    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Responsáveis</span>
        <span class="dia-secao__meta">${linhas.length}</span>
      </div>
      ${itens}
    </div>`;
}


/* ==== detalhe ==== */

function responsaveisDetalheHtml(t) {
  const listaPessoas = t.responsaveis;
  if (!listaPessoas.length) return '';

  const linhas = listaPessoas.map((r) => `
    <div class="conta-linha resp-linha">
      ${avatarPessoaHtml(r)}
      <span class="conta-nome">${esc(r.nome || (r.id ? '#' + r.id : '—'))}</span>
      ${r.eu ? '<span class="resp-linha__eu">você</span>' : ''}
      ${r.valor ? '<span class="resp-linha__valor">' + brl(r.valor) + '</span>' : ''}
    </div>`).join('');

  return `
    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Responsáveis</span>
        <span class="dia-secao__meta">${listaPessoas.length}</span>
      </div>
      ${linhas}
    </div>`;
}

/* ==== itens da fatura: editar e excluir ==== */

function itensFaturaDe(dado) {
  return lista(dado, ['lancamentos', 'transacoes', 'itens', 'dados'])
    .map((i) => ({
      id: String(pegar(i, ['id', 'transacao_id'], '') || ''),
      data: String(pegar(i, ['data', 'data_transacao', 'dia'], '') || '').slice(0, 10),
      descricao: String(pegar(i, ['descricao', 'historico', 'nome'], 'Lançamento') || 'Lançamento'),
      categoria: String(pegar(i, ['categoria', 'categoria_text', 'categoria_nome'], '') || ''),
      valor: num(pegar(i, ['valor', 'valor_total', 'total'], 0)),
      status: String(pegar(i, ['status', 'situacao'], '') || ''),
      parcelas: Math.max(1, num(pegar(i, ['parcelas_total', 'parcelas'], 1))),
      fatura_ref: String(pegar(i, ['fatura_ref'], '') || '').slice(0, 7)
    }));
}

// Itens do mesmo cartão que já estão na listagem do período. Cobre tarifas,
// IOF e juros que a RPC do ciclo não devolve.
// Um lançamento pertence ao cartão pelo id; quando o id não veio, cai no nome
// do cartão ou na forma de pagamento.
function ehDoCartao(t, cartaoId, cartaoNome) {
  const alvo = String(cartaoId || '');
  const doItem = String((t && t.cartao_id) || '');

  if (alvo && doItem === alvo) return true;
  if (doItem) return false;

  const nome = normalizarNome(cartaoNome);
  if (!nome) return false;

  return [t && t.cartao_nome, t && t.forma_pagamento]
    .map(normalizarNome)
    .filter(Boolean)
    .some((r) => r === nome || r.indexOf(nome) >= 0 || nome.indexOf(r) >= 0);
}

// Busca o ciclo inteiro por conta própria: a lista do período selecionado não
// serve, porque a fatura de dezembro é fechada com as compras de novembro.
// O parâmetro ref ('YYYY-MM') evita reincidência: um lançamento com
// fatura_ref explícita de OUTRO mês não volta como extra deste ciclo, mesmo
// com a data dentro da janela. Sem ref conhecida, só entram os sem referência.
async function transacoesDoCicloNoCartao(cartaoId, cartaoNome, inicio, fim, ref) {
  const ini = String(inicio || '').slice(0, 10);
  const f = String(fim || '').slice(0, 10);
  if (!ini || !f) return [];

  let brutos = [];

  try {
    brutos = await carregarTodos(ini, f);
  } catch (e) {
    return [];
  }

  const alvo = String(ref || '').slice(0, 7);

  return normalizar(brutos)
    .filter((t) => !t.fatura && ehDoCartao(t, cartaoId, cartaoNome))
    .filter((t) => t.data >= ini && t.data <= f)
    .filter((t) => {
      const propria = String(t.fatura_ref || '').slice(0, 7);
      if (!propria) return true;
      return alvo ? propria === alvo : false;
    });
}

function itensDeTransacoesCartao(listaTransf) {
  return (Array.isArray(listaTransf) ? listaTransf : [])
    .map((t) => ({
      id: String(t.id),
      data: t.data,
      descricao: t.descricao || 'Lançamento',
      categoria: t.categoria || '',
      valor: num(t.valorTotal) || num(t.valor),
      status: t.status || '',
      parcelas: 1,
      fatura_ref: t.fatura_ref || ''
    }))
    .filter((i) => i.id);
}

function mesclarTransacoes(base, extras) {
  const vistos = new Set();
  const saida = [];

  (Array.isArray(base) ? base : []).concat(Array.isArray(extras) ? extras : [])
    .forEach((t) => {
      if (!t || !t.id) return;
      const chave = String(t.id);
      if (vistos.has(chave)) return;
      vistos.add(chave);
      saida.push(t);
    });

  return saida;
}

function mesclarItensFatura(itens, extras) {
  const vistos = new Set();
  const saida = [];

  (Array.isArray(itens) ? itens : []).forEach((i) => {
    if (!i || !i.id) return;
    const chave = String(i.id);
    if (vistos.has(chave)) return;
    vistos.add(chave);
    saida.push(i);
  });

  (Array.isArray(extras) ? extras : []).forEach((i) => {
    if (!i || !i.id) return;
    const chave = String(i.id);
    if (vistos.has(chave)) return;
    vistos.add(chave);
    saida.push(i);
  });

  return saida.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
}

/* ==== limite do cartão ==== */

// Quanto ainda está em aberto numa fatura. Aceita tanto a transação de fatura
// (com .fatura aninhada) quanto o objeto cru vindo de app_cartao_faturas.
function emAbertoDaFatura(t) {
  if (!t) return 0;

  if (t.fatura) {
    return Math.max(0, num(t.fatura.total) - pagoFatura(t));
  }

  const total = num(t.valor != null ? t.valor : t.total);
  const pago = num(t.pagoValor != null ? t.pagoValor : t.valorPago) || (t.pago ? total : 0);
  return Math.max(0, total - pago);
}

function faturasDoCartaoNaMemoria(cartaoId) {
  const alvo = String(cartaoId || '');
  if (!alvo) return [];

  return (estado.faturas || []).filter((f) => {
    if (!f) return false;
    const id = String(f.cartao_id || (f.fatura && f.fatura.cartaoId) || '');
    return id === alvo;
  });
}

// Limite usado = soma do que ainda está em aberto nas faturas do cartão.
// Fatura paga (ou paga em parte) devolve limite na mesma proporção.
function limiteUsadoDoCartao(cartao) {
  const alvo = String((cartao && (cartao.id || cartao.cartaoId)) || '');
  if (!alvo) return num(cartao && cartao.limiteUsado);

  const faturas = faturasDoCartaoNaMemoria(alvo);
  if (!faturas.length) return num(cartao && cartao.limiteUsado);

  return faturas.reduce((s, f) => s + emAbertoDaFatura(f), 0);
}

// Busca as faturas do cartão quando a tela de Cartões abre antes da tabela.
async function faturasDoCartao(cartaoId) {
  const alvo = String(cartaoId || '');
  if (!alvo) return [];

  const naMemoria = faturasDoCartaoNaMemoria(alvo);
  if (naMemoria.length) return naMemoria;

  try {
    const dado = await cartaoFaturas(alvo, 12);

    return lista(dado, ['faturas', 'itens', 'dados'])
      .map((f) => {
        const inicio = String(pegar(f, ['inicio'], '') || '').slice(0, 10);
        const fim = String(pegar(f, ['fim'], '') || '').slice(0, 10);
        const total = num(pegar(f, ['total'], 0));
        const pago = num(pegar(f, ['pago'], 0));
        const quantidade = num(pegar(f, ['quantidade'], 0));

        return {
          id: 'fatura:' + alvo + '|' + inicio,
          cartao_id: alvo,
          valor: total,
          pago,
          fatura: { cartaoId: alvo, inicio, fim, total, pago, quantidade }
        };
      })
      .filter((f) => f.fatura.inicio && (f.fatura.total > 0 || f.fatura.quantidade > 0));
  } catch (e) {
    return [];
  }
}

// Usado pela tela de Cartões: devolve limite, usado, disponível e percentual.
export async function limiteDoCartao(cartao) {
  const id = String((cartao && (cartao.id || cartao.cartaoId)) || '');
  const limite = num(cartao && cartao.limite);

  const faturas = await faturasDoCartao(id);

  const usado = faturas.length
    ? faturas.reduce((s, f) => s + emAbertoDaFatura(f), 0)
    : num(cartao && cartao.limiteUsado);

  const disponivel = limite - usado;
  const pct = limite > 0 ? Math.min(100, Math.max(0, (usado / limite) * 100)) : 0;

  return { limite, usado, disponivel, pct };
}

export { limiteUsadoDoCartao };

/* ==== detalhe de um lançamento da fatura ==== */

// O item da fatura é uma transação de cartão: ela está em estado.cartaoItens
// (janela de 120 dias), não em estado.linhas. Procura nas três fontes.
function acharTransacaoPorId(id) {
  const alvo = String(id);
  const fontes = [estado.cartaoItens, estado.itens, estado.linhas];

  for (let f = 0; f < fontes.length; f += 1) {
    const fonte = fontes[f];
    if (!Array.isArray(fonte)) continue;

    const achado = fonte.find((t) => t && !t.fatura && String(t.id) === alvo);
    if (achado) return achado;
  }

  return null;
}

function transacaoDeItemFatura(i) {
  const f = estado.faturaDetalhe && estado.faturaDetalhe.fatura ? estado.faturaDetalhe.fatura : null;

  return {
    id: i.id,
    data: i.data,
    descricao: i.descricao,
    tipo: 'despesa',
    status: i.status || 'previsto',
    valor: i.valor,
    categoria: i.categoria,
    subcategoria: '',
    cartao_id: f ? f.cartaoId : '',
    cartao_nome: f ? f.cartaoNome : '',
    banco: { id: '', nome: '', logo: '', icone: '💳', cor: '' },
    destino: { id: '', nome: '', logo: '', icone: '', cor: '' },
    responsaveis: [],
    responsavel: null,
    fatura: null
  };
}

async function responsaveisDoItem(id) {
  try {
    const r = await Promise.all([
      divisoesListar([id]).catch(() => null),
      pessoasListar().catch(() => null),
      usuarioAtual().catch(() => null)
    ]);

    const mapaP = new Map();

    lista(r[1], ['pessoas', 'membros', 'usuarios', 'itens', 'dados', 'registros', 'rows'])
      .forEach((p) => {
        const pid = String(pegar(p, ['id', 'usuario_id', 'membro_id', 'user_id', 'uuid'], '') || '');
        if (!pid) return;
        mapaP.set(pid, {
          nome: String(pegar(p, ['nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido', 'email'], '') || ''),
          avatar: String(pegar(p, ['avatar', 'avatar_url', 'foto', 'foto_url', 'picture', 'imagem', 'url_foto'], '') || '')
        });
      });

    const linhas = lista(r[0], ['divisoes', 'responsaveis', 'itens', 'dados', 'registros', 'rows'])
      .map((d) => {
        const rid = String(pegar(d, ['usuario_id', 'id', 'membro_id', 'user_id', 'pessoa_id'], '') || '');
        const nome = String(pegar(d, [
          'nome', 'nome_completo', 'full_name', 'name', 'display_name', 'apelido',
          'usuario_nome', 'responsavel_nome', 'email'
        ], '') || '');
        const base = mapaP.get(rid) || null;

        return {
          id: rid,
          nome: nome || (base && base.nome) || '',
          avatar: (base && base.avatar) || '',
          valor: num(pegar(d, ['valor_responsavel', 'valor', 'valor_divisao', 'parte', 'share'], 0)),
          eu: false
        };
      })
      .filter((d) => d.id || d.nome);

    marcarEuRateio(linhas, r[2]);

    return linhas;
  } catch (e) {
    return [];
  }
}

function voltarFaturaHtml() {
  if (!estado.faturaVoltar) return '';

  return '<button class="dia-voltar" type="button" data-fat-acao="voltar">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>' +
    '<span>Voltar para a fatura</span></button>';
}

function corpoDetalheHtml(t) {
  return voltarFaturaHtml() + detalheHtml(t);
}

async function verItemFatura(id) {
  const fatura = estado.faturaDetalhe;
  const i = acharItemFatura(id);
  if (!i) return;

  let t = acharTransacaoPorId(id);

  if (!t) t = transacaoDeItemFatura(i);

  // O rateio é buscado pelo id do item em qualquer caminho: a transação vinda
  // de estado.cartaoItens pode não trazer responsaveis preenchidos.
  const linhas = await responsaveisDoItem(id);

  if (linhas.length) {
    t.responsaveis = linhas;
    t.responsavel = linhas[0];
  }

  await abrirDetalheDe(t, fatura, true);
}

async function voltarParaFatura() {
  const t = estado.faturaVoltar;
  estado.faturaVoltar = null;

  if (!t) return;

  estado.faturaDetalhe = t;

  const el = modalShell();
  const dataEl = el.querySelector('[data-transf-data]');
  const corpo = el.querySelector('[data-transf-corpo]');

  if (dataEl) dataEl.textContent = dataLonga(t.data);
  if (corpo) corpo.innerHTML = corpoDetalheHtml(t);

  await carregarRateioFatura(t);

  if (corpo && !el.hidden) corpo.innerHTML = corpoDetalheHtml(t);
}

/* ==== responsáveis do item da fatura ==== */

function responsaveisItemHtml(linhas) {
  const listaP = Array.isArray(linhas)
    ? linhas.filter((d) => d && (d.nome || d.id))
    : [];

  if (!listaP.length) {
    return '<div class="dia-secao">' +
      '<div class="dia-secao__topo">' +
      '<span class="dia-secao__titulo">Responsáveis</span>' +
      '</div>' +
      '<p class="dia-secao__vazio">Nenhum responsável definido neste lançamento.</p>' +
      '</div>';
  }

  const itens = listaP.map((d) => {
    const nome = d.nome || 'Responsável';
    const rotulo = d.eu ? nome + ' (você)' : nome;

    return '<div class="conta-linha resp-linha">' +
      avatarPessoaHtml(d) +
      '<span class="conta-nome">' + esc(rotulo) + '</span>' +
      (d.valor > 0 ? '<span class="resp-linha__valor">' + brl(d.valor) + '</span>' : '') +
      '</div>';
  }).join('');

  return '<div class="dia-secao">' +
    '<div class="dia-secao__topo">' +
    '<span class="dia-secao__titulo">Responsáveis</span>' +
    '<span class="dia-secao__meta">' + listaP.length + '</span>' +
    '</div>' +
    itens +
    '</div>';
}

// detalheHtml já fecha com responsaveisDetalheHtml(t). Se aquela seção não
// saiu (lista vazia ou um único responsável), acrescenta a nossa.
function corpoDetalheItemHtml(t) {
  const base = detalheHtml(t);
  const temSecao = base.indexOf('dia-secao__titulo">Responsáveis') >= 0;

  return voltarFaturaHtml() + base +
    (temSecao ? '' : responsaveisItemHtml(t.responsaveis));
}

function itemFaturaAcoesHtml(i) {
  if (!i || !i.id) return '';

  const id = esc(i.id);

  return '<span class="dia-item__acoes">' +
    '<button class="btn-acao" type="button" data-fat-acao="ver" data-id="' + id +
    '" title="Ver detalhes" aria-label="Ver detalhes">' + ICONE_ACAO.ver + '</button>' +
    '<button class="btn-acao" type="button" data-fat-acao="editar" data-id="' + id +
    '" title="Editar lançamento" aria-label="Editar lançamento">' + ICONE_ACAO.editar + '</button>' +
    '<button class="btn-acao btn-acao--perigo" type="button" data-fat-acao="excluir" data-id="' + id +
    '" title="Excluir lançamento" aria-label="Excluir lançamento">' + ICONE_ACAO.excluir + '</button>' +
    '</span>';
}

function acharItemFatura(id) {
  const t = estado.faturaDetalhe;
  if (!t || !t.fatura) return null;
  return t.fatura.itens.find((i) => i.id === String(id)) || null;
}

function itemFaturaParaFormulario(i) {
  return {
    id: i.id,
    tipo: 'despesa',
    data: i.data,
    valor: i.valor,
    descricao: i.descricao,
    categoria: i.categoria,
    status: i.status || 'previsto',
    parcelas_total: i.parcelas || 1,
    fatura_ref: i.fatura_ref || ''
  };
}

async function recarregarFatura(t) {
  if (!t || !t.fatura) return;

  const doCiclo = await transacoesDoCicloNoCartao(
    t.fatura.cartaoId, t.fatura.cartaoNome, t.fatura.inicio, t.fatura.fim, t.fatura.ref || '');

  estado.cartaoItens = mesclarTransacoes(estado.cartaoItens, doCiclo);

  const extras = itensDeTransacoesCartao(doCiclo);

  try {
    const dado = await cartaoFaturaLancamentos(
      t.fatura.cartaoId, t.fatura.inicio, t.fatura.fim, t.fatura.ref || '');
    t.fatura.itens = mesclarItensFatura(itensFaturaDe(dado), extras);
  } catch (e) {
    t.fatura.itens = mesclarItensFatura(t.fatura.itens, extras);
  }

  await carregarRateioFatura(t);

  const el = document.getElementById('transf-modal');
  const corpo = el ? el.querySelector('[data-transf-corpo]') : null;
  if (corpo && el && !el.hidden) corpo.innerHTML = corpoDetalheHtml(t);
}

async function atualizarFaturaAposEdicao(t) {
  try {
    await carregarFaturas();
    const nova = estado.faturas.find((f) => f.id === t.id);

    if (nova && nova.fatura) {
      t.fatura.total = nova.fatura.total;
      t.fatura.pago = nova.fatura.pago;
      t.fatura.quantidade = nova.fatura.quantidade;
      // A referência vem da fatura recarregada: nunca de variável externa,
      // que aqui chegava a disparar ReferenceError e travar a atualização.
      t.fatura.ref = nova.fatura.ref || t.fatura.ref || '';
      t.status = nova.status;
      t.data = nova.data;
    }
  } catch (e) {
    /* mantém os totais atuais */
  }

  await recarregarFatura(t);
  pintarTabela();
}

// O formulário é um modal próprio: sobe acima do detalhe e devolve a trava
// de rolagem do body quando fecha, porque o detalhe continua aberto.
function vigiarFormularioTransf() {
  const form = document.getElementById('form-transacao');
  if (!form || form.dataset.transfVigiado === '1') return;
  form.dataset.transfVigiado = '1';

  const observador = new MutationObserver(() => {
    if (!form.hidden) return;
    const modal = document.getElementById('transf-modal');
    if (modal && !modal.hidden) document.body.classList.add('sem-rolagem');
  });

  observador.observe(form, { attributes: true, attributeFilter: ['hidden'] });
}

async function editarItemFatura(id) {
  const t = estado.faturaDetalhe;
  const i = acharItemFatura(id);
  if (!t || !i) return;

  const linhas = await responsaveisDoItem(id);
  const item = itemFaturaParaFormulario(i);
  if (linhas.length) item.responsaveis = linhas;

  const promessa = abrirFormulario({
    item,
    onSalvo: async () => {
      const modal = document.getElementById('transf-modal');
      if (modal && !modal.hidden) document.body.classList.add('sem-rolagem');
      await atualizarFaturaAposEdicao(t);
    }
  });

  const form = document.getElementById('form-transacao');
  if (form) form.style.zIndex = '9999';

  vigiarFormularioTransf();

  if (promessa && typeof promessa.catch === 'function') {
    promessa.catch((e) => {
      toast(e && e.message ? e.message : String(e));
    });
  }
}

async function excluirItemFatura(id) {
  const t = estado.faturaDetalhe;
  const i = acharItemFatura(id);
  if (!t || !i || estado.itemOcupado) return;

  const nome = i.descricao || 'este lançamento';
  if (!window.confirm('Excluir "' + nome + '" da fatura? Esta ação não pode ser desfeita.')) return;

  estado.itemOcupado = id;

  try {
    // p_id é inteiro na RPC: id não numérico virava NaN e derrubava a chamada
    // antes de o fallback por transacaoExcluir ser tentado.
    const numerico = /^\d+$/.test(String(id));

    const { error } = await sb.rpc('app_excluir_lancamento_cartao', {
      p_id: numerico ? Number(id) : String(id),
      p_escopo: 'parcela'
    });

    if (error) {
      if (!ehRpcAusente(error.message)) throw new Error(error.message);
      await transacaoExcluir(id);
    }

    estado.erro = null;
    estado.erroCodigo = null;

    await atualizarFaturaAposEdicao(t);
    toast('Lançamento excluído da fatura.');
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
  } finally {
    estado.itemOcupado = null;
  }
}

/* ==== pagamentos da fatura ==== */

function nomeContaPagamento(id) {
  const alvo = String(id || '');
  if (!alvo) return '';
  const achado = (estado.contas || []).find((c) => String(c.id) === alvo);
  return achado ? String(achado.nome || '') : '';
}

function pagamentosFaturaHtml(t) {
  const f = t && t.fatura;
  if (!f) return '';

  const info = estado.pagamentosFatura[String(t.id)];
  const listaPag = ((info && info.pagamentos) || f.pagamentos || [])
    .slice()
    .sort((a, b) => (String(a.data) < String(b.data) ? 1 : String(a.data) > String(b.data) ? -1 : 0));

  const total = num(f.total);
  const pago = num(info ? info.pago : f.pago);
  const restante = Math.max(0, total - pago);

  if (!listaPag.length) {
    return `
      <div class="dia-secao">
        <div class="dia-secao__topo">
          <span class="dia-secao__titulo">Pagamentos</span>
          <span class="pill pill--neutro">Nenhum</span>
        </div>
        <p class="fatura-pag__vazio">Nenhum pagamento registrado nesta fatura.</p>
      </div>`;
  }

  const linhas = listaPag.map((p) => {
    const conta = nomeContaPagamento(p.banco_id);
    return `
      <li class="fatura-pag__item">
        <span class="fatura-pag__data">${esc(brDataCurta(p.data) || '—')}</span>
        <span class="fatura-pag__conta">${esc(conta || 'Conta não informada')}</span>
        <span class="fatura-pag__valor">${brl(p.valor)}</span>
      </li>`;
  }).join('');

  return `
    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Pagamentos</span>
        <span class="pill pill--neutro">${listaPag.length} ${listaPag.length === 1 ? 'pagamento' : 'pagamentos'}</span>
      </div>
      <ul class="fatura-pag__lista">${linhas}</ul>
      <div class="fatura-pag__rodape">
        <div><span>Pago</span><strong>${brl(pago)}</strong></div>
        <div><span>Restante</span><strong>${brl(restante)}</strong></div>
      </div>
    </div>`;
}

function detalheFaturaHtml(t) {
  const f = t.fatura;
  const total = num(f.total);
  const pago = pagoFatura(t);
  const restante = Math.max(0, total - pago);
  const diaPagamento = dataPagamentoFatura(t);

  const linhas = f.itens.map((i) => {
    const meta = [
      brDataCurta(i.data),
      i.categoria ? rotuloCategoria(i.categoria) : '',
      i.parcelas > 1 ? i.parcelas + 'x' : ''
    ].filter(Boolean).join(' · ');

    return `
      <li class="dia-item">
        <div class="dia-item__texto">
          <span class="dia-item__nome">${esc(i.descricao || 'Lançamento')}</span>
          <span class="dia-item__meta">${esc(meta || 'Sem categoria')}</span>
        </div>
        <div class="dia-item__lado">
          <span class="dia-item__valor valor-neg">- ${brl(Math.abs(i.valor))}</span>
          ${itemFaturaAcoesHtml(i)}
        </div>
      </li>`;
  }).join('');

  return `
    <div class="dia-kpis">
      <div><span>Total da fatura</span><strong>${brl(total)}</strong></div>
      <div><span>Pago</span><strong>${brl(pago)}</strong></div>
      <div><span>Restante</span><strong>${brl(restante)}</strong></div>
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">${esc(f.rotulo)}</span>
        <span class="dia-secao__meta">${esc(f.cartaoNome)}</span>
      </div>
      <p class="transf-detalhe__meta">Ciclo ${esc(brDataCurta(f.inicio))} – ${esc(brDataCurta(f.fim))} · vence ${esc(brDataCurta(f.vencimento))}${diaPagamento ? ' · pago em ' + esc(brDataCurta(diaPagamento)) : ''}</p>
      ${f.itens.length
        ? '<ul class="dia-lista">' + linhas + '</ul>'
        : '<p class="dia-vazio">' + (f.quantidade > 0 ? 'Carregando os lançamentos…' : 'Nenhum lançamento nesta fatura.') + '</p>'}
    </div>

    ${rateioFaturaHtml(t) || responsaveisDetalheHtml(t)}
    ${pagamentosFaturaHtml(t)}`;
}

function detalheHtml(t) {
  if (t.fatura) return detalheFaturaHtml(t);

  const rotulo = t.categoria ? rotuloCategoria(t.categoria) : '';
  const sub = t.subcategoria ? rotuloCategoria(t.subcategoria) : '';

  return `
    <div class="dia-kpis">
      <div><span>Valor</span><strong>${valorCelula(t)}</strong></div>
      <div><span>Status</span><strong>${esc(rotuloStatus(t.status))}</strong></div>
      <div><span>Data</span><strong>${esc(brDataCurta(t.data) || '—')}</strong></div>
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Descrição</span>
        <span class="dia-secao__meta">${esc(rotuloTipo(t.tipo))}</span>
      </div>
      <p class="transf-detalhe__texto">${esc(t.descricao || 'Sem descrição')}</p>
      ${rotulo ? '<p class="transf-detalhe__meta">' + esc(iconeCategoria(t.categoria) + ' ' + rotulo + (sub ? ' › ' + sub : '')) + '</p>' : ''}
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Conta</span>
      </div>
      <div class="conta-linha">
        ${avatarBancoHtml(t.banco)}
        <span class="conta-nome">${esc(t.banco.nome || '—')}</span>
        ${t.tipo === 'transferencia' && t.destino.nome
          ? '<span class="transf-rota__seta" aria-hidden="true">→</span>' + avatarBancoHtml(t.destino) +
            '<span class="conta-nome">' + esc(t.destino.nome) + '</span>'
          : ''}
      </div>
    </div>

    ${responsaveisDetalheHtml(t)}
    ${pagamentosFaturaHtml(t)}`;
}

function modalShell() {
  let el = document.getElementById('transf-modal');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'transf-modal';
  el.className = 'dia-modal';
  el.hidden = true;
  el.innerHTML = `
    <div class="dia-modal__fundo" data-fechar-transf></div>
    <div class="dia-modal__painel" role="dialog" aria-modal="true" aria-labelledby="transf-modal-titulo">
      <header class="dia-modal__topo">
        <div class="dia-modal__cabeca">
          <p class="eyebrow" id="transf-modal-titulo">Detalhe do lançamento</p>
          <p class="dia-modal__data" data-transf-data></p>
        </div>
        <button class="btn-icone" type="button" data-fechar-transf aria-label="Fechar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="dia-modal__corpo" data-transf-corpo></div>
    </div>`;

  document.body.appendChild(el);

  el.querySelectorAll('[data-fechar-transf]').forEach((b) => {
    b.addEventListener('click', fecharDetalhe);
  });

  el.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const btn = alvo.closest('[data-fat-acao]');
    if (!btn) return;

    ev.preventDefault();

    const id = btn.dataset.id || '';
    const acao = btn.dataset.fatAcao;

    if (acao === 'ver') verItemFatura(id);
    else if (acao === 'editar') editarItemFatura(id);
    else if (acao === 'excluir') excluirItemFatura(id);
    else if (acao === 'voltar') voltarParaFatura();
  });

  return el;
}

export function fecharDetalhe() {
  const el = document.getElementById('transf-modal');
  if (el) el.hidden = true;
  estado.faturaDetalhe = null;
  estado.faturaVoltar = null;
  document.body.classList.remove('sem-rolagem');
}

function acharItem(id) {
  return estado.linhas.find((i) => i.id === id) || estado.itens.find((i) => i.id === id) || null;
}

async function abrirDetalhe(id) {
  const t = acharItem(id);
  if (!t) return;

  await abrirDetalheDe(t, null, false);
}

async function abrirDetalheDe(t, voltarPara, modoItem) {
  const el = modalShell();
  const dataEl = el.querySelector('[data-transf-data]');
  const corpo = el.querySelector('[data-transf-corpo]');

  const html = () => (modoItem ? corpoDetalheItemHtml(t) : corpoDetalheHtml(t));

  estado.faturaVoltar = voltarPara || null;
  estado.faturaDetalhe = t.fatura ? t : (voltarPara || null);

  if (dataEl) dataEl.textContent = dataLonga(t.data);
  if (corpo) corpo.innerHTML = html();

  el.hidden = false;
  document.body.classList.add('sem-rolagem');

  if (!t.fatura) return;

  const doCiclo = await transacoesDoCicloNoCartao(
    t.fatura.cartaoId, t.fatura.cartaoNome, t.fatura.inicio, t.fatura.fim, t.fatura.ref || '');

  estado.cartaoItens = mesclarTransacoes(estado.cartaoItens, doCiclo);

  const extras = itensDeTransacoesCartao(doCiclo);

  if (!t.fatura.itens.length && (t.fatura.quantidade > 0 || extras.length)) {
    try {
      const dado = await cartaoFaturaLancamentos(
        t.fatura.cartaoId, t.fatura.inicio, t.fatura.fim, t.fatura.ref || '');
      t.fatura.itens = mesclarItensFatura(itensFaturaDe(dado), extras);
    } catch (e) {
      t.fatura.itens = mesclarItensFatura(t.fatura.itens, extras);
    }
  } else if (extras.length) {
    t.fatura.itens = mesclarItensFatura(t.fatura.itens, extras);
  }

  await carregarRateioFatura(t);
  await carregarContasPagamento();

  if (corpo && !el.hidden) corpo.innerHTML = html();
}

/* ==== modal de pagamento da fatura ==== */

function faturaEmPagamento() {
  const id = estado.faturaPagando;
  if (!id) return null;
  return estado.linhas.find((i) => i.id === id) ||
    estado.faturas.find((i) => i.id === id) || null;
}

function fecharPagamento() {
  const el = document.getElementById('fatura-pagamento');
  if (el) el.hidden = true;
  estado.faturaPagando = null;

  const detalhe = document.getElementById('transf-modal');
  if (!detalhe || detalhe.hidden) document.body.classList.remove('sem-rolagem');
}

function pintarPagamento() {
  const el = document.getElementById('fatura-pagamento');
  const t = faturaEmPagamento();
  if (!el || !t || !t.fatura) return;

  const total = num(t.fatura.total);
  const pago = pagoFatura(t);
  const restante = Math.max(0, total - pago);
  const quitado = total > 0 && pago >= total - 0.01;

  const sub = el.querySelector('[data-pagamento-sub]');
  if (sub) {
    sub.textContent = t.fatura.rotulo + ' · ' + t.fatura.cartaoNome +
      ' · vence ' + brDataCurta(t.fatura.vencimento);
  }

  const kpis = el.querySelector('[data-pagamento-kpis]');
  if (kpis) {
    kpis.innerHTML =
      '<div><span>Total</span><strong>' + brl(total) + '</strong></div>' +
      '<div><span>Pago</span><strong>' + brl(pago) + '</strong></div>' +
      '<div><span>Restante</span><strong>' + brl(restante) + '</strong></div>';
  }

  const input = el.querySelector('[data-pagamento-valor]');
  if (input) {
    input.max = restante > 0 ? restante.toFixed(2) : '0';
    input.disabled = quitado;
  }

  const banco = el.querySelector('[data-pagamento-banco]');
  if (banco) {
    banco.value = estado.pagamentoBanco || '';
    banco.disabled = quitado;
  }

  const data = el.querySelector('[data-pagamento-data]');
  if (data) {
    data.value = estado.pagamentoData || dataHoje();
    data.disabled = quitado;
  }

  const confirmar = el.querySelector('[data-pagamento-confirmar]');
  if (confirmar) {
    confirmar.disabled = quitado;
    confirmar.textContent = quitado ? 'Fatura quitada' : 'Pagar';
  }

  const desfazer = el.querySelector('[data-pagamento-desfazer]');
  if (desfazer) desfazer.hidden = pago <= 0;
}

// Contas da casa para escolher de onde saiu o dinheiro do pagamento.
async function carregarContasPagamento() {
  if (estado.contas.length) return estado.contas;

  try {
    const dado = await contasSaldos();
    estado.contas = lista(dado, ['contas', 'itens', 'dados'])
      .map((c) => ({
        id: String(pegar(c, ['id', 'conta_id', 'banco_id', 'uuid'], '') || ''),
        nome: String(pegar(c, ['nome', 'conta', 'banco', 'name', 'descricao'], 'Conta') || 'Conta'),
        logo: caminhoLogo(pegar(c, ['logo', 'logo_url', 'imagem'], '') || ''),
        icone: String(pegar(c, ['icone', 'icone_nome', 'icon'], '') || ''),
        cor: String(pegar(c, ['cor', 'color'], '') || '')
      }))
      .filter((c) => c.id);
  } catch (e) {
    estado.contas = [];
  }

  return estado.contas;
}

function opcoesContaPagamento() {
  return ['<option value="">Selecione a conta</option>']
    .concat(estado.contas.map((c) =>
      '<option value="' + esc(c.id) + '">' + esc(c.nome) + '</option>'))
    .join('');
}

function modalPagamento() {
  let el = document.getElementById('fatura-pagamento');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'fatura-pagamento';
  el.className = 'dia-modal';
  el.hidden = true;
  el.innerHTML = `
    <div class="dia-modal__fundo" data-fechar-pagamento></div>
    <div class="dia-modal__painel dia-modal__painel--estreito" role="dialog" aria-modal="true" aria-labelledby="fatura-pagamento-titulo">
      <header class="dia-modal__topo">
        <div class="dia-modal__cabeca">
          <p class="eyebrow" id="fatura-pagamento-titulo">Pagar fatura</p>
          <p class="dia-modal__data" data-pagamento-sub></p>
        </div>
        <button class="btn-icone" type="button" data-fechar-pagamento aria-label="Fechar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="dia-modal__corpo">
        <div class="dia-kpis" data-pagamento-kpis></div>
        <form class="pagamento-form" data-pagamento-form>
          <label class="campo">
            <span class="campo__rotulo">Conta que pagou</span>
            <select data-pagamento-banco required></select>
          </label>
          <label class="campo">
            <span class="campo__rotulo">Data do pagamento</span>
            <input type="date" data-pagamento-data required>
          </label>
          <label class="campo">
            <span class="campo__rotulo">Valor do pagamento</span>
            <input type="number" step="0.01" min="0.01" inputmode="decimal"
              data-pagamento-valor autocomplete="off" required>
          </label>
          <div class="pagamento-atalhos">
            <button class="btn-atalho" type="button" data-pagamento-atalho="metade">50%</button>
            <button class="btn-atalho" type="button" data-pagamento-atalho="restante">Restante</button>
          </div>
          <p class="pagamento-erro" data-pagamento-erro hidden></p>
          <div class="pagamento-acoes">
            <button class="btn btn--fantasma" type="button" data-fechar-pagamento>Cancelar</button>
            <button class="btn btn--primario" type="submit" data-pagamento-confirmar>Pagar</button>
          </div>
          <button class="btn-link" type="button" data-pagamento-desfazer hidden>Desfazer o último pagamento</button>
        </form>
      </div>
    </div>`;

  document.body.appendChild(el);

  el.querySelectorAll('[data-fechar-pagamento]').forEach((b) => {
    b.addEventListener('click', fecharPagamento);
  });

  el.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const atalho = alvo.closest('[data-pagamento-atalho]');
    if (atalho) {
      const t = faturaEmPagamento();
      const input = el.querySelector('[data-pagamento-valor]');
      if (!t || !input || input.disabled) return;

      const restante = restanteFatura(t);
      const modo = atalho.dataset.pagamentoAtalho;
      const valor = modo === 'metade' ? Math.round((restante / 2) * 100) / 100 : restante;
      input.value = valor.toFixed(2);
      return;
    }

    if (alvo.closest('[data-pagamento-desfazer]')) {
      desfazerPagamentoFatura();
    }
  });

  const form = el.querySelector('[data-pagamento-form]');
  if (form) {
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      pagarFaturaParcial();
    });
  }

  el.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.matches('[data-pagamento-banco]')) {
      estado.pagamentoBanco = alvo.value || '';
      return;
    }

    if (alvo.matches('[data-pagamento-data]')) {
      estado.pagamentoData = alvo.value || '';
    }
  });

  return el;
}

async function abrirPagamentoFatura(t) {
  if (!t || !t.fatura) return;

  estado.faturaPagando = t.id;
  const el = modalPagamento();

  await carregarContasPagamento();

  const banco = el.querySelector('[data-pagamento-banco]');
  if (banco) {
    banco.innerHTML = opcoesContaPagamento();
    if (!estado.pagamentoBanco) {
      estado.pagamentoBanco = estado.banco || (estado.contas[0] ? estado.contas[0].id : '');
    }
    banco.value = estado.pagamentoBanco;
  }

  if (!estado.pagamentoData) estado.pagamentoData = dataHoje();

  const data = el.querySelector('[data-pagamento-data]');
  if (data) data.value = estado.pagamentoData;

  pintarPagamento();

  el.hidden = false;
  document.body.classList.add('sem-rolagem');

  const input = el.querySelector('[data-pagamento-valor]');
  const erro = el.querySelector('[data-pagamento-erro]');
  if (erro) erro.hidden = true;

  if (input && !input.disabled) {
    input.value = restanteFatura(t).toFixed(2);
    setTimeout(() => { try { input.focus(); input.select(); } catch (e) { /* foco opcional */ } }, 40);
  }
}

async function pagarFaturaParcial() {
  const el = document.getElementById('fatura-pagamento');
  const t = faturaEmPagamento();
  if (!el || !t || !t.fatura || estado.ocupado) return;

  const input = el.querySelector('[data-pagamento-valor]');
  const bancoSel = el.querySelector('[data-pagamento-banco]');
  const dataSel = el.querySelector('[data-pagamento-data]');
  const erro = el.querySelector('[data-pagamento-erro]');
  const confirmar = el.querySelector('[data-pagamento-confirmar]');

  const valor = Math.round(num(input && input.value) * 100) / 100;
  const restante = restanteFatura(t);
  const bancoId = bancoSel && bancoSel.value ? String(bancoSel.value) : '';
  const dataPag = dataSel && dataSel.value ? String(dataSel.value) : '';

  const falhar = (msg) => {
    if (erro) { erro.textContent = msg; erro.hidden = false; }
  };

  if (erro) erro.hidden = true;

  if (!bancoId) { falhar('Selecione a conta que pagou a fatura.'); return; }
  if (!dataPag) { falhar('Informe a data do pagamento.'); return; }
  if (!(valor > 0)) { falhar('Informe um valor maior que zero.'); return; }
  if (valor > restante + 0.001) {
    falhar('O valor é maior que o restante da fatura (' + brl(restante) + ').');
    return;
  }

  estado.ocupado = t.id;
  if (confirmar) { confirmar.disabled = true; confirmar.textContent = 'Pagando…'; }

  try {
    const dado = await cartaoFaturaPagarParcial(
      t.fatura.cartaoId, t.fatura.inicio, t.fatura.fim, valor, bancoId, dataPag);

    estado.pagamentoBanco = bancoId;
    estado.pagamentoData = dataPag;

    aplicarPagamentoFatura(t, dado);

    // A data da linha continua sendo o vencimento: o pagamento não a move.
    t.data = t.fatura.vencimento;

    estado.erro = null;
    estado.erroCodigo = null;

    fecharPagamento();
    pintarTabela();
    toast('Pagamento de ' + brl(valor) + ' registrado.');
  } catch (e) {
    falhar(e && e.message ? e.message : String(e));
  } finally {
    estado.ocupado = null;
    if (confirmar) { confirmar.disabled = false; confirmar.textContent = 'Pagar'; }
    pintarPagamento();
  }
}

async function desfazerPagamentoFatura() {
  const el = document.getElementById('fatura-pagamento');
  const t = faturaEmPagamento();
  if (!el || !t || !t.fatura || estado.ocupado) return;

  if (!window.confirm('Desfazer o último pagamento desta fatura?')) return;

  const erro = el.querySelector('[data-pagamento-erro]');
  if (erro) erro.hidden = true;

  estado.ocupado = t.id;

  try {
    const dado = await cartaoFaturaDesfazerParcial(
      t.fatura.cartaoId, t.fatura.inicio, t.fatura.fim);

    aplicarPagamentoFatura(t, dado);

    // Desfazer também não move a linha: ela segue no vencimento.
    t.data = t.fatura.vencimento;

    estado.erro = null;
    estado.erroCodigo = null;

    fecharPagamento();
    pintarTabela();
    toast('Pagamento desfeito.');
  } catch (e) {
    if (erro) { erro.textContent = e && e.message ? e.message : String(e); erro.hidden = false; }
  } finally {
    estado.ocupado = null;
    pintarPagamento();
  }
}

/* ==== controles ==== */

async function alternarStatus(id) {
  const t = acharItem(id);
  if (!t || estado.ocupado) return;

  if (t.fatura) {
    abrirPagamentoFatura(t);
    return;
  }

  const multi = t.responsaveis && t.responsaveis.length > 1;
  const info = pagamentoDe(t);
  const temRateio = Boolean(multi && window.Pagamentos && info && info.status && info.status !== 'sem_parte');

  estado.ocupado = id;
  pintarTabela();

  try {
    if (temRateio) {
      if (minhaPartePaga(t)) {
        await window.Pagamentos.desfazerMinhaParte(id);
        t.status = 'previsto';
      } else {
        const restante = Math.max(0, num(info.minha_parte) - num(info.pago));
        if (restante > 0) {
          await window.Pagamentos.pagarMinhaParte(id, restante, t.banco && t.banco.id);
        }

        await carregarPagamentos(estado.itens);

        const q = quitacaoDe(t);
        if (q && q.quitado && !ehRealizado(t.status)) {
          await transacaoAlternarStatus(id);
          t.status = 'realizado';
        }
      }

      await carregarPagamentos(estado.itens);
      estado.erro = null;
      estado.erroCodigo = null;
      return;
    }

    const anterior = t.status;
    t.status = ehRealizado(anterior) ? 'previsto' : 'realizado';
    pintarTabela();

    try {
      await transacaoAlternarStatus(id);
      estado.erro = null;
    } catch (e) {
      t.status = anterior;
      throw e;
    }
  } catch (e) {
    estado.erro = e && e.message ? e.message : String(e);
    estado.erroCodigo = ehRpcAusente(estado.erro) ? 'rpc-ausente' : 'generico';
  } finally {
    estado.ocupado = null;
    pintarTabela();
  }
}

async function excluir(id) {
  const t = acharItem(id);
  if (!t || estado.ocupado || t.fatura) return;

  const nome = t.descricao || rotuloTipo(t.tipo);
  if (!window.confirm('Excluir "' + nome + '"? Esta ação não pode ser desfeita.')) return;

  estado.ocupado = id;
  pintarTabela();

  try {
    await transacaoExcluir(id);
    estado.itens = estado.itens.filter((i) => i.id !== id);
    delete estado.pagamentos[String(id)];
    delete estado.quitacoes[String(id)];
    estado.erro = null;
    estado.erroCodigo = null;
  } catch (e) {
    estado.erro = e && e.message ? e.message : String(e);
    estado.erroCodigo = ehRpcAusente(estado.erro) ? 'rpc-ausente' : 'generico';
  } finally {
    estado.ocupado = null;
    pintarTabela();
  }
}

function ligarTabela(slot) {
  if (!slot || slot.dataset.ligado === '1') return;
  slot.dataset.ligado = '1';

  slot.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const pag = alvo.closest('[data-pag]');
    if (pag) {
      ev.preventDefault();
      if (pag.disabled) return;

      const alvoPag = pag.dataset.pag;
      const itens = filtrarTabela();
      const totalPaginas = Math.max(1, Math.ceil(itens.length / estado.porPagina));

      let destino = estado.pagina;
      if (alvoPag === 'prev') destino = estado.pagina - 1;
      else if (alvoPag === 'next') destino = estado.pagina + 1;
      else destino = Number(alvoPag);

      if (!Number.isFinite(destino)) return;
      destino = Math.max(1, Math.min(totalPaginas, destino));
      if (destino === estado.pagina) return;

      estado.pagina = destino;
      pintarTabela();

      const bloco = document.querySelector('.lanc-bloco');
      if (bloco && typeof bloco.scrollIntoView === 'function') {
        bloco.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    const btn = alvo.closest('[data-acao]');
    if (!btn) return;

    ev.preventDefault();
    const id = btn.dataset.id;
    const acao = btn.dataset.acao;

    ev.__lancTratado = true;

    if (acao === 'status') alternarStatus(id);
    else if (acao === 'excluir') excluir(id);
    else if (acao === 'editar') editar(id);
    else if (acao === 'ver') abrirDetalhe(id);
  });
}

/* ==== entrada ==== */

// Repinta ao cruzar o limite mobile/desktop para trocar tabela por cartões.
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const consulta = window.matchMedia('(max-width: 720px)');
  const aoTrocar = () => {
    if (document.getElementById('lanc-corpo')) pintarTabela();
  };
  if (typeof consulta.addEventListener === 'function') consulta.addEventListener('change', aoTrocar);
  else if (typeof consulta.addListener === 'function') consulta.addListener(aoTrocar);
}

// Busca o período inteiro em lotes. O p_limit da RPC cortava a lista quando
// o período tinha muitos lançamentos. Aqui o offset avança pelo número de
// linhas realmente devolvidas, e o laço para quando não vem nada novo — o que
// também protege contra uma RPC que ignore o offset e repita a mesma página.
async function carregarTodos(inicio, fim) {
  const vistos = new Map();
  let offset = 0;

  for (let lote = 0; lote < MAX_LOTES; lote += 1) {
    const dado = await transacoesListar(inicio, fim, { limit: estado.lote, offset });
    const brutos = lista(dado, ['transacoes', 'transferencias', 'itens', 'dados', 'registros', 'rows']);

    if (!brutos.length) break;

    let novos = 0;
    brutos.forEach((t) => {
      const id = String(pegar(t, ['id', 'transacao_id', 'uuid'], '') || '');
      if (!id || vistos.has(id)) return;
      vistos.set(id, t);
      novos += 1;
    });

    if (!novos) break;
    offset += brutos.length;
  }

  return Array.from(vistos.values());
}

export async function renderTransferencias(ctx) {
  const slot = document.getElementById('transf-corpo');
  if (!slot) return;

  estado.ctx = ctx;
  estado.periodo = ctx && ctx.inicio && ctx.fim
    ? { inicio: String(ctx.inicio).slice(0, 10), fim: String(ctx.fim).slice(0, 10) }
    : null;
  estado.banco = ctx && ctx.bancoId ? String(ctx.bancoId) : '';
  estado.pagina = 1;
  estado.carregando = true;
  estado.erro = null;
  estado.erroCodigo = null;
  estado.linhas = [];
  estado.faturas = [];
  estado.cartaoItens = [];
  estado.pagamentosFatura = {};
  estado.faturaPagando = null;

  slot.innerHTML = shellHtml();
  ligarTabela(slot);
  sincronizarPeriodoUI();

  definirBancoFiltro(estado.banco);
  pintarTabela();

  // Aquece a árvore de categorias enquanto a tabela carrega: quando o
  // formulário abrir, as subcategorias já estão em memória.
  carregarArvore().catch(() => { /* sem árvore: seguem histórico e cache */ });

  try {
    // Sem filtro de banco na chamada: compra de cartão não tem banco_id e o
    // filtro de conta zerava a lista. O filtro de conta é aplicado depois, no
    // cliente, por filtrarLista.
    const [brutos, pessoas, eu] = await Promise.all([
      carregarTodos(ctx.inicio, ctx.fim),
      pessoasListar().catch(() => null),
      usuarioAtual().catch(() => null)
    ]);

    if (estado.ctx !== ctx) return;

    const todos = normalizar(brutos);

    const ids = todos.map((t) => t.id).filter(Boolean);
    const divisoes = await divisoesListar(ids).catch(() => null);

    if (estado.ctx !== ctx) return;

    aplicarDivisoes(todos, divisoes);
    resolverResponsaveis(todos, mapaPessoas(pessoas), eu);

    const ini = String(ctx.inicio).slice(0, 10);
    const fim = String(ctx.fim).slice(0, 10);

    estado.itens = todos.filter((t) => t.data >= ini && t.data <= fim);
    estado.cartaoItens = estado.itens.filter((t) => t.cartao_id);

    await carregarFaturas();
    if (estado.ctx !== ctx) return;

    await carregarPagamentos(estado.itens);

    if (estado.ctx !== ctx) return;

    estado.erro = null;
    estado.erroCodigo = null;
  } catch (e) {
    if (estado.ctx !== ctx) return;
    const msg = e && e.message ? e.message : String(e);
    estado.itens = [];
    estado.faturas = [];
    estado.linhas = [];
    estado.pagamentos = {};
    estado.quitacoes = {};
    estado.pagamentosFatura = {};
    estado.erro = msg;
    estado.erroCodigo = ehRpcAusente(msg) ? 'rpc-ausente' : 'generico';
  }

  estado.carregando = false;
  pintarTabela();
  sincronizarPeriodoUI();
}

/* ==== edição ==== */

function editar(id) {
  const t = acharItem(id);
  if (!t || t.fatura) return;

  abrirFormulario({
    item: t,
    onSalvo: () => renderTransferencias(estado.ctx)
  });
}

/* ==== delegação global dos botões ==== */
// Garante que status, edição e exclusão respondam mesmo quando a tabela
// é repintada num container que não passou por ligarTabela.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (ev) => {
    if (ev.__lancTratado) return;

    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const btn = alvo.closest('[data-acao]');
    if (!btn) return;
    if (!document.getElementById('lanc-corpo')) return;

    ev.preventDefault();

    const id = btn.dataset.id;
    const acao = btn.dataset.acao;

    if (acao === 'status') alternarStatus(id);
    else if (acao === 'excluir') excluir(id);
    else if (acao === 'editar') editar(id);
    else if (acao === 'ver') abrirDetalhe(id);
  });
}

/* ==== botão "Filtros": delegação global ==== */
// Sobrevive à recriação do container da barra: se o container já tratou o
// clique (flag __lancFiltros), aqui é ignorado.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (ev) => {
    if (ev.__lancFiltros) return;

    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const botao = alvo.closest('[data-lanc-filtros-toggle]');
    if (!botao) return;

    ev.preventDefault();
    ev.__lancFiltros = true;
    alternarFiltrosBarra();
  });
}

/* ==== navegação de período: delegação global ==== */
// O controle é <button>, então o evento é click, não change. A delegação no
// documento sobrevive à recriação do #transf-corpo e ao ligarTabela.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (ev) => {
    if (ev.__lancPeriodo) return;

    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const nav = alvo.closest('[data-periodo]');
    if (!nav) return;

    ev.preventDefault();
    ev.__lancPeriodo = true;

    const acao = nav.dataset.periodo;
    if (acao === 'prev') irParaMes(-1);
    else if (acao === 'next') irParaMes(1);
    else if (acao === 'hoje') {
      const agora = new Date();
      const lim = limitesDoMes(agora.getFullYear(), agora.getMonth() + 1);
      if (lim) irParaPeriodo(lim.inicio, lim.fim);
    }
  });
}

// Liga o vínculo de categoria e subcategoria do formulário assim que o modal
// de lançamento aparece na tela.
vigiarFormularioCategoria();