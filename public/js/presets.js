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

// Acentuação das palavras que aparecem nas chaves do categorias.json.
// A lista de categorias continua vindo do JSON; aqui só se corrige a grafia.
const ACENTOS = {
  assalariado: 'assalariado',
  autonomo: 'autônomo',
  prestacao: 'prestação',
  servicos: 'serviços',
  locacao: 'locação',
  beneficios: 'benefícios',
  auxilios: 'auxílios',
  subsidios: 'subsídios',
  conteudo: 'conteúdo',
  licencas: 'licenças',
  alimentacao: 'alimentação',
  saude: 'saúde',
  educacao: 'educação',
  familia: 'família',
  contribuicoes: 'contribuições',
  poupanca: 'poupança',
  doacoes: 'doações',
  manutencao: 'manutenção',
  domesticos: 'domésticos',
  duraveis: 'duráveis',
  transferencias: 'transferências',
  saas: 'SaaS'
};

let mapaBancos = null;
let mapaCategorias = null;
let mapaRotulos = null;
let dadosCategorias = null;
let carregando = null;

function normalizarSlug(v) {
  return String(v === null || v === undefined ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function rotuloDeSlug(slug) {
  return String(slug || '')
    .split('_')
    .filter(Boolean)
    .map((p) => {
      const palavra = ACENTOS[p] || p;
      return palavra.charAt(0).toUpperCase() + palavra.slice(1);
    })
    .join(' ');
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
  const icones = new Map();
  const rotulos = new Map();

  Object.keys(EXTRAS_CATEGORIA).forEach((chave) => {
    icones.set(chave, EXTRAS_CATEGORIA[chave]);
    rotulos.set(chave, rotuloDeSlug(chave));
  });

  if (!dado || typeof dado !== 'object') return { icones, rotulos };

  Object.keys(dado).forEach((grupo) => {
    const bloco = dado[grupo];
    if (!bloco || typeof bloco !== 'object') return;

    const chaveGrupo = normalizarSlug(grupo);
    if (bloco.icon) icones.set(chaveGrupo, String(bloco.icon));
    rotulos.set(chaveGrupo, rotuloDeSlug(chaveGrupo));

    const cats = bloco.categorias;
    if (!cats || typeof cats !== 'object') return;

    Object.keys(cats).forEach((chave) => {
      const c = cats[chave];
      if (!c || typeof c !== 'object') return;

      const slug = normalizarSlug(chave);
      if (c.icon) icones.set(slug, String(c.icon));
      rotulos.set(slug, rotuloDeSlug(slug));
    });
  });

  return { icones, rotulos };
}

export function preCarregarPresets() {
  if (carregando) return carregando;

  carregando = Promise.allSettled([baixar(URL_BANCOS), baixar(URL_CATEGORIAS)])
    .then(([b, c]) => {
      mapaBancos = b.status === 'fulfilled' ? indexarBancos(b.value) : new Map();

      dadosCategorias = c.status === 'fulfilled' && c.value && typeof c.value === 'object'
        ? c.value
        : null;

      const cats = c.status === 'fulfilled'
        ? indexarCategorias(c.value)
        : indexarCategorias(null);

      mapaCategorias = cats.icones;
      mapaRotulos = cats.rotulos;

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

export function rotuloCategoria(valor) {
  const bruto = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!bruto) return rotuloDeSlug('sem_categoria');

  const chave = normalizarSlug(bruto);
  if (mapaRotulos && mapaRotulos.has(chave)) return mapaRotulos.get(chave);

  if (/\s/.test(bruto) || /[A-ZÀ-Ý]/.test(bruto)) return bruto;

  return rotuloDeSlug(chave);
}

export function caminhoLogo(valor) {
  const s = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!s) return '';
  if (/^(https?:)?\/\//i.test(s) || s.indexOf('data:') === 0) return s;

  const rel = s.replace(/^\.?\//, '');
  return '/' + rel.split('/').map((p) => encodeURIComponent(p)).join('/');
}

// Árvore de grupos → categorias → subcategorias, montada a partir do categorias.json.
// Usada pelos filtros dinâmicos da tela de Transações.
export function arvoreCategorias() {
  if (!dadosCategorias) return [];

  return Object.keys(dadosCategorias).map((grupoChave) => {
    const bloco = dadosCategorias[grupoChave] && typeof dadosCategorias[grupoChave] === 'object'
      ? dadosCategorias[grupoChave]
      : {};
    const cats = bloco.categorias && typeof bloco.categorias === 'object' ? bloco.categorias : {};
    const chaveGrupo = normalizarSlug(grupoChave);

    return {
      chave: chaveGrupo,
      rotulo: rotuloCategoria(chaveGrupo),
      icone: String(bloco.icon || iconeCategoria(chaveGrupo)),
      categorias: Object.keys(cats).map((catChave) => {
        const c = cats[catChave] && typeof cats[catChave] === 'object' ? cats[catChave] : {};
        const chaveCat = normalizarSlug(catChave);
        const subs = Array.isArray(c.subcategorias) ? c.subcategorias : [];

        return {
          chave: chaveCat,
          rotulo: rotuloCategoria(chaveCat),
          icone: String(c.icon || iconeCategoria(chaveCat)),
          subcategorias: subs.map((s) => {
            const chaveSub = normalizarSlug(s);
            return { chave: chaveSub, rotulo: rotuloDeSlug(chaveSub) };
          })
        };
      })
    };
  });
}

export function subcategoriasDe(categoria) {
  const chave = normalizarSlug(categoria);
  if (!chave) return [];

  const grupos = arvoreCategorias();
  for (let i = 0; i < grupos.length; i += 1) {
    const achou = grupos[i].categorias.find((c) => c.chave === chave);
    if (achou) return achou.subcategorias;
  }

  return [];
}