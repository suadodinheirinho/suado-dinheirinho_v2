// public/js/casa.js
// Configurações da casa: nome, membros e convites.
// Consome app_casa_detalhe, app_casa_renomear, app_casa_convite_*,
// app_casa_membro_remover, app_casa_sair e app_casa_entrar_por_convite.
import {
  casaDetalhe,
  casaRenomear,
  casaConviteCriar,
  casaConviteRevogar,
  casaMembroRemover,
  casaSair,
  casaEntrarPorConvite
} from './dados.js';
import { origemBase } from './supabase.js';

/* ==== utilidades ==== */

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ENTIDADES[c]);

function pegar(obj, chaves, padrao) {
  const alvo = padrao === undefined ? null : padrao;
  if (!obj || typeof obj !== 'object') return alvo;
  const mapa = new Map(Object.keys(obj).map((k) => [k.toLowerCase(), k]));
  for (let i = 0; i < chaves.length; i += 1) {
    const real = mapa.get(String(chaves[i]).toLowerCase());
    if (real !== undefined) {
      const v = obj[real];
      if (v !== null && v !== undefined && v !== '') return v;
    }
  }
  return alvo;
}

function lista(dado, chaves) {
  if (Array.isArray(dado)) return dado;
  const v = pegar(dado, chaves, []);
  return Array.isArray(v) ? v : [];
}

function brData(iso) {
  const p = String(iso || '').split('-');
  if (p.length < 3) return '';
  return p[2].slice(0, 2) + '/' + p[1] + '/' + p[0];
}

function iniciaisDe(nome) {
  const partes = String(nome === null || nome === undefined ? '' : nome).trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase('pt-BR');
  return (partes[0].charAt(0) + partes[partes.length - 1].charAt(0)).toLocaleUpperCase('pt-BR');
}

function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.dataset.visivel = 'true';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.dataset.visivel = 'false'; }, 3200);
}

/* ==== estado ==== */

const estado = {
  dados: null,
  carregando: false,
  erro: null,
  aba: 'geral',
  ocupado: null
};

/* ==== normalização ==== */

function normalizarDetalhe(d) {
  const membros = lista(d, ['membros']).map((m) => ({
    id: String(pegar(m, ['id'], '') || ''),
    nome: String(pegar(m, ['nome'], '') || 'Membro'),
    email: String(pegar(m, ['email'], '') || ''),
    avatar: String(pegar(m, ['avatar'], '') || ''),
    admin: pegar(m, ['admin'], false) === true,
    eu: pegar(m, ['eu'], false) === true
  }));

  const convites = lista(d, ['convites']).map((c) => ({
    id: String(pegar(c, ['id'], '') || ''),
    token: String(pegar(c, ['token'], '') || ''),
    criadoEm: String(pegar(c, ['criado_em'], '') || ''),
    expiraEm: String(pegar(c, ['expira_em'], '') || ''),
    usadoEm: String(pegar(c, ['usado_em'], '') || ''),
    revogado: pegar(c, ['revogado'], false) === true,
    valido: pegar(c, ['valido'], false) === true
  }));

  return {
    codigo: String(pegar(d, ['codigo'], '') || ''),
    nome: String(pegar(d, ['nome'], '') || 'Minha casa'),
    criadaEm: String(pegar(d, ['criada_em'], '') || ''),
    admin: pegar(d, ['admin'], false) === true,
    membros,
    convites
  };
}

/* ==== link do convite ==== */

function linkDoConvite(token) {
  const base = origemBase();
  const separador = base.indexOf('?') >= 0 ? '&' : '?';
  return base + separador + 'convite=' + encodeURIComponent(token);
}

async function copiar(texto) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(texto);
      toast('Link copiado.');
      return;
    }
  } catch (e) {
    /* segue para o prompt */
  }
  window.prompt('Copie o link do convite:', texto);
}

/* ==== abas ==== */

const ABAS = [
  ['geral', 'Geral'],
  ['membros', 'Membros'],
  ['convites', 'Convites']
];

function abasHtml() {
  return '<div class="casa-abas">' + ABAS.map(([chave, rotulo]) =>
    '<button type="button" class="casa-aba' + (estado.aba === chave ? ' casa-aba--ativa' : '') +
    '" data-casa-aba="' + chave + '">' + esc(rotulo) + '</button>').join('') + '</div>';
}

/* ==== aba geral ==== */

function geralHtml(d) {
  return `
    <section class="casa-secao">
      <label class="campo">
        <span class="campo__rotulo">Nome da casa</span>
        <input type="text" name="casa-nome" maxlength="50" value="${esc(d.nome)}" placeholder="Ex.: Casa dos Silva">
      </label>
      <p class="casa-dica">Entre 3 e 50 caracteres. É o nome que aparece no topo do app.</p>
      <div class="casa-acoes">
        <button class="btn-primario" type="button" data-casa-acao="salvar-nome">Salvar nome</button>
      </div>
    </section>

    <section class="casa-secao">
      <p class="casa-secao__titulo">Detalhes</p>
      <dl class="casa-info">
        <div><dt>Código</dt><dd>${esc(d.codigo || '—')}</dd></div>
        <div><dt>Criada em</dt><dd>${d.criadaEm ? esc(brData(d.criadaEm)) : '—'}</dd></div>
        <div><dt>Membros</dt><dd>${d.membros.length}</dd></div>
        <div><dt>Seu papel</dt><dd>${d.admin ? 'Administrador' : 'Membro'}</dd></div>
      </dl>
    </section>`;
}

/* ==== aba membros ==== */

function membrosHtml(d) {
  if (!d.membros.length) {
    return '<p class="casa-vazio">Nenhum membro encontrado.</p>';
  }

  const linhas = d.membros.map((m) => {
    const letra = iniciaisDe(m.nome) || '👤';
    const img = m.avatar
      ? '<img class="conta-avatar__img" src="' + esc(m.avatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
      : '';
    const selos = (m.admin ? '<span class="pill pill--ok">Admin</span>' : '') +
      (m.eu ? '<span class="pill pill--neutro">Você</span>' : '');
    const remover = d.admin && !m.eu
      ? `<button class="btn-acao btn-acao--perigo" type="button" data-casa-acao="remover-membro" data-id="${esc(m.id)}" title="Remover" aria-label="Remover">
           <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>
         </button>`
      : '';

    return `
      <article class="casa-membro">
        <span class="conta-avatar conta-avatar--pessoa" aria-hidden="true">
          <span class="conta-avatar__letra">${esc(letra)}</span>${img}
        </span>
        <div class="casa-membro__texto">
          <p class="casa-membro__nome">${esc(m.nome)}</p>
          <p class="casa-membro__email">${esc(m.email || 'sem e-mail')}</p>
        </div>
        <div class="casa-membro__selos">${selos}</div>
        ${remover}
      </article>`;
  }).join('');

  return `
    <section class="casa-secao">
      <p class="casa-secao__titulo">Quem está na casa</p>
      <div class="casa-lista">${linhas}</div>
      <p class="casa-dica">Remover um membro não apaga os dados dele: a conta passa a ter uma casa nova, só com os registros que ele criar a partir daí.</p>
      <div class="casa-acoes">
        <button class="btn-secundario" type="button" data-casa-acao="sair">Sair da casa</button>
      </div>
    </section>`;
}

/* ==== aba convites ==== */

function seloConvite(c) {
  if (c.revogado) return ['Revogado', 'pill--neutro'];
  if (c.usadoEm) return ['Usado', 'pill--ok'];
  if (!c.valido) return ['Expirado', 'pill--bad'];
  return ['Ativo', 'pill--warn'];
}

function convitesHtml(d) {
  const listaHtml = d.convites.length
    ? d.convites.map((c) => {
      const [rotulo, classe] = seloConvite(c);
      const link = linkDoConvite(c.token);
      const ativo = c.valido;
      return `
        <article class="casa-convite">
          <div class="casa-convite__topo">
            <div class="casa-convite__texto">
              <strong class="casa-convite__titulo">Convite #${esc(c.id)}</strong>
              <span class="casa-convite__meta">Criado ${c.criadoEm ? esc(brData(c.criadoEm)) : '—'} · expira ${c.expiraEm ? esc(brData(c.expiraEm)) : '—'}</span>
            </div>
            <span class="pill ${classe}">${esc(rotulo)}</span>
          </div>
          <div class="casa-link">
            <input class="casa-link__texto" type="text" readonly value="${esc(link)}" aria-label="Link do convite">
            <button class="btn-acao" type="button" data-casa-acao="copiar" data-link="${esc(link)}" title="Copiar link" aria-label="Copiar link">
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5h10"/></svg>
            </button>
            ${ativo ? `<button class="btn-acao btn-acao--perigo" type="button" data-casa-acao="revogar" data-id="${esc(c.id)}" title="Revogar" aria-label="Revogar">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>` : ''}
          </div>
        </article>`;
    }).join('')
    : '<p class="casa-vazio">Nenhum convite gerado ainda.</p>';

  return `
    <section class="casa-secao">
      <p class="casa-secao__titulo">Convidar alguém</p>
      <p class="casa-dica">Gere um link de uso único. Quem abrir e entrar com a conta passa a fazer parte desta casa — se já tiver uma casa própria com dados, o app pede confirmação antes de mover.</p>
      <div class="casa-acoes">
        <label class="campo campo--dias">
          <span class="campo__rotulo">Validade (dias)</span>
          <input type="number" name="casa-dias" min="1" max="90" step="1" value="7">
        </label>
        <button class="btn-primario" type="button" data-casa-acao="gerar">Gerar link</button>
      </div>
    </section>

    <section class="casa-secao">
      <p class="casa-secao__titulo">Convites</p>
      <div class="casa-lista">${listaHtml}</div>
    </section>`;
}

/* ==== pintura ==== */

function pintar() {
  const painel = document.getElementById('casa-modal');
  if (!painel) return;

  const titulo = painel.querySelector('[data-casa-titulo]');
  const corpo = painel.querySelector('[data-casa-corpo]');
  if (!corpo) return;

  if (titulo) {
    titulo.textContent = estado.dados ? estado.dados.nome : 'Casa';
  }

  if (estado.carregando) {
    corpo.innerHTML = '<p class="carregando">Carregando…</p>';
    return;
  }

  if (estado.erro) {
    corpo.innerHTML = `
      <div class="aviso aviso--erro">
        <p class="aviso__titulo">Não foi possível carregar a casa</p>
        <p class="aviso__texto">${esc(estado.erro)}</p>
        <button class="btn-secundario" type="button" data-casa-acao="recarregar">Tentar de novo</button>
      </div>`;
    return;
  }

  const d = estado.dados;
  if (!d) {
    corpo.innerHTML = '<p class="casa-vazio">Sem dados da casa.</p>';
    return;
  }

  const conteudo = estado.aba === 'membros'
    ? membrosHtml(d)
    : (estado.aba === 'convites' ? convitesHtml(d) : geralHtml(d));

  corpo.innerHTML = abasHtml() + conteudo;
}

/* ==== carga ==== */

async function carregar() {
  estado.carregando = true;
  estado.erro = null;
  pintar();

  try {
    const dado = await casaDetalhe();
    estado.dados = normalizarDetalhe(dado);
    atualizarTopo(estado.dados.nome);
  } catch (e) {
    estado.dados = null;
    estado.erro = e && e.message ? e.message : String(e);
  }

  estado.carregando = false;
  pintar();
}

function atualizarTopo(nome) {
  const alvo = document.getElementById('casa-nome');
  if (alvo && nome) alvo.textContent = nome;
}

/* ==== modal ==== */

function modalShell() {
  let el = document.getElementById('casa-modal');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'casa-modal';
  el.className = 'dia-modal';
  el.hidden = true;
  el.innerHTML = `
    <div class="dia-modal__fundo" data-casa-fechar></div>
    <div class="dia-modal__painel dia-modal__painel--casa" role="dialog" aria-modal="true" aria-labelledby="casa-modal-titulo">
      <header class="dia-modal__topo">
        <div class="dia-modal__cabeca">
          <p class="eyebrow">Casa</p>
          <p class="dia-modal__data" id="casa-modal-titulo" data-casa-titulo>—</p>
        </div>
        <button class="btn-icone" type="button" data-casa-fechar aria-label="Fechar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="dia-modal__corpo" data-casa-corpo></div>
    </div>`;

  document.body.appendChild(el);

  el.querySelectorAll('[data-casa-fechar]').forEach((b) => {
    b.addEventListener('click', fecharCasa);
  });

  ligarControles(el);
  return el;
}

export function fecharCasa() {
  const el = document.getElementById('casa-modal');
  if (el) el.hidden = true;
  document.body.classList.remove('sem-rolagem');
}

export async function abrirCasa() {
  const el = modalShell();
  el.hidden = false;
  document.body.classList.add('sem-rolagem');
  estado.aba = 'geral';
  await carregar();
}

/* ==== ações ==== */

async function salvarNome() {
  const painel = document.getElementById('casa-modal');
  const input = painel ? painel.querySelector('input[name="casa-nome"]') : null;
  if (!input) return;

  const nome = String(input.value || '').trim();

  if (nome.length < 3 || nome.length > 50) {
    toast('O nome da casa deve ter entre 3 e 50 caracteres.');
    return;
  }

  estado.ocupado = 'nome';
  try {
    const dado = await casaRenomear(nome);
    estado.dados = normalizarDetalhe(dado);
    atualizarTopo(estado.dados.nome);
    toast('Nome da casa atualizado.');
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
  } finally {
    estado.ocupado = null;
    pintar();
  }
}

async function gerarConvite() {
  const painel = document.getElementById('casa-modal');
  const input = painel ? painel.querySelector('input[name="casa-dias"]') : null;
  const dias = input ? Number(input.value) || 7 : 7;

  estado.ocupado = 'convite';
  try {
    const r = await casaConviteCriar(dias);
    const token = String(pegar(r, ['token'], '') || '');
    if (token) await copiar(linkDoConvite(token));
    await carregar();
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
    estado.ocupado = null;
    pintar();
  }
}

async function revogarConvite(id) {
  if (!id) return;
  if (!window.confirm('Revogar este convite? O link deixa de funcionar.')) return;

  estado.ocupado = id;
  try {
    const dado = await casaConviteRevogar(id);
    estado.dados = normalizarDetalhe(dado);
    toast('Convite revogado.');
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
  } finally {
    estado.ocupado = null;
    pintar();
  }
}

async function removerMembro(id) {
  if (!id) return;
  const alvo = estado.dados ? estado.dados.membros.find((m) => m.id === id) : null;
  const nome = alvo ? alvo.nome : 'este membro';

  if (!window.confirm('Remover ' + nome + ' da casa? A conta passa a ter uma casa nova.')) return;

  estado.ocupado = id;
  try {
    const dado = await casaMembroRemover(id);
    estado.dados = normalizarDetalhe(dado);
    toast('Membro removido.');
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
  } finally {
    estado.ocupado = null;
    pintar();
  }
}

async function sairDaCasa() {
  if (!window.confirm('Sair desta casa? Você passa a ter uma casa nova, vazia.')) return;

  estado.ocupado = 'sair';
  try {
    await casaSair();
    toast('Você saiu da casa.');
    fecharCasa();
    window.location.reload();
  } catch (e) {
    toast(e && e.message ? e.message : String(e));
    estado.ocupado = null;
    pintar();
  }
}

/* ==== controles ==== */

function ligarControles(raiz) {
  if (!raiz || raiz.dataset.casaLigado === '1') return;
  raiz.dataset.casaLigado = '1';

  raiz.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    const aba = alvo.closest('[data-casa-aba]');
    if (aba) {
      ev.preventDefault();
      estado.aba = aba.getAttribute('data-casa-aba') || 'geral';
      pintar();
      return;
    }

    const btn = alvo.closest('[data-casa-acao]');
    if (!btn) return;
    ev.preventDefault();

    const acao = btn.getAttribute('data-casa-acao');
    const id = btn.getAttribute('data-id') || '';

    if (acao === 'salvar-nome') salvarNome();
    else if (acao === 'gerar') gerarConvite();
    else if (acao === 'copiar') copiar(btn.getAttribute('data-link') || '');
    else if (acao === 'revogar') revogarConvite(id);
    else if (acao === 'remover-membro') removerMembro(id);
    else if (acao === 'sair') sairDaCasa();
    else if (acao === 'recarregar') carregar();
  });

  raiz.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo || alvo.name !== 'casa-nome') return;
    ev.preventDefault();
    salvarNome();
  });

  document.addEventListener('keydown', (ev) => {
    const el = document.getElementById('casa-modal');
    if (ev.key === 'Escape' && el && !el.hidden) fecharCasa();
  });
}

/* ==== convite pendente ==== */

const CHAVE_CONVITE = 'convite_pendente';

function guardarConvite(token) {
  try {
    if (token) localStorage.setItem(CHAVE_CONVITE, token);
  } catch (e) {
    /* modo privado sem storage */
  }
}

function lerConvite() {
  let token = '';
  try {
    token = localStorage.getItem(CHAVE_CONVITE) || '';
  } catch (e) {
    token = '';
  }
  if (token) return token;
  try {
    return new URLSearchParams(window.location.search).get('convite') || '';
  } catch (e) {
    return '';
  }
}

function limparConvite() {
  try {
    localStorage.removeItem(CHAVE_CONVITE);
  } catch (e) {
    /* ignora */
  }
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('convite')) {
      url.searchParams.delete('convite');
      const limpa = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash;
      window.history.replaceState({}, document.title, limpa);
    }
  } catch (e) {
    /* ignora */
  }
}

export { guardarConvite };

export async function consumirConvitePendente() {
  const token = lerConvite();
  if (!token) return null;

  try {
    let r = await casaEntrarPorConvite(token, false);

    if (r && r.precisa_confirmar) {
      const ok = window.confirm(
        'Você já tem uma casa com dados. Entrar na casa do convite vai mover sua conta para ela. Continuar?'
      );
      if (!ok) {
        limparConvite();
        return null;
      }
      r = await casaEntrarPorConvite(token, true);
    }

    limparConvite();

    if (r && r.ok) {
      toast(r.ja_membro ? 'Você já faz parte desta casa.' : 'Você entrou na casa ' + (r.nome || '') + '.');
    }

    return r;
  } catch (e) {
    limparConvite();
    toast(e && e.message ? e.message : String(e));
    return null;
  }
}