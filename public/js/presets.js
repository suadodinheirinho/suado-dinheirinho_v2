// public/js/presets.js
// Presets de bancos e ícones de categoria, extraídos de data/bancos_presets.json
// e data/categorias.json. Servem de fallback quando a RPC não devolve logo/icone/cor.

export const BANCOS = {
  'ABC Brasil': { cor: '#16A34A', logo: 'assets/bancos/ABC Brasil/logoabc.svg' },
  'Agi': { cor: '#FF4C00', icone: 'Ag' },
  'Ailos': { cor: '#F97316', logo: 'assets/bancos/Ailos/logo-ailos.svg' },
  'Almah Conta': { cor: '#3B82F6', logo: 'assets/bancos/Almah Conta/Almah.svg' },
  'Artta': { cor: '#8B5CF6', logo: 'assets/bancos/Artta/artta.svg' },
  'Asaas': { cor: '#2563EB', logo: 'assets/bancos/Asaas IP S.A/header-logo-branco.svg' },
  'Banco Arbi': { cor: '#DB2777', logo: 'assets/bancos/Banco Arbi/bancoArbi_Nome.svg' },
  'Banco BMP': { cor: '#16A34A', logo: 'assets/bancos/Banco BMP/logo_bmp.svg' },
  'Banco BS2': { cor: '#DB2777', logo: 'assets/bancos/Banco BS2 S.A/Banco_BS2.svg' },
  'Banco da Amazônia': { cor: '#00995D', logo: 'assets/bancos/Banco da Amazônia S.A/banco-da-amazonia.svg' },
  'Banco Daycoval': { cor: '#0066B3', logo: 'assets/bancos/Banco Daycoval/logo-Daycoval.svg' },
  'Banco do Brasil': { cor: '#FDDA25', logo: 'assets/bancos/Banco do Brasil S.A/banco-do-brasil-sem-fundo.svg' },
  'Banco do Nordeste': { cor: '#00954D', logo: 'assets/bancos/Banco do Nordeste do Brasil S.A/Logo_BNB.svg' },
  'Banco Industrial': { cor: '#1D4ED8', logo: 'assets/bancos/Banco Industrial do Brasil S.A/BIB-logo.svg' },
  'Banco Mercantil': { cor: '#00A5A0', logo: 'assets/bancos/Banco Mercantil do Brasil S.A/banco-mercantil-novo-branco.svg' },
  'Banco Original': { cor: '#16A34A', logo: 'assets/bancos/Banco Original S.A/banco-original-logo-verde.svg' },
  'Banco Pan': { cor: '#0095DA', logo: 'assets/bancos/Banco Pan/bancoPan.svg' },
  'Banco Paulista': { cor: '#0F4C81', logo: 'assets/bancos/Banco Paulista/banco-paulista.svg' },
  'Banco Pine': { cor: '#F58220', logo: 'assets/bancos/Banco Pine/banco-pine.svg' },
  'Banco Rendimento': { cor: '#F59E0B', logo: 'assets/bancos/Bancos Escuros (logos negativadas)/banco rendimento/banco rendimento logo nova .svg' },
  'Banco Safra': { cor: '#1E63C4', logo: 'assets/bancos/Bancos Escuros (logos negativadas)/banco safra s.a/logo-safra.svg' },
  'Banco Sofisa': { cor: '#2E7D32', logo: 'assets/bancos/Banco Sofisa/logo-banco-sofisa-verde.svg' },
  'Banco Topázio': { cor: '#E0901D', logo: 'assets/bancos/Banco Topazio/logo-banco-topazio.svg' },
  'Banese': { cor: '#0072BC', logo: 'assets/bancos/Banco do Estado do Sergipe/logo banese.svg' },
  'Banestes': { cor: '#00539F', logo: 'assets/bancos/Banco do Estado do Espirito Santo/banestes.svg' },
  'Bank of America': { cor: '#E31837', logo: 'assets/bancos/Bank of America/bankofamerica-logo.svg' },
  'Banpará': { cor: '#0E7C3F', logo: 'assets/bancos/Banco do Estado do Para/banpara-logo-sem-fundo.svg' },
  'Banrisul': { cor: '#005CA9', logo: 'assets/bancos/Banrisul/banrisul-logo-2023.svg' },
  'Bees Bank': { cor: '#F59E0B', logo: 'assets/bancos/Bees Bank/BEESBank_Horizontal.svg' },
  'BK Bank': { cor: '#38BDF8', logo: 'assets/bancos/BK Bank/bkBank.svg' },
  'BMG': { cor: '#EE3F27', logo: 'assets/bancos/Banco BMG/banco-bmg-logo.svg' },
  'BNP Paribas': { cor: '#00835B', logo: 'assets/bancos/BNP Paripas/logo-bnp.svg' },
  'BRB': { cor: '#0EA5E9', logo: 'assets/bancos/BRB - Banco de Brasilia/brb-logo.svg' },
  'BTG Pactual': { cor: '#1D5D96', logo: 'assets/bancos/Bancos Escuros (logos negativadas)/banco btg pacutal/btg-pactual.svg' },
  'BV Votorantim': { cor: '#6D28D9', logo: 'assets/bancos/Banco Votorantim/banco-bv-logo.svg' },
  'C6 Bank': { cor: '#4B5563', logo: 'assets/bancos/Banco C6 S.A/c6 bank- branco.svg' },
  'Caixa': { cor: '#0070AF', logo: 'assets/bancos/Caixa Econômica Federal/caixa-economica-federal-1.svg' },
  'Capitual': { cor: '#0F62FE', logo: 'assets/bancos/Capitual/logo capitual.svg' },
  'Conta Simples': { cor: '#2563EB', logo: 'assets/bancos/Conta Simples Soluções em Pagamentos/conta-simples_logo.svg' },
  'Contbank': { cor: '#F59E0B', logo: 'assets/bancos/Contbank/logo-contbank.svg' },
  'Cora': { cor: '#F04E98', logo: 'assets/bancos/Cora Sociedade Credito Direto S.A/icone-cora-rosa-2500px.svg' },
  'Credisis': { cor: '#0D9488', logo: 'assets/bancos/Credisis/credisis.svg' },
  'Cresol': { cor: '#F26522', logo: 'assets/bancos/Cresol/Icone-original.svg' },
  'Dinheiro / Carteira': { cor: '#10B981', icone: '💵' },
  'Dock': { cor: '#7C3AED', logo: 'assets/bancos/Dock/dock-logo.svg' },
  'DuePay': { cor: '#8B5CF6', logo: 'assets/bancos/DuePay/Duepay.svg' },
  'Efí Bank': { cor: '#F59E0B', logo: 'assets/bancos/Efí - Gerencianet/logo-efi-bank-laranja.svg' },
  'Grafeno': { cor: '#94A3B8', logo: 'assets/bancos/Grafeno/grafeno.svg' },
  'Ifood Pago': { cor: '#EF4444', logo: 'assets/bancos/Ifood Pago/LOGO-IFOOD-PAGO-BRANCO.svg' },
  'InfinitePay': { cor: '#10B981', logo: 'assets/bancos/InfinitePay/InfitePay.svg' },
  'Inter': { cor: '#FF7A00', logo: 'assets/bancos/Banco Inter S.A/inter.svg' },
  'Investimentos': { cor: '#0EA5E9', icone: '📈' },
  'Ip4y': { cor: '#2563EB', logo: 'assets/bancos/Ip4y/logo-blue.svg' },
  'Itaú': { cor: '#EC7000', logo: 'assets/bancos/Itaú Unibanco S.A/itau.svg' },
  'Iugo': { cor: '#8B5CF6', logo: 'assets/bancos/Iugo/Iugo.svg' },
  'Lets Bank': { cor: '#E6007A', logo: 'assets/bancos/Lets Bank S.A/Logo Letsbank.svg' },
  'Linker': { cor: '#0EA5E9', logo: 'assets/bancos/Linker/logo.svg' },
  'MagaluPay': { cor: '#0086FF', logo: 'assets/bancos/MagaluPay/logo-magalupay.svg' },
  'Mercado Pago': { cor: '#009EE3', logo: 'assets/bancos/Mercado Pago/mercado-pago.svg' },
  'ModoBank': { cor: '#F59E0B', logo: 'assets/bancos/ModoBank/logo.svg' },
  'MUFG': { cor: '#DC2626', logo: 'assets/bancos/MUFG/mufg-seeklogo.svg' },
  'Múltiplo Bank': { cor: '#F59E0B', logo: 'assets/bancos/Multiplo Bank/logotipo.svg' },
  'Neon': { cor: '#A3E635', logo: 'assets/bancos/Neon/header-logo-neon.svg' },
  'Nubank': { cor: '#820AD1', logo: 'assets/bancos/Nu Pagamentos S.A/nubank-branco.svg' },
  'Omie.Cash': { cor: '#F97316', logo: 'assets/bancos/Omie.Cash/omie.svg' },
  'Omni': { cor: '#FB7185', logo: 'assets/bancos/Omni/logo-omni.svg' },
  'OrionPay': { cor: '#6366F1', logo: 'assets/bancos/OrionPay/OrionPay.svg' },
  'PagBank': { cor: '#1E6FD9', logo: 'assets/bancos/PagSeguro Internet S.A/logo-pagbank.svg' },
  'PagSeguro': { cor: '#FACC15', logo: 'assets/bancos/PagSeguro Internet S.A/pagseguro.svg' },
  'PayCash': { cor: '#22C55E', logo: 'assets/bancos/PayCash/logo.svg' },
  'PicPay': { cor: '#21C25E', logo: 'assets/bancos/PicPay/Logo-PicPay.svg' },
  'PinBank': { cor: '#0EA5E9', logo: 'assets/bancos/PinBank/pinBank.svg' },
  'Poupança / Cofrinho': { cor: '#F59E0B', icone: '🐷' },
  'Quality Digital': { cor: '#22D3EE', logo: 'assets/bancos/Quality Digital Bank/quality-logo-branco.svg' },
  'RecargaPay': { cor: '#0EA5E9', logo: 'assets/bancos/RecargaPay/RecargaPay.svg' },
  'Sicoob': { cor: '#00AE9D', logo: 'assets/bancos/Sicoob/sicoob-vector-logo.svg' },
  'Sicredi': { cor: '#04984B', logo: 'assets/bancos/Sicredi/logo-svg2.svg' },
  'Sisprime': { cor: '#10B981', logo: 'assets/bancos/Sisprime/logo.svg' },
  'Squid': { cor: '#EC4899', logo: 'assets/bancos/Squid Soluções Financeiras/logo.svg' },
  'StarBank': { cor: '#F59E0B', logo: 'assets/bancos/StarBank/logo.svg' },
  'Stone': { cor: '#17B26A', logo: 'assets/bancos/Stone Pagamentos S.A/stone.svg' },
  'Sulcredi': { cor: '#04984B', logo: 'assets/bancos/Sulcredi/marca.svg' },
  'Transfeera': { cor: '#22C55E', logo: 'assets/bancos/Transfera/transfeera-logo-verde-nova.svg' },
  'Unicred': { cor: '#00954D', logo: 'assets/bancos/Unicred/verde.svg' },
  'Uniprime': { cor: '#00A04F', logo: 'assets/bancos/Uniprime/uniprime.svg' },
  'UzziPay': { cor: '#22C55E', logo: 'assets/bancos/UzziPay/logo-uzzipay-branco-verde.svg' },
  'Will Bank': { cor: '#C0E516', icone: 'W' },
  'Zemo Bank': { cor: '#38BDF8', logo: 'assets/bancos/Zemo Bank/logowhite.svg' }
};

export const CATEGORIA_ICONES = {
  rendimentos_do_trabalho_assalariado: '💼',
  rendimentos_do_trabalho_autonomo_e_prestacao_servicos: '🛠️',
  rendimentos_de_atividade_empresarial: '🏢',
  receita_de_assinatura_saas_recorrente: '🔄',
  investimentos_financeiros: '📈',
  ganhos_de_capital: '💰',
  locacao: '🏠',
  aposentadoria_beneficios_governamentais: '👴',
  bolsas_auxilios_subsidios: '🎓',
  receitas_eventuais: '🎰',
  receitas_digitais_e_conteudo: '📱',
  royalties_licencas_franquias: '📜',
  receitas_financeiras_ativas: '🏦',
  outras_receitas: '🟩',
  moradia: '🏠',
  utilidades_e_servicos: '🔌',
  alimentacao: '🍕',
  transporte: '🚗',
  saude: '🏥',
  seguros: '🛡️',
  educacao: '📚',
  familia_e_dependentes: '👨‍👩‍👧',
  lazer_entretenimento: '🍿',
  cuidados_pessoais: '✨',
  pets: '🐾',
  assinaturas_e_softwares: '🖥️',
  impostos_taxas_e_contribuicoes: '💸',
  servicos_financeiros: '💳',
  investimentos_e_poupanca: '🐷',
  doacoes_contribuicoes: '🤝',
  manutencao_reparos_servicos_domesticos: '🔨',
  compras_e_bens_duraveis: '🛍️',
  parcelamentos_e_financiamentos: '📑',
  multas_penalidades_e_juros: '⚠️',
  despesas_trabalho_empresariais: '🏭',
  outras_despesas: '🟥',
  transferencias: '🔄'
};

function normalizarSlug(v) {
  return String(v === null || v === undefined ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function bancoPreset(nome) {
  const chave = String(nome === null || nome === undefined ? '' : nome).trim();
  if (!chave) return null;
  if (BANCOS[chave]) return BANCOS[chave];

  const alvo = normalizarSlug(chave);
  const achado = Object.keys(BANCOS).find((k) => normalizarSlug(k) === alvo);
  return achado ? BANCOS[achado] : null;
}

export function iconeCategoria(valor) {
  const chave = normalizarSlug(valor);
  return CATEGORIA_ICONES[chave] || '🏷️';
}

export function caminhoLogo(valor) {
  const s = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!s) return '';
  if (/^(https?:)?\/\//i.test(s) || s.indexOf('data:') === 0) return s;

  const rel = s.replace(/^\.?\//, '');
  return '/' + rel.split('/').map((p) => encodeURIComponent(p)).join('/');
}