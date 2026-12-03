import { sb } from './supabase.js';
import { MODOS, intervalo, navegar, hojeISO, ehPeriodoAtual } from './periodo.js';

const $ = (id) => document.getElementById(id);

const estado = {
  modo: 'mes',
  ref: hojeISO(),
  livreDe: '',
  livreAte: ''
};

let tokenCarga = 0;

const brl = (valor) => Number(valor || 0).toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});

function aviso(mensagem) {
  const el = $('aviso');
  el.textContent = mensagem;
  el.hidden = false;
}

function limparAviso() {
  const el = $('aviso');
  el.textContent = '';
  el.hidden = true;
}

function montarTrilho() {
  const trilho = $('trilho');
  trilho.innerHTML = '';

  MODOS.forEach((modo) => {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.textContent = modo.rotulo;
    botao.dataset.modo = modo.id;
    botao.setAttribute('aria-pressed', String(estado.modo === modo.id));

    botao.addEventListener('click', () => {
      estado.modo = modo.id;

      if (modo.id === 'livre' && !estado.livreDe) {
        const base = intervalo('mes', estado.ref);
        estado.livreDe = base.de;
        estado.livreAte = base.ate;
        $('livre-de').value = estado.livreDe;
        $('livre-ate').value = estado.livreAte;
      }

      atualizar();
    });

    trilho.appendChild(botao);
  });
}

function pintarKpis(dados) {
  const receitas = Number(dados?.receitas || 0);
  const despesas = Number(dados?.despesas || 0);
  const saldo = Number(dados?.saldo ?? receitas - despesas);
  const faturas = Number(dados?.faturas || 0);
  const lancamentos = Number(dados?.lancamentos || 0);

  $('kpi-receitas').textContent = brl(receitas);
  $('kpi-despesas').textContent = brl(despesas);
  $('kpi-faturas').textContent = brl(faturas);

  const elSaldo = $('kpi-saldo');
  elSaldo.textContent = brl(saldo);
  elSaldo.classList.toggle('negativo', saldo < 0);

  $('contagem-lancamentos').textContent = String(lancamentos);
  $('vazio-lancamentos').hidden = lancamentos > 0;
}

async function carregar(de, ate) {
  const meu = ++tokenCarga;

  $('contagem-lancamentos').textContent = '…';

  const { data, error } = await sb.rpc('app_resumo_periodo', { p_de: de, p_ate: ate });

  if (meu !== tokenCarga) return;

  if (error) {
    pintarKpis({ receitas: 0, despesas: 0, saldo: 0, faturas: 0, lancamentos: 0 });
    aviso('Não foi possível carregar os totais do período: ' + error.message);
    return;
  }

  const linha = Array.isArray(data) ? data[0] : data;
  pintarKpis(linha || {});
  limparAviso();
}

function atualizar() {
  document.querySelectorAll('#trilho button').forEach((botao) => {
    botao.setAttribute('aria-pressed', String(botao.dataset.modo === estado.modo));
  });

  const livre = estado.modo === 'livre';

  $('livre').hidden = !livre;
  $('btn-anterior').disabled = livre;
  $('btn-proximo').disabled = livre;

  const faixa = intervalo(estado.modo, estado.ref, {
    de: estado.livreDe,
    ate: estado.livreAte
  });

  $('titulo-periodo').textContent = faixa.rotulo;
  $('sub-periodo').textContent = faixa.intervalo;
  $('rotulo-periodo').textContent = faixa.rotulo;
  $('rotulo-intervalo').textContent = faixa.sub;

  $('btn-hoje').hidden = livre || ehPeriodoAtual(estado.modo, estado.ref);

  carregar(faixa.de, faixa.ate);
}

async function carregarUsuario() {
  const { data: sessao } = await sb.auth.getSession();

  if (!sessao.session) {
    window.location.replace('index.html');
    return false;
  }

  const { error: erroRegistro } = await sb.rpc('app_registrar_usuario', { p_nome: null });

  if (erroRegistro) {
    aviso('Não foi possível preparar sua casa: ' + erroRegistro.message);
    return true;
  }

  const { data, error } = await sb.rpc('app_minha_casa');

  if (error) {
    aviso('Não foi possível carregar sua casa: ' + error.message);
    return true;
  }

  const dados = Array.isArray(data) ? data[0] : data;
  const nome = dados?.nome_usuario || 'você';
  const avatar = dados?.avatar || '';

  $('nome-usuario').textContent = String(nome).split(' ')[0];

  if (avatar) {
    const img = $('avatar');
    img.src = avatar;
    img.hidden = false;
    $('avatar-inicial').hidden = true;
  } else {
    $('avatar-inicial').textContent = String(nome).trim().charAt(0).toUpperCase() || '?';
  }

  return true;
}

$('ano').textContent = new Date().getFullYear();

$('btn-anterior').addEventListener('click', () => {
  estado.ref = navegar(estado.modo, estado.ref, -1);
  atualizar();
});

$('btn-proximo').addEventListener('click', () => {
  estado.ref = navegar(estado.modo, estado.ref, 1);
  atualizar();
});

$('btn-hoje').addEventListener('click', () => {
  estado.ref = hojeISO();
  atualizar();
});

$('livre-de').addEventListener('change', (evento) => {
  estado.livreDe = evento.target.value;
  if (estado.livreAte && estado.livreAte < estado.livreDe) {
    estado.livreAte = estado.livreDe;
    $('livre-ate').value = estado.livreAte;
  }
  atualizar();
});

$('livre-ate').addEventListener('change', (evento) => {
  estado.livreAte = evento.target.value;
  if (estado.livreDe && estado.livreAte < estado.livreDe) {
    estado.livreDe = estado.livreAte;
    $('livre-de').value = estado.livreDe;
  }
  atualizar();
});

$('btn-sair').addEventListener('click', async () => {
  await sb.auth.signOut();
  window.location.replace('index.html');
});

sb.auth.onAuthStateChange((evento) => {
  if (evento === 'SIGNED_OUT') window.location.replace('index.html');
});

(async () => {
  const pronto = await carregarUsuario();
  if (!pronto) return;

  montarTrilho();
  atualizar();
})();