// public/js/config.js
export const SUPABASE_URL = 'https://goatfmkpfagugtzvdnmx.supabase.co';

// Chave PÚBLICA (anon / publishable). NUNCA use sb_secret_ ou service_role aqui.
export const SUPABASE_ANON_KEY = 'sb_publishable_QWGxfV1hWFZfVnzJVof4wQ_W8TUUYE5';

const PLACEHOLDER = 'COLE_AQUI_A_CHAVE_ANON_PUBLICA';

export function configValida() {
  if (!SUPABASE_URL || !/^https:\/\/.+\.supabase\.co$/.test(SUPABASE_URL)) {
    return 'SUPABASE_URL inválida em public/js/config.js.';
  }
  if (SUPABASE_ANON_KEY === PLACEHOLDER || !SUPABASE_ANON_KEY) {
    return 'Configure SUPABASE_ANON_KEY em public/js/config.js com a chave anon (publishable) do projeto.';
  }
  if (/^sb_secret_/.test(SUPABASE_ANON_KEY) || /service_role/.test(SUPABASE_ANON_KEY)) {
    return 'A chave configurada é secreta e não pode ir para o navegador. Use a chave anon/publishable.';
  }
  return null;
}