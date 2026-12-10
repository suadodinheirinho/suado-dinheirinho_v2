// public/js/presets.js
// Presets carregados em runtime de data/bancos_presets.json e data/categorias.json.
// Nenhum dado é copiado para o código: o módulo só indexa e resolve.
// Os caminhos são resolvidos a partir de import.meta.url, o próprio arquivo, e
// não de document.baseURI: assim funcionam na raiz e em subpasta (GitHub Pages
// de projeto, /app/, etc.), que era o que quebrava o fetch em produção.
// A carga tem nova tentativa: uma falha de rede não congela o módulo vazio.
// arvorePlana() entrega a lista plana de categorias com subcategorias dentro,
// no formato que o transferencias.js consome, para não existirem duas árvores.
// subcategoriasDe() aceita as duas assinaturas: (categoria) e (tipo, categoria),
// que é como o formulario.js chama.
// Ids compostos (categoria__slug) devolvem o rótulo e o ícone da subcategoria.

const EXTRAS_CATEGORIA = {
  receitas: '🟩',
  despesas: '🟥',
  transferencias: '🔄',
  sem_categoria: '🏷️'
};

// Acentuação das palavras que aparecem nas chaves do categorias.json.
// A lista de categorias continua vindo do JSON; aqui só se corrige a grafia.
const ACENTOS = {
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
  gas: 'gás',
  saas: 'SaaS'
};

// Caminhos candidatos, do mais provável ao mais defensivo. Resolvidos contra
// import.meta.url: '../data/...' a partir de /js/presets.js cai em /data/...
const CAMINHOS_BANCOS = [
  '../data/bancos_presets.json',
  './data/bancos_presets.json',
  '/data/bancos_presets.json'
];

const CAMINHOS_CATEGORIAS = [
  '../data/categorias.json',
  './data/categorias.json',
  '/data/categorias.json',
  '../categorias.json',
  '/categorias.json'
];

let mapaBancos = null;
let mapaCategorias = null;
let mapaRotulos = null;
let dadosCategorias = null;
let carregando = null;
let ultimaTentativa = 0;

// Depois deste intervalo, uma carga já concluída é refeita sob demanda.
const ESPERA = 15000;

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

// Último segmento de um id composto: "alimentacao__supermercado" → "supermercado".
function ultimoSegmento(valor) {
  const partes = String(valor === null || valor === undefined ? '' : valor).split('__');
  return partes.length > 1 ? partes[partes.length - 1] : '';
}

async function baixar(url) {
  const resp = await fetch(url, { credentials: 'omit', cache: 'no-store' });
  if (!resp.ok) throw new Error(url + ' → HTTP ' + resp.status);
  return resp.json();
}

// Tenta cada caminho em ordem e devolve o primeiro que responder JSON.
async function baixarPrimeiro(caminhos) {
  let ultimo = null;

  for (let i = 0; i < caminhos.length; i += 1) {
    let url = caminhos[i];
    try {
      url = new URL(caminhos[i], import.meta.url).href;
    } catch (e) {
      /* mantém o caminho cru */
    }

    try {
      return await baixar(url);
    } catch (e) {
      ultimo = e;
    }
  }

  throw ultimo || new Error('nenhum caminho disponível');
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

export function preCarregarPresets(forcar) {
  if (carregando) return carregando;

  const agora = Date.now();
  const pronto = Boolean(mapaCategorias && dadosCategorias);

  if (!forcar && pronto && (agora - ultimaTentativa) < ESPERA) {
    return Promise.resolve({
      bancos: mapaBancos ? mapaBancos.size : 0,
      categorias: mapaCategorias.size
    });
  }

  ultimaTentativa = agora;

  const tarefa = (async () => {
    const [b, c] = await Promise.allSettled([
      baixarPrimeiro(CAMINHOS_BANCOS),
      baixarPrimeiro(CAMINHOS_CATEGORIAS)
    ]);

    if (b.status === 'fulfilled') {
      mapaBancos = indexarBancos(b.value);
    } else {
      if (!mapaBancos) mapaBancos = new Map();
      console.warn('[presets] bancos indisponíveis:', b.reason && b.reason.message);
    }

    if (c.status === 'fulfilled' && c.value && typeof c.value === 'object') {
      dadosCategorias = c.value;
      const cats = indexarCategorias(c.value);
      mapaCategorias = cats.icones;
      mapaRotulos = cats.rotulos;
    } else {
      // Só cai nos extras se nunca houve carga boa: uma falha posterior não
      // apaga a árvore que já estava em memória.
      if (!dadosCategorias) {
        const cats = indexarCategorias(null);
        mapaCategorias = cats.icones;
        mapaRotulos = cats.rotulos;
      }
      console.warn('[presets] categorias indisponíveis:',
        c.status === 'rejected' ? (c.reason && c.reason.message) : 'resposta vazia');
    }

    return { bancos: mapaBancos.size, categorias: mapaCategorias.size };
  })();

  carregando = tarefa;

  return tarefa.finally(() => {
    if (carregando === tarefa) carregando = null;
  });
}

export function bancoPreset(nome) {
  if (!mapaBancos) return null;
  const chave = normalizarSlug(nome);
  if (!chave) return null;
  return mapaBancos.get(chave) || null;
}

export function iconeCategoria(valor) {
  const bruto = String(valor === null || valor === undefined ? '' : valor).trim();
  const chave = normalizarSlug(bruto);
  if (!chave) return EXTRAS_CATEGORIA.sem_categoria;
  if (!mapaCategorias) return EXTRAS_CATEGORIA.sem_categoria;

  const direto = mapaCategorias.get(chave);
  if (direto) return direto;

  // Id composto: o ícone é o da subcategoria.
  const ultima = normalizarSlug(ultimoSegmento(bruto));
  if (ultima) {
    const achado = mapaCategorias.get(ultima);
    if (achado) return achado;
  }

  return EXTRAS_CATEGORIA.sem_categoria;
}

export function rotuloCategoria(valor) {
  const bruto = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!bruto) return rotuloDeSlug('sem_categoria');

  const chave = normalizarSlug(bruto);
  if (mapaRotulos && mapaRotulos.has(chave)) return mapaRotulos.get(chave);

  // Id composto "categoria__slug": o rótulo é o da subcategoria, não a junção
  // dos dois slugs ("Alimentacao Supermercado").
  const ultima = normalizarSlug(ultimoSegmento(bruto));
  if (ultima) {
    if (mapaRotulos && mapaRotulos.has(ultima)) return mapaRotulos.get(ultima);
    return rotuloDeSlug(ultima);
  }

  if (/\s/.test(bruto) || /[A-ZÀ-Ý]/.test(bruto)) return bruto;

  return rotuloDeSlug(chave);
}

// Raiz da aplicação, um nível acima deste módulo (/js/presets.js → /).
function raizApp() {
  try {
    return new URL('../', import.meta.url);
  } catch (e) {
    return null;
  }
}

export function caminhoLogo(valor) {
  const s = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!s) return '';
  if (/^(https?:)?\/\//i.test(s) || s.indexOf('data:') === 0) return s;

  const rel = s.replace(/^\.?\//, '');
  const raiz = raizApp();

  // Resolve contra a raiz do app, e não contra a raiz do domínio: em GitHub
  // Pages de projeto o caminho absoluto '/logos/x.png' aponta para fora do repo.
  if (raiz) {
    try {
      return new URL(rel, raiz).href;
    } catch (e) {
      /* cai no absoluto */
    }
  }

  return '/' + rel.split('/').map((p) => encodeURIComponent(p)).join('/');
}

// Árvore de grupos → categorias → subcategorias, montada a partir do categorias.json.
// Mantida para quem já consome este formato.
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

// Lista plana: [{ id, nome, icone, grupo, subcategorias: [{ id, nome, categoriaId }] }].
// É o formato que o transferencias.js consome, para não existirem duas árvores.
export function arvorePlana() {
  if (!dadosCategorias) return [];

  const saida = [];

  Object.keys(dadosCategorias).forEach((grupoChave) => {
    const bloco = dadosCategorias[grupoChave] && typeof dadosCategorias[grupoChave] === 'object'
      ? dadosCategorias[grupoChave]
      : {};
    const cats = bloco.categorias && typeof bloco.categorias === 'object' ? bloco.categorias : {};
    const grupo = normalizarSlug(grupoChave);

    Object.keys(cats).forEach((catChave) => {
      const c = cats[catChave] && typeof cats[catChave] === 'object' ? cats[catChave] : {};
      const id = normalizarSlug(catChave);
      const subs = Array.isArray(c.subcategorias) ? c.subcategorias : [];

      saida.push({
        id,
        nome: rotuloCategoria(id),
        icone: String(c.icon || iconeCategoria(id)),
        grupo,
        subcategorias: subs.map((s) => {
          const chaveSub = normalizarSlug(s);
          return {
            id: chaveSub,
            nome: rotuloDeSlug(chaveSub),
            categoriaId: id
          };
        })
      });
    });
  });

  return saida;
}

// Subcategorias de uma categoria. Devolve id/nome e também chave/rotulo, para
// não quebrar quem já lia o formato antigo.
// Aceita subcategoriasDe('alimentacao') e subcategoriasDe('despesa', 'alimentacao'):
// o formulario.js chama com dois argumentos e, sem esta tolerância, procurava
// uma categoria chamada "despesa" e devolvia lista vazia.
export function subcategoriasDe(categoria, chave) {
  const alvo = chave === undefined ? categoria : chave;
  const slug = normalizarSlug(alvo);
  if (!slug) return [];

  const grupos = arvoreCategorias();

  for (let i = 0; i < grupos.length; i += 1) {
    const achou = grupos[i].categorias.find((c) => c.chave === slug);
    if (!achou) continue;

    return achou.subcategorias.map((s) => ({
      id: s.chave,
      nome: s.rotulo,
      chave: s.chave,
      rotulo: s.rotulo,
      categoriaId: slug
    }));
  }

  return [];
}