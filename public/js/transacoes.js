// public/js/transacoes.js
// Aba Transações: usa exatamente a mesma tabela da aba Resumo.
// Tabela, filtros, paginação, rodapé de saldo e detalhe vêm de transferencias.js.
import { abrirFormulario, fecharFormulario } from './formulario.js';
import {
  renderTransferencias,
  filtrosLancamentosHtml,
  ligarFiltrosLancamentos,
  definirBancoFiltro,
  fecharDetalhe,
  aoMudarFiltro,
  itensFiltrados
} from './transferencias.js';

/* ==== estado ==== */

const estado = { ctx: null };

/* ==== montagem ==== */

function shellHtml() {
  return `
    <div class="lanc-topo">
      <div class="transf-card__cabeca">
        <p class="eyebrow">Transações</p>
        <h2 class="lanc-titulo">Lançamentos do período</h2>
      </div>
      <div class="transf-topo__pills">
        <button class="lanc-novo" type="button" data-acao="novo">+ Novo lançamento</button>
      </div>
    </div>
    <div id="transf-filtros">${filtrosLancamentosHtml()}</div>
    <div id="transf-corpo"><p class="carregando">Carregando…</p></div>`;
}

/* ==== recarga ==== */

async function recarregar() {
  if (!estado.ctx) return;
  await renderTransferencias(estado.ctx);
  await aplicarStatusPagamento();
}

/* ==== pagamento parcial ==== */

async function aplicarStatusPagamento() {
  if (!window.Pagamentos) return;

  const itens = itensFiltrados();
  if (!itens.length) return;

  const mapa = await window.Pagamentos.statusPagamento(itens.map((t) => t.id));

  itens.forEach((t) => {
    const info = mapa[String(t.id)];
    if (!info) return;

    const html = window.Pagamentos.badge(info) +
      window.Pagamentos.botaoPagar(info, t.id, t.banco && t.banco.id);
    if (!html) return;

    const celula = document.querySelector('tr[data-linha="' + t.id + '"] td.col-acoes');
    if (celula && celula.dataset.pagamento !== '1') {
      celula.dataset.pagamento = '1';
      celula.insertAdjacentHTML('afterbegin', '<span class="celula-pagamento">' + html + '</span>');
      return;
    }

    const switchBtn = document.querySelector('[data-acao="status"][data-id="' + t.id + '"]');
    const cartao = switchBtn ? switchBtn.closest('.lanc-cartao') : null;
    const acoes = cartao ? cartao.querySelector('.lanc-cartao__acoes') : null;

    if (acoes && acoes.dataset.pagamento !== '1') {
      acoes.dataset.pagamento = '1';
      acoes.insertAdjacentHTML('afterbegin', '<span class="celula-pagamento">' + html + '</span>');
    }
  });
}

aoMudarFiltro(() => { aplicarStatusPagamento(); });

document.addEventListener('pagamento:atualizado', () => { aplicarStatusPagamento(); });

/* ==== controles ==== */

function ligarNovo(slot) {
  if (!slot || slot.dataset.novoLigado === '1') return;
  slot.dataset.novoLigado = '1';

  slot.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const btn = alvo.closest('[data-acao="novo"]');
    if (!btn) return;

    ev.preventDefault();
    abrirFormulario({ item: null, onSalvo: recarregar });
  });
}

/* ==== entrada ==== */

export function fecharDetalheTransacao() {
  fecharFormulario();
  fecharDetalhe();
}

export async function renderTransacoes(ctx) {
  const slot = document.getElementById('transacoes-corpo');
  if (!slot) return;

  estado.ctx = ctx;

  slot.innerHTML = shellHtml();

  ligarFiltrosLancamentos(slot.querySelector('#transf-filtros'));
  ligarNovo(slot);

  definirBancoFiltro(ctx && ctx.bancoId ? String(ctx.bancoId) : '');

  await renderTransferencias(ctx);
  await aplicarStatusPagamento();
}