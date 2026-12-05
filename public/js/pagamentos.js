// public/js/pagamentos.js
// Pagamento parcial por responsável e notificações.
// Consome app_pagar_parte, app_desfazer_pagamento_parte, app_quitacao_transacao,
// app_quitacao_lancamentos, app_notificacoes, app_notificacao_marcar_lida
// e app_status_pagamento.
import { sb } from './supabase.js';

(function () {
  'use strict';

  const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const brl = (v) => MOEDA.format(Number(v) || 0);

  const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ENTIDADES[c]);

  const el = (id) => document.getElementById(id);

  let notificacoes = [];
  let timer = null;

  function fmtData(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
  }

  function renderBadge() {
    const badge = el('notif-badge');
    if (!badge) return;
    const n = notificacoes.length;
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.hidden = n === 0;
  }

  function renderPainel() {
    const lista = el('notif-lista');
    if (!lista) return;

    if (!notificacoes.length) {
      lista.innerHTML = '<p class="notif-vazio">Nenhuma notificação.</p>';
      return;
    }

    lista.innerHTML = notificacoes.map((n) => `
      <button class="notif-item" type="button" data-transacao="${esc(n.transacao_id || '')}">
        <span class="notif-item__titulo">${esc(n.titulo)}</span>
        <span class="notif-item__msg">${esc(n.mensagem || '')}</span>
        <span class="notif-item__data">${fmtData(n.criado_em)}</span>
      </button>`).join('');
  }

  async function carregarNotificacoes() {
    const { data, error } = await sb.rpc('app_notificacoes', { p_apenas_nao_lidas: true });

    if (error) {
      console.error('[notificacoes]', error);
      return;
    }

    notificacoes = Array.isArray(data) ? data : [];
    renderBadge();
    renderPainel();
  }

  async function marcarLidas(id) {
    const params = id ? { p_id: Number(id) } : {};
    const { error } = await sb.rpc('app_notificacao_marcar_lida', params);
    if (error) console.error('[notificacoes]', error);
  }

  async function pagarMinhaParte(transacaoId, valor, bancoId) {
    const { data, error } = await sb.rpc('app_pagar_parte', {
      p_transacao_id: Number(transacaoId),
      p_valor: valor === null || valor === undefined ? null : Number(valor),
      p_banco_id: bancoId === null || bancoId === undefined || bancoId === '' ? null : Number(bancoId),
      p_data: null
    });

    if (error) throw new Error(error.message || 'Falha ao registrar o pagamento.');

    document.dispatchEvent(new CustomEvent('pagamento:atualizado', { detail: data }));
    await carregarNotificacoes();

    return data;
  }

  async function desfazerMinhaParte(transacaoId) {
    const { data, error } = await sb.rpc('app_desfazer_pagamento_parte', {
      p_transacao_id: Number(transacaoId)
    });

    if (error) throw new Error(error.message || 'Falha ao desfazer o pagamento.');

    document.dispatchEvent(new CustomEvent('pagamento:atualizado', { detail: data }));
    await carregarNotificacoes();

    return data;
  }

  async function quitacao(transacaoId) {
    const { data, error } = await sb.rpc('app_quitacao_transacao', {
      p_transacao_id: Number(transacaoId)
    });

    if (error) {
      console.error('[quitacao]', error);
      return null;
    }

    return data && typeof data === 'object' ? data : null;
  }

  async function quitacoes(ids) {
    const listaIds = (ids || [])
      .map((x) => Number(x))
      .filter((x) => Number.isInteger(x) && x > 0);

    if (!listaIds.length) return {};

    const { data, error } = await sb.rpc('app_quitacao_lancamentos', { p_ids: listaIds });

    if (error) {
      console.error('[quitacoes]', error);
      return {};
    }

    return (data || []).reduce((acc, r) => {
      acc[String(r.transacao_id)] = r;
      return acc;
    }, {});
  }

  async function statusPagamento(ids) {
    const listaIds = (ids || [])
      .map((x) => Number(x))
      .filter((x) => Number.isInteger(x) && x > 0);

    if (!listaIds.length) return {};

    const { data, error } = await sb.rpc('app_status_pagamento', { p_ids: listaIds });

    if (error) {
      console.error('[status-pagamento]', error);
      return {};
    }

    return (data || []).reduce((acc, r) => {
      acc[String(r.transacao_id)] = r;
      return acc;
    }, {});
  }

  function badge(item) {
    if (!item || !item.status || item.status === 'sem_parte') return '';

    const mapa = {
      pago: ['pago', 'Pago'],
      parcial: ['parcial', 'Pago ' + brl(item.pago) + ' de ' + brl(item.minha_parte)],
      em_aberto: ['em_aberto', 'Em aberto']
    };

    const par = mapa[item.status] || mapa.em_aberto;

    return '<span class="status-pagamento status-pagamento--' + par[0] + '">' + esc(par[1]) + '</span>';
  }

  function botaoPagar(item, transacaoId, bancoId) {
    if (!item || !item.status) return '';
    if (item.status === 'sem_parte' || item.status === 'pago') return '';

    const restante = Math.max(0, (Number(item.minha_parte) || 0) - (Number(item.pago) || 0));
    if (restante <= 0) return '';

    return '<button class="btn-pagar-parte" type="button"' +
      ' data-pagar="' + esc(transacaoId) + '"' +
      ' data-valor="' + restante.toFixed(2) + '"' +
      ' data-banco="' + esc(bancoId || '') + '">Pagar minha parte</button>';
  }

  document.addEventListener('click', async (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const btn = alvo.closest('[data-pagar]');
    if (!btn) return;

    ev.preventDefault();
    ev.stopPropagation();

    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Registrando…';

    try {
      const r = await pagarMinhaParte(
        btn.dataset.pagar,
        Number(btn.dataset.valor),
        btn.dataset.banco ? Number(btn.dataset.banco) : null
      );
      btn.textContent = r && r.quitado ? 'Pago' : 'Parcial';
    } catch (e) {
      btn.textContent = original;
      btn.disabled = false;
      window.alert(e.message);
    }
  });

  function iniciar() {
    const sino = el('btn-notificacoes');
    const painel = el('notif-painel');

    if (sino && painel) {
      sino.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const abrir = painel.hidden;
        painel.hidden = !abrir;

        if (abrir) {
          renderPainel();
          await marcarLidas();
          const b = el('notif-badge');
          if (b) b.hidden = true;
        }
      });

      document.addEventListener('click', (ev) => {
        const alvo = ev.target instanceof Element ? ev.target : null;
        if (!alvo) return;
        if (!painel.hidden && !painel.contains(alvo) && !sino.contains(alvo)) {
          painel.hidden = true;
        }
      });
    }

    carregarNotificacoes();

    if (timer) clearInterval(timer);
    timer = setInterval(carregarNotificacoes, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }

  window.Pagamentos = {
    carregarNotificacoes,
    marcarLidas,
    pagarMinhaParte,
    desfazerMinhaParte,
    quitacao,
    quitacoes,
    statusPagamento,
    badge,
    botaoPagar
  };
})();