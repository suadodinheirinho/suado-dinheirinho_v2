// public/js/presets.js
// Presets carregados em runtime de data/bancos_presets.json e data/categorias.json.
// Nenhum dado é copiado para o código: o módulo só indexa e resolve.

const BASE = new URL('.', document.baseURI);
const URL_BANCOS = new URL('data/bancos_presets.json', BASE).href;
const URL_CATEGORIAS = new URL('data/categorias.json', BASE).href;

const EXTRAS_CATEGORIA = {
  receitas: '🟩',
  despesas: '🟥',
  transferencias: '🔄',
  sem_categoria: '🏷️'
};

let mapaBancos = null;
let mapaCategorias = null;
let carregando = null;

function normalizarSlug(v) {
  return String(v === null || v === undefined ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

async function baixar(url) {
  const resp = await fetch(url, { credentials: 'omit' });
  if (!resp.ok) throw new Error(url + ' → HTTP ' + resp.status);
  return resp.json();
}

function indexarBancos(dado) {
  const mapa = new Map();
  if (!dado || typeof dado !== 'object') return mapa;

  Object.keys(dado).forEach((nome) => {
    const item = dado[nome];
    if (!item || typeof item !== 'object') return;

    mapa.set(normalizarSlug(nome), {
      nome,
      cor: String(item.cor || ''),
      logo: String(item.logo || ''),
      icone: String(item.icone || '')
    });
  });

  return mapa;
}

function indexarCategorias(dado) {
  const mapa = new Map();

  Object.keys(EXTRAS_CATEGORIA).forEach((chave) => {
    mapa.set(chave, EXTRAS_CATEGORIA[chave]);
  });

  if (!dado || typeof dado !== 'object') return mapa;

  Object.keys(dado).forEach((grupo) => {
    const bloco = dado[grupo];
    if (!bloco || typeof bloco !== 'object') return;

    if (bloco.icon) mapa.set(normalizarSlug(grupo), String(bloco.icon));

    const cats = bloco.categorias;
    if (!cats || typeof cats !== 'object') return;

    Object.keys(cats).forEach((chave) => {
      const c = cats[chave];
      if (!c || typeof c !== 'object') return;
      if (c.icon) mapa.set(normalizarSlug(chave), String(c.icon));
    });
  });

  return mapa;
}

export function preCarregarPresets() {
  if (carregando) return carregando;

  carregando = Promise.allSettled([baixar(URL_BANCOS), baixar(URL_CATEGORIAS)])
    .then(([b, c]) => {
      mapaBancos = b.status === 'fulfilled' ? indexarBancos(b.value) : new Map();
      mapaCategorias = c.status === 'fulfilled' ? indexarCategorias(c.value) : indexarCategorias(null);
      return { bancos: mapaBancos.size, categorias: mapaCategorias.size };
    });

  return carregando;
}

export function bancoPreset(nome) {
  if (!mapaBancos) return null;
  const chave = normalizarSlug(nome);
  if (!chave) return null;
  return mapaBancos.get(chave) || null;
}

export function iconeCategoria(valor) {
  const chave = normalizarSlug(valor);
  if (!chave) return EXTRAS_CATEGORIA.sem_categoria;
  if (!mapaCategorias) return EXTRAS_CATEGORIA.sem_categoria;
  return mapaCategorias.get(chave) || EXTRAS_CATEGORIA.sem_categoria;
}

export function caminhoLogo(valor) {
  const s = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!s) return '';
  if (/^(https?:)?\/\//i.test(s) || s.indexOf('data:') === 0) return s;

  const rel = s.replace(/^\.?\//, '');
  return '/' + rel.split('/').map((p) => encodeURIComponent(p)).join('/');
}