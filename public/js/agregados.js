// public/js/agregados.js
// Agregações calculadas no front a partir da lista de lançamentos já filtrada.
// Mantém cartões, calendário e categorias coerentes com a barra de filtros.
import { iconeCategoria, rotuloCategoria } from './presets.js';

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function chaveStatus(status) {
  return String(status || '').toLowerCase().replace(/[\s_-]/g, '');
}

export function realizado(status) {
  const s = chaveStatus(status);
  if (!s) return false;
  return s.indexOf('conclu') >= 0 || s.indexOf('efetiv') >= 0 ||
    s.indexOf('pago') >= 0 || s.indexOf('realiz') >= 0;
}

// itens: lista normalizada de transferencias.js
// abertura: saldo acumulado antes do primeiro dia do período
export function agregar(itens, abertura) {
  const base = num(abertura);

  let receitasRealizadas = 0;
  let receitasPrevistas = 0;
  let despesasRealizadas = 0;
  let despesasPrevistas = 0;

  const porDia = new Map();
  const porCategoria = new Map();

  (Array.isArray(itens) ? itens : []).forEach((t) => {
    const valor = Math.abs(num(t.valor));
    const feito = realizado(t.status);
    const receita = t.tipo === 'receita';
    const neutro = t.tipo === 'transferencia';

    if (!neutro) {
      if (receita) {
        if (feito) receitasRealizadas += valor;
        else receitasPrevistas += valor;
      } else if (feito) {
        despesasRealizadas += valor;
      } else {
        despesasPrevistas += valor;
      }
    }

    const dia = String(t.data || '').slice(0, 10);
    if (dia) {
      if (!porDia.has(dia)) {
        porDia.set(dia, {
          dia,
          receitas: 0,
          despesas: 0,
          quantidade: 0,
          previstoReceitas: 0,
          previstoDespesas: 0,
          quantidadePrevista: 0
        });
      }

      const reg = porDia.get(dia);

      if (!neutro) {
        if (feito) {
          if (receita) reg.receitas += valor;
          else reg.despesas += valor;
          reg.quantidade += 1;
        } else {
          if (receita) reg.previstoReceitas += valor;
          else reg.previstoDespesas += valor;
          reg.quantidadePrevista += 1;
        }
      }
    }

    if (!receita && !neutro && t.categoria) {
      const atual = porCategoria.get(t.categoria) || {
        nome: rotuloCategoria(t.categoria),
        icone: iconeCategoria(t.categoria),
        valor: 0,
        percentual: null
      };
      atual.valor += valor;
      porCategoria.set(t.categoria, atual);
    }
  });

  const diario = Array.from(porDia.values())
    .sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0))
    .map((d) => {
      const saldoDia = d.receitas - d.despesas;
      return Object.assign({}, d, {
        saldoDia,
        previstoSaldo: d.previstoReceitas - d.previstoDespesas
      });
    });

  let acc = base;
  diario.forEach((d) => { acc += d.saldoDia; d.acumulado = acc; });

  const categorias = Array.from(porCategoria.values()).sort((a, b) => b.valor - a.valor);
  const totalCategorias = categorias.reduce((s, c) => s + c.valor, 0);

  return {
    hero: {
      receitasRealizadas,
      receitasPrevistas,
      despesasRealizadas,
      despesasPrevistas,
      saldoRealizado: receitasRealizadas - despesasRealizadas,
      saldoPendente: receitasPrevistas - despesasPrevistas
    },
    diario,
    categorias,
    totalCategorias,
    abertura: base,
    fechamento: acc
  };
}