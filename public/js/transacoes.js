// public/js/transacoes.js
// Lista de transações da casa. Consome web_listar_transacoes via dados.js.
import { transacoesListar } from './dados.js';
import {
  bancoPreset,
  caminhoLogo,
  iconeCategoria,
  rotuloCategoria,
  arvoreCategorias
} from './presets.js';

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

// Procura o campo no item e, se não achar, dentro do jsonb "dados".
function campo(obj, chaves, padrao) {
  const alvo = padrao === undefined ? null : padrao;
  if (!obj || typeof obj !== 'object') return alvo;

  const direto = pegar(obj, chaves, null);
  if (direto !== null) return direto;

  const dados = obj.dados && typeof obj.dados === 'object' ? obj.dados : null;
  if (dados) {
    const interno = pegar(dados, chaves, null);
    if (interno !== null) return interno;
  }

  return alvo;
}

function iniciaisDe(nome) {
  const partes = String(nome === null || nome === undefined ? '' : nome).trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase('pt-BR');
  return (partes[0].charAt(0) + partes[partes.length - 1].charAt(0)).toLocaleUpperCase('pt-BR');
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
  statusVistos: [],
  filtros: { busca: '', tipo: '', categoria: '', subcategoria: '', status: '', ordem: 'data-desc' },
  carregando: false,
  erro: null,
  seq: 0,
  timer: null
};

/* ==== normalização ==== */

function tipoDe(valor) {
  const s = String(valor || '').toLowerCase().replace(/[\s_-]/g, '');
  if (!s) return '';
  if (s.indexOf('receit') >= 0 || s === 'entrada' || s === 'credito' || s === 'c') return 'receita';
  if (s.indexOf('despes') >= 0 || s === 'saida' || s === 'debito' || s === 'd') return 'despesa';
  return '';
}

function contaDe(t) {
  const nomeBruto = campo(t, ['banco_nome', 'conta_nome', 'banco', 'conta', 'nome_banco'], '');
  let nome = '';
  if (nomeBruto && typeof nomeBruto === 'object') nome = String(pegar(nomeBruto, ['nome', 'name', 'banco'], '') || '');
  else nome = String(nomeBruto || '');

  const preset = bancoPreset(nome);

  return {
    id: String(campo(t, ['banco_id', 'conta_id', 'id_banco', 'id_conta'], '') || ''),
    nome: nome || '—',
    logo: caminhoLogo(campo(t, ['banco_logo', 'conta_logo', 'logo', 'logo_url'], '') || (preset && preset.logo) || ''),
    icone: String(campo(t, ['banco_icone', 'conta_icone', 'icone'], '') || (preset && preset.icone) || ''),
    cor: String(campo(t, ['banco_cor', 'conta_cor', 'cor'], '') || (preset && preset.cor) || '')
  };
}

function normalizar(dado) {
  return lista(dado, ['transacoes', 'itens', 'dados', 'lancamentos'])
    .map((t) => ({
      id: String(campo(t, ['id', 'transacao_id', 'uuid'], '') || ''),
      data: String(campo(t, ['data', 'data_transacao', 'dia', 'date', 'competencia', 'vencimento'], '')).slice(0, 10),
      descricao: String(campo(t, ['descricao', 'historico', 'titulo', 'nome', 'estabelecimento', 'observacao', 'memo'], '') || ''),
      valor: Math.abs(num(campo(t, ['valor', 'total', 'amount', 'valor_total'], 0))),
      tipo: tipoDe(campo(t, ['tipo', 'natureza', 'operacao', 'kind'], '')),
      status: campo(t, ['status', 'situacao'], null),
      categoria: String(campo(t, ['categoria', 'categoria_nome', 'categoria_slug', 'plano_conta'], '') || ''),
      subcategoria: String(campo(t, ['subcategoria', 'subcategoria_nome', 'subcategoria_slug'], '') || ''),
      responsavel: String(campo(t, ['responsavel', 'responsavel_nome', 'pessoa', 'membro'], '') || ''),
      conta: contaDe(t)
    }))
    .filter((t) => t.data)
    .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
}

/* ==== status e tipo ==== */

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

function pillTipo(tipo) {
  if (tipo === 'receita') return '<span class="pill pill--receita">Receita</span>';
  if (tipo === 'despesa') return '<span class="pill pill--despesa">Despesa</span>';
  return '<span class="pill pill--neutro">—</span>';
}

/* ==== pedaços ==== */

function avatarHtml(c) {
  const letra = c.icone || iniciaisDe(c.nome) || '🏦';
  const estilo = c.cor ? ' style="background:' + esc(c.cor) + '"' : '';
  const img = c.logo
    ? '<img class="conta-avatar__img" src="' + esc(c.logo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="conta-avatar' + (c.cor ? ' conta-avatar--cor' : '') + '"' + estilo + ' aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
}

function contaHtml(c) {
  return '<div class="conta-linha">' + avatarHtml(c) +
    '<span class="conta-nome">' + esc(c.nome) + '</span></div>';
}

function metaCategoria(t) {
  const partes = [];
  if (t.categoria) partes.push(iconeCategoria(t.categoria) + ' ' + rotuloCategoria(t.categoria));
  if (t.subcategoria) partes.push(rotuloCategoria(t.subcategoria));
  return partes.join(' · ');
}

function linhaHtml(t) {
  const meta = metaCategoria(t);
  const sinal = t.tipo === 'receita' ? '+' : t.tipo === 'despesa' ? '-' : '';
  const classe = t.tipo === 'receita' ? ' transf-valor--pos' : t.tipo === 'despesa' ? ' transf-valor--neg' : '';

  return `
    <tr>
      <td>
        <span class="celula-titulo">${esc(t.descricao || 'Lançamento')}</span>
        ${meta ? '<span class="celula-meta">' + esc(meta) + '</span>' : ''}
      </td>
      <td>${contaHtml(t.conta)}</td>
      <td>${pillTipo(t.tipo)}</td>
      <td class="num transf-valor${classe}">${sinal}${brl(t.valor)}</td>
      <td>${pillStatus(t.status)}</td>
      <td class="transf-acao">
        <button class="btn-mini" type="button" data-transacao="${esc(t.id)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg>
          Detalhes
        </button>
      </td>
    </tr>`;
}

function cardDia(dia, itens) {
  const entradas = itens.filter((t) => t.tipo === 'receita').reduce((s, t) => s + t.valor, 0);
  const saidas = itens.filter((t) => t.tipo === 'despesa').reduce((s, t) => s + t.valor, 0);
  const liquido = entradas - saidas;

  return `
    <article class="transf-card">
      <header class="transf-card__topo">
        <div class="transf-card__cabeca">
          <h3 class="transf-card__titulo">${esc(dataLonga(dia))}</h3>
          <p class="transf-card__meta">${itens.length} ${itens.length === 1 ? 'lançamento' : 'lançamentos'}</p>
        </div>
        <span class="pill ${liquido < 0 ? 'pill--bad' : 'pill--ok'}">Saldo ${brl(liquido)}</span>
      </header>
      <div class="tabela-wrap">
        <table class="transf-tabela transf-tabela--transacoes">
          <thead>
            <tr>
              <th>Descrição</th>
              <th>Conta</th>
              <th>Tipo</th>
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

function opcoesCategoriaHtml() {
  return arvoreCategorias().map((g) => {
    const opts = g.categorias.map((c) =>
      '<option value="' + esc(c.chave) + '"' +
      (estado.filtros.categoria === c.chave ? ' selected' : '') + '>' +
      esc(c.icone + ' ' + c.rotulo) + '</option>').join('');
    return '<optgroup label="' + esc(g.rotulo) + '">' + opts + '</optgroup>';
  }).join('');
}

function opcoesSubcategoriaHtml() {
  const alvo = estado.filtros.categoria;
  const blocos = [];

  arvoreCategorias().forEach((g) => {
    g.categorias.forEach((c) => {
      if (alvo && c.chave !== alvo) return;
      if (!c.subcategorias.length) return;

      const opts = c.subcategorias.map((s) =>
        '<option value="' + esc(s.chave) + '"' +
        (estado.filtros.subcategoria === s.chave ? ' selected' : '') + '>' +
        esc(s.rotulo) + '</option>').join('');

      blocos.push('<optgroup label="' + esc(c.rotulo) + '">' + opts + '</optgroup>');
    });
  });

  return blocos.join('');
}

function opcoesStatusHtml() {
  return estado.statusVistos.map((s) =>
    '<option value="' + esc(s) + '"' +
    (estado.filtros.status === s ? ' selected' : '') + '>' +
    esc(rotuloStatus(s)) + '</option>').join('');
}

function shellHtml() {
  return `
    <div class="transf-topo">
      <div class="transf-card__cabeca">
        <p class="eyebrow">Transações</p>
        <h2 class="transf-titulo">Lançamentos do período</h2>
      </div>
      <div class="transf-topo__pills">
        <span class="pill pill--neutro" id="transacoes-contagem">—</span>
        <span class="pill pill--ok" id="transacoes-entradas">—</span>
        <span class="pill pill--bad" id="transacoes-saidas">—</span>
      </div>
    </div>
    <div class="filtros-barra filtros-barra--transacoes">
      <label class="busca">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" data-transacao-busca placeholder="Buscar por descrição" value="${esc(estado.filtros.busca)}" autocomplete="off">
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Tipo</span>
        <select data-transacao-tipo>
          <option value="">Todos os tipos</option>
          <option value="receita"${estado.filtros.tipo === 'receita' ? ' selected' : ''}>Receitas</option>
          <option value="despesa"${estado.filtros.tipo === 'despesa' ? ' selected' : ''}>Despesas</option>
        </select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Categoria</span>
        <select data-transacao-categoria>
          <option value="">Todas as categorias</option>
          ${opcoesCategoriaHtml()}
        </select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Subcategoria</span>
        <select data-transacao-subcategoria>
          <option value="">Todas as subcategorias</option>
          ${opcoesSubcategoriaHtml()}
        </select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Status</span>
        <select data-transacao-status>
          <option value="">Todos os status</option>
          ${opcoesStatusHtml()}
        </select>
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Ordenar</span>
        <select data-transacao-ordem>
          <option value="data-desc">Data (mais recente)</option>
          <option value="data-asc">Data (mais antiga)</option>
          <option value="valor-desc">Valor (maior)</option>
          <option value="valor-asc">Valor (menor)</option>
        </select>
      </label>
      <button class="btn-limpar" type="button" data-transacao-limpar>Limpar filtros</button>
    </div>
    <div id="transacoes-lista"></div>`;
}

/* ==== filtros e pintura ==== */

function ordenar(itens) {
  const saida = itens.slice();
  if (estado.filtros.ordem === 'data-asc') saida.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  else if (estado.filtros.ordem === 'valor-desc') saida.sort((a, b) => b.valor - a.valor);
  else if (estado.filtros.ordem === 'valor-asc') saida.sort((a, b) => a.valor - b.valor);
  else saida.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  return saida;
}

function atualizarContagem(itens) {
  const contagem = document.getElementById('transacoes-contagem');
  if (contagem) {
    const n = itens.length;
    contagem.textContent = n + (n === 1 ? ' lançamento' : ' lançamentos');
  }

  const entradas = document.getElementById('transacoes-entradas');
  if (entradas) {
    entradas.textContent = 'Entradas ' + brl(itens.filter((t) => t.tipo === 'receita').reduce((s, t) => s + t.valor, 0));
  }

  const saidas = document.getElementById('transacoes-saidas');
  if (saidas) {
    saidas.textContent = 'Saídas ' + brl(itens.filter((t) => t.tipo === 'despesa').reduce((s, t) => s + t.valor, 0));
  }
}

function atualizarOpcoes() {
  const categoria = document.querySelector('[data-transacao-categoria]');
  if (categoria) {
    categoria.innerHTML = '<option value="">Todas as categorias</option>' + opcoesCategoriaHtml();
    categoria.value = estado.filtros.categoria;
  }

  const subcategoria = document.querySelector('[data-transacao-subcategoria]');
  if (subcategoria) {
    subcategoria.innerHTML = '<option value="">Todas as subcategorias</option>' + opcoesSubcategoriaHtml();
    subcategoria.value = estado.filtros.subcategoria;
  }

  const status = document.querySelector('[data-transacao-status]');
  if (status) {
    status.innerHTML = '<option value="">Todos os status</option>' + opcoesStatusHtml();
    status.value = estado.filtros.status;
  }
}

function pintarLista() {
  const alvo = document.getElementById('transacoes-lista');
  if (!alvo) return;

  atualizarOpcoes();

  if (estado.carregando) {
    alvo.innerHTML = '<p class="carregando">Carregando…</p>';
    atualizarContagem([]);
    return;
  }

  if (estado.erro) {
    alvo.innerHTML = '<div class="aviso aviso--erro">Não foi possível carregar as transações: ' + esc(estado.erro) + '</div>';
    atualizarContagem([]);
    return;
  }

  const itens = ordenar(estado.itens);
  atualizarContagem(itens);

  if (!itens.length) {
    const temFiltro = Boolean(
      estado.filtros.busca.trim() || estado.filtros.tipo || estado.filtros.categoria ||
      estado.filtros.subcategoria || estado.filtros.status
    );

    alvo.innerHTML = `
      <div class="vazio">
        <p class="vazio__titulo">${temFiltro ? 'Nenhuma transação com esses filtros' : 'Nenhuma transação no período'}</p>
        <p class="vazio__texto">${temFiltro
          ? 'Ajuste a busca, o tipo, a categoria, a subcategoria ou o status para ver outros lançamentos.'
          : 'Quando houver lançamentos no período, eles aparecem aqui agrupados por dia.'}</p>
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

/* ==== carga ==== */

function acumularStatus() {
  estado.itens.forEach((t) => {
    const bruto = String(t.status || '').trim();
    if (!bruto) return;
    if (estado.statusVistos.indexOf(bruto) < 0) estado.statusVistos.push(bruto);
  });
}

async function carregar() {
  const ctx = estado.ctx;
  if (!ctx) return;

  const seq = ++estado.seq;
  estado.carregando = true;
  estado.erro = null;
  pintarLista();

  try {
    const dado = await transacoesListar({
      inicio: ctx.inicio,
      fim: ctx.fim,
      tipo: estado.filtros.tipo || null,
      status: estado.filtros.status || null,
      categoria: estado.filtros.categoria || null,
      subcategoria: estado.filtros.subcategoria || null,
      banco: ctx.bancoId,
      descricao: estado.filtros.busca.trim() || null,
      limit: 200,
      offset: 0
    });

    if (seq !== estado.seq) return;
    estado.itens = normalizar(dado);
    acumularStatus();
  } catch (e) {
    if (seq !== estado.seq) return;
    estado.itens = [];
    estado.erro = e && e.message ? e.message : String(e);
  }

  estado.carregando = false;
  pintarLista();
}

/* ==== detalhe ==== */

function detalheHtml(t) {
  const meta = metaCategoria(t);
  const sinal = t.tipo === 'receita' ? '+' : t.tipo === 'despesa' ? '-' : '';
  const classe = t.tipo === 'receita' ? 'valor-pos' : t.tipo === 'despesa' ? 'valor-neg' : '';

  return `
    <div class="dia-kpis">
      <div><span>Valor</span><strong class="${classe}">${sinal}${brl(t.valor)}</strong></div>
      <div><span>Tipo</span><strong>${esc(t.tipo === 'receita' ? 'Receita' : t.tipo === 'despesa' ? 'Despesa' : '—')}</strong></div>
      <div><span>Status</span><strong>${esc(rotuloStatus(t.status) || '—')}</strong></div>
      <div><span>Data</span><strong>${esc(brDataCurta(t.data))}</strong></div>
    </div>

    <div class="transf-rota">
      ${contaHtml(t.conta)}
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Descrição</span>
      </div>
      <p class="transf-detalhe__texto">${esc(t.descricao || 'Sem descrição')}</p>
      ${meta ? '<p class="transf-detalhe__meta">' + esc(meta) + '</p>' : ''}
    </div>

    <div class="dia-secao">
      <div class="dia-secao__topo">
        <span class="dia-secao__titulo">Classificação</span>
      </div>
      <div class="transf-detalhe__grade">
        <div class="transf-detalhe__campo">
          <span>Categoria</span>
          <strong>${esc(t.categoria ? rotuloCategoria(t.categoria) : '—')}</strong>
        </div>
        <div class="transf-detalhe__campo">
          <span>Subcategoria</span>
          <strong>${esc(t.subcategoria ? rotuloCategoria(t.subcategoria) : '—')}</strong>
        </div>
        <div class="transf-detalhe__campo">
          <span>Conta</span>
          <strong>${esc(t.conta.nome)}</strong>
        </div>
        <div class="transf-detalhe__campo">
          <span>Responsável</span>
          <strong>${esc(t.responsavel || '—')}</strong>
        </div>
      </div>
    </div>`;
}

function modalShell() {
  let el = document.getElementById('transacao-modal');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'transacao-modal';
  el.className = 'dia-modal';
  el.hidden = true;
  el.innerHTML = `
    <div class="dia-modal__fundo" data-fechar-transacao></div>
    <div class="dia-modal__painel" role="dialog" aria-modal="true" aria-labelledby="transacao-modal-titulo">
      <header class="dia-modal__topo">
        <div class="dia-modal__cabeca">
          <p class="eyebrow" id="transacao-modal-titulo">Detalhe da transação</p>
          <p class="dia-modal__data" data-transacao-data></p>
        </div>
        <button class="btn-icone" type="button" data-fechar-transacao aria-label="Fechar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="dia-modal__corpo" data-transacao-corpo></div>
    </div>`;

  document.body.appendChild(el);

  el.querySelectorAll('[data-fechar-transacao]').forEach((b) => {
    b.addEventListener('click', fecharDetalheTransacao);
  });

  return el;
}

export function fecharDetalheTransacao() {
  const el = document.getElementById('transacao-modal');
  if (el) el.hidden = true;
  document.body.classList.remove('sem-rolagem');
}

function abrirDetalhe(id) {
  const t = estado.itens.find((i) => i.id === id);
  if (!t) return;

  const el = modalShell();
  const dataEl = el.querySelector('[data-transacao-data]');
  const corpo = el.querySelector('[data-transacao-corpo]');

  if (dataEl) dataEl.textContent = dataLonga(t.data);
  if (corpo) corpo.innerHTML = detalheHtml(t);

  el.hidden = false;
  document.body.classList.add('sem-rolagem');
}

/* ==== controles ==== */

function ligar(slot) {
  slot.addEventListener('input', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo || !alvo.matches('[data-transacao-busca]')) return;

    estado.filtros.busca = alvo.value;
    clearTimeout(estado.timer);
    estado.timer = setTimeout(() => { carregar(); }, 350);
  });

  slot.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.matches('[data-transacao-tipo]')) {
      estado.filtros.tipo = alvo.value;
      carregar();
      return;
    }

    if (alvo.matches('[data-transacao-categoria]')) {
      estado.filtros.categoria = alvo.value;
      estado.filtros.subcategoria = '';
      carregar();
      return;
    }

    if (alvo.matches('[data-transacao-subcategoria]')) {
      estado.filtros.subcategoria = alvo.value;
      carregar();
      return;
    }

    if (alvo.matches('[data-transacao-status]')) {
      estado.filtros.status = alvo.value;
      carregar();
      return;
    }

    if (alvo.matches('[data-transacao-ordem]')) {
      estado.filtros.ordem = alvo.value;
      pintarLista();
    }
  });

  slot.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.closest('[data-transacao-limpar]')) {
      ev.preventDefault();
      clearTimeout(estado.timer);

      estado.filtros = { busca: '', tipo: '', categoria: '', subcategoria: '', status: '', ordem: 'data-desc' };

      const busca = slot.querySelector('[data-transacao-busca]');
      if (busca) busca.value = '';
      const tipo = slot.querySelector('[data-transacao-tipo]');
      if (tipo) tipo.value = '';
      const ordem = slot.querySelector('[data-transacao-ordem]');
      if (ordem) ordem.value = 'data-desc';

      carregar();
      return;
    }

    const btn = alvo.closest('[data-transacao]');
    if (!btn) return;

    ev.preventDefault();
    abrirDetalhe(btn.dataset.transacao);
  });
}

/* ==== entrada ==== */

export async function renderTransacoes(ctx) {
  const slot = document.getElementById('transacoes-corpo');
  if (!slot) return;

  estado.ctx = ctx;
  estado.itens = [];
  estado.statusVistos = [];
  estado.erro = null;
  estado.carregando = true;
  estado.seq += 1;

  slot.innerHTML = shellHtml();
  ligar(slot);

  const ordemSel = slot.querySelector('[data-transacao-ordem]');
  if (ordemSel) ordemSel.value = estado.filtros.ordem;

  pintarLista();
  await carregar();
}