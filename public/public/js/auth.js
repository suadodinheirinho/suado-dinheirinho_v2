import { sb } from './supabase.js';

const $ = (id) => document.getElementById(id);

const estado = { email: '' };

function erro(id, mensagem, ok = false) {
  const el = $(id);
  if (!el) return;
  el.textContent = mensagem || '';
  el.classList.toggle('ok', Boolean(mensagem) && ok);
}

function limparErros() {
  erro('erro-entrar', '');
  erro('erro-criar', '');
  erro('erro-codigo', '');
}

function travar(bloqueado) {
  document.querySelectorAll('button, input').forEach((el) => {
    if (el.dataset.sempreAtivo === 'true') return;
    el.disabled = bloqueado;
  });
}

function traduzir(mensagem) {
  const m = String(mensagem || '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar.';
  if (m.includes('user already registered')) return 'Este e-mail já tem conta. Use a aba Entrar.';
  if (m.includes('password should be at least')) return 'A senha precisa ter no mínimo 8 caracteres.';
  if (m.includes('token has expired') || m.includes('expired')) return 'O código expirou. Peça um novo.';
  if (m.includes('invalid token') || m.includes('otp')) return 'Código inválido. Confira os 6 dígitos.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas. Aguarde alguns minutos.';
  if (m.includes('failed to fetch')) return 'Sem conexão com o servidor. Verifique a internet.';
  if (m.includes('provider is not enabled')) return 'Login com Google ainda não está ativado no projeto.';
  return mensagem || 'Não foi possível concluir.';
}

function mostrarPainel(nome) {
  const entrar = nome === 'entrar';
  const criar = nome === 'criar';
  const codigo = nome === 'codigo';

  $('abas').hidden = codigo;
  $('form-entrar').hidden = !entrar;
  $('form-criar').hidden = !criar;
  $('bloco-google').hidden = codigo;
  $('form-codigo').hidden = !codigo;

  $('aba-entrar').setAttribute('aria-selected', String(entrar));
  $('aba-criar').setAttribute('aria-selected', String(criar));

  limparErros();
}

function irParaResumo() {
  window.location.replace('resumo.html');
}

async function entrar() {
  const email = $('login-email').value.trim().toLowerCase();
  const senha = $('login-senha').value;

  if (!email.includes('@')) return erro('erro-entrar', 'Informe um e-mail válido.');
  if (!senha) return erro('erro-entrar', 'Informe sua senha.');

  travar(true);
  erro('erro-entrar', 'Entrando...', true);

  const { error } = await sb.auth.signInWithPassword({ email, password: senha });

  travar(false);

  if (error) {
    if (/confirm/i.test(error.message)) {
      estado.email = email;
      $('codigo-email').textContent = email;
      $('codigo').value = '';
      mostrarPainel('codigo');
      return erro('erro-codigo', 'Confirme seu e-mail com o código enviado.', true);
    }
    return erro('erro-entrar', traduzir(error.message));
  }

  irParaResumo();
}

async function criarConta() {
  const nome = $('criar-nome').value.trim();
  const email = $('criar-email').value.trim().toLowerCase();
  const senha = $('criar-senha').value;
  const senha2 = $('criar-senha2').value;

  if (nome.length < 2) return erro('erro-criar', 'Informe seu nome.');
  if (!email.includes('@')) return erro('erro-criar', 'Informe um e-mail válido.');
  if (senha.length < 8) return erro('erro-criar', 'A senha precisa ter no mínimo 8 caracteres.');
  if (senha !== senha2) return erro('erro-criar', 'As senhas não conferem.');

  travar(true);
  erro('erro-criar', 'Criando conta...', true);

  const { data, error } = await sb.auth.signUp({
    email,
    password: senha,
    options: { data: { full_name: nome } }
  });

  travar(false);

  if (error) return erro('erro-criar', traduzir(error.message));

  if (data.session) {
    irParaResumo();
    return;
  }

  estado.email = email;
  $('codigo-email').textContent = email;
  $('codigo').value = '';
  mostrarPainel('codigo');
  erro('erro-codigo', 'Enviamos um código de 6 dígitos para o seu e-mail.', true);
}

async function confirmarCodigo() {
  const token = $('codigo').value.replace(/\D/g, '');

  if (token.length !== 6) return erro('erro-codigo', 'Digite os 6 dígitos do código.');
  if (!estado.email) return erro('erro-codigo', 'Volte e informe o e-mail novamente.');

  travar(true);
  erro('erro-codigo', 'Validando código...', true);

  const { data, error } = await sb.auth.verifyOtp({
    email: estado.email,
    token,
    type: 'signup'
  });

  travar(false);

  if (error) return erro('erro-codigo', traduzir(error.message));
  if (!data.session) {
    return erro('erro-codigo', 'Código aceito, mas a sessão não foi criada. Entre com e-mail e senha.');
  }

  irParaResumo();
}

async function reenviarCodigo() {
  if (!estado.email) return erro('erro-codigo', 'Volte e informe o e-mail novamente.');

  travar(true);
  erro('erro-codigo', 'Reenviando...', true);

  const { error } = await sb.auth.resend({ type: 'signup', email: estado.email });

  travar(false);

  if (error) return erro('erro-codigo', traduzir(error.message));
  erro('erro-codigo', 'Novo código enviado. Confira a caixa de entrada e o spam.', true);
}

async function entrarComGoogle() {
  travar(true);
  erro('erro-entrar', 'Abrindo o Google...', true);

  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin + '/resumo.html',
      queryParams: { prompt: 'select_account' }
    }
  });

  if (error) {
    travar(false);
    erro('erro-entrar', traduzir(error.message));
  }
}

$('ano').textContent = new Date().getFullYear();

$('aba-entrar').addEventListener('click', () => mostrarPainel('entrar'));
$('aba-criar').addEventListener('click', () => mostrarPainel('criar'));

$('form-entrar').addEventListener('submit', (evento) => {
  evento.preventDefault();
  entrar();
});

$('form-criar').addEventListener('submit', (evento) => {
  evento.preventDefault();
  criarConta();
});

$('form-codigo').addEventListener('submit', (evento) => {
  evento.preventDefault();
  confirmarCodigo();
});

$('btn-voltar').addEventListener('click', () => mostrarPainel('entrar'));
$('btn-reenviar').addEventListener('click', reenviarCodigo);
$('btn-google').addEventListener('click', entrarComGoogle);

$('codigo').addEventListener('input', (evento) => {
  evento.target.value = evento.target.value.replace(/\D/g, '').slice(0, 6);
});

document.querySelectorAll('[data-olho]').forEach((botao) => {
  botao.addEventListener('click', () => {
    const input = $(botao.dataset.olho);
    const mostrar = input.type === 'password';
    input.type = mostrar ? 'text' : 'password';
    botao.classList.toggle('ativo', mostrar);
    botao.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
  });
});

(async () => {
  const { data } = await sb.auth.getSession();
  if (data.session) irParaResumo();
})();