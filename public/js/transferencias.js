// public/js/transferencias.js
// Tabela única de lançamentos: transações, transferências e pagamentos de fatura.
// Sem agrupamento por data. Suporta múltiplos responsáveis (rateio).
// A barra de filtros é renderizada no nível da página (filtrosLancamentosHtml).
// Paginação fixa de 10 registros por página.
// O switch da linha paga a parte do usuário logado quando há mais de um responsável.
// O selo do valor segue a regra: switch ligado + responsável único = Finalizado;
// switch ligado + vários responsáveis = Em aberto até todos quitarem.
// Notifica ouvintes a cada mudança de filtro para os agregados da página.
// Compras de cartão são agrupadas em uma linha por fatura ("Fatura Janeiro 2027 (Cartão A)").
// O rótulo e a data da fatura usam o vencimento real do cartão, e a fatura só
// aparece no período em que vence — não no mês das compras.
// A janela de cartão é buscada sem filtro de banco, porque compra de cartão não
// tem banco_id e o filtro de conta zerava as faturas.
import {
  transacoesListar,
  transacaoAlternarStatus,
  transacaoExcluir,
  divisoesListar,
  pessoasListar,
  usuarioAtual,
  cartoesListar,
  cartaoFaturas,
  cartaoFaturaPagar
} from './dados.js';
import { bancoPreset, caminhoLogo, iconeCategoria, rotuloCategoria } from './presets.js';
import { minhaParte, temMarcacao } from './agregados.js';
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

/* ==== estado ==== */

const POR_PAGINA = 10;

// Janela extra de busca para capturar ciclos de cartão que fecham antes do
// período mas vencem dentro dele.
const JANELA_CARTAO = 120;

const estado = {
  ctx: null,
  itens: [],
  cartaoItens: [],
  linhas: [],
  ciclos: new Map(),
  cartoes: new Map(),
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
  limite: 3000,
  limiteCartao: 5000,
  carregando: false,
  erro: null,
  erroCodigo: null,
  pagamentos: {},
  quitacoes: {},
  ocupado: null
};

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
  const d = t && t.dados && typeof t.dados === 'object' ? t.dados : null;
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

      return {
        id: String(campo(t, ['id', 'transacao_id', 'uuid'], '') || ''),
        data: String(campo(t, ['data', 'data_ref', 'data_transacao', 'dia', 'date'], '')).slice(0, 10),
        descricao: String(campo(t, ['descricao', 'historico', 'titulo', 'observacao'], '') || ''),
        tipo,
        status: campo(t, ['status', 'situacao'], null),
        valor: num(campo(t, ['valor', 'valor_total', 'minha_parte_valor', 'total', 'amount'], 0)),
        categoria: String(campo(t, ['categoria_text', 'categoria', 'categoria_nome', 'plano_conta'], '') || ''),
        subcategoria: String(campo(t, ['subcategoria_text', 'subcategoria', 'subcategoria_nome'], '') || ''),
        cartao_id: String(campo(t, ['cartao_id', 'card_id'], '') || ''),
        cartao_nome: String(campo(t, ['cartao_nome', 'cartao_apelido'], '') || ''),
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

function marcadoDe(t) {
  if (t.responsaveis && t.responsaveis.length > 1) {
    const pago = minhaPartePaga(t);
    if (pago !== null) return pago;
  }
  return ehRealizado(t.status);
}

function rotuloAlternar(t, marcado) {
  if (t.fatura) return marcado ? 'Fatura paga' : 'Pagar a fatura';
  if (t.responsaveis && t.responsaveis.length > 1) {
    return marcado ? 'Desfazer o pagamento da minha parte' : 'Pagar a minha parte';
  }
  return marcado ? 'Marcar como previsto' : 'Marcar como realizado';
}

// Regra do selo:
// switch ligado + responsável único = Finalizado
// switch ligado + vários responsáveis = Em aberto até todos quitarem
function seloPagamento(t) {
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
  const v = Math.abs(t.valor);
  const classe = t.tipo === 'receita'
    ? 'lanc-valor--pos'
    : t.tipo === 'transferencia'
      ? 'lanc-valor--neutro'
      : 'lanc-valor--neg';
  const sinal = t.tipo === 'receita' ? '+ ' : t.tipo === 'transferencia' ? '' : '- ';

  const principal = '<span class="lanc-valor ' + classe + '">' + sinal + brl(v) + '</span>';

  const selo = seloPagamento(t);
  const marca = selo ? '<span class="lanc-selo">' + selo + '</span>' : '';

  const parte = minhaParteCelula(t);
  if (parte !== null) {
    return principal + '<span class="lanc-parte">Sua parte ' + brl(parte) + '</span>' + marca;
  }

  if (t.responsaveis.length > 1) {
    return principal + '<span class="lanc-parte">' + t.responsaveis.length + ' responsáveis</span>' + marca;
  }

  return principal + marca;
}

function valorCartao(t) {
  const v = Math.abs(t.valor);
  const classe = t.tipo === 'receita'
    ? 'lanc-valor--pos'
    : t.tipo === 'transferencia'
      ? 'lanc-valor--neutro'
      : 'lanc-valor--neg';
  const sinal = t.tipo === 'receita' ? '+ ' : t.tipo === 'transferencia' ? '' : '- ';

  return '<span class="lanc-cartao__valor lanc-valor ' + classe + '">' +
    sinal + brl(v) + '</span>';
}

function acoesHtml(t) {
  if (t.fatura) {
    return '<button class="btn-acao" type="button" data-acao="ver" data-id="' + esc(t.id) + '" title="Ver lançamentos" aria-label="Ver lançamentos">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>' +
      '</button>';
  }

  return '<button class="btn-acao" type="button" data-acao="editar" data-id="' + esc(t.id) + '" title="Editar" aria-label="Editar">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>' +
    '</button>' +
    '<button class="btn-acao btn-acao--perigo" type="button" data-acao="excluir" data-id="' + esc(t.id) + '" title="Excluir" aria-label="Excluir">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>' +
    '</button>';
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

  const rodape = parte !== null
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

async function carregarCiclos(itens) {
  estado.ciclos = new Map();
  estado.cartoes = new Map();

  const ids = [];
  (itens || []).forEach((t) => {
    if (t.cartao_id && ids.indexOf(t.cartao_id) < 0) ids.push(t.cartao_id);
  });

  if (!ids.length) return;

  try {
    const dado = await cartoesListar();
    lista(dado, ['cartoes', 'itens', 'dados']).forEach((c) => {
      const id = String(pegar(c, ['id', 'cartao_id'], '') || '');
      if (!id) return;
      estado.cartoes.set(id, {
        id,
        nome: String(pegar(c, ['nome', 'apelido', 'name'], 'Cartão') || 'Cartão'),
        diaFechamento: num(pegar(c, ['dia_fechamento', 'fechamento'], 0)),
        diaVencimento: num(pegar(c, ['dia_vencimento', 'vencimento'], 0))
      });
    });
  } catch (e) {
    /* segue com o rótulo pelo mês da compra */
  }

  await Promise.all(ids.map(async (id) => {
    try {
      const dado = await cartaoFaturas(id, 12);
      const faturas = lista(dado, ['faturas', 'itens', 'dados'])
        .map((f) => ({
          inicio: String(pegar(f, ['inicio'], '') || '').slice(0, 10),
          fim: String(pegar(f, ['fim'], '') || '').slice(0, 10),
          vencimento: String(pegar(f, ['vencimento', 'ref'], '') || '').slice(0, 10)
        }))
        .filter((f) => f.inicio && f.fim);

      estado.ciclos.set(id, faturas);
    } catch (e) {
      estado.ciclos.set(id, []);
    }
  }));
}

function cicloDe(t) {
  const faturas = estado.ciclos.get(String(t.cartao_id || '')) || [];
  const achada = faturas.find((f) => t.data >= f.inicio && t.data <= f.fim);
  if (achada) return achada;

  const p = String(t.data || '').split('-');
  if (p.length < 3) return null;

  const ano = Number(p[0]);
  const mes = Number(p[1]) - 1;
  if (!Number.isFinite(ano) || !Number.isFinite(mes)) return null;

  return {
    inicio: iso(new Date(ano, mes, 1)),
    fim: iso(new Date(ano, mes + 1, 0)),
    vencimento: ''
  };
}

// Vencimento real da fatura: aceita o valor da RPC só quando ele não é apenas
// o fim do ciclo; caso contrário aplica o dia de vencimento do cartão no mês
// seguinte ao fechamento.
function vencimentoDe(ciclo, cartao) {
  const bruto = String((ciclo && ciclo.vencimento) || '').slice(0, 10);
  const fim = String((ciclo && ciclo.fim) || '').slice(0, 10);
  const dia = cartao ? num(cartao.diaVencimento) : 0;

  if (bruto && bruto !== fim) return bruto;
  if (!dia || !fim) return bruto || fim;

  const p = fim.split('-');
  if (p.length < 3) return bruto || fim;

  const ano = Number(p[0]);
  const mes = Number(p[1]);
  if (!Number.isFinite(ano) || !Number.isFinite(mes)) return bruto || fim;

  const ultimo = new Date(ano, mes + 1, 0).getDate();
  const d = Math.min(Math.max(Math.trunc(dia), 1), ultimo);
  return iso(new Date(ano, mes, d));
}

// O rótulo segue o mês do vencimento: compras de novembro com vencimento em
// janeiro aparecem como "Fatura Janeiro 2027".
function rotuloFatura(venc) {
  const p = String(venc || '').slice(0, 10).split('-');
  if (p.length < 3) return 'Fatura do ciclo';
  const nome = MESES[Number(p[1]) - 1] || '';
  return 'Fatura ' + capitalizar(nome) + ' ' + p[0];
}

function agruparFaturas(itens) {
  const saida = [];
  const mapa = new Map();

  itens.forEach((t) => {
    if (!t.cartao_id) { saida.push(t); return; }

    const ciclo = cicloDe(t);
    if (!ciclo) { saida.push(t); return; }

    const chave = t.cartao_id + '|' + ciclo.inicio;
    let grupo = mapa.get(chave);

    if (!grupo) {
      const cartao = estado.cartoes.get(String(t.cartao_id)) || null;
      const nome = (cartao && cartao.nome) || t.cartao_nome || 'Cartão';
      const venc = vencimentoDe(ciclo, cartao);

      grupo = {
        id: 'fatura:' + chave,
        data: venc,
        descricao: rotuloFatura(venc) + ' (' + nome + ')',
        tipo: 'fatura',
        status: 'realizado',
        valor: 0,
        categoria: '',
        subcategoria: '',
        cartao_id: String(t.cartao_id),
        cartao_nome: nome,
        banco: { id: '', nome, logo: '', icone: '💳', cor: '' },
        destino: { id: '', nome: '', logo: '', icone: '', cor: '' },
        responsaveis: [],
        responsavel: null,
        fatura: {
          cartaoId: String(t.cartao_id),
          cartaoNome: nome,
          inicio: ciclo.inicio,
          fim: ciclo.fim,
          vencimento: venc,
          rotulo: rotuloFatura(venc),
          itens: []
        }
      };

      mapa.set(chave, grupo);
      saida.push(grupo);
    }

    grupo.fatura.itens.push(t);
    grupo.valor += Math.abs(t.valor);

    if (!ehRealizado(t.status)) grupo.status = 'previsto';

    t.responsaveis.forEach((r) => {
      const marca = String(r.id || '') || ('nome:' + normalizarNome(r.nome));
      let alvo = grupo.responsaveis.find((x) =>
        (String(x.id || '') || ('nome:' + normalizarNome(x.nome))) === marca);

      if (!alvo) {
        alvo = { id: r.id, nome: r.nome, avatar: r.avatar, valor: 0, eu: false };
        grupo.responsaveis.push(alvo);
      }

      alvo.valor += num(r.valor);
      if (r.eu) alvo.eu = true;
    });
  });

  saida.forEach((t) => {
    if (!t.fatura) return;
    t.responsavel = t.responsaveis[0] || null;
  });

  return saida;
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

export function filtrosLancamentosHtml() {
  return `
    <div class="filtros-barra">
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

  container.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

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

  container.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo || !alvo.closest('[data-lanc-limpar]')) return;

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
}

function shellHtml() {
  return `
    <div class="lanc-topo">
      <div class="transf-card__cabeca">
        <p class="eyebrow">Lançamentos</p>
        <h2 class="lanc-titulo">Transações, transferências e faturas</h2>
      </div>
      <div class="transf-topo__pills">
        <span class="pill pill--neutro" id="lanc-contagem">—</span>
        <span class="pill pill--ok" id="lanc-total">—</span>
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
    if (estado.status && chaveStatus(t.status) !== chaveStatus(estado.status)) return false;
    if (estado.categoria && t.categoria !== estado.categoria) return false;
    if (estado.subcategoria && t.subcategoria !== estado.subcategoria) return false;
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

// Lista exibida na tabela: compras de cartão viram uma linha por fatura, e a
// fatura só entra no período em que vence.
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
    const cartoes = filtrarLista(estado.cartaoItens, { ignorarBanco: true });
    faturas = agruparFaturas(cartoes).filter((f) => dentroPeriodo(f.data));
  }

  let linhas = comuns.concat(faturas);
  if (estado.tipo) linhas = linhas.filter((t) => t.tipo === estado.tipo);

  estado.linhas = ordenar(linhas);
  return estado.linhas;
}

// Saldo da lista considerando apenas a parte do usuário logado.
function saldoDe(itens) {
  const marcado = temMarcacao(itens);
  return itens.reduce((s, t) => {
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

  preencherSelect('[data-lanc-status]', 'Todos os status',
    vistos((t) => (t.status ? { valor: String(t.status), rotulo: rotuloStatus(t.status) } : null)),
    estado.status);

  preencherSelect('[data-lanc-categoria]', 'Todas as categorias',
    vistos((t) => (t.categoria ? { valor: t.categoria, rotulo: rotuloCategoria(t.categoria) } : null)),
    estado.categoria);

  const subs = estado.categoria
    ? estado.itens.filter((t) => t.categoria === estado.categoria)
    : estado.itens;

  const listaSubs = [];
  subs.forEach((t) => {
    if (!t.subcategoria) return;
    if (listaSubs.some((o) => o.valor === t.subcategoria)) return;
    listaSubs.push({ valor: t.subcategoria, rotulo: rotuloCategoria(t.subcategoria) });
  });
  listaSubs.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));

  preencherSelect('[data-lanc-subcategoria]', 'Todas as subcategorias', listaSubs, estado.subcategoria);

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
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>');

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
  corpo.innerHTML = pagina.map(desenhar).join('');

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

function detalheFaturaHtml(t) {
  const f = t.fatura;

  const linhas = f.itens.map((i) => {
    const meta = [brDataCurta(i.data), i.categoria ? rotuloCategoria(i.categoria) : '']
      .filter(Boolean).join(' · ');

    return `
      <li class="dia-item">
        <div class="dia-item__texto">
          <span class="dia-item__nome">${esc(i.descricao || 'Lançamento')}</span>
          <span class="dia-item__meta">${esc(meta || 'Sem categoria')}</span>
        </div>
        <div class="dia-item__lado">
          <span class="dia-item__valor valor-neg">- ${brl(Math.abs(i.valor))}</span>
        </div>
      </li>`;
  }).join('');

  return `
    <div class="dia-kpis">
      <div><span>Total da fatura</span><strong>${brl(t.valor)}</strong></div>
      <div><span>Vencimento</span><strong>${esc(brDataCurta(f.vencimento) || '—')}</strong></div>
      <div><span>Lançamentos</span><strong>${f.itens.length}</strong></div>
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">${esc(f.rotulo)}</span>
        <span class="dia-secao__meta">${esc(f.cartaoNome)}</span>
      </div>
      <p class="transf-detalhe__meta">Ciclo ${esc(brDataCurta(f.inicio))} – ${esc(brDataCurta(f.fim))}</p>
      <ul class="dia-lista">${linhas}</ul>
    </div>

    ${responsaveisDetalheHtml(t)}`;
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

    ${responsaveisDetalheHtml(t)}`;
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

  return el;
}

export function fecharDetalhe() {
  const el = document.getElementById('transf-modal');
  if (el) el.hidden = true;
  document.body.classList.remove('sem-rolagem');
}

function acharItem(id) {
  return estado.linhas.find((i) => i.id === id) || estado.itens.find((i) => i.id === id) || null;
}

function abrirDetalhe(id) {
  const t = acharItem(id);
  if (!t) return;

  const el = modalShell();
  const dataEl = el.querySelector('[data-transf-data]');
  const corpo = el.querySelector('[data-transf-corpo]');

  if (dataEl) dataEl.textContent = dataLonga(t.data);
  if (corpo) corpo.innerHTML = detalheHtml(t);

  el.hidden = false;
  document.body.classList.add('sem-rolagem');
}

/* ==== controles ==== */

async function alternarFatura(t) {
  if (marcadoDe(t)) {
    toast('Esta fatura já está paga.');
    return;
  }

  const f = t.fatura;
  if (!window.confirm('Marcar a ' + f.rotulo.toLowerCase() +
    ' como paga? Os lançamentos do ciclo serão marcados como realizados.')) return;

  estado.ocupado = t.id;
  pintarTabela();

  try {
    await cartaoFaturaPagar(f.cartaoId, f.inicio, f.fim);
    await renderTransferencias(estado.ctx);
  } catch (e) {
    estado.erro = e && e.message ? e.message : String(e);
    estado.erroCodigo = ehRpcAusente(estado.erro) ? 'rpc-ausente' : 'generico';
  } finally {
    estado.ocupado = null;
    pintarTabela();
  }
}

async function alternarStatus(id) {
  const t = acharItem(id);
  if (!t || estado.ocupado) return;

  if (t.fatura) {
    await alternarFatura(t);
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

export async function renderTransferencias(ctx) {
  const slot = document.getElementById('transf-corpo');
  if (!slot) return;

  estado.ctx = ctx;
  estado.banco = ctx && ctx.bancoId ? String(ctx.bancoId) : '';
  estado.pagina = 1;
  estado.carregando = true;
  estado.erro = null;
  estado.erroCodigo = null;
  estado.linhas = [];
  estado.cartaoItens = [];

  slot.innerHTML = shellHtml();
  ligarTabela(slot);

  definirBancoFiltro(estado.banco);
  pintarTabela();

  try {
    const inicioBusca = somarDias(ctx.inicio, -JANELA_CARTAO);

    const [dado, dadoCartao, pessoas, eu] = await Promise.all([
      transacoesListar(ctx.inicio, ctx.fim, {
        banco: ctx.bancoId,
        limit: estado.limite,
        offset: 0
      }),
      transacoesListar(inicioBusca, ctx.fim, {
        limit: estado.limiteCartao,
        offset: 0
      }).catch(() => null),
      pessoasListar().catch(() => null),
      usuarioAtual().catch(() => null)
    ]);

    if (estado.ctx !== ctx) return;

    const todos = normalizar(dado);
    const cartaoTodos = dadoCartao
      ? normalizar(dadoCartao).filter((t) => t.cartao_id)
      : [];

    const ids = [];
    const vistos = new Set();
    todos.concat(cartaoTodos).forEach((t) => {
      if (!t.id || vistos.has(t.id)) return;
      vistos.add(t.id);
      ids.push(t.id);
    });

    const divisoes = await divisoesListar(ids).catch(() => null);

    if (estado.ctx !== ctx) return;

    aplicarDivisoes(todos, divisoes);
    aplicarDivisoes(cartaoTodos, divisoes);

    const mapa = mapaPessoas(pessoas);
    resolverResponsaveis(todos, mapa, eu);
    resolverResponsaveis(cartaoTodos, mapa, eu);

    const ini = String(ctx.inicio).slice(0, 10);
    const fim = String(ctx.fim).slice(0, 10);

    estado.itens = todos.filter((t) => t.data >= ini && t.data <= fim);

    const unicos = [];
    const jaTem = new Set();
    cartaoTodos.forEach((t) => {
      if (!t.id || jaTem.has(t.id)) return;
      jaTem.add(t.id);
      unicos.push(t);
    });

    estado.cartaoItens = unicos.length
      ? unicos
      : estado.itens.filter((t) => t.cartao_id);

    await carregarCiclos(todos.concat(cartaoTodos));
    if (estado.ctx !== ctx) return;

    await carregarPagamentos(estado.itens);

    if (estado.ctx !== ctx) return;

    estado.erro = null;
    estado.erroCodigo = null;
  } catch (e) {
    if (estado.ctx !== ctx) return;
    const msg = e && e.message ? e.message : String(e);
    estado.itens = [];
    estado.cartaoItens = [];
    estado.linhas = [];
    estado.pagamentos = {};
    estado.quitacoes = {};
    estado.erro = msg;
    estado.erroCodigo = ehRpcAusente(msg) ? 'rpc-ausente' : 'generico';
  }

  estado.carregando = false;
  pintarTabela();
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