// public/js/transacoes.js
// Lista de lançamentos da casa. Consome web_listar_transacoes via dados.js.
// O formulário de criação e edição abre em pop-up (formulario.js).
import {
  transacoesListar,
  pessoasListar,
  usuarioAtual,
  divisoesListar,
  alternarStatusTransacao,
  excluirTransacao
} from './dados.js';
import { abrirFormulario, fecharFormulario } from './formulario.js';
import { caminhoLogo, iconeCategoria, rotuloCategoria } from './presets.js';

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

function parseISO(s) {
  const p = String(s || '').split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function brData(chave) {
  const d = parseISO(chave);
  if (isNaN(d.getTime())) return String(chave || '');
  return String(d.getDate()).padStart(2, '0') + '/' +
    String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

function chaveStatus(status) {
  return String(status || '').toLowerCase().replace(/[\s_-]/g, '');
}

function ehRealizado(status) {
  const s = chaveStatus(status);
  if (!s) return false;
  return s.indexOf('conclu') >= 0 || s.indexOf('efetiv') >= 0 ||
    s.indexOf('pago') >= 0 || s.indexOf('realiz') >= 0;
}

/* ==== estado ==== */

const estado = {
  ctx: null,
  itens: [],
  pessoas: [],
  eu: null,
  categorias: new Map(),
  filtros: { busca: '', tipo: '', categoria: '', subcategoria: '', status: '' },
  ordem: 'data-desc',
  limite: 10,
  offset: 0,
  carregando: false,
  erro: null,
  ocupado: null
};

/* ==== normalização ==== */

function bancoDe(t) {
  const bruto = pegar(t, ['banco', 'conta', 'banco_nome'], '');
  let nome = '';

  if (bruto && typeof bruto === 'object') nome = String(pegar(bruto, ['nome', 'name'], '') || '');
  else nome = String(bruto || '');

  return {
    id: String(pegar(t, ['banco_id', 'conta_id'], '') || ''),
    nome: nome || '—',
    logo: caminhoLogo(pegar(t, ['banco_logo', 'logo', 'banco_icone_url'], '') || ''),
    icone: String(pegar(t, ['banco_icone', 'icone'], '') || ''),
    cor: String(pegar(t, ['banco_cor', 'cor'], '') || '')
  };
}

function normalizar(dado) {
  return lista(dado, ['transacoes', 'itens', 'dados', 'registros', 'rows'])
    .map((t) => ({
      id: String(pegar(t, ['id', 'transacao_id', 'uuid'], '') || ''),
      data: String(pegar(t, ['data', 'data_ref', 'dia', 'date'], '')).slice(0, 10),
      tipo: String(pegar(t, ['tipo'], 'despesa') || 'despesa').toLowerCase(),
      descricao: String(pegar(t, ['descricao', 'historico', 'titulo', 'observacao', 'memo'], '') || ''),
      categoria: String(pegar(t, ['categoria', 'categoria_text', 'categoria_nome', 'plano_conta'], '') || ''),
      subcategoria: String(pegar(t, ['subcategoria', 'subcategoria_text', 'subcategoria_nome'], '') || ''),
      status: pegar(t, ['status', 'situacao'], null),
      valor: num(pegar(t, ['valor', 'valor_total', 'total', 'amount'], 0)),
      banco: bancoDe(t),
      responsaveis: []
    }))
    .filter((t) => t.id);
}

function mapaPessoas(dado) {
  const mapa = new Map();
  lista(dado, ['pessoas', 'membros', 'usuarios', 'itens', 'dados', 'registros', 'rows'])
    .forEach((p) => {
      const id = String(pegar(p, ['id', 'usuario_id', 'membro_id', 'user_id', 'uuid'], '') || '');
      if (!id) return;
      mapa.set(id, {
        id,
        nome: String(pegar(p, ['nome', 'nome_completo', 'full_name', 'name', 'email'], '') || ''),
        avatar: String(pegar(p, ['avatar', 'avatar_url', 'foto', 'foto_url', 'picture'], '') || '')
      });
    });
  return mapa;
}

function aplicarDivisoes(itens, dado) {
  const mapa = new Map();

  lista(dado, ['divisoes', 'itens', 'dados', 'registros', 'rows']).forEach((d) => {
    const tid = String(pegar(d, ['transacao_id', 'transacao', 'id_transacao'], '') || '');
    const uid = String(pegar(d, ['usuario_id', 'usuario', 'responsavel_id'], '') || '');
    if (!tid || !uid) return;
    if (!mapa.has(tid)) mapa.set(tid, []);
    mapa.get(tid).push({ id: uid, valor: num(pegar(d, ['valor', 'parte', 'valor_parte'], 0)) });
  });

  itens.forEach((t) => {
    const divs = mapa.get(t.id);
    if (divs && divs.length) t.responsaveis = divs;
  });
}

function resolverResponsaveis(itens, pessoas) {
  itens.forEach((t) => {
    t.responsaveis = t.responsaveis.map((r) => {
      const p = pessoas.get(String(r.id));
      return {
        id: String(r.id),
        valor: num(r.valor),
        nome: p ? p.nome : 'Membro',
        avatar: p ? p.avatar : ''
      };
    });
  });
}

function minhaParte(t) {
  const total = num(t.valor);
  const divs = Array.isArray(t.responsaveis) ? t.responsaveis : [];
  if (!divs.length) return total;

  const meuId = estado.eu && estado.eu.id ? String(estado.eu.id) : '';
  if (!meuId) return total;

  const minha = divs
    .filter((d) => String(d.id) === meuId)
    .reduce((s, d) => s + num(d.valor), 0);

  return minha;
}

/* ==== pedaços ==== */

function avatarPessoa(p) {
  const letra = iniciaisDe(p.nome) || '👤';
  const img = p.avatar
    ? '<img class="conta-avatar__img" src="' + esc(p.avatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="conta-avatar conta-avatar--pessoa" title="' + esc(p.nome) + '" aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
}

function avatarBanco(b) {
  const letra = b.icone || iniciaisDe(b.nome) || '🏦';
  const estilo = b.cor ? ' style="background:' + esc(b.cor) + '"' : '';
  const img = b.logo
    ? '<img class="conta-avatar__img" src="' + esc(b.logo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
    : '';

  return '<span class="conta-avatar' + (b.cor ? ' conta-avatar--cor' : '') + '"' + estilo + ' aria-hidden="true">' +
    '<span class="conta-avatar__letra">' + esc(letra) + '</span>' + img + '</span>';
}

function responsaveisHtml(t) {
  if (!t.responsaveis.length) return '<span class="celula-meta">—</span>';

  const pilha = t.responsaveis.slice(0, 3).map(avatarPessoa).join('');
  const resto = t.responsaveis.length > 3
    ? '<span class="avatar-mais">+' + (t.responsaveis.length - 3) + '</span>'
    : '';

  return '<span class="avatar-pilha">' + pilha + resto + '</span>';
}

function statusHtml(status) {
  const s = chaveStatus(status);
  if (!s) return '<span class="pill pill--neutro">—</span>';
  if (ehRealizado(status)) return '<span class="pill pill--ok">Realizado</span>';
  if (s.indexOf('cancel') >= 0 || s.indexOf('estorn') >= 0) return '<span class="pill pill--bad">Cancelado</span>';
  return '<span class="pill pill--warn">Previsto</span>';
}

function valorHtml(t) {
  const parte = minhaParte(t);
  const total = num(t.valor);
  const dividido = Math.abs(parte - total) > 0.009;
  const receita = t.tipo === 'receita';
  const classe = receita ? 'valor-pos' : 'valor-neg';
  const sinal = receita ? '+' : '−';

  const principal = '<span class="' + classe + '">' + sinal + ' ' + brl(Math.abs(parte)) + '</span>';

  if (!dividido) return principal;

  return principal +
    '<span class="celula-meta">total ' + brl(Math.abs(total)) + '</span>';
}

function linhaHtml(t) {
  const cat = t.categoria ? rotuloCategoria(t.categoria) : '';
  const sub = t.subcategoria ? rotuloCategoria(t.subcategoria) : '';
  const meta = [cat ? iconeCategoria(t.categoria) + ' ' + cat : '', sub].filter(Boolean).join(' › ');

  const ocupado = estado.ocupado === t.id;

  return `
    <tr data-id="${esc(t.id)}"${ocupado ? ' class="linha-ocupada"' : ''}>
      <td class="celula-data">${esc(brData(t.data))}</td>
      <td>
        <span class="celula-titulo">${esc(t.descricao || 'Sem descrição')}</span>
        ${meta ? '<span class="celula-meta">' + esc(meta) + '</span>' : ''}
      </td>
      <td>${responsaveisHtml(t)}</td>
      <td>
        <div class="conta-linha">
          ${avatarBanco(t.banco)}
          <span class="conta-nome">${esc(t.banco.nome)}</span>
        </div>
      </td>
      <td>${statusHtml(t.status)}</td>
      <td class="num lanc-valor">${valorHtml(t)}</td>
      <td class="lanc-acoes">
        <button class="btn-mini" type="button" data-acao="editar" data-id="${esc(t.id)}" aria-label="Editar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>
        </button>
        <button class="btn-mini" type="button" data-acao="status" data-id="${esc(t.id)}" aria-label="Alternar status">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
        </button>
        <button class="btn-mini btn-mini--perigo" type="button" data-acao="excluir" data-id="${esc(t.id)}" aria-label="Excluir">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
        </button>
      </td>
    </tr>`;
}

function opcoesCategoria() {
  return Array.from(estado.categorias.values())
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function opcoesSubcategoria() {
  const cat = estado.categorias.get(estado.filtros.categoria);
  if (!cat) return [];
  return Array.from(cat.subs.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function acumularCategorias(itens) {
  itens.forEach((t) => {
    if (!t.categoria) return;
    const chave = t.categoria;
    if (!estado.categorias.has(chave)) {
      estado.categorias.set(chave, {
        chave,
        nome: rotuloCategoria(chave),
        icone: iconeCategoria(chave),
        subs: new Map()
      });
    }
    if (t.subcategoria) {
      const reg = estado.categorias.get(chave);
      if (!reg.subs.has(t.subcategoria)) {
        reg.subs.set(t.subcategoria, { chave: t.subcategoria, nome: rotuloCategoria(t.subcategoria) });
      }
    }
  });
}

function selectHtml(atributo, pares, atual, vazio) {
  const opts = ['<option value="">' + esc(vazio) + '</option>']
    .concat(pares.map((p) =>
      '<option value="' + esc(p[0]) + '"' + (String(atual) === String(p[0]) ? ' selected' : '') + '>' +
      esc(p[1]) + '</option>'));

  return '<select data-filtro="' + esc(atributo) + '">' + opts.join('') + '</select>';
}

function shellHtml() {
  const cats = opcoesCategoria().map((c) => [c.chave, (c.icone ? c.icone + ' ' : '') + c.nome]);
  const subs = opcoesSubcategoria().map((s) => [s.chave, s.nome]);

  return `
    <div class="lanc-topo">
      <div class="transf-card__cabeca">
        <p class="eyebrow">Transações</p>
        <h2 class="transf-titulo">Lançamentos do período</h2>
      </div>
      <div class="transf-topo__pills">
        <span class="pill pill--neutro" id="lanc-contagem">—</span>
        <span class="pill pill--ok" id="lanc-entradas">—</span>
        <span class="pill pill--bad" id="lanc-saidas">—</span>
        <button class="lanc-novo" type="button" data-acao="novo">+ Novo lançamento</button>
      </div>
    </div>

    <div class="filtros-barra">
      <label class="busca">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" data-filtro="busca" placeholder="Buscar por descrição"
          value="${esc(estado.filtros.busca)}" autocomplete="off">
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Tipo</span>
        ${selectHtml('tipo', [['despesa', 'Despesas'], ['receita', 'Receitas'], ['transferencia', 'Transferências'], ['fatura', 'Faturas']], estado.filtros.tipo, 'Todos os tipos')}
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Categoria</span>
        ${selectHtml('categoria', cats, estado.filtros.categoria, 'Todas as categorias')}
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Subcategoria</span>
        ${selectHtml('subcategoria', subs, estado.filtros.subcategoria, estado.filtros.categoria ? 'Todas as subcategorias' : 'Escolha a categoria')}
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Status</span>
        ${selectHtml('status', [['realizado', 'Realizado'], ['previsto', 'Previsto']], estado.filtros.status, 'Todos os status')}
      </label>
      <label class="campo campo--inline">
        <span class="campo__rotulo">Ordenar</span>
        <select data-ordem>
          <option value="data-desc">Data (mais recente)</option>
          <option value="data-asc">Data (mais antiga)</option>
          <option value="valor-desc">Valor (maior)</option>
          <option value="valor-asc">Valor (menor)</option>
        </select>
      </label>
      <button class="btn-limpar" type="button" data-limpar>Limpar filtros</button>
    </div>

    <div id="lanc-lista"></div>`;
}

/* ==== pintura ==== */

function atualizarContagem(itens) {
  const contagem = document.getElementById('lanc-contagem');
  if (contagem) {
    const n = itens.length;
    contagem.textContent = n + (n === 1 ? ' lançamento' : ' lançamentos');
  }

  const entradas = document.getElementById('lanc-entradas');
  if (entradas) {
    const v = itens.filter((t) => t.tipo === 'receita').reduce((s, t) => s + minhaParte(t), 0);
    entradas.textContent = 'Entradas ' + brl(v);
  }

  const saidas = document.getElementById('lanc-saidas');
  if (saidas) {
    const v = itens.filter((t) => t.tipo !== 'receita').reduce((s, t) => s + minhaParte(t), 0);
    saidas.textContent = 'Saídas ' + brl(v);
  }
}

function ordenar(itens) {
  const saida = itens.slice();

  if (estado.ordem === 'data-asc') saida.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  else if (estado.ordem === 'valor-desc') saida.sort((a, b) => minhaParte(b) - minhaParte(a));
  else if (estado.ordem === 'valor-asc') saida.sort((a, b) => minhaParte(a) - minhaParte(b));
  else saida.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));

  return saida;
}

function paginacaoHtml() {
  const inicio = estado.offset + 1;
  const fim = estado.offset + estado.itens.length;
  const temAnterior = estado.offset > 0;
  const temProxima = estado.itens.length >= estado.limite;

  return `
    <div class="lanc-paginacao">
      <span class="celula-meta">${estado.itens.length ? inicio + '–' + fim : '0'} de ${estado.itens.length >= estado.limite ? 'mais' : fim}</span>
      <div class="lanc-paginacao__botoes">
        <button class="btn-mini" type="button" data-pagina="anterior"${temAnterior ? '' : ' disabled'}>Anterior</button>
        <button class="btn-mini" type="button" data-pagina="proxima"${temProxima ? '' : ' disabled'}>Próxima</button>
      </div>
    </div>`;
}

function pintarLista() {
  const alvo = document.getElementById('lanc-lista');
  if (!alvo) return;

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

  if (!estado.itens.length) {
    const temFiltro = Boolean(
      estado.filtros.busca || estado.filtros.tipo || estado.filtros.categoria ||
      estado.filtros.subcategoria || estado.filtros.status
    );

    alvo.innerHTML = `
      <div class="vazio">
        <p class="vazio__titulo">${temFiltro ? 'Nenhum lançamento com esses filtros' : 'Nenhum lançamento no período'}</p>
        <p class="vazio__texto">${temFiltro
          ? 'Ajuste a busca, o tipo, a categoria ou o status para ver outros lançamentos.'
          : 'Use o botão Novo lançamento para registrar a primeira movimentação do período.'}</p>
      </div>`;
    atualizarContagem([]);
    return;
  }

  const itens = ordenar(estado.itens);
  atualizarContagem(itens);

  alvo.innerHTML = `
    <div class="bloco">
      <div class="tabela-wrap">
        <table class="lanc-tabela">
          <thead>
            <tr>
              <th>Data</th>
              <th>Descrição</th>
              <th>Responsáveis</th>
              <th>Conta</th>
              <th>Status</th>
              <th class="num">Valor</th>
              <th></th>
            </tr>
          </thead>
          <tbody>${itens.map(linhaHtml).join('')}</tbody>
        </table>
      </div>
      ${paginacaoHtml()}
    </div>`;
}

/* ==== carga ==== */

async function carregar() {
  const ctx = estado.ctx;
  if (!ctx) return;

  estado.carregando = true;
  estado.erro = null;
  pintarLista();

  try {
    const dado = await transacoesListar(ctx.inicio, ctx.fim, {
      tipo: estado.filtros.tipo,
      status: estado.filtros.status,
      categoria: estado.filtros.categoria,
      subcategoria: estado.filtros.subcategoria,
      descricao: estado.filtros.busca,
      banco: ctx.bancoId,
      limit: estado.limite,
      offset: estado.offset
    });

    if (estado.ctx !== ctx) return;

    estado.itens = normalizar(dado);
    acumularCategorias(estado.itens);

    const ids = estado.itens.map((t) => t.id).filter(Boolean);
    const divisoes = await divisoesListar(ids).catch(() => null);

    if (estado.ctx !== ctx) return;

    aplicarDivisoes(estado.itens, divisoes);
    resolverResponsaveis(estado.itens, mapaPessoas(estado.pessoas));
  } catch (e) {
    if (estado.ctx !== ctx) return;
    estado.itens = [];
    estado.erro = e && e.message ? e.message : String(e);
  }

  estado.carregando = false;
  pintarLista();
}

async function recarregar() {
  estado.offset = 0;
  await carregar();
}

/* ==== ações ==== */

async function alternarStatus(id) {
  if (estado.ocupado) return;
  estado.ocupado = id;
  pintarLista();

  try {
    await alternarStatusTransacao(id);
    await recarregar();
  } catch (e) {
    estado.erro = e && e.message ? e.message : String(e);
    pintarLista();
  } finally {
    estado.ocupado = null;
  }
}

async function excluir(id) {
  if (estado.ocupado) return;

  const t = estado.itens.find((i) => i.id === id);
  const nome = t ? (t.descricao || 'este lançamento') : 'este lançamento';

  if (typeof window.confirm === 'function' && !window.confirm('Excluir ' + nome + '?')) return;

  estado.ocupado = id;
  pintarLista();

  try {
    await excluirTransacao(id);
    await recarregar();
  } catch (e) {
    estado.erro = e && e.message ? e.message : String(e);
    pintarLista();
  } finally {
    estado.ocupado = null;
  }
}

/* ==== controles ==== */

let controlesLigados = false;
let debounceBusca = null;

function ligarControles() {
  if (controlesLigados) return;

  const raiz = document.getElementById('transacoes-corpo');
  if (!raiz) return;

  controlesLigados = true;

  raiz.addEventListener('input', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo || alvo.getAttribute('data-filtro') !== 'busca') return;

    estado.filtros.busca = alvo.value;

    if (debounceBusca) clearTimeout(debounceBusca);
    debounceBusca = setTimeout(() => {
      estado.offset = 0;
      carregar();
    }, 350);
  });

  raiz.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const filtro = alvo.getAttribute('data-filtro');
    if (filtro && filtro !== 'busca') {
      estado.filtros[filtro] = alvo.value;
      if (filtro === 'categoria') estado.filtros.subcategoria = '';
      estado.offset = 0;
      renderTransacoes(estado.ctx);
      return;
    }

    if (alvo.matches('[data-ordem]')) {
      estado.ordem = alvo.value;
      pintarLista();
    }
  });

  raiz.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const limpar = alvo.closest('[data-limpar]');
    if (limpar) {
      ev.preventDefault();
      estado.filtros = { busca: '', tipo: '', categoria: '', subcategoria: '', status: '' };
      estado.ordem = 'data-desc';
      estado.offset = 0;
      renderTransacoes(estado.ctx);
      return;
    }

    const pagina = alvo.closest('[data-pagina]');
    if (pagina) {
      ev.preventDefault();
      if (pagina.disabled) return;

      if (pagina.dataset.pagina === 'anterior') {
        estado.offset = Math.max(0, estado.offset - estado.limite);
      } else {
        estado.offset += estado.limite;
      }

      carregar();
      return;
    }

    const acao = alvo.closest('[data-acao]');
    if (!acao) return;

    ev.preventDefault();

    const tipo = acao.dataset.acao;
    const id = acao.dataset.id || null;

    if (tipo === 'novo') {
      abrirFormulario({ item: null, itens: estado.itens, onSalvo: recarregar });
      return;
    }

    if (tipo === 'editar') {
      abrirFormulario({
        item: estado.itens.find((i) => i.id === id) || null,
        itens: estado.itens,
        onSalvo: recarregar
      });
      return;
    }

    if (tipo === 'status') alternarStatus(id);
    else if (tipo === 'excluir') excluir(id);
  });
}

/* ==== entrada ==== */

export function fecharDetalheTransacao() {
  fecharFormulario();
}

export async function renderTransacoes(ctx) {
  const slot = document.getElementById('transacoes-corpo');
  if (!slot) return;

  const mesmoContexto = estado.ctx &&
    estado.ctx.inicio === ctx.inicio &&
    estado.ctx.fim === ctx.fim &&
    estado.ctx.bancoId === ctx.bancoId;

  estado.ctx = ctx;

  if (!mesmoContexto) {
    estado.offset = 0;
    estado.itens = [];
  }

  if (!estado.pessoas.length) {
    const [pessoas, eu] = await Promise.all([
      pessoasListar().catch(() => null),
      usuarioAtual().catch(() => null)
    ]);
    estado.pessoas = pessoas;
    estado.eu = eu;
  }

  slot.innerHTML = shellHtml();
  ligarControles();

  const ordemSel = slot.querySelector('[data-ordem]');
  if (ordemSel) ordemSel.value = estado.ordem;

  await carregar();
}