// public/js/supabase.js
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // A troca do "code" é feita apenas em capturarSessaoDaURL().
    // Com detectSessionInUrl ligado, o supabase-js consome o mesmo
    // code_verifier em paralelo e a troca manual falha.
    detectSessionInUrl: false,
    flowType: 'pkce'
  }
});

/** Raiz do diretório onde o app está publicado, com a origem atual. */
export function origemBase() {
  return new URL('./', window.location.href).href;
}

function limparURL() {
  try {
    const url = new URL(window.location.href);
    ['code', 'state', 'error', 'error_code', 'error_description'].forEach((k) => url.searchParams.delete(k));
    const limpa = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash;
    window.history.replaceState({}, document.title, limpa);
  } catch (e) {
    console.warn('limparURL:', e);
  }
}

/**
 * Único ponto que troca o "code" do OAuth pela sessão.
 * Sem code na URL, apenas devolve a sessão já persistida.
 */
export async function capturarSessaoDaURL() {
  const url = new URL(window.location.href);
  const erroURL = url.searchParams.get('error_description') || url.searchParams.get('error');

  if (erroURL) {
    limparURL();
    throw new Error(decodeURIComponent(String(erroURL).replace(/\+/g, ' ')));
  }

  const code = url.searchParams.get('code');

  if (!code) {
    const { data, error } = await sb.auth.getSession();
    if (error) throw new Error(error.message);
    return data.session ?? null;
  }

  const { data, error } = await sb.auth.exchangeCodeForSession(code);
  limparURL();

  if (error) {
    if (/code verifier/i.test(error.message)) {
      throw new Error('A sessão de login expirou antes de ser concluída. Clique em Entrar com Google novamente, sem trocar de aba nem de endereço.');
    }
    throw new Error(error.message);
  }

  return data?.session ?? null;
}