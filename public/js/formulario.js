// public/js/formulario.js
// Formulário de lançamento em pop-up, usado no web e no mobile.
// Consome dados.js (RPCs) e presets.js (categorias e bancos em JSON).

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
  const partes = String(nome === null || nome === undefined ? '' : nome).trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase('pt-BR');
  return (partes[0].charAt(0) + partes[partes.length - 1].charAt(0)).toLocaleUpperCase('pt-BR');
}

function normalizarNome(s) {
  return String(s === null || s === undefined ? '' : s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ==== estado ==== */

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

function editando() {
  return Boolean(estado.item && estado.item.id);
}

/* ==== categorias por tipo ==== */

const GRUPO_POR_TIPO = { receita: 'receitas', despesa: 'despesas' };

function gruposDoTipo(tipo) {
  const grupos = arvoreCategorias();
  const alvo = GRUPO_POR_TIPO[tipo] || '';
  if (!alvo) return [];
  return grupos.filter((g) => g.chave === alvo);
}

function opcoesCategoria(tipo) {
  const grupos = gruposDoTipo(tipo);

  const blocos = grupos.map((g) => {
    const itens = g.categorias.map((c) =>
      '<option value="' + esc(c.chave) + '">' +
      esc((c.icone ? c.icone + ' ' : '') + c.rotulo) + '</option>').join('');

    if (!itens) return '';
    return '<optgroup label="' + esc((g.icone ? g.icone + ' ' : '') + g.rotulo) + '">' + itens + '</optgroup>';
  }).filter(Boolean);

  return ['<option value="">Sem categoria</option>'].concat(blocos).join('');
}

function categoriaExiste(tipo, chave) {
  if (!chave) return false;
  return gruposDoTipo(tipo).some((g) => g.categorias.some((c) => c.chave === chave));
}

/* ==== formas de pagamento ==== */

const FORMAS_PAGAMENTO = [
  { chave: 'pix', rotulo: 'Pix' },
  { chave: 'dinheiro', rotulo: 'Dinheiro' },
  { chave: 'debito', rotulo: 'Cartão de débito' },
  { chave: 'credito', rotulo: 'Cartão de crédito (outro)' },
  { chave: 'boleto', rotulo: 'Boleto' },
  { chave: 'transferencia', rotulo: 'Transferência bancária' },
  { chave: 'vale', rotulo: 'Vale alimentação/refeição' }
];

const PREFIXO_CARTAO = 'cartao:';

function cartaoPorChave(chave) {
  const s = String(chave || '');
  if (s.indexOf(PREFIXO_CARTAO) !== 0) return null;
  const id = s.slice(PREFIXO_CARTAO.length);
  return estado.cartoes.find((c) => c.id === id) || null;
}

function opcoesFormaPagamento() {
  const base = ['<option value="">Não informar</option>']
    .concat(FORMAS_PAGAMENTO.map((f) =>
      '<option value="' + esc(f.chave) + '">' + esc(f.rotulo) + '</option>'));

  if (estado.cartoes.length) {
    base.push('<optgroup label="Cartões cadastrados">' +
      estado.cartoes.map((c) =>
        '<option value="' + esc(PREFIXO_CARTAO + c.id) + '">' +
        esc(c.nome + (c.bandeira ? ' · ' + c.bandeira : '')) + '</option>').join('') +
      '</optgroup>');
  }

  return base.join('');
}

function formaPagamentoExiste(chave) {
  if (!chave) return false;
  if (cartaoPorChave(chave)) return true;
  return FORMAS_PAGAMENTO.some((f) => f.chave === chave);
}

function pintarFormas() {
  const alvo = campo('forma_pagamento');
  if (!alvo) return;
  const atual = alvo.value;
  alvo.innerHTML = opcoesFormaPagamento();
  alvo.value = formaPagamentoExiste(atual) ? atual : '';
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
          <button class="dia-modal__fechar" type="button" data-fechar aria-label="Fechar">×</button>
        </header>

        <form class="form-transacao" novalidate>
          <div class="form__grade">
            <label class="campo">
              <span class="campo__rotulo">Tipo</span>
              <select name="tipo">
                <option value="despesa">Despesa</option>
                <option value="receita">Receita</option>
                <option value="transferencia">Transferência</option>
              </select>
            </label>

            <label class="campo">
              <span class="campo__rotulo">Data</span>
              <input type="date" name="data" required>
            </label>

            <label class="campo">
              <span class="campo__rotulo">Valor</span>
              <input type="text" name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" required>
            </label>

            <label class="campo">
              <span class="campo__rotulo">Status</span>
              <select name="status">
                <option value="previsto">Previsto</option>
                <option value="realizado">Realizado</option>
              </select>
            </label>

            <label class="campo campo--largo">
              <span class="campo__rotulo">Descrição</span>
              <input type="text" name="descricao" maxlength="120" placeholder="Ex.: Mercado do mês" required>
            </label>

            <label class="campo">
              <span class="campo__rotulo">Categoria</span>
              <select name="categoria"></select>
            </label>

            <label class="campo">
              <span class="campo__rotulo">Subcategoria</span>
              <select name="subcategoria"><option value="">Sem subcategoria</option></select>
            </label>

            <label class="campo campo--largo">
              <span class="campo__rotulo">Conta</span>
              <select name="banco"><option value="">Selecione a conta</option></select>
            </label>

            <label class="campo campo--largo">
              <span class="campo__rotulo">Forma de pagamento</span>
              <select name="forma_pagamento">${opcoesFormaPagamento()}</select>
            </label>
          </div>

          <div class="rateio">
            <div class="rateio__cabeca">
              <span class="rateio__titulo">Responsáveis</span>
              <span class="rateio__dica">Você já entra marcado com o valor cheio. Ao marcar outra pessoa o valor é dividido igualmente — ajuste por valor ou por percentual se precisar.</span>
            </div>
            <div class="rateio__lista" id="rateio-lista"></div>
            <p class="rateio__resumo" id="rateio-resumo"></p>
          </div>

          <div class="form__rodape">
            <p class="form__erro" id="form-erro" hidden></p>
            <div class="form__acoes">
              <button class="form-btn form-btn--fantasma" type="button" data-fechar>Cancelar</button>
              <button class="form-btn form-btn--primario" type="submit">Salvar</button>
            </div>
          </div>
        </form>
      </div>
    </div>`;

  const hospede = document.createElement('div');
  hospede.innerHTML = html;
  document.body.appendChild(hospede.firstElementChild);
}

/* ==== conta de destino (só transferência) ==== */

function blocoDestino() {
  const raiz = el('form-transacao');
  return raiz ? raiz.querySelector('[data-destino]') : null;
}

function opcoesBancos(vazio) {
  return ['<option value="">' + esc(vazio) + '</option>']
    .concat(estado.bancos.map((b) =>
      '<option value="' + esc(b.id) + '">' + esc(b.nome) + '</option>'))
    .join('');
}

function criarDestino() {
  const raiz = el('form-transacao');
  const grade = raiz ? raiz.querySelector('.form__grade') : null;
  if (!grade) return null;

  const existente = grade.querySelector('[data-destino]');
  if (existente) return existente;

  const bloco = document.createElement('label');
  bloco.className = 'campo campo--largo';
  bloco.setAttribute('data-destino', '');
  bloco.innerHTML =
    '<span class="campo__rotulo">Conta de destino</span>' +
    '<select name="banco_destino">' + opcoesBancos('Selecione o destino') + '</select>';

  grade.appendChild(bloco);
  return bloco;
}

function removerDestino() {
  const bloco = blocoDestino();
  if (bloco) bloco.remove();
}

/* ==== apoio (contas, cartões e pessoas) ==== */

function bancosDe(dado) {
  return lista(dado, ['contas', 'bancos', 'itens', 'dados', 'registros', 'rows'])
    .map((b) => ({
      id: String(pegar(b, ['id', 'banco_id', 'conta_id'], '') || ''),
      nome: String(pegar(b, ['nome', 'name', 'banco_nome', 'conta_nome'], '') || ''),
      logo: caminhoLogo(pegar(b, ['logo', 'banco_logo', 'icone_url'], '') || ''),
      cor: String(pegar(b, ['cor', 'banco_cor'], '') || '')
    }))
    .filter((b) => b.id && b.nome);
}

function cartoesDe(dado) {
  return lista(dado, ['cartoes', 'itens', 'dados'])
    .map((c) => ({
      id: String(pegar(c, ['id', 'cartao_id'], '') || ''),
      nome: String(pegar(c, ['nome', 'apelido'], 'Cartão') || 'Cartão'),
      bandeira: String(pegar(c, ['bandeira'], '') || ''),
      diaVencimento: num(pegar(c, ['dia_vencimento'], 0))
    }))
    .filter((c) => c.id);
}

function pessoasDe(dado) {
  return lista(dado, ['pessoas', 'membros', 'usuarios', 'itens', 'dados', 'registros', 'rows'])
    .map((p) => ({
      id: String(pegar(p, ['usuario_id', 'membro_id', 'user_id', 'pessoa_id', 'id', 'uuid'], '') || ''),
      nome: String(pegar(p, ['nome', 'nome_completo', 'full_name', 'name', 'email'], '') || ''),
      avatar: String(pegar(p, ['avatar', 'avatar_url', 'foto', 'foto_url', 'picture'], '') || '')
    }))
    .filter((p) => p.id);
}

async function carregarApoio() {
  if (estado.apoioCarregado) return;

  const [contas, pessoas, eu, cartoes] = await Promise.all([
    contasSaldos().catch(() => null),
    pessoasListar().catch(() => null),
    usuarioAtual().catch(() => null),
    cartoesListar().catch(() => null)
  ]);

  estado.bancos = bancosDe(contas);
  estado.pessoas = pessoasDe(pessoas);
  estado.eu = eu;
  estado.cartoes = cartoesDe(cartoes);
  estado.apoioCarregado = true;

  pintarBancos();
  pintarFormas();
}

function pintarBancos() {
  const conta = campo('banco');
  if (conta) conta.innerHTML = opcoesBancos('Selecione a conta');

  const destino = campo('banco_destino');
  if (destino) destino.innerHTML = opcoesBancos('Selecione o destino');
}

/* ==== dependências entre campos ==== */

function sincronizarCategorias(selecionada) {
  const alvo = campo('categoria');
  if (!alvo) return;

  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';
  const atual = selecionada === undefined ? alvo.value : selecionada;

  alvo.innerHTML = opcoesCategoria(tipo);
  alvo.value = categoriaExiste(tipo, atual) ? atual : '';
  alvo.disabled = tipo === 'transferencia' || !gruposDoTipo(tipo).length;
}

function sincronizarSubcategorias(selecionada) {
  const alvo = campo('subcategoria');
  if (!alvo) return;

  const cat = campo('categoria') ? campo('categoria').value : '';
  const subs = cat ? subcategoriasDe(cat) : [];
  const atual = selecionada === undefined ? alvo.value : selecionada;

  alvo.innerHTML = ['<option value="">Sem subcategoria</option>']
    .concat(subs.map((s) =>
      '<option value="' + esc(s.chave) + '">' + esc(s.rotulo) + '</option>'))
    .join('');

  alvo.value = subs.some((s) => s.chave === atual) ? atual : '';
  alvo.disabled = !subs.length;
}

function sincronizarStatus() {
  const alvo = campo('status');
  if (!alvo) return;

  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';

  if (tipo === 'transferencia') {
    alvo.value = 'realizado';
    alvo.disabled = true;
    return;
  }

  alvo.disabled = false;
  if (!alvo.value) alvo.value = 'previsto';
}

function sincronizarFormaPagamento(selecionada) {
  const alvo = campo('forma_pagamento');
  if (!alvo) return;

  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';
  const atual = selecionada === undefined ? alvo.value : selecionada;

  if (tipo === 'transferencia') {
    alvo.value = 'transferencia';
    alvo.disabled = true;
    sincronizarParcelamento();
    return;
  }

  alvo.disabled = false;
  alvo.value = formaPagamentoExiste(atual) ? atual : '';
  sincronizarParcelamento();
}

/* ==== parcelamento ==== */

function opcoesParcelas() {
  const itens = [];
  for (let i = 1; i <= 24; i += 1) {
    itens.push('<option value="' + i + '">' + (i === 1 ? 'À vista' : i + 'x') + '</option>');
  }
  return itens.join('');
}

function parcelasAtuais() {
  return Math.max(1, num(campo('parcelas_total') ? campo('parcelas_total').value : 1) || 1);
}

function modoParcela() {
  return parcelasAtuais() > 1 &&
    (campo('valor_modo') ? campo('valor_modo').value : 'total') === 'parcela';
}

function totalEfetivo(informado) {
  return modoParcela() ? reais(centavos(informado) * parcelasAtuais()) : informado;
}

function blocoParcelamento() {
  const raiz = el('form-transacao');
  return raiz ? raiz.querySelector('[data-parcelamento]') : null;
}

function criarParcelamento() {
  const raiz = el('form-transacao');
  const grade = raiz ? raiz.querySelector('.form__grade') : null;
  if (!grade) return null;

  const existente = grade.querySelector('[data-parcelamento]');
  if (existente) return existente;

  const bloco = document.createElement('div');
  bloco.className = 'campo campo--largo parcelamento';
  bloco.setAttribute('data-parcelamento', '');
  bloco.innerHTML =
    '<div class="parcelamento__grade">' +
      '<label class="campo">' +
        '<span class="campo__rotulo">Parcelas</span>' +
        '<select name="parcelas_total">' + opcoesParcelas() + '</select>' +
      '</label>' +
      '<label class="campo">' +
        '<span class="campo__rotulo">Valor informado é</span>' +
        '<select name="valor_modo">' +
          '<option value="total">Total da compra</option>' +
          '<option value="parcela">Valor da parcela</option>' +
        '</select>' +
      '</label>' +
      '<label class="campo" data-venc-campo hidden>' +
        '<span class="campo__rotulo">1º vencimento</span>' +
        '<input type="date" name="data_vencimento">' +
      '</label>' +
    '</div>' +
    '<p class="parcelamento__resumo" data-parcelamento-resumo></p>';

  grade.appendChild(bloco);
  return bloco;
}

function sincronizarParcelamento() {
  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';
  const forma = campo('forma_pagamento') ? campo('forma_pagamento').value : '';
  const cartao = cartaoPorChave(forma);
  const credito = forma === 'credito' || Boolean(cartao);
  const deveMostrar = tipo === 'despesa' && credito;

  if (!deveMostrar) {
    const bloco = blocoParcelamento();
    if (bloco) bloco.remove();
    return;
  }

  const bloco = criarParcelamento();
  if (!bloco) return;

  const venc = bloco.querySelector('[data-venc-campo]');
  if (venc) venc.hidden = Boolean(cartao);

  const inputVenc = campo('data_vencimento');
  if (inputVenc && !inputVenc.value) {
    inputVenc.value = campo('data') && campo('data').value ? campo('data').value : hojeISO();
  }

  const selParcelas = campo('parcelas_total');
  const selModo = campo('valor_modo');
  if (selParcelas) selParcelas.disabled = editando();
  if (selModo) selModo.disabled = editando();

  resumoParcelamento();
}

function resumoParcelamento() {
  const raiz = el('form-transacao');
  const alvo = raiz ? raiz.querySelector('[data-parcelamento-resumo]') : null;
  if (!alvo) return;

  const parcelas = parcelasAtuais();
  const informado = num(campo('valor') ? campo('valor').value : '');

  if (editando() && parcelas > 1) {
    alvo.textContent = 'Parcela de um lançamento parcelado — a edição altera apenas este registro.';
    alvo.className = 'parcelamento__resumo';
    return;
  }

  if (informado <= 0) {
    alvo.textContent = 'Informe o valor para ver o resumo das parcelas.';
    alvo.className = 'parcelamento__resumo';
    return;
  }

  const total = totalEfetivo(informado);
  const centTotal = centavos(total);
  const base = Math.floor(centTotal / parcelas);
  const resto = centTotal - base * parcelas;

  if (parcelas <= 1) {
    alvo.textContent = 'À vista: ' + brl(total) + '.';
    alvo.className = 'parcelamento__resumo parcelamento__resumo--ok';
    return;
  }

  alvo.textContent = parcelas + 'x de ' + brl(reais(base)) +
    (resto > 0 ? ' (1ª de ' + brl(reais(base + resto)) + ')' : '') +
    ' — total ' + brl(total) + '.';
  alvo.className = 'parcelamento__resumo parcelamento__resumo--ok';
}

function sincronizarTipo() {
  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';

  if (tipo === 'transferencia') criarDestino();
  else removerDestino();

  sincronizarStatus();
  sincronizarFormaPagamento();
}

/* ==== rateio ==== */

function ativosRateio() {
  return estado.rateio.filter((r) => r.ativo);
}

function somaRateio() {
  return reais(ativosRateio().reduce((s, r) => s + centavos(r.valor), 0));
}

function totalAtual() {
  const direto = num(campo('valor') ? campo('valor').value : '');
  if (direto > 0) return totalEfetivo(direto);
  return somaRateio();
}

function definirTotal(valor) {
  const alvo = campo('valor');
  if (!alvo) return;
  alvo.value = textoNumero(valor);
}

function sincronizarTotal() {
  if (modoParcela()) return;
  const soma = somaRateio();
  if (soma > 0) definirTotal(soma);
}

function distribuirIgual() {
  const ativos = ativosRateio();
  const total = centavos(totalAtual());

  if (!ativos.length) {
    estado.rateio.forEach((r) => { r.valor = 0; });
    pintarRateio();
    return;
  }

  const base = Math.floor(total / ativos.length);
  const resto = total - base * ativos.length;

  estado.rateio.forEach((r) => { r.valor = 0; });
  ativos.forEach((r, i) => { r.valor = reais(base + (i < resto ? 1 : 0)); });

  pintarRateio();
}

function aplicarValor(id, valor) {
  const reg = estado.rateio.find((r) => r.id === id);
  if (!reg) return;

  const pedido = Math.max(0, centavos(valor));
  let total = centavos(totalAtual());

  if (total <= 0 && pedido > 0) {
    total = pedido;
    definirTotal(reais(pedido));
  }

  const outros = estado.rateio.filter((r) => r.ativo && r.id !== id);

  if (!outros.length) {
    reg.valor = reais(total);
    return;
  }

  const meu = Math.min(pedido, total);
  reg.valor = reais(meu);

  const restante = total - meu;
  const base = Math.floor(restante / outros.length);
  const resto = restante - base * outros.length;

  outros.forEach((r, i) => { r.valor = reais(base + (i < resto ? 1 : 0)); });
}

function aplicarPercentual(id, pct) {
  const total = centavos(totalAtual());
  const p = Math.max(0, Math.min(num(pct), 100));
  aplicarValor(id, reais(Math.round((total * p) / 100)));
}

function percentualDe(r) {
  const total = totalAtual();
  if (!(total > 0)) return 0;
  return Math.round((num(r.valor) / total) * 10000) / 100;
}

function pintarRateio() {
  const alvo = el('rateio-lista');
  if (!alvo) return;

  if (!estado.rateio.length) {
    alvo.innerHTML = '<p class="rateio__vazio">Nenhuma pessoa encontrada para dividir.</p>';
    resumoRateio();
    return;
  }

  alvo.innerHTML = estado.rateio.map((r) => {
    const letra = iniciaisDe(r.nome) || '👤';
    const img = r.avatar
      ? '<img class="conta-avatar__img" src="' + esc(r.avatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
      : '';
    const bloqueado = r.ativo ? '' : ' disabled';

    return `
      <div class="rateio__linha" data-ativo="${r.ativo ? '1' : '0'}">
        <input class="rateio__check" type="checkbox" id="rateio-${esc(r.id)}"
          data-rateio-id="${esc(r.id)}"${r.ativo ? ' checked' : ''}>
        <label class="rateio__quem" for="rateio-${esc(r.id)}">
          <span class="conta-avatar conta-avatar--pessoa" aria-hidden="true">
            <span class="conta-avatar__letra">${esc(letra)}</span>${img}
          </span>
          <span class="rateio__nome">${esc(r.nome)}</span>
        </label>
        <span class="rateio__campos">
          <span class="rateio__campo">
            <span class="rateio__prefixo">R$</span>
            <input class="rateio__valor" type="text" inputmode="decimal" autocomplete="off"
              data-rateio-valor="${esc(r.id)}" value="${textoNumero(r.valor)}"${bloqueado}>
          </span>
          <span class="rateio__campo">
            <input class="rateio__pct" type="text" inputmode="decimal" autocomplete="off"
              data-rateio-pct="${esc(r.id)}" value="${textoNumero(percentualDe(r))}"${bloqueado}>
            <span class="rateio__prefixo">%</span>
          </span>
        </span>
      </div>`;
  }).join('');

  resumoRateio();
}

function sincronizarInputsRateio() {
  const alvo = el('rateio-lista');
  if (!alvo) return;

  const foco = document.activeElement;

  alvo.querySelectorAll('[data-rateio-valor]').forEach((inp) => {
    const reg = estado.rateio.find((r) => r.id === inp.getAttribute('data-rateio-valor'));
    if (!reg || inp === foco) return;
    inp.value = textoNumero(reg.valor);
  });

  alvo.querySelectorAll('[data-rateio-pct]').forEach((inp) => {
    const reg = estado.rateio.find((r) => r.id === inp.getAttribute('data-rateio-pct'));
    if (!reg || inp === foco) return;
    inp.value = textoNumero(percentualDe(reg));
  });
}

function resumoRateio() {
  const alvo = el('rateio-resumo');
  if (!alvo) return;

  const ativos = ativosRateio();
  const total = totalAtual();
  const soma = somaRateio();
  const diferenca = Math.round((total - soma) * 100) / 100;

  if (!estado.rateio.length) {
    alvo.textContent = '';
    alvo.className = 'rateio__resumo';
    return;
  }

  if (!ativos.length) {
    alvo.textContent = 'Marque ao menos um responsável.';
    alvo.className = 'rateio__resumo rateio__resumo--alerta';
    return;
  }

  if (Math.abs(diferenca) < 0.01) {
    const partes = ativos.length === 1
      ? 'Integral para ' + ativos[0].nome + ': ' + brl(soma) + '.'
      : 'Dividido entre ' + ativos.length + ' — partes somam ' + brl(soma) + ' do total de ' + brl(total) + '.';
    alvo.textContent = partes;
    alvo.className = 'rateio__resumo rateio__resumo--ok';
    return;
  }

  alvo.textContent = 'Partes somam ' + brl(soma) + ' — faltam ' + brl(Math.abs(diferenca)) + ' para ' + brl(total) + '.';
  alvo.className = 'rateio__resumo rateio__resumo--alerta';
}

/* ==== preenchimento ==== */

function mesclar(item, completo) {
  const base = item || {};
  if (!completo || typeof completo !== 'object') return base;

  return {
    id: base.id,
    tipo: String(pegar(completo, ['tipo'], base.tipo) || 'despesa'),
    data: String(pegar(completo, ['data', 'data_ref', 'dia', 'data_transacao'], base.data) || '').slice(0, 10),
    valor: num(pegar(completo, ['valor', 'valor_total', 'total'], base.valor)),
    descricao: String(pegar(completo, ['descricao', 'historico', 'observacao'], base.descricao) || ''),
    categoria: String(pegar(completo, ['categoria', 'categoria_text'], base.categoria) || ''),
    subcategoria: String(pegar(completo, ['subcategoria', 'subcategoria_text'], base.subcategoria) || ''),
    status: String(pegar(completo, ['status', 'situacao'], base.status) || 'previsto'),
    forma_pagamento: String(pegar(completo, ['forma_pagamento', 'forma_pgto'], base.forma_pagamento) || ''),
    cartao_id: String(pegar(completo, ['cartao_id'], '') || ''),
    parcelas_total: num(pegar(completo, ['parcelas_total', 'parcelas'], 1)) || 1,
    banco: base.banco || {
      id: String(pegar(completo, ['banco_id', 'conta_id'], '') || ''),
      nome: ''
    },
    banco_destino_id: String(pegar(completo, ['banco_destino_id', 'conta_destino_id'], '') || ''),
    responsaveis: Array.isArray(base.responsaveis) ? base.responsaveis : []
  };
}

async function carregarCompleto() {
  const item = estado.item;
  if (!item || !item.id) return null;

  try {
    const dado = await transacaoObter(item.id);
    if (Array.isArray(dado)) return dado[0] || null;
    if (!dado || typeof dado !== 'object') return null;
    return dado.transacao || dado.item || dado.dados || dado;
  } catch (e) {
    return null;
  }
}

function preencherCampos(fonte) {
  const item = fonte || {};
  const tipo = item.tipo || 'despesa';

  if (campo('tipo')) campo('tipo').value = tipo;
  if (campo('data')) campo('data').value = item.data || hojeISO();
  if (campo('valor')) campo('valor').value = num(item.valor) > 0 ? textoNumero(item.valor) : '';
  if (campo('descricao')) campo('descricao').value = item.descricao || '';
  if (campo('banco')) campo('banco').value = item.banco && item.banco.id ? String(item.banco.id) : '';

  sincronizarCategorias(item.categoria || '');
  sincronizarSubcategorias(item.subcategoria || '');
  sincronizarTipo();

  if (tipo === 'transferencia' && campo('banco_destino') && item.banco_destino_id) {
    campo('banco_destino').value = String(item.banco_destino_id);
  }

  if (campo('status')) {
    campo('status').value = tipo === 'transferencia'
      ? 'realizado'
      : (item.status || 'previsto');
  }

  const forma = item.cartao_id
    ? PREFIXO_CARTAO + String(item.cartao_id)
    : (item.forma_pagamento || '');

  sincronizarFormaPagamento(forma);

  if (campo('parcelas_total')) campo('parcelas_total').value = String(item.parcelas_total || 1);
  if (campo('valor_modo')) campo('valor_modo').value = 'total';
  sincronizarParcelamento();

  const divisoes = Array.isArray(item.responsaveis) ? item.responsaveis : [];
  const total = num(item.valor);

  estado.rateio = estado.pessoas.map((p) => {
    const achou = divisoes.find((d) => String(d.id) === String(p.id)) ||
      divisoes.find((d) => d.nome && p.nome &&
        normalizarNome(d.nome) === normalizarNome(p.nome));

    return {
      id: p.id,
      nome: p.nome,
      avatar: p.avatar,
      ativo: Boolean(achou),
      valor: achou ? num(achou.valor) : 0
    };
  });

  // Nenhum rateio reconhecido: aplica a regra do novo lançamento — você
  // marcado com o valor cheio — em vez de deixar a lista toda desmarcada.
  if (!estado.rateio.some((r) => r.ativo)) {
    const eu = estado.eu && estado.eu.id ? String(estado.eu.id) : '';
    let alvo = estado.rateio.find((r) => r.id === eu);
    if (!alvo && estado.rateio.length === 1) alvo = estado.rateio[0];
    if (alvo) {
      alvo.ativo = true;
      alvo.valor = total;
    } else {
      distribuirIgual();
      return;
    }
  }

  // Responsável único com valor zerado no banco recebe o total.
  const unico = estado.rateio.filter((r) => r.ativo);
  if (unico.length === 1 && !(num(unico[0].valor) > 0) && total > 0) {
    unico[0].valor = total;
  }

  pintarRateio();
}

/* ==== coleta e envio ==== */

function coletar() {
  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';
  const transferencia = tipo === 'transferencia';
  const edicao = editando();

  const doCampo = num(campo('valor') ? campo('valor').value : '');
  const daSoma = somaRateio();
  const informado = reais(centavos(doCampo > 0 ? doCampo : daSoma));

  const data = campo('data') && campo('data').value ? campo('data').value : hojeISO();

  const categoria = !transferencia && campo('categoria') && campo('categoria').value
    ? campo('categoria').value
    : null;

  const subcategoria = !transferencia && campo('subcategoria') && campo('subcategoria').value
    ? campo('subcategoria').value
    : null;

  const bancoId = campo('banco') && campo('banco').value ? Number(campo('banco').value) : null;

  const formaBruta = transferencia
    ? 'transferencia'
    : (campo('forma_pagamento') && campo('forma_pagamento').value
      ? campo('forma_pagamento').value
      : null);

  const cartao = cartaoPorChave(formaBruta);
  const formaPagamento = cartao ? 'credito' : formaBruta;

  const parcelas = edicao
    ? Math.max(1, num(estado.item && estado.item.parcelas_total) || 1)
    : (cartao || formaPagamento === 'credito' ? parcelasAtuais() : 1);

  const modo = !edicao && parcelas > 1 && campo('valor_modo')
    ? campo('valor_modo').value
    : 'total';

  const venc = campo('data_vencimento') && campo('data_vencimento').value
    ? campo('data_vencimento').value
    : null;

  const valor = !edicao && parcelas > 1 && modo === 'parcela'
    ? reais(centavos(informado) * parcelas)
    : informado;

  const dados = {
    tipo,
    data,
    data_transacao: data,
    valor,
    valor_total: valor,
    descricao: campo('descricao') ? campo('descricao').value.trim() : '',
    categoria,
    categoria_text: categoria,
    subcategoria,
    subcategoria_text: subcategoria,
    banco_id: bancoId,
    forma_pagamento: formaPagamento,
    status: transferencia ? 'realizado' : (campo('status') ? campo('status').value : 'previsto'),
    parcelas_total: parcelas,
    // valor já é o total efetivo (parcela × parcelas quando modo = 'parcela'),
    // então a RPC não deve multiplicar de novo.
    valor_modo: 'total'
  };

  if (cartao) dados.cartao_id = Number(cartao.id);
  if (venc && !cartao) dados.data_vencimento = venc;

  if (transferencia) {
    dados.banco_destino_id = campo('banco_destino') && campo('banco_destino').value
      ? Number(campo('banco_destino').value)
      : null;
  }

  const ativos = ativosRateio();
  if (ativos.length) {
    dados.divisoes = ativos.map((r) => ({
      usuario_id: Number(r.id),
      valor: reais(centavos(r.valor))
    }));
  }

  return dados;
}

function validar(dados) {
  if (!dados.data) return 'Informe a data do lançamento.';
  if (!(dados.valor > 0)) return 'Informe um valor maior que zero no campo Valor.';
  if (!dados.descricao) return 'Informe uma descrição para o lançamento.';
  if (!dados.banco_id && !dados.cartao_id) return 'Selecione a conta do lançamento.';

  if (dados.tipo === 'transferencia') {
    if (!dados.banco_destino_id) return 'Selecione a conta de destino.';
    if (dados.banco_destino_id === dados.banco_id) return 'A conta de destino deve ser diferente da origem.';
  }

  if (estado.rateio.length) {
    const ativos = ativosRateio();
    if (!ativos.length) return 'Marque ao menos um responsável.';

    const soma = somaRateio();
    if (Math.abs(soma - dados.valor) > 0.01) {
      return 'As partes somam ' + brl(soma) + ' e o valor do lançamento é ' + brl(dados.valor) + '.';
    }
  }

  return null;
}

function mostrarErro(msg) {
  const alvo = el('form-erro');
  if (!alvo) return;
  alvo.textContent = msg || '';
  alvo.hidden = !msg;
}

function marcarSalvando(ativo) {
  const botao = el('form-transacao')
    ? el('form-transacao').querySelector('.form-btn--primario')
    : null;

  if (!botao) return;
  botao.disabled = ativo;
  botao.textContent = ativo ? 'Salvando…' : 'Salvar';
}

async function enviar(ev) {
  if (ev) ev.preventDefault();
  if (estado.salvando) return;

  const dados = coletar();

  if (dados.valor > 0 && !modoParcela()) definirTotal(dados.valor);

  const problema = validar(dados);

  if (problema) {
    mostrarErro(problema);
    return;
  }

  mostrarErro('');
  estado.salvando = true;
  marcarSalvando(true);

  const id = estado.item && estado.item.id ? estado.item.id : null;
  const aoSalvar = estado.onSalvo;

  console.info('[lançamento] enviando', dados);

  try {
    const retorno = !id && dados.parcelas_total > 1
      ? await transacaoSalvarParcelada(id, dados)
      : await transacaoSalvar(id, dados);

    if (retorno && typeof retorno === 'object' && !Array.isArray(retorno)) {
      const falha = retorno.erro || retorno.error || retorno.message;
      const temId = retorno.id !== undefined && retorno.id !== null;
      if (falha && !temId) throw new Error(String(falha));
    }

    fecharFormulario();
    if (aoSalvar) await aoSalvar();
  } catch (e) {
    console.warn('[lançamento] falhou', dados, e);
    mostrarErro(e && e.message ? e.message : String(e));
  } finally {
    estado.salvando = false;
    marcarSalvando(false);
  }
}

/* ==== abertura e fechamento ==== */

export function fecharFormulario() {
  const raiz = el('form-transacao');
  if (!raiz) return;

  raiz.hidden = true;
  document.body.classList.remove('sem-rolagem');

  estado.item = null;
  estado.onSalvo = null;
  estado.rateio = [];
  estado.salvando = false;

  mostrarErro('');
  marcarSalvando(false);
}

export async function abrirFormulario(opcoes) {
  const opt = opcoes || {};

  montar();

  estado.item = opt.item || null;
  estado.onSalvo = typeof opt.onSalvo === 'function' ? opt.onSalvo : null;
  estado.salvando = false;

  const raiz = el('form-transacao');
  raiz.hidden = false;
  document.body.classList.add('sem-rolagem');

  const titulo = el('form-titulo');
  if (titulo) titulo.textContent = estado.item ? 'Editar lançamento' : 'Novo lançamento';

  mostrarErro('');
  ligar();

  await carregarApoio();

  const completo = estado.item ? await carregarCompleto() : null;
  preencherCampos(mesclar(estado.item, completo));

  const foco = campo('valor');
  if (foco) setTimeout(() => foco.focus(), 40);
}

/* ==== eventos ==== */

let ligado = false;

function ligar() {
  if (ligado) return;

  const raiz = el('form-transacao');
  if (!raiz) return;

  const form = raiz.querySelector('form');
  if (!form) return;

  ligado = true;

  raiz.addEventListener('click', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;
    if (alvo.closest('[data-fechar]')) {
      ev.preventDefault();
      fecharFormulario();
    }
  });

  form.addEventListener('submit', enviar);

  form.addEventListener('change', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.name === 'tipo') {
      sincronizarCategorias('');
      sincronizarSubcategorias('');
      sincronizarTipo();
      return;
    }

    if (alvo.name === 'forma_pagamento') { sincronizarParcelamento(); return; }

    if (alvo.name === 'parcelas_total' || alvo.name === 'valor_modo') {
      sincronizarParcelamento();
      distribuirIgual();
      resumoParcelamento();
      return;
    }

    if (alvo.name === 'categoria') { sincronizarSubcategorias(''); return; }

    if (alvo.name === 'valor') {
      distribuirIgual();
      sincronizarTotal();
      resumoParcelamento();
      return;
    }

    const idRateio = alvo.getAttribute('data-rateio-id');
    if (idRateio) {
      const reg = estado.rateio.find((r) => r.id === idRateio);
      if (!reg) return;

      if (!alvo.checked && ativosRateio().length <= 1) {
        alvo.checked = true;
        resumoRateio();
        return;
      }

      reg.ativo = alvo.checked;
      distribuirIgual();
      sincronizarTotal();
    }
  });

  form.addEventListener('input', (ev) => {
    const alvo = ev.target instanceof Element ? ev.target : null;
    if (!alvo) return;

    if (alvo.name === 'valor') { distribuirIgual(); resumoParcelamento(); return; }

    const idValor = alvo.getAttribute('data-rateio-valor');
    if (idValor) {
      aplicarValor(idValor, alvo.value);
      sincronizarInputsRateio();
      sincronizarTotal();
      resumoRateio();
      return;
    }

    const idPct = alvo.getAttribute('data-rateio-pct');
    if (idPct) {
      aplicarPercentual(idPct, alvo.value);
      sincronizarInputsRateio();
      sincronizarTotal();
      resumoRateio();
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
      if (reg) alvo.value = textoNumero(reg.valor);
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