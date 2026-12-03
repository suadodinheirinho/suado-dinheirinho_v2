// Cálculo de intervalos e rótulos do trilho Dia / Semana / Mês / Ano / Livre.

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
];

const SEMANA = [
  'domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
  'quinta-feira', 'sexta-feira', 'sábado'
];

export const MODOS = [
  { id: 'dia', rotulo: 'Dia' },
  { id: 'semana', rotulo: 'Semana' },
  { id: 'mes', rotulo: 'Mês' },
  { id: 'ano', rotulo: 'Ano' },
  { id: 'livre', rotulo: 'Livre' }
];

const pad = (n) => String(n).padStart(2, '0');
const cap = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

export function paraISO(data) {
  return `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}`;
}

export function deISO(iso) {
  const [ano, mes, dia] = String(iso).split('-').map(Number);
  return new Date(ano, mes - 1, dia);
}

export function hojeISO() {
  return paraISO(new Date());
}

export function somaDias(iso, quantidade) {
  const data = deISO(iso);
  data.setDate(data.getDate() + quantidade);
  return paraISO(data);
}

export function inicioDaSemana(iso) {
  const data = deISO(iso);
  data.setDate(data.getDate() - data.getDay());
  return paraISO(data);
}

export function fimDaSemana(iso) {
  return somaDias(inicioDaSemana(iso), 6);
}

export function inicioDoMes(iso) {
  const data = deISO(iso);
  return paraISO(new Date(data.getFullYear(), data.getMonth(), 1));
}

export function fimDoMes(iso) {
  const data = deISO(iso);
  return paraISO(new Date(data.getFullYear(), data.getMonth() + 1, 0));
}

export function inicioDoAno(iso) {
  return `${deISO(iso).getFullYear()}-01-01`;
}

export function fimDoAno(iso) {
  return `${deISO(iso).getFullYear()}-12-31`;
}

export function dataCurta(iso) {
  const data = deISO(iso);
  return `${pad(data.getDate())}/${pad(data.getMonth() + 1)}`;
}

export function dataCurtaAno(iso) {
  const data = deISO(iso);
  return `${pad(data.getDate())}/${pad(data.getMonth() + 1)}/${data.getFullYear()}`;
}

export function diasEntre(de, ate) {
  const a = deISO(de).getTime();
  const b = deISO(ate).getTime();
  return Math.round((b - a) / 86400000) + 1;
}

export function navegar(modo, refISO, passo) {
  if (modo === 'dia') return somaDias(refISO, passo);
  if (modo === 'semana') return somaDias(refISO, passo * 7);

  if (modo === 'mes') {
    const data = deISO(inicioDoMes(refISO));
    return paraISO(new Date(data.getFullYear(), data.getMonth() + passo, 1));
  }

  if (modo === 'ano') {
    return `${deISO(refISO).getFullYear() + passo}-01-01`;
  }

  return refISO;
}

export function ehPeriodoAtual(modo, refISO) {
  const hoje = hojeISO();
  if (modo === 'dia') return refISO === hoje;
  if (modo === 'semana') return inicioDaSemana(refISO) === inicioDaSemana(hoje);
  if (modo === 'mes') return inicioDoMes(refISO) === inicioDoMes(hoje);
  if (modo === 'ano') return inicioDoAno(refISO) === inicioDoAno(hoje);
  return false;
}

export function intervalo(modo, refISO, livre = {}) {
  if (modo === 'dia') {
    const de = refISO;
    const data = deISO(de);
    const atual = de === hojeISO();

    return {
      de,
      ate: de,
      rotulo: atual ? 'Hoje' : `${data.getDate()} de ${MESES[data.getMonth()]}`,
      intervalo: dataCurtaAno(de),
      sub: `${SEMANA[data.getDay()]} · ${data.getFullYear()}`
    };
  }

  if (modo === 'semana') {
    const de = inicioDaSemana(refISO);
    const ate = fimDaSemana(refISO);
    const a = deISO(de);
    const b = deISO(ate);
    const anos = a.getFullYear() === b.getFullYear()
      ? String(a.getFullYear())
      : `${a.getFullYear()}/${b.getFullYear()}`;

    return {
      de,
      ate,
      rotulo: `Semana do dia ${dataCurta(de)} ao dia ${dataCurta(ate)}`,
      intervalo: `${dataCurtaAno(de)} a ${dataCurtaAno(ate)}`,
      sub: `domingo a sábado · ${anos}`
    };
  }

  if (modo === 'mes') {
    const de = inicioDoMes(refISO);
    const ate = fimDoMes(refISO);
    const data = deISO(de);

    return {
      de,
      ate,
      rotulo: `${cap(MESES[data.getMonth()])} de ${data.getFullYear()}`,
      intervalo: `${dataCurtaAno(de)} a ${dataCurtaAno(ate)}`,
      sub: `${diasEntre(de, ate)} dias`
    };
  }

  if (modo === 'ano') {
    const de = inicioDoAno(refISO);
    const ate = fimDoAno(refISO);

    return {
      de,
      ate,
      rotulo: String(deISO(de).getFullYear()),
      intervalo: `${dataCurtaAno(de)} a ${dataCurtaAno(ate)}`,
      sub: '12 meses'
    };
  }

  const de = livre.de || inicioDoMes(refISO);
  const ate = livre.ate && livre.ate >= de ? livre.ate : fimDoMes(de);

  return {
    de,
    ate,
    rotulo: `${dataCurtaAno(de)} a ${dataCurtaAno(ate)}`,
    intervalo: `${dataCurtaAno(de)} a ${dataCurtaAno(ate)}`,
    sub: `${diasEntre(de, ate)} dias`
  };
}