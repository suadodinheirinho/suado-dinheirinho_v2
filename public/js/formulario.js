// public/js/formulario.js
// Formulário de lançamento em pop-up, usado no web e no mobile.
// Monta o próprio markup, consome dados.js (RPCs) e presets.js (categorias e bancos).
// O markup usa as classes já definidas em web.css e mobile.css:
// form__grade, campo__rotulo, form__rodape, form__acoes, form-btn,
// rateio__cabeca, rateio__lista, rateio__check, rateio__quem, rateio__campos,
// rateio__campo, rateio__prefixo e conta-avatar.

import {
  transacaoSalvar,
  transacaoSalvarParcelada,
  transacaoObter,
  pessoasListar,
  usuarioAtual,
  contasSaldos,
  cartoesListar
} from './dados.js';

import {
  arvoreCategorias,
  subcategoriasDe,
  caminhoLogo
} from './presets.js';

/* ==== utilidades ==== */

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => MOEDA.format(Number(v) || 0);

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v === null || v === undefined ? '' : v).trim();
  if (!s) return 0;
  s = s.replace(/[Rr]\$\s*/g, '').replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

const centavos = (v) => Math.round(num(v) * 100);
const reais = (c) => Math.round(c) / 100;

const textoNumero = (v) => num(v).toLocaleString('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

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

function hojeISO() {
  const d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function iniciaisDe(nome) {
  const partes = String(nome === null || nome === undefined ? '' : nome)
    .trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase('pt-BR');
  return (partes[0].charAt(0) + partes[partes.length - 1].charAt(0)).toLocaleUpperCase('pt-BR');
}

/* ==== estado ==== */

const PREFIXO_CARTAO = 'cartao:';

const FORMAS_SIMPLES = [
  { valor: '', rotulo: 'Não informar' },
  { valor: 'pix', rotulo: 'Pix' },
  { valor: 'debito', rotulo: 'Débito' },
  { valor: 'dinheiro', rotulo: 'Dinheiro' },
  { valor: 'boleto', rotulo: 'Boleto' },
  { valor: 'transferencia', rotulo: 'Transferência' },
  { valor: 'credito', rotulo: 'Crédito (sem cartão)' }
];

const estado = {
  item: null,
  onSalvo: null,
  bancos: [],
  cartoes: [],
  pessoas: [],
  eu: null,
  apoioCarregado: false,
  rateio: [],
  salvando: false
};

const el = (id) => document.getElementById(id);

function formulario() {
  const raiz = el('form-transacao');
  return raiz ? raiz.querySelector('form') : null;
}

function campo(nome) {
  const f = formulario();
  return f ? f.elements.namedItem(nome) : null;
}

function valorDe(nome) {
  const c = campo(nome);
  if (!c || c.value === undefined || c.value === null) return '';
  return String(c.value);
}

function cartaoDaForma(forma) {
  const s = String(forma || '');
  if (s.indexOf(PREFIXO_CARTAO) !== 0) return null;
  const id = Number(s.slice(PREFIXO_CARTAO.length));
  return Number.isFinite(id) && id > 0 ? id : null;
}

/* ==== categorias por tipo ==== */

const GRUPO_POR_TIPO = { receita: 'receitas', despesa: 'despesas' };

const CHAVES_NOME = ['nome', 'rotulo', 'titulo', 'label', 'descricao', 'name', 'texto'];
const CHAVES_ID = ['chave', 'valor', 'value', 'slug', 'codigo', 'id'];
const CHAVES_ICONE = ['icone', 'icone_emoji', 'emoji', 'icon'];

function textoDe(obj, chaves, padrao) {
  const v = pegar(obj, chaves, padrao);
  if (v === null || v === undefined || v === '') return padrao;
  return String(v);
}

function bonito(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|\s)\S/g, (m) => m.toLocaleUpperCase('pt-BR'));
}

function normalizarCategoria(c) {
  if (typeof c === 'string' || typeof c === 'number') {
    const t = String(c);
    return { chave: t, nome: bonito(t), icone: '' };
  }
  const chave = textoDe(c, CHAVES_ID, '');
  const nome = textoDe(c, CHAVES_NOME, '') || bonito(chave);
  const icone = textoDe(c, CHAVES_ICONE, '');
  return { chave, nome, icone };
}

function gruposDoTipo(tipo) {
  const alvo = GRUPO_POR_TIPO[tipo] || '';
  if (!alvo) return [];

  const arvore = lista(arvoreCategorias(), ['grupos', 'categorias', 'itens', 'arvore'], []);

  return arvore
    .filter((g) => String(pegar(g, CHAVES_ID, '')) === alvo)
    .map((g) => ({
      chave: alvo,
      nome: textoDe(g, CHAVES_NOME, '') || (alvo === 'receitas' ? 'Receitas' : 'Despesas'),
      categorias: lista(g, ['categorias', 'itens', 'filhos', 'children', 'items'], [])
        .map(normalizarCategoria)
        .filter((c) => c.chave)
    }))
    .filter((g) => g.categorias.length);
}

function opcoesCategoria(tipo) {
  const grupos = gruposDoTipo(tipo);

  const blocos = grupos.map((g) => {
    const itens = g.categorias.map((c) =>
      '<option value="' + esc(c.chave) + '">' +
      esc((c.icone ? c.icone + ' ' : '') + c.nome) +
      '</option>'
    ).join('');
    return '<optgroup label="' + esc(g.nome) + '">' + itens + '</optgroup>';
  }).join('');

  return '<option value="">Sem categoria</option>' + blocos;
}

function subcategoriasNormalizadas(tipo, chave) {
  if (!chave) return [];
  return subcategoriasDe(tipo, chave)
    .map(normalizarCategoria)
    .filter((s) => s.chave);
}

function opcoesSubcategoria(tipo, chave) {
  const subs = subcategoriasNormalizadas(tipo, chave);
  if (!subs.length) return '<option value="">Sem subcategoria</option>';
  return '<option value="">Sem subcategoria</option>' +
    subs.map((s) => '<option value="' + esc(s.chave) + '">' + esc(s.nome) + '</option>').join('');
}

function categoriaValida(tipo, chave) {
  if (!chave) return false;
  return gruposDoTipo(tipo).some((g) => g.categorias.some((c) => c.chave === chave));
}

/* ==== contas, cartões e forma de pagamento ==== */

function opcoesBancos() {
  const sel = campo('banco_id');
  if (!sel) return;

  const atual = sel.value;
  const itens = estado.bancos.map((b) => {
    const id = pegar(b, ['id', 'banco_id'], '');
    const nome = pegar(b, ['nome', 'banco_nome', 'apelido'], 'Conta');
    return '<option value="' + esc(id) + '">' + esc(nome) + '</option>';
  }).join('');

  sel.innerHTML = '<option value="">Sem conta</option>' + itens;
  if (atual) sel.value = atual;
}

function opcoesFormaPagamento() {
  const sel = campo('forma_pagamento');
  if (!sel) return;

  const atual = sel.value;

  const simples = FORMAS_SIMPLES.map((f) =>
    '<option value="' + esc(f.valor) + '">' + esc(f.rotulo) + '</option>'
  ).join('');

  const cartoes = estado.cartoes.map((c) => {
    const id = pegar(c, ['id', 'cartao_id'], '');
    const nome = pegar(c, ['nome', 'apelido', 'cartao_nome'], 'Cartão');
    const bandeira = pegar(c, ['bandeira'], '');
    const rotulo = bandeira ? nome + ' · ' + bandeira : nome;
    return '<option value="' + esc(PREFIXO_CARTAO + id) + '">' + esc(rotulo) + '</option>';
  }).join('');

  sel.innerHTML = simples + (cartoes
    ? '<optgroup label="Cartões cadastrados">' + cartoes + '</optgroup>'
    : '');

  if (atual) sel.value = atual;
}

function sincronizarFormaPagamento(forma) {
  const sel = campo('forma_pagamento');
  if (sel) sel.value = forma || '';

  const cartaoId = cartaoDaForma(forma);
  const banco = campo('banco_id');

  if (banco) {
    banco.required = !cartaoId;
    banco.disabled = false;
    const bloco = banco.closest('.campo');
    if (bloco) bloco.classList.toggle('campo--opcional', Boolean(cartaoId));
  }

  const ajuda = el('ft-banco-ajuda');
  if (ajuda) ajuda.hidden = !cartaoId;

  sincronizarAvancado();
  sincronizarParcelamento();
}

/* ==== parcelamento ==== */

function preencherParcelas(sel) {
  let html = '';
  for (let i = 1; i <= 24; i += 1) {
    html += '<option value="' + i + '">' + (i === 1 ? 'À vista' : i + 'x') + '</option>';
  }
  sel.innerHTML = html;
}

function sincronizarParcelamento() {
  const bloco = el('ft-parcelamento');
  if (!bloco) return;

  const tipo = valorDe('tipo');
  const forma = valorDe('forma_pagamento');
  const cartaoId = cartaoDaForma(forma);
  const credito = forma === 'credito' || Boolean(cartaoId);
  const edicao = Boolean(estado.item);

  const mostra = tipo === 'despesa' && credito;
  bloco.hidden = !mostra;
  if (!mostra) return;

  const selParcelas = campo('parcelas_total');
  if (selParcelas) {
    if (!selParcelas.options.length) preencherParcelas(selParcelas);
    selParcelas.disabled = edicao;
  }

  const modo = campo('valor_modo');
  if (modo) modo.disabled = edicao;

  const primeiro = campo('primeiro_vencimento');
  if (primeiro) {
    const blocoPrimeiro = primeiro.closest('.campo');
    if (blocoPrimeiro) blocoPrimeiro.hidden = Boolean(cartaoId);
    primeiro.disabled = Boolean(cartaoId) || edicao;
    if (!primeiro.value) primeiro.value = hojeISO();
  }

  resumoParcelamento();
}

function resumoParcelamento() {
  const alvo = el('ft-parcelamento-resumo');
  if (!alvo) return;

  const parcelas = Math.max(1, Math.min(24, Number(valorDe('parcelas_total')) || 1));
  const modo = valorDe('valor_modo') || 'total';
  const informado = num(valorDe('valor'));

  if (parcelas <= 1) {
    alvo.textContent = 'Compra à vista, sem parcelamento.';
    alvo.classList.remove('parcelamento__resumo--ok');
    return;
  }

  const totalC = modo === 'parcela' ? centavos(informado) * parcelas : centavos(informado);
  const parcelaC = Math.floor(totalC / parcelas);
  const sobra = totalC - parcelaC * parcelas;

  alvo.textContent = parcelas + 'x de ' + brl(reais(parcelaC)) +
    (sobra > 0 ? ' (1ª de ' + brl(reais(parcelaC + sobra)) + ')' : '') +
    ' · total ' + brl(reais(totalC));

  alvo.classList.toggle('parcelamento__resumo--ok', totalC > 0);
}

/* ==== rateio entre responsáveis ==== */

function percentualDe(reg) {
  const total = estado.rateio.reduce((s, r) => s + (r.marcado ? r.valor : 0), 0);
  if (!total) return 0;
  return (reg.valor / total) * 100;
}

function sincronizarInputsRateio() {
  estado.rateio.forEach((r) => {
    const linha = document.querySelector('[data-pessoa="' + r.id + '"]');
    if (linha) linha.dataset.ativo = r.marcado ? '1' : '0';

    const chk = document.querySelector('[data-rateio-marcar="' + r.id + '"]');
    if (chk) chk.checked = r.marcado;

    const v = document.querySelector('[data-rateio-valor="' + r.id + '"]');
    if (v) {
      v.disabled = !r.marcado;
      v.value = r.marcado ? textoNumero(reais(r.valor)) : '';
    }

    const p = document.querySelector('[data-rateio-pct="' + r.id + '"]');
    if (p) {
      p.disabled = !r.marcado;
      p.value = r.marcado ? textoNumero(percentualDe(r)) : '';
    }
  });
}

function sincronizarTotal() {
  const alvo = el('ft-rateio-resumo');
  if (!alvo) return;

  const marcados = estado.rateio.filter((r) => r.marcado);
  const soma = marcados.reduce((s, r) => s + r.valor, 0);
  const valor = centavos(valorDe('valor'));

  if (!marcados.length) {
    alvo.textContent = 'Marque ao menos um responsável.';
    alvo.classList.remove('rateio__resumo--ok');
    alvo.classList.add('rateio__resumo--alerta');
    return;
  }

  const dif = valor - soma;
  alvo.textContent = marcados.length + ' responsável(is) · ' + brl(reais(soma)) +
    (dif === 0 ? ' · fecha com o valor' : ' · diferença de ' + brl(reais(dif)));

  alvo.classList.toggle('rateio__resumo--ok', dif === 0);
  alvo.classList.toggle('rateio__resumo--alerta', dif !== 0);
}

function resumoRateio() {
  sincronizarInputsRateio();
  sincronizarTotal();
}

function distribuirIgual() {
  const marcados = estado.rateio.filter((r) => r.marcado);
  if (!marcados.length) return;

  const total = centavos(valorDe('valor'));
  const base = Math.floor(total / marcados.length);
  const sobra = total - base * marcados.length;

  estado.rateio.forEach((r) => {
    if (!r.marcado) { r.valor = 0; return; }
    r.valor = base;
  });

  if (marcados.length && sobra > 0) marcados[0].valor += sobra;

  resumoRateio();
}

function aplicarPercentual(id, texto) {
  const reg = estado.rateio.find((r) => r.id === id);
  if (!reg) return;

  const pct = num(texto);
  const total = centavos(valorDe('valor'));
  reg.valor = Math.round((total * pct) / 100);
}

function avatarRateioHtml(p) {
  if (p.avatar) {
    return '<span class="conta-avatar conta-avatar--pessoa">' +
      '<img class="conta-avatar__img" src="' + esc(p.avatar) + '" alt="">' +
      '</span>';
  }

  return '<span class="conta-avatar conta-avatar--pessoa">' +
    '<span class="conta-avatar__letra">' + esc(iniciaisDe(p.nome)) + '</span>' +
    '</span>';
}

function montarRateio() {
  const alvo = el('ft-rateio');
  if (!alvo) return;

  if (!estado.pessoas.length) {
    alvo.innerHTML = '<p class="rateio__vazio">Nenhum responsável encontrado.</p>';
    return;
  }

  const linhas = estado.pessoas.map((p) => {
    const id = String(p.id);
    const reg = estado.rateio.find((r) => r.id === id);
    const marcado = reg ? reg.marcado : false;
    const valor = reg ? reg.valor : 0;

    return '<div class="rateio__linha" data-pessoa="' + esc(id) + '" data-ativo="' + (marcado ? '1' : '0') + '">' +
      '<input class="rateio__check" type="checkbox" data-rateio-marcar="' + esc(id) + '"' +
        (marcado ? ' checked' : '') + '>' +
      '<label class="rateio__quem">' +
        avatarRateioHtml(p) +
        '<span class="rateio__nome">' + esc(p.nome || 'Sem nome') + '</span>' +
      '</label>' +
      '<div class="rateio__campos">' +
        '<label class="rateio__campo">' +
          '<span class="rateio__prefixo">R$</span>' +
          '<input class="rateio__valor" type="text" inputmode="decimal" autocomplete="off"' +
            ' data-rateio-valor="' + esc(id) + '"' +
            ' value="' + (marcado ? textoNumero(reais(valor)) : '') + '"' +
            (marcado ? '' : ' disabled') + '>' +
        '</label>' +
        '<label class="rateio__campo">' +
          '<input class="rateio__pct" type="text" inputmode="decimal" autocomplete="off"' +
            ' data-rateio-pct="' + esc(id) + '"' +
            ' value="' + (marcado ? textoNumero(percentualDe(reg || { valor: 0 })) : '') + '"' +
            (marcado ? '' : ' disabled') + '>' +
          '<span class="rateio__prefixo">%</span>' +
        '</label>' +
      '</div>' +
    '</div>';
  }).join('');

  alvo.innerHTML =
    '<div class="rateio__cabeca">' +
      '<span class="rateio__titulo">Responsáveis</span>' +
      '<span class="rateio__dica">Marque quem divide este lançamento e ajuste o valor de cada um.</span>' +
    '</div>' +
    '<div class="rateio__lista">' + linhas + '</div>' +
    '<p class="rateio__resumo" id="ft-rateio-resumo"></p>';

  resumoRateio();
}

/* ==== opções avançadas ==== */

const HTML_AVANCADO =
  '<section id="ft-avancado" class="avancado">' +
    '<button type="button" class="avancado__toggle" data-avancado-toggle aria-expanded="false" aria-controls="ft-avancado-corpo">' +
      '<span class="avancado__seta" aria-hidden="true">▶</span>' +
      '<span>Opções avançadas</span>' +
    '</button>' +
    '<div class="avancado__corpo" id="ft-avancado-corpo" hidden>' +
      '<div class="avancado__campo">' +
        '<label class="avancado__rotulo" for="fatura_ref">Fatura de referência</label>' +
        '<input type="month" id="fatura_ref" name="fatura_ref" autocomplete="off">' +
        '<p class="avancado__ajuda">Mês da fatura em que este lançamento deve entrar. Vazio usa o ciclo do cartão.</p>' +
        '<p class="avancado__automatico" id="ft-fatura-auto"></p>' +
      '</div>' +
    '</div>' +
  '</section>';

function cartaoSelecionado() {
  const id = cartaoDaForma(valorDe('forma_pagamento'));
  if (!id) return null;
  return estado.cartoes.find((c) => Number(pegar(c, ['id', 'cartao_id'], 0)) === id) || null;
}

// Mês da fatura pelo ciclo do cartão: dia da compra acima do fechamento
// empurra o lançamento para o ciclo seguinte.
function referenciaAutomatica() {
  const cartao = cartaoSelecionado();
  if (!cartao) return '';
  const fechamento = Number(pegar(cartao, ['dia_fechamento', 'fechamento'], 0));
  if (!fechamento) return '';
  const partes = String(valorDe('data') || hojeISO()).split('-');
  const ano = Number(partes[0]);
  const mes = Number(partes[1]);
  const dia = Number(partes[2]);
  if (!ano || !mes || !dia) return '';
  let anoRef = ano;
  let mesRef = mes;
  if (dia > fechamento) {
    mesRef += 1;
    if (mesRef > 12) {
      mesRef = 1;
      anoRef += 1;
    }
  }
  return anoRef + '-' + String(mesRef).padStart(2, '0');
}

function sincronizarAvancado() {
  const entrada = campo('fatura_ref');
  if (!entrada) return;
  const cartao = cartaoSelecionado();
  entrada.disabled = !cartao;
  const auto = referenciaAutomatica();
  entrada.placeholder = auto || 'AAAA-MM';
  const dica = el('ft-fatura-auto');
  if (!dica) return;
  if (!cartao) {
    dica.textContent = 'Escolha um cartão na forma de pagamento para usar este campo.';
    return;
  }
  dica.textContent = auto
    ? 'Automático pelo ciclo: ' + auto
    : 'Cartão sem dia de fechamento definido.';
}

// Trava as propriedades críticas inline com !important: inline vence qualquer
// folha de estilo do autor, então a ordem de carregamento de web.css/mobile.css
// deixa de poder zerar a altura do bloco depois do primeiro frame.
function fixarCaixa(no, props) {
  if (!no) return;
  Object.keys(props).forEach((k) => no.style.setProperty(k, props[k], 'important'));
}

function abrirAvancado(aberto) {
  const corpo = el('ft-avancado-corpo');
  const botao = document.querySelector('[data-avancado-toggle]');
  const seta = document.querySelector('#ft-avancado .avancado__seta');

  if (corpo) {
    corpo.hidden = !aberto;
    corpo.style.setProperty('display', aberto ? 'block' : 'none', 'important');
  }
  if (botao) botao.setAttribute('aria-expanded', aberto ? 'true' : 'false');
  if (seta) seta.style.setProperty('transform', aberto ? 'rotate(90deg)' : 'none', 'important');
}

function montarAvancado() {
  let secao = el('ft-avancado');

  if (!secao) {
    const rateio = el('ft-rateio');
    if (!rateio || !rateio.parentNode) return;
    const molde = document.createElement('div');
    molde.innerHTML = HTML_AVANCADO;
    secao = molde.firstElementChild;
    rateio.parentNode.insertBefore(secao, rateio);
  }

  fixarCaixa(secao, {
    display: 'block',
    flex: '0 0 auto',
    'flex-grow': '0',
    'flex-shrink': '0',
    'flex-basis': 'auto',
    'align-self': 'stretch',
    height: 'auto',
    'min-height': '40px',
    overflow: 'hidden',
    border: '1px solid #E2E8F0',
    'border-radius': '12px',
    background: '#F8FAFC',
    padding: '0',
    margin: '0',
    'box-sizing': 'border-box'
  });

  const botao = secao.querySelector('[data-avancado-toggle]');

  fixarCaixa(botao, {
    display: 'flex',
    'align-items': 'center',
    gap: '8px',
    width: '100%',
    height: 'auto',
    'min-height': '40px',
    padding: '11px 12px',
    border: '0',
    background: 'transparent',
    'font-family': 'inherit',
    'font-size': '11px',
    'font-weight': '700',
    'line-height': '1.2',
    'letter-spacing': '.04em',
    'text-align': 'left',
    'text-transform': 'uppercase',
    color: '#475569',
    visibility: 'visible',
    opacity: '1',
    position: 'static',
    'box-sizing': 'border-box'
  });

  fixarCaixa(secao.querySelector('.avancado__seta'), {
    display: 'inline-block',
    flex: '0 0 auto',
    width: '10px',
    'font-size': '9px',
    'line-height': '1'
  });

  fixarCaixa(secao.querySelector('#ft-avancado-corpo'), {
    display: 'none',
    padding: '12px',
    'box-sizing': 'border-box'
  });

  if (secao.dataset.ligado !== '1') {
    if (botao) {
      botao.addEventListener('click', () => {
        abrirAvancado(botao.getAttribute('aria-expanded') !== 'true');
      });
    }
    const entrada = secao.querySelector('#fatura_ref');
    if (entrada) entrada.addEventListener('input', sincronizarAvancado);
    secao.dataset.ligado = '1';
  }

  abrirAvancado(botao && botao.getAttribute('aria-expanded') === 'true');
  sincronizarAvancado();
}

function preencherAvancado(item) {
  const entrada = campo('fatura_ref');
  if (!entrada) return;
  const bruto = String(pegar(item, ['fatura_ref', 'fatura_referencia', 'referencia_fatura'], '') || '');
  entrada.value = /^\d{4}-\d{2}$/.test(bruto) ? bruto : '';
  sincronizarAvancado();
}

/* ==== montagem ==== */

function montar() {
  if (el('form-transacao')) return;

  const html = `
    <div class="dia-modal" id="form-transacao" hidden>
      <div class="dia-modal__fundo" data-fechar></div>
      <div class="dia-modal__painel dia-modal__painel--form" role="dialog" aria-modal="true" aria-labelledby="form-titulo">
        <header class="dia-modal__cabeca">
          <div class="dia-modal__cabeca-texto">
            <p class="eyebrow">Lançamento</p>
            <h3 class="dia-modal__titulo" id="form-titulo">Novo lançamento</h3>
          </div>
          <button type="button" class="dia-modal__fechar" data-fechar aria-label="Fechar">×</button>
        </header>

        <form class="form-transacao" novalidate>
          <div class="form__grade">
            <div class="campo">
              <label class="campo__rotulo" for="ft-tipo">Tipo</label>
              <select id="ft-tipo" name="tipo">
                <option value="despesa">Despesa</option>
                <option value="receita">Receita</option>
              </select>
            </div>

            <div class="campo">
              <label class="campo__rotulo" for="ft-data">Data</label>
              <input id="ft-data" name="data" type="date" required>
            </div>

            <div class="campo campo--largo">
              <label class="campo__rotulo" for="ft-descricao">Descrição</label>
              <input id="ft-descricao" name="descricao" type="text" maxlength="120"
                    autocomplete="off" placeholder="Ex.: Mercado do mês">
            </div>

            <div class="campo">
              <label class="campo__rotulo" for="ft-valor">Valor</label>
              <input id="ft-valor" name="valor" type="text" inputmode="decimal"
                    autocomplete="off" placeholder="0,00">
            </div>

            <div class="campo">
              <label class="campo__rotulo" for="ft-forma">Forma de pagamento</label>
              <select id="ft-forma" name="forma_pagamento"></select>
            </div>

            <div class="campo">
              <label class="campo__rotulo" for="ft-banco">Conta</label>
              <select id="ft-banco" name="banco_id"></select>
              <p class="campo__ajuda" id="ft-banco-ajuda" hidden>Opcional: a compra vai para a fatura do cartão.</p>
            </div>

            <div class="campo">
              <label class="campo__rotulo" for="ft-categoria">Categoria</label>
              <select id="ft-categoria" name="categoria"></select>
            </div>

            <div class="campo">
              <label class="campo__rotulo" for="ft-subcategoria">Subcategoria</label>
              <select id="ft-subcategoria" name="subcategoria"></select>
            </div>

            <div class="campo">
              <label class="campo__rotulo" for="ft-status">Status</label>
              <select id="ft-status" name="status">
                <option value="pago">Pago</option>
                <option value="previsto">Previsto</option>
              </select>
            </div>
          </div>

          <div class="parcelamento" id="ft-parcelamento" hidden>
            <div class="parcelamento__grade">
              <div class="campo">
                <label class="campo__rotulo" for="ft-parcelas">Parcelas</label>
                <select id="ft-parcelas" name="parcelas_total"></select>
              </div>
              <div class="campo">
                <label class="campo__rotulo" for="ft-modo">Valor informado é</label>
                <select id="ft-modo" name="valor_modo">
                  <option value="total">Valor total</option>
                  <option value="parcela">Valor da parcela</option>
                </select>
              </div>
              <div class="campo">
                <label class="campo__rotulo" for="ft-primeiro">1º vencimento</label>
                <input id="ft-primeiro" name="primeiro_vencimento" type="date">
              </div>
            </div>
            <p class="parcelamento__resumo" id="ft-parcelamento-resumo"></p>
          </div>

          ${HTML_AVANCADO}

          <div class="rateio" id="ft-rateio"></div>

          <div class="form__rodape">
            <p class="form__erro" id="ft-erro" hidden></p>
            <div class="form__acoes">
              <button type="button" class="form-btn form-btn--fantasma" data-fechar>Cancelar</button>
              <button type="submit" class="form-btn form-btn--primario" id="ft-salvar">Salvar</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;

  const host = document.body;
  if (!host) return;
  host.insertAdjacentHTML('beforeend', html);

  const selParcelas = campo('parcelas_total');
  if (selParcelas) preencherParcelas(selParcelas);
  montarAvancado();
}

/* ==== abertura e preenchimento ==== */

function erro(mensagem) {
  const alvo = el('ft-erro');
  if (!alvo) return;
  if (!mensagem) {
    alvo.hidden = true;
    alvo.textContent = '';
    return;
  }
  alvo.hidden = false;
  alvo.textContent = mensagem;
}

function preencherCampos(item) {
  const tipo = String(pegar(item, ['tipo'], 'despesa') || 'despesa').toLowerCase();

  if (campo('tipo')) campo('tipo').value = tipo === 'receita' ? 'receita' : 'despesa';
  if (campo('data')) campo('data').value = String(pegar(item, ['data', 'data_transacao'], hojeISO()) || hojeISO()).slice(0, 10);
  if (campo('descricao')) campo('descricao').value = String(pegar(item, ['descricao', 'historico'], '') || '');
  if (campo('valor')) campo('valor').value = textoNumero(pegar(item, ['valor', 'valor_total'], 0));
  if (campo('status')) campo('status').value = String(pegar(item, ['status', 'situacao'], 'pago') || 'pago').toLowerCase();

  const cat = campo('categoria');
  if (cat) {
    cat.innerHTML = opcoesCategoria(tipo);
    const chave = String(pegar(item, ['categoria', 'categoria_chave'], '') || '');
    cat.value = categoriaValida(tipo, chave) ? chave : '';
  }

  const sub = campo('subcategoria');
  if (sub) {
    sub.innerHTML = opcoesSubcategoria(tipo, cat ? cat.value : '');
    const chaveSub = String(pegar(item, ['subcategoria', 'subcategoria_chave'], '') || '');
    sub.value = chaveSub;

    // O valor gravado pode ser um id composto (categoria__slug) que não está
    // na lista montada pelo presets.js. Sem esta opção extra o select voltava
    // para "Sem subcategoria" ao abrir a edição.
    if (chaveSub && sub.value !== chaveSub) {
      const extra = document.createElement('option');
      extra.value = chaveSub;
      extra.textContent = bonito(String(chaveSub).split('__').pop());
      sub.appendChild(extra);
      sub.value = chaveSub;
    }
  }
  
  const banco = campo('banco_id');
  if (banco) {
    const idBanco = pegar(item, ['banco_id', 'conta_id'], '');
    banco.value = idBanco === null || idBanco === undefined ? '' : String(idBanco);
  }

  const forma = item && pegar(item, ['cartao_id'], null)
    ? PREFIXO_CARTAO + String(pegar(item, ['cartao_id'], ''))
    : String(pegar(item, ['forma_pagamento'], '') || '');

  sincronizarFormaPagamento(forma);

  if (campo('parcelas_total')) {
    campo('parcelas_total').value = String(
      Math.max(1, Math.min(24, Number(pegar(item, ['parcelas_total', 'parcelas'], 1)) || 1))
    );
  }
  if (campo('valor_modo')) campo('valor_modo').value = 'total';
  sincronizarParcelamento();
  preencherAvancado(item);
}

async function carregarApoio() {
  if (estado.apoioCarregado) return;

  const [bancos, cartoes, pessoas, eu] = await Promise.all([
    contasSaldos().catch(() => null),
    cartoesListar().catch(() => null),
    pessoasListar().catch(() => null),
    usuarioAtual().catch(() => null)
  ]);

  estado.bancos = lista(bancos, ['bancos', 'contas', 'itens', 'dados']);
  estado.cartoes = lista(cartoes, ['cartoes', 'itens', 'dados']);
  estado.pessoas = lista(pessoas, ['pessoas', 'membros', 'usuarios', 'itens', 'dados']);
  estado.eu = eu;

  estado.apoioCarregado = true;
}

export async function abrirFormulario({ item = null, onSalvo = null } = {}) {
  montar();
  montarAvancado();

  const raiz = el('form-transacao');
  if (!raiz) return;

  estado.item = item;
  estado.onSalvo = onSalvo;
  estado.salvando = false;

  erro('');

  const titulo = el('form-titulo');
  if (titulo) titulo.textContent = item ? 'Editar lançamento' : 'Novo lançamento';

  const botao = el('ft-salvar');
  if (botao) {
    botao.disabled = false;
    botao.textContent = item ? 'Salvar alterações' : 'Salvar';
  }

  raiz.hidden = false;
  document.body.classList.add('sem-rolagem');

  try {
    await carregarApoio();
  } catch (e) {
    /* segue com o que já está em memória */
  }

  opcoesBancos();
  opcoesFormaPagamento();

  let completo = item;

  if (item && pegar(item, ['id'], null)) {
    try {
      const bruto = await transacaoObter(pegar(item, ['id'], null));
      const obtido = Array.isArray(bruto) ? bruto[0] : (pegar(bruto, ['transacao', 'dados', 'item'], bruto));
      if (obtido && typeof obtido === 'object') completo = { ...item, ...obtido };
    } catch (e) {
      /* usa o item da lista */
    }
  }

  preencherCampos(completo || {});

  const divisoes = lista(completo, ['divisoes', 'responsaveis', 'rateio'], []);
  estado.rateio = estado.pessoas.map((p) => {
    const id = String(p.id);
    const d = divisoes.find((x) =>
      String(pegar(x, ['usuario_id', 'id', 'pessoa_id'], '')) === id
    );
    const valor = d ? centavos(pegar(d, ['valor', 'valor_parte'], 0)) : 0;
    return {
      id,
      nome: p.nome,
      avatar: p.avatar,
      marcado: Boolean(d) || (!divisoes.length && estado.pessoas.length === 1),
      valor
    };
  });

  montarRateio();

  if (!divisoes.length && estado.rateio.length) distribuirIgual();

  const primeiro = campo('data');
  if (primeiro && !primeiro.value) primeiro.value = hojeISO();

  const foco = campo('descricao');
  if (foco) setTimeout(() => foco.focus(), 40);
}

export function fecharFormulario() {
  const raiz = el('form-transacao');
  if (!raiz) return;

  raiz.hidden = true;
  document.body.classList.remove('sem-rolagem');

  estado.item = null;
  estado.onSalvo = null;
  estado.salvando = false;
  estado.rateio = [];

  erro('');
}

/* ==== coleta e salvamento ==== */

function coletar() {
  const tipo = valorDe('tipo') === 'receita' ? 'receita' : 'despesa';
  const forma = valorDe('forma_pagamento');
  const cartaoId = cartaoDaForma(forma);
  const edicao = Boolean(estado.item);

  const parcelas = Math.max(1, Math.min(24, Number(valorDe('parcelas_total')) || 1));
  const modo = valorDe('valor_modo') || 'total';
  const informado = num(valorDe('valor'));

  const valor = (!edicao && parcelas > 1 && modo === 'parcela')
    ? reais(centavos(informado) * parcelas)
    : informado;

  const parcelaC = Math.floor(centavos(valor) / parcelas);
  const valorParcela = reais(parcelaC);

  const marcados = estado.rateio.filter((r) => r.marcado);

  return {
    tipo,
    data: valorDe('data') || hojeISO(),
    descricao: valorDe('descricao').trim(),
    valor,
    valor_total: valor,
    valor_parcela: parcelas > 1 ? valorParcela : valor,
    parcelas_total: parcelas,
    valor_modo: 'total',
    forma_pagamento: cartaoId ? 'credito' : (forma || null),
    cartao_id: cartaoId,
    banco_id: valorDe('banco_id') ? Number(valorDe('banco_id')) : null,
    categoria: valorDe('categoria') || null,
    subcategoria: valorDe('subcategoria') || null,
    status: valorDe('status') || 'pago',
    primeiro_vencimento: cartaoId ? null : (valorDe('primeiro_vencimento') || null),
    fatura_ref: cartaoId ? (valorDe('fatura_ref') || null) : null,
    divisoes: marcados.map((r) => ({
      usuario_id: Number(r.id),
      valor: reais(r.valor)
    }))
  };
}

function validar(dados) {
  if (!dados.data) return 'Informe a data do lançamento.';
  if (!(dados.valor > 0)) return 'Informe um valor maior que zero.';

  if (!dados.cartao_id && !dados.banco_id) {
    return 'Informe a conta ou escolha um cartão de crédito.';
  }

  if (!dados.divisoes.length) return 'Marque ao menos um responsável.';

  const soma = dados.divisoes.reduce((s, d) => s + centavos(d.valor), 0);
  if (soma !== centavos(dados.valor)) {
    return 'O rateio soma ' + brl(reais(soma)) + ' e o valor é ' + brl(dados.valor) + '.';
  }

  return null;
}

async function salvar(ev) {
  if (ev) ev.preventDefault();
  if (estado.salvando) return;

  const dados = coletar();
  const problema = validar(dados);

  if (problema) {
    erro(problema);
    return;
  }

  erro('');
  estado.salvando = true;

  const botao = el('ft-salvar');
  if (botao) {
    botao.disabled = true;
    botao.textContent = 'Salvando…';
  }

  const id = estado.item ? pegar(estado.item, ['id'], null) : null;
  const parcelada = !id && dados.parcelas_total > 1;

  try {
    if (parcelada) await transacaoSalvarParcelada(null, dados);
    else await transacaoSalvar(id, dados);

    const retorno = estado.onSalvo;
    fecharFormulario();
    if (typeof retorno === 'function') await retorno();
  } catch (e) {
    estado.salvando = false;
    if (botao) {
      botao.disabled = false;
      botao.textContent = id ? 'Salvar alterações' : 'Salvar';
    }
    erro(e && e.message ? e.message : 'Não foi possível salvar.');
  }
}

/* ==== eventos ==== */

function ligarEventos() {
  const raiz = el('form-transacao');
  const form = formulario();
  if (!raiz || !form || raiz.dataset.ligado === '1') return;

  raiz.dataset.ligado = '1';

  raiz.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.closest('[data-fechar]')) {
      ev.preventDefault();
      fecharFormulario();
      return;
    }

    const marcar = alvo.getAttribute('data-rateio-marcar');
    if (marcar !== null && alvo.matches('input[type="checkbox"]')) {
      const reg = estado.rateio.find((r) => r.id === marcar);
      if (!reg) return;
      reg.marcado = alvo.checked;
      if (!reg.marcado) reg.valor = 0;
      distribuirIgual();
      return;
    }
  });

  form.addEventListener('submit', salvar);

  form.addEventListener('change', (ev) => {
    const alvo = ev.target;
    if (!alvo || !alvo.name) return;

    if (alvo.name === 'tipo') {
      const tipo = alvo.value === 'receita' ? 'receita' : 'despesa';
      const cat = campo('categoria');
      if (cat) {
        cat.innerHTML = opcoesCategoria(tipo);
        cat.value = '';
      }
      const sub = campo('subcategoria');
      if (sub) sub.innerHTML = opcoesSubcategoria(tipo, '');
      sincronizarParcelamento();
      return;
    }

    if (alvo.name === 'categoria') {
      const sub = campo('subcategoria');
      if (sub) {
        sub.innerHTML = opcoesSubcategoria(valorDe('tipo'), alvo.value);
        sub.value = '';
      }
      return;
    }

    if (alvo.name === 'forma_pagamento') {
      sincronizarFormaPagamento(alvo.value);
      return;
    }

    if (alvo.name === 'data') {
      sincronizarAvancado();
      return;
    }

    if (alvo.name === 'parcelas_total' || alvo.name === 'valor_modo') {
      sincronizarParcelamento();
      distribuirIgual();
      return;
    }
  });

  form.addEventListener('input', (ev) => {
    const alvo = ev.target;
    if (!alvo) return;

    if (alvo.name === 'valor') {
      distribuirIgual();
      resumoParcelamento();
      return;
    }

    const idValor = alvo.getAttribute('data-rateio-valor');
    if (idValor) {
      const reg = estado.rateio.find((r) => r.id === idValor);
      if (reg) reg.valor = centavos(alvo.value);
      sincronizarInputsRateio();
      sincronizarTotal();
      return;
    }

    const idPct = alvo.getAttribute('data-rateio-pct');
    if (idPct) {
      aplicarPercentual(idPct, alvo.value);
      sincronizarInputsRateio();
      sincronizarTotal();
    }
  });

  form.addEventListener('focusout', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.name === 'valor') {
      const v = num(alvo.value);
      alvo.value = v > 0 ? textoNumero(v) : '';
      return;
    }

    const idValor = alvo.getAttribute('data-rateio-valor');
    if (idValor) {
      const reg = estado.rateio.find((r) => r.id === idValor);
      if (reg) alvo.value = textoNumero(reais(reg.valor));
      return;
    }

    const idPct = alvo.getAttribute('data-rateio-pct');
    if (idPct) {
      const reg = estado.rateio.find((r) => r.id === idPct);
      if (reg) alvo.value = textoNumero(percentualDe(reg));
    }
  });

  document.addEventListener('keydown', (ev) => {
    const aberto = el('form-transacao');
    if (ev.key === 'Escape' && aberto && !aberto.hidden) fecharFormulario();
  });
}

/* ==== inicialização ==== */

if (typeof document !== 'undefined') {
  const iniciar = () => {
    montar();
    ligarEventos();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
}