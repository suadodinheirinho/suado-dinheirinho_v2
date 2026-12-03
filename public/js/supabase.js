// public/js/supabase.js
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce'
  }
});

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
 * Fecha o retorno do OAuth. Com detectSessionInUrl + pkce o supabase-js
 * já troca o "code" sozinho ao criar o client, então primeiro esperamos
 * a sessão aparecer e só tentamos a troca manual se ela não vier.
 */
export async function capturarSessaoDaURL() {
  const url = new URL(window.location.href);
  const erroURL = url.searchParams.get('error_description') || url.searchParams.get('error');

  if (erroURL) {
    limparURL();
    throw new Error(decodeURIComponent(String(erroURL).replace(/\+/g, ' ')));
  }

  const code = url.searchParams.get('code');

  if (code) {
    for (let i = 0; i < 12; i += 1) {
      const { data } = await sb.auth.getSession();
      if (data.session) {
        limparURL();
        return data.session;
      }
      await new Promise((r) => setTimeout(r, 150));
    }

    const { data, error } = await sb.auth.exchangeCodeForSession(code);
    limparURL();
    if (error && !/already/i.test(error.message)) throw new Error(error.message);
    return data?.session ?? null;
  }

  const { data, error } = await sb.auth.getSession();
  if (error) throw new Error(error.message);
  return data.session ?? null;
}