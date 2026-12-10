// public/js/categorias-supabase.js
// Le a arvore de categorias do Supabase (vw_arvore_categorias) e devolve
// o mesmo formato de arvorePlana(): [{ id, nome, icone, grupo, subcategorias }].
// O cliente e descoberto por import dinamico: o modulo nao quebra se o nome
// do arquivo do cliente mudar, e devolve [] em vez de lancar.
// Se a view ainda nao tiver as colunas nome/descricao, a consulta e repetida
// sem elas em vez de falhar.

import { rotuloCategoria } from './presets.js';

let cache = null;
let promessa = null;

const CANDIDATOS_CLIENTE = ['./supabase.js', './supabase-cliente.js', './db.js', './dados.js'];

const COLUNAS = 'id, nome, descricao, grupo, icone, ordem, subcategorias';
const COLUNAS_BASE = 'id, grupo, icone, ordem, subcategorias';

async function obterCliente() {
  for (let i = 0; i < CANDIDATOS_CLIENTE.length; i += 1) {
    try {
      const mod = await import(CANDIDATOS_CLIENTE[i]);
      const c = mod.supabase || mod.sb || mod.client || mod.default;
      if (c && typeof c.from === 'function') return c;
    } catch (e) {
      /* tenta o proximo */
    }
  }
  return null;
}

export function arvoreEmCache() {
  return cache;
}

export function carregarArvoreSupabase(forcar) {
  if (promessa) return promessa;
  if (!forcar && cache && cache.length) return Promise.resolve(cache);

  const tarefa = (async () => {
    const cliente = await obterCliente();
    if (!cliente) return [];

    let resposta = await cliente
      .from('vw_arvore_categorias')
      .select(COLUNAS)
      .order('ordem', { ascending: true });

    if (resposta.error) {
      resposta = await cliente
        .from('vw_arvore_categorias')
        .select(COLUNAS_BASE)
        .order('ordem', { ascending: true });
    }

    if (resposta.error) throw new Error(resposta.error.message);

    const data = resposta.data;
    if (!Array.isArray(data) || !data.length) return [];

    cache = data.map((linha) => ({
      id: linha.id,
      nome: linha.nome || rotuloCategoria(linha.id),
      descricao: linha.descricao || '',
      icone: linha.icone || '🏷️',
      grupo: linha.grupo,
      subcategorias: Array.isArray(linha.subcategorias)
        ? linha.subcategorias.map((s) => ({
            id: s.id,
            nome: s.nome,
            categoriaId: s.categoriaId || linha.id
          }))
        : []
    }));

    return cache;
  })();

  promessa = tarefa;

  return tarefa.finally(() => {
    if (promessa === tarefa) promessa = null;
  });
}