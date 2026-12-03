// public/js/auth.js
// Módulo de autenticação. Sem efeito colateral no import:
// nenhuma consulta ao DOM aqui, apenas funções exportadas.
import { sb, origemBase } from './supabase.js';

/* ---------------- utilidades ---------------- */

export function traduzir(mensagem) {
  const m = String(mensagem || '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar.';
  if (m.includes('user already registered')) return 'Este e-mail já tem conta. Use a opção Entrar.';
  if (m.includes('password should be at least')) return 'A senha precisa ter no mínimo 8 caracteres.';
  if (m.includes('token has expired') || m.includes('expired')) return 'O código expirou. Peça um novo.';
  if (m.includes('invalid token') || m.includes('otp')) return 'Código inválido. Confira os 6 dígitos.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas. Aguarde alguns minutos.';
  if (m.includes('failed to fetch')) return 'Sem conexão com o servidor. Verifique a internet.';
  if (m.includes('provider is not enabled')) return 'Login com Google ainda não está ativado no projeto.';
  return mensagem || 'Não foi possível concluir.';
}

function falha(mensagem) {
  return new Error(traduzir(mensagem));
}

/* ---------------- sessão ---------------- */

export async function sessaoAtual() {
  const { data, error } = await sb.auth.getSession();
  if (error) throw falha(error.message);
  return data.session ?? null;
}

export function exigirLogin(sessao) {
  return Boolean(sessao && sessao.user);
}

export async function perfilAtual() {
  const { data, error } = await sb.auth.getUser();
  if (error) throw falha(error.message);

  const u = data.user;
  if (!u) return null;

  const meta = u.user_metadata || {};
  const bruto = meta.full_name || meta.name || meta.nome || '';
  const nome = String(bruto).trim() || (u.email ? u.email.split('@')[0] : '');

  return {
    id: u.id,
    email: u.email ?? '',
    nome,
    avatar: meta.avatar_url ?? null
  };
}

/* ---------------- Google ---------------- */

export async function entrarComGoogle(destino) {
  // Sempre a origem atual: localhost em desenvolvimento, domínio do Vercel em produção.
  const redirectTo = destino || origemBase();

  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: { prompt: 'select_account' }
    }
  });

  if (error) throw falha(error.message);
}

export async function sair() {
  const { error } = await sb.auth.signOut();
  if (error) throw falha(error.message);
  window.location.replace('./index.html');
}

/* ---------------- e-mail e senha ---------------- */

export async function entrarComEmail(email, senha) {
  const mail = String(email || '').trim().toLowerCase();
  if (!mail.includes('@')) throw new Error('Informe um e-mail válido.');
  if (!senha) throw new Error('Informe sua senha.');

  const { data, error } = await sb.auth.signInWithPassword({ email: mail, password: senha });
  if (error) throw falha(error.message);
  return data.session ?? null;
}

export async function criarConta({ nome, email, senha }) {
  const nomeLimpo = String(nome || '').trim();
  const mail = String(email || '').trim().toLowerCase();

  if (nomeLimpo.length < 2) throw new Error('Informe seu nome.');
  if (!mail.includes('@')) throw new Error('Informe um e-mail válido.');
  if (String(senha || '').length < 8) throw new Error('A senha precisa ter no mínimo 8 caracteres.');

  const { data, error } = await sb.auth.signUp({
    email: mail,
    password: senha,
    options: { data: { full_name: nomeLimpo } }
  });

  if (error) throw falha(error.message);

  return {
    sessao: data.session ?? null,
    precisaCodigo: !data.session
  };
}

export async function confirmarCodigo(email, token) {
  const mail = String(email || '').trim().toLowerCase();
  const codigo = String(token || '').replace(/\D/g, '');

  if (codigo.length !== 6) throw new Error('Digite os 6 dígitos do código.');
  if (!mail.includes('@')) throw new Error('Informe o e-mail novamente.');

  const { data, error } = await sb.auth.verifyOtp({
    email: mail,
    token: codigo,
    type: 'signup'
  });

  if (error) throw falha(error.message);
  if (!data.session) throw new Error('Código aceito, mas a sessão não foi criada. Entre com e-mail e senha.');
  return data.session;
}

export async function reenviarCodigo(email) {
  const mail = String(email || '').trim().toLowerCase();
  if (!mail.includes('@')) throw new Error('Informe o e-mail novamente.');

  const { error } = await sb.auth.resend({ type: 'signup', email: mail });
  if (error) throw falha(error.message);
  return true;
}