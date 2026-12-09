// public/js/formulario.js
// Formulário de lançamento em pop-up, usado no web e no mobile.
// Consome dados.js (RPCs) e presets.js (categorias e bancos em JSON).

import {
  transacaoSalvar,
  transacaoObter,
  pessoasListar,
  usuarioAtual,
  contasSaldos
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

/* ==== estado ==== */

const estado = {
  item: null,
  onSalvo: null,
  bancos: [],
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

            <div class="campo campo--valor">
              <label class="campo__rotulo" for="campo-valor">Valor</label>
              <div class="campo__com-botao">
                <input id="campo-valor" type="text" name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" required>
                <button class="campo__calc" type="button" data-calc-abrir aria-label="Abrir calculadora" title="Calculadora">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="4" y="3" width="16" height="18" rx="2"/>
                    <path d="M8 7h8"/>
                    <path d="M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>
                  </svg>
                </button>
              </div>
            </div>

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

        <div class="calc" id="calc-valor" tabindex="-1" hidden>
          <div class="calc__painel" role="group" aria-label="Calculadora do valor">
            <header class="calc__topo">
              <span class="calc__titulo">Calculadora</span>
              <button class="calc__fechar" type="button" data-calc-acao="fechar" aria-label="Fechar calculadora">×</button>
            </header>

            <div class="calc__visor">
              <p class="calc__expressao" data-calc-expressao>0</p>
              <p class="calc__resultado" data-calc-resultado data-erro="0">= R$ 0,00</p>
            </div>

            <div class="calc__teclado">
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla="limpar">C</button>
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla="(">(</button>
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla=")">)</button>
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla="/">÷</button>

              <button class="calc__tecla" type="button" data-calc-tecla="7">7</button>
              <button class="calc__tecla" type="button" data-calc-tecla="8">8</button>
              <button class="calc__tecla" type="button" data-calc-tecla="9">9</button>
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla="*">×</button>

              <button class="calc__tecla" type="button" data-calc-tecla="4">4</button>
              <button class="calc__tecla" type="button" data-calc-tecla="5">5</button>
              <button class="calc__tecla" type="button" data-calc-tecla="6">6</button>
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla="-">−</button>

              <button class="calc__tecla" type="button" data-calc-tecla="1">1</button>
              <button class="calc__tecla" type="button" data-calc-tecla="2">2</button>
              <button class="calc__tecla" type="button" data-calc-tecla="3">3</button>
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla="+">+</button>

              <button class="calc__tecla" type="button" data-calc-tecla="0">0</button>
              <button class="calc__tecla" type="button" data-calc-tecla=",">,</button>
              <button class="calc__tecla calc__tecla--op" type="button" data-calc-tecla="apagar">⌫</button>
              <button class="calc__tecla calc__tecla--igual" type="button" data-calc-tecla="igual">=</button>
            </div>

            <div class="calc__acoes">
              <button class="calc__acao" type="button" data-calc-acao="fechar">Cancelar</button>
              <button class="calc__acao calc__aplicar" type="button" data-calc-acao="aplicar">Usar valor</button>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const hospede = document.createElement('div');
  hospede.innerHTML = html;
  document.body.appendChild(hospede.firstElementChild);
}

/* ==== calculadora do valor ==== */

const calc = {
  aberto: false,
  expr: ''
};

const OPERADORES = ['+', '-', '*', '/', '%'];

function calcPainel() {
  return el('calc-valor');
}

// Avaliador próprio: sem eval, aceita + - * / % e parênteses.
function calcAvaliar(expr) {
  const s = String(expr || '').replace(/\s+/g, '').replace(/,/g, '.');
  if (!s) return 0;

  let i = 0;

  function falhar() {
    throw new Error('Expressão inválida');
  }

  function numero() {
    const ini = i;
    while (i < s.length && /[0-9.]/.test(s[i])) i += 1;
    if (ini === i) falhar();
    const n = Number(s.slice(ini, i));
    if (!Number.isFinite(n)) falhar();
    return n;
  }

  function fator() {
    if (s[i] === '-') { i += 1; return -fator(); }
    if (s[i] === '+') { i += 1; return fator(); }
    if (s[i] === '(') {
      i += 1;
      const v = soma();
      if (s[i] !== ')') falhar();
      i += 1;
      return v;
    }
    return numero();
  }

  function termo() {
    let v = fator();
    while (i < s.length && (s[i] === '*' || s[i] === '/' || s[i] === '%')) {
      const op = s[i];
      i += 1;
      const d = fator();
      if (op === '*') v *= d;
      else if (op === '/') {
        if (d === 0) falhar();
        v /= d;
      } else {
        v = (v * d) / 100;
      }
    }
    return v;
  }

  function soma() {
    let v = termo();
    while (i < s.length && (s[i] === '+' || s[i] === '-')) {
      const op = s[i];
      i += 1;
      const d = termo();
      v = op === '+' ? v + d : v - d;
    }
    return v;
  }

  const r = soma();
  if (i !== s.length) falhar();
  return Math.round(r * 100) / 100;
}

function calcAtualizar() {
  const painel = calcPainel();
  if (!painel) return;

  const exp = painel.querySelector('[data-calc-expressao]');
  const res = painel.querySelector('[data-calc-resultado]');

  if (exp) exp.textContent = calc.expr || '0';

  let previa = 0;
  let ok = true;

  try {
    previa = calcAvaliar(calc.expr);
  } catch (e) {
    ok = false;
  }

  if (res) {
    res.textContent = ok ? '= ' + brl(previa) : '= —';
    res.setAttribute('data-erro', ok ? '0' : '1');
  }
}

function calcTecla(tecla) {
  if (tecla === 'limpar') {
    calc.expr = '';
    calcAtualizar();
    return;
  }

  if (tecla === 'apagar') {
    calc.expr = calc.expr.slice(0, -1);
    calcAtualizar();
    return;
  }

  if (tecla === 'igual') {
    calcIgual();
    return;
  }

  if (tecla === ',') {
    const partes = calc.expr.split(/[+\-*/%()]/);
    const ultimo = partes[partes.length - 1] || '';
    if (ultimo.includes(',')) return;
    calc.expr += ultimo ? ',' : '0,';
    calcAtualizar();
    return;
  }

  if (OPERADORES.includes(tecla)) {
    if (!calc.expr) {
      if (tecla !== '-') return;
      calc.expr = '-';
      calcAtualizar();
      return;
    }
    if (OPERADORES.includes(calc.expr.slice(-1))) {
      calc.expr = calc.expr.slice(0, -1) + tecla;
      calcAtualizar();
      return;
    }
  }

  calc.expr += tecla;
  calcAtualizar();
}

// "=" calcula e mantém o painel aberto, para continuar a conta.
function calcIgual() {
  let valor = 0;

  try {
    valor = calcAvaliar(calc.expr);
  } catch (e) {
    mostrarErro('Não foi possível calcular essa expressão.');
    return;
  }

  mostrarErro('');
  calc.expr = valor.toFixed(2).replace('.', ',');
  calcAtualizar();

  const alvo = campo('valor');
  if (alvo) alvo.value = textoNumero(valor);

  distribuirIgual();
  sincronizarTotal();
  resumoRateio();
}

// Aplica no campo e fecha.
function calcAplicar() {
  let valor = 0;

  try {
    valor = calcAvaliar(calc.expr);
  } catch (e) {
    valor = 0;
  }

  if (!(valor > 0)) {
    mostrarErro('O resultado da calculadora precisa ser maior que zero.');
    return;
  }

  mostrarErro('');

  const alvo = campo('valor');
  if (alvo) alvo.value = textoNumero(valor);

  fecharCalc();

  distribuirIgual();
  sincronizarTotal();
  resumoRateio();

  if (alvo) alvo.focus();
}

function abrirCalc() {
  const painel = calcPainel();
  if (!painel) return;

  const alvo = campo('valor');
  const atual = alvo ? num(alvo.value) : 0;

  calc.expr = atual > 0 ? atual.toFixed(2).replace('.', ',') : '';
  calc.aberto = true;
  painel.hidden = false;

  if (alvo) alvo.readOnly = true;

  calcAtualizar();
  painel.focus();
}

function fecharCalc() {
  const painel = calcPainel();
  calc.aberto = false;
  if (painel) painel.hidden = true;

  const alvo = campo('valor');
  if (alvo) alvo.readOnly = false;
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

/* ==== apoio (contas e pessoas) ==== */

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

function pessoasDe(dado) {
  return lista(dado, ['pessoas', 'membros', 'usuarios', 'itens', 'dados', 'registros', 'rows'])
    .map((p) => ({
      id: String(pegar(p, ['id', 'usuario_id', 'membro_id', 'user_id', 'uuid'], '') || ''),
      nome: String(pegar(p, ['nome', 'nome_completo', 'full_name', 'name', 'email'], '') || ''),
      avatar: String(pegar(p, ['avatar', 'avatar_url', 'foto', 'foto_url', 'picture'], '') || '')
    }))
    .filter((p) => p.id);
}

async function carregarApoio() {
  if (estado.apoioCarregado) return;

  const [contas, pessoas, eu] = await Promise.all([
    contasSaldos().catch(() => null),
    pessoasListar().catch(() => null),
    usuarioAtual().catch(() => null)
  ]);

  estado.bancos = bancosDe(contas);
  estado.pessoas = pessoasDe(pessoas);
  estado.eu = eu;
  estado.apoioCarregado = true;

  pintarBancos();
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

function sincronizarTipo() {
  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';

  if (tipo === 'transferencia') criarDestino();
  else removerDestino();

  sincronizarStatus();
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
  if (direto > 0) return direto;
  return somaRateio();
}

function definirTotal(valor) {
  const alvo = campo('valor');
  if (!alvo) return;
  alvo.value = textoNumero(valor);
}

function sincronizarTotal() {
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
    data: String(pegar(completo, ['data', 'data_ref', 'dia'], base.data) || '').slice(0, 10),
    valor: num(pegar(completo, ['valor', 'valor_total', 'total'], base.valor)),
    descricao: String(pegar(completo, ['descricao', 'historico', 'observacao'], base.descricao) || ''),
    categoria: String(pegar(completo, ['categoria', 'categoria_text'], base.categoria) || ''),
    subcategoria: String(pegar(completo, ['subcategoria', 'subcategoria_text'], base.subcategoria) || ''),
    status: String(pegar(completo, ['status', 'situacao'], base.status) || 'previsto'),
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

  const divisoes = Array.isArray(item.responsaveis) ? item.responsaveis : [];
  const total = num(item.valor);

  estado.rateio = estado.pessoas.map((p) => {
    const achou = divisoes.find((d) => String(d.id) === String(p.id));
    return {
      id: p.id,
      nome: p.nome,
      avatar: p.avatar,
      ativo: Boolean(achou),
      valor: achou ? num(achou.valor) : 0
    };
  });

  if (!divisoes.length && estado.rateio.length) {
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

  pintarRateio();
}

/* ==== coleta e envio ==== */

function coletar() {
  const tipo = campo('tipo') ? campo('tipo').value : 'despesa';
  const transferencia = tipo === 'transferencia';

  const doCampo = num(campo('valor') ? campo('valor').value : '');
  const daSoma = somaRateio();
  const valor = reais(centavos(doCampo > 0 ? doCampo : daSoma));

  const dados = {
    tipo,
    data: campo('data') ? campo('data').value : hojeISO(),
    valor,
    descricao: campo('descricao') ? campo('descricao').value.trim() : '',
    categoria: !transferencia && campo('categoria') && campo('categoria').value
      ? campo('categoria').value
      : null,
    subcategoria: !transferencia && campo('subcategoria') && campo('subcategoria').value
      ? campo('subcategoria').value
      : null,
    banco_id: campo('banco') && campo('banco').value ? Number(campo('banco').value) : null,
    status: transferencia ? 'realizado' : (campo('status') ? campo('status').value : 'previsto')
  };

  if (transferencia) {
    dados.banco_destino_id = campo('banco_destino') && campo('banco_destino').value
      ? Number(campo('banco_destino').value)
      : null;
  }

  const ativos = ativosRateio();
  if (ativos.length) {
    dados.divisoes = ativos.map((r) => ({
      usuario_id: r.id,
      valor: reais(centavos(r.valor))
    }));
  }

  return dados;
}

function validar(dados) {
  if (!dados.data) return 'Informe a data do lançamento.';
  if (!(dados.valor > 0)) return 'Informe um valor maior que zero no campo Valor.';
  if (!dados.descricao) return 'Informe uma descrição para o lançamento.';
  if (!dados.banco_id) return 'Selecione a conta do lançamento.';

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

  if (dados.valor > 0) definirTotal(dados.valor);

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
    const retorno = await transacaoSalvar(id, dados);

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

  fecharCalc();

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

    const tecla = alvo.closest('[data-calc-tecla]');
    if (tecla) {
      ev.preventDefault();
      calcTecla(tecla.getAttribute('data-calc-tecla'));
      return;
    }

    const acaoCalc = alvo.closest('[data-calc-acao]');
    if (acaoCalc) {
      ev.preventDefault();
      const acao = acaoCalc.getAttribute('data-calc-acao');
      if (acao === 'fechar') fecharCalc();
      else if (acao === 'aplicar') calcAplicar();
      return;
    }

    if (alvo.closest('[data-calc-abrir]')) {
      ev.preventDefault();
      abrirCalc();
      return;
    }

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

    if (alvo.name === 'categoria') { sincronizarSubcategorias(''); return; }

    if (alvo.name === 'valor') {
      distribuirIgual();
      sincronizarTotal();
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

    if (alvo.name === 'valor') { distribuirIgual(); return; }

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

  // Teclado do dispositivo dentro da calculadora. Em fase de captura para
  // que o Escape feche só a calculadora, e não o formulário inteiro.
  document.addEventListener('keydown', (ev) => {
    if (!calc.aberto) return;

    const alvo = ev.target instanceof Element ? ev.target : null;
    if (alvo && /^(INPUT|SELECT|TEXTAREA)$/.test(alvo.tagName) && alvo.name !== 'valor') return;

    const k = ev.key;
    let tecla = null;

    if (/^[0-9]$/.test(k)) tecla = k;
    else if (k === ',' || k === '.') tecla = ',';
    else if (k === '+') tecla = '+';
    else if (k === '-') tecla = '-';
    else if (k === '*' || k === 'x' || k === 'X') tecla = '*';
    else if (k === '/') tecla = '/';
    else if (k === '%') tecla = '%';
    else if (k === '(' || k === ')') tecla = k;
    else if (k === 'Backspace') tecla = 'apagar';
    else if (k === 'Delete') tecla = 'limpar';
    else if (k === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      fecharCalc();
      return;
    } else if (k === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      calcAplicar();
      return;
    }

    if (!tecla) return;

    ev.preventDefault();
    ev.stopPropagation();
    calcTecla(tecla);
  }, true);

  document.addEventListener('keydown', (ev) => {
    const aberto = el('form-transacao');
    if (ev.key === 'Escape' && aberto && !aberto.hidden) fecharFormulario();
  });
}