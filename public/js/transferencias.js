// public/js/transferencias.js
// Lista de transferências entre contas. Consome app_transferencias_listar via dados.js.
import { transferenciasListar } from './dados.js';
import { bancoPreset, caminhoLogo, iconeCategoria, rotuloCategoria } from './presets.js';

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

function ehRpcAusente(msg) {
  const s = String(msg || '').toLowerCase();
  return s.indexOf('could not find the function') >= 0 ||
    s.indexOf('schema cache') >= 0 ||
    s.indexOf('pgrst202') >= 0;
}

/* ==== datas ==== */

const DIAS_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
  'quinta-feira', 'sexta-feira', 'sábado'];

const capitalizar = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function parseISO(s) {
  const p = String(s || '').split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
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

const estado = {
  ctx: null,
  itens: [],
  busca: '',
  origem: '',
  destino: '',
  status: '',
  ordem: 'data-desc',
  carregando: false,
  erro: null,
  erroCodigo: null
};

/* ==== normalização ==== */

function lado(t, prefixo) {
  const bruto = pegar(t, [prefixo + '_nome', prefixo, 'banco_' + prefixo, prefixo + '_banco', prefixo + '_conta'], '');
  let nome = '';
  if (bruto && typeof bruto === 'object') nome = String(pegar(bruto, ['nome', 'name', 'banco'], '') || '');
  else nome = String(bruto || '');

  const preset = bancoPreset(nome);

  const logoBruto = pegar(t, [prefixo + '_logo', prefixo + '_logo_url'], '');
  const iconeBruto = pegar(t, [prefixo + '_icone', prefixo + '_icon'], '');
  const corBruto = pegar(t, [prefixo + '_cor', prefixo + '_color'], '');

  return {
    id: String(pegar(t, [prefixo + '_id', prefixo + '_banco_id'], '') || ''),
    nome: nome || '—',
    logo: caminhoLogo(logoBruto || (preset && preset.logo) || ''),
    icone: String(iconeBruto || (preset && preset.icone) || ''),
    cor: String(corBruto || (preset && preset.cor) || '')
  };
}

function normalizar(dado) {
  return lista(dado, ['transferencias', 'itens', 'dados'])
    .map((t) => ({
      id: String(pegar(t, ['id', 'transferencia_id', 'uuid'], '') || ''),
      data: String(pegar(t, ['data', 'data_transferencia', 'dia', 'date'], '')).slice(0, 10),
      valor: num(pegar(t, ['valor', 'total', 'amount', 'valor_transferido'], 0)),
      descricao: String(pegar(t, ['descricao', 'historico', 'observacao', 'memo', 'titulo'], '') || ''),
      categoria: String(pegar(t, ['categoria', 'categoria_nome', 'plano_conta'], '') || ''),
      status: pegar(t, ['status', 'situacao'], null),
      origem: lado(t, 'origem'),
      destino: lado(t, 'destino')
    }))
    .filter((t) => t.data)
    .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
}

/* ==== status ==== */

function chaveStatus(status) {
  return String(status || '').toLowerCase().replace(/[\s_-]/g, '');
}

function rotuloStatus(status) {
  const s = chaveStatus(status);
  if (!s) return '';
  if (s.indexOf('conclu') >= 0 || s.indexOf('efetiv') >= 0 || s.indexOf('pago') >= 0) return 'Concluída';
  if (s.indexOf('pendent') >= 0) return 'Pendente';
  if (s.indexOf('agendad') >= 0 || s.indexOf('previst') >= 0) return 'Agendada';
  if (s.indexOf('cancel') >= 0) return 'Cancelada';
  if (s.indexOf('estorn') >= 0) return 'Estornada';
  if (s.indexOf('process') >= 0) return 'Processando';
  return capitalizar(String(status));
}

function pillStatus(status) {
  const s = chaveStatus(status);
  if (!s) return '<span class="pill pill--neutro">—</span>';
  if (s.indexOf('conclu') >= 0 || s.indexOf('efetiv') >= 0 || s.indexOf('pago') >= 0) {
    return '<span class="pill pill--ok">' + esc(rotuloStatus(status)) + '</span>';
  }
  if (s.indexOf('cancel') >= 0 || s.indexOf('estorn') >= 0) {
    return '<span class="pill pill--bad">' + esc(rotuloStatus(status)) + '</span>';
  }
  return '<span class="pill pill--warn">' + esc(rotuloStatus(status)) + '</span>';
}

/* ==== pedaços ==== */

function avatarHtml(l) {
  const letra = l.icone || iniciaisDe(l.nome) || '🏦';
  const estilo = l.cor ? ' style="background:' + esc(l.cor) + '"' : '';
  const img = l.logo
    ? '<img class="conta-avatar__img" src="' + esc(l.logo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="conta-avatar' + (l.cor ? ' conta-avatar--cor' : '') + '"' + estilo + ' aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
}

function ladoHtml(l) {
  return '<div class="conta-linha">' + avatarHtml(l) +
    '<span class="conta-nome">' + esc(l.nome) + '</span></div>';
}

function linhaHtml(t) {
  const rotulo = t.categoria ? rotuloCategoria(t.categoria) : '';
  const meta = rotulo
    ? '<span class="celula-meta">' + esc(iconeCategoria(t.categoria) + ' ' + rotulo) + '</span>'
    : '';

  return `
    <tr>
      <td>${ladoHtml(t.origem)}</td>
      <td>${ladoHtml(t.destino)}</td>
      <td>
        <span class="celula-titulo">${esc(t.descricao || 'Transferência')}</span>
        ${meta}
      </td>
      <td class="num transf-valor">${brl(t.valor)}</td>
      <td>${pillStatus(t.status)}</td>
      <td class="transf-acao">
        <button class="btn-mini" type="button" data-transf="${esc(t.id)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg>
          Detalhes
        </button>
      </td>
    </tr>`;
}

function cardDia(dia, itens) {
  const total = itens.reduce((s, t) => s + t.valor, 0);
  return `
    <article class="transf-card">
      <header class="transf-card__topo">
        <div class="transf-card__cabeca">
          <h3 class="transf-card__titulo">${esc(dataLonga(dia))}</h3>
          <p class="transf-card__meta">${itens.length} ${itens.length === 1 ? 'transferência' : 'transferências'}</p>
        </div>
        <span class="pill pill--neutro">Total ${brl(total)}</span>
      </header>
      <div class="tabela-wrap">
        <table class="transf-tabela">
          <thead>
            <tr>
              <th>Origem</th>
              <th>Destino</th>
              <th>Descrição</th>
              <th class="num">Valor</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>${itens.map(linhaHtml).join('')}</tbody>
        </table>
      </div>
    </article>`;
}

function shellHtml() {
  return `
    <div class="transf-topo">
      <div class="transf-card__cabeca">
        <p class="eyebrow">Transferências</p>
        <h2 class="transf-titulo">Movimentações entre contas</h2>
      </div>
      <div class="transf-topo__pills">
        <span class="pill pill--neutro" id="transf-contagem">—</span>
        <span class="pill pill--ok" id="transf-total">—</span>
      </div>
    </div>
    <div class="filtros-barra">
      <label class="busca">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" data-transf-busca placeholder="Buscar por descrição, banco ou valor" value="${esc(estado.busca)}" autocomplete="off">
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Origem</span>
        <select data-transf-origem><option value="">Todas as origens</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Destino</span>
        <select data-transf-destino><option value="">Todos os destinos</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Status</span>
        <select data-transf-status><option value="">Todos os status</option></select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Ordenar</span>
        <select data-transf-ordem>
          <option value="data-desc">Data (mais recente)</option>
          <option value="data-asc">Data (mais antiga)</option>
          <option value="valor-desc">Valor (maior)</option>
          <option value="valor-asc">Valor (menor)</option>
        </select>
      </label>
      <button class="btn-limpar" type="button" data-transf-limpar>Limpar filtros</button>
    </div>
    <div id="transf-lista"></div>`;
}

/* ==== filtros ==== */

function filtrar() {
  const termo = estado.busca.trim().toLowerCase();
  const alvoStatus = chaveStatus(estado.status);

  const saida = estado.itens.filter((t) => {
    if (estado.origem && t.origem.id !== estado.origem) return false;
    if (estado.destino && t.destino.id !== estado.destino) return false;
    if (alvoStatus && chaveStatus(t.status) !== alvoStatus) return false;
    if (!termo) return true;

    const texto = [
      t.descricao,
      rotuloCategoria(t.categoria),
      t.origem.nome,
      t.destino.nome,
      brl(t.valor),
      String(t.valor).replace('.', ','),
      brDataCurta(t.data)
    ].join(' ').toLowerCase();

    return texto.indexOf(termo) >= 0;
  });

  if (estado.ordem === 'data-asc') saida.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  else if (estado.ordem === 'valor-desc') saida.sort((a, b) => b.valor - a.valor);
  else if (estado.ordem === 'valor-asc') saida.sort((a, b) => a.valor - b.valor);
  else saida.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));

  return saida;
}

function opcoesDe(campo) {
  const vistos = [];
  estado.itens.forEach((t) => {
    const lado = t[campo];
    if (!lado || !lado.id) return;
    if (vistos.some((v) => v.id === lado.id)) return;
    vistos.push({ id: lado.id, nome: lado.nome });
  });
  return vistos.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function atualizarOpcoes() {
  const origens = document.querySelector('[data-transf-origem]');
  if (origens) {
    origens.innerHTML = ['<option value="">Todas as origens</option>']
      .concat(opcoesDe('origem').map((o) =>
        '<option value="' + esc(o.id) + '">' + esc(o.nome) + '</option>'))
      .join('');
    origens.value = estado.origem;
  }

  const destinos = document.querySelector('[data-transf-destino]');
  if (destinos) {
    destinos.innerHTML = ['<option value="">Todos os destinos</option>']
      .concat(opcoesDe('destino').map((o) =>
        '<option value="' + esc(o.id) + '">' + esc(o.nome) + '</option>'))
      .join('');
    destinos.value = estado.destino;
  }

  const status = document.querySelector('[data-transf-status]');
  if (status) {
    const vistos = [];
    estado.itens.forEach((t) => {
      const bruto = String(t.status || '').trim();
      if (!bruto) return;
      if (vistos.indexOf(bruto) < 0) vistos.push(bruto);
    });

    status.innerHTML = ['<option value="">Todos os status</option>']
      .concat(vistos.map((s) => '<option value="' + esc(s) + '">' + esc(rotuloStatus(s)) + '</option>'))
      .join('');
    status.value = estado.status;
  }
}

function atualizarContagem(itens) {
  const el = document.getElementById('transf-contagem');
  if (el) {
    const n = itens.length;
    el.textContent = n + (n === 1 ? ' transferência' : ' transferências');
  }

  const total = document.getElementById('transf-total');
  if (total) {
    total.textContent = brl(itens.reduce((s, t) => s + t.valor, 0));
  }
}

function pintarLista() {
  const alvo = document.getElementById('transf-lista');
  if (!alvo) return;

  atualizarOpcoes();

  if (estado.carregando) {
    alvo.innerHTML = '<p class="carregando">Carregando…</p>';
    atualizarContagem([]);
    return;
  }

  if (estado.erro) {
    const ausente = estado.erroCodigo === 'rpc-ausente';

    alvo.innerHTML = `
      <div class="aviso aviso--erro">
        <p class="aviso__titulo">${ausente
          ? 'A RPC de transferências não está disponível'
          : 'Não foi possível carregar as transferências'}</p>
        <p class="aviso__texto">${ausente
          ? 'O banco não expõe <code>app_transferencias_listar</code> no schema cache do PostgREST. Enquanto a função não existir, ou enquanto o cache não for recarregado, este bloco fica sem dados.'
          : esc(estado.erro)}</p>
        ${ausente ? '<p class="aviso__codigo">' + esc(estado.erro) + '</p>' : ''}
      </div>`;

    atualizarContagem([]);
    return;
  }

  const itens = filtrar();
  atualizarContagem(itens);

  if (!itens.length) {
    const temFiltro = Boolean(estado.busca.trim() || estado.origem || estado.destino || estado.status);
    alvo.innerHTML = `
      <div class="vazio">
        <p class="vazio__titulo">${temFiltro ? 'Nenhuma transferência com esses filtros' : 'Nenhuma transferência no período'}</p>
        <p class="vazio__texto">${temFiltro
          ? 'Ajuste a busca, a origem, o destino ou o status para ver outros lançamentos.'
          : 'Quando houver movimentação entre contas, ela aparece aqui agrupada por dia.'}</p>
      </div>`;
    return;
  }

  const mapa = new Map();
  itens.forEach((t) => {
    if (!mapa.has(t.data)) mapa.set(t.data, []);
    mapa.get(t.data).push(t);
  });

  alvo.innerHTML = [...mapa.entries()].map(([dia, doDia]) => cardDia(dia, doDia)).join('');
}

/* ==== detalhe ==== */

function detalheHtml(t) {
  const rotulo = t.categoria ? rotuloCategoria(t.categoria) : '';

  return `
    <div class="dia-kpis">
      <div><span>Valor</span><strong>${brl(t.valor)}</strong></div>
      <div><span>Status</span><strong>${esc(rotuloStatus(t.status) || '—')}</strong></div>
      <div><span>Data</span><strong>${esc(brDataCurta(t.data))}</strong></div>
    </div>

    <div class="transf-rota">
      ${ladoHtml(t.origem)}
      <span class="transf-rota__seta" aria-hidden="true">→</span>
      ${ladoHtml(t.destino)}
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Descrição</span>
      </div>
      <p class="transf-detalhe__texto">${esc(t.descricao || 'Sem descrição')}</p>
      ${rotulo ? '<p class="transf-detalhe__meta">' + esc(iconeCategoria(t.categoria) + ' ' + rotulo) + '</p>' : ''}
    </div>`;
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
          <p class="eyebrow" id="transf-modal-titulo">Detalhe da transferência</p>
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

function abrirDetalhe(id) {
  const t = estado.itens.find((i) => i.id === id);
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

function ligar(slot) {
  slot.addEventListener('input', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo || !alvo.matches('[data-transf-busca]')) return;
    estado.busca = alvo.value;
    pintarLista();
  });

  slot.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.matches('[data-transf-origem]')) {
      estado.origem = alvo.value;
      pintarLista();
      return;
    }

    if (alvo.matches('[data-transf-destino]')) {
      estado.destino = alvo.value;
      pintarLista();
      return;
    }

    if (alvo.matches('[data-transf-status]')) {
      estado.status = alvo.value;
      pintarLista();
      return;
    }

    if (alvo.matches('[data-transf-ordem]')) {
      estado.ordem = alvo.value;
      pintarLista();
    }
  });

  slot.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.closest('[data-transf-limpar]')) {
      ev.preventDefault();
      estado.busca = '';
      estado.origem = '';
      estado.destino = '';
      estado.status = '';
      estado.ordem = 'data-desc';

      const busca = slot.querySelector('[data-transf-busca]');
      if (busca) busca.value = '';
      const ordem = slot.querySelector('[data-transf-ordem]');
      if (ordem) ordem.value = 'data-desc';

      pintarLista();
      return;
    }

    const btn = alvo.closest('[data-transf]');
    if (!btn) return;

    ev.preventDefault();
    abrirDetalhe(btn.dataset.transf);
  });
}

/* ==== entrada ==== */

export async function renderTransferencias(ctx) {
  const slot = document.getElementById('transf-corpo');
  if (!slot) return;

  estado.ctx = ctx;
  estado.carregando = true;
  estado.erro = null;
  estado.erroCodigo = null;
  estado.itens = [];

  slot.innerHTML = shellHtml();
  ligar(slot);

  const ordemSel = slot.querySelector('[data-transf-ordem]');
  if (ordemSel) ordemSel.value = estado.ordem;

  pintarLista();

  try {
    const dado = await transferenciasListar(ctx.inicio, ctx.fim, ctx.bancoId);
    if (estado.ctx !== ctx) return;
    estado.itens = normalizar(dado);
    estado.erro = null;
    estado.erroCodigo = null;
  } catch (e) {
    if (estado.ctx !== ctx) return;
    const msg = e && e.message ? e.message : String(e);
    estado.itens = [];
    estado.erro = msg;
    estado.erroCodigo = ehRpcAusente(msg) ? 'rpc-ausente' : 'generico';
  }

  estado.carregando = false;
  pintarLista();
}