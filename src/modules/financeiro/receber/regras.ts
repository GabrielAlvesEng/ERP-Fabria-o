// Financeiro → À receber (decisão 147, docs/PLANEJAMENTO_FINANCEIRO_RECEBER.md): regras puras, sem banco.
import { dataBR, formatarCNPJ, moeda } from '@/shared/lib/formato';
import { diasEntre } from '../regras';
export { somarDias } from '../regras';

export type StatusPedido = 'aberto' | 'concluido' | 'cancelado';
export type TipoNota = 'nfse' | 'recibo';
export type StatusNota = 'solicitada' | 'emitida' | 'cancelada';
export type FormaRecebimento = 'pix' | 'boleto' | 'transferencia' | 'deposito' | 'cheque' | 'dinheiro' | 'outro';

// Situação da cobrança de uma nota: calculada pela data e pelo que já foi recebido.
export type SituacaoNota = 'solicitada' | 'a_receber' | 'em_breve' | 'vencida' | 'parcial' | 'recebida' | 'cancelada';

export const ROTULO_FORMA_REC: Record<FormaRecebimento, string> = {
  pix: 'PIX', boleto: 'Boleto', transferencia: 'Transferência', deposito: 'Depósito', cheque: 'Cheque', dinheiro: 'Dinheiro', outro: 'Outro',
};
export const ROTULO_SITUACAO: Record<SituacaoNota, string> = {
  solicitada: 'Aguardando o escritório', a_receber: 'A receber', em_breve: 'Vence em breve', vencida: 'Vencida',
  parcial: 'Recebida em parte', recebida: 'Recebida', cancelada: 'Cancelada',
};
export const COR_SITUACAO: Record<SituacaoNota, string> = {
  solicitada: 'bg-slate-100 text-slate-700 dark:bg-marinho-700 dark:text-slate-200',
  a_receber: 'bg-marinho-50 text-marinho-500 dark:bg-marinho-500/40 dark:text-slate-100',
  em_breve: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200',
  vencida: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-200',
  parcial: 'bg-roxo-50 text-roxo-700 dark:bg-roxo-500/20 dark:text-roxo-100',
  recebida: 'bg-petroleo-50 text-petroleo-600 dark:bg-petroleo-600/30 dark:text-teal-100',
  cancelada: 'bg-slate-100 text-slate-500 line-through dark:bg-marinho-700 dark:text-slate-400',
};

export interface NotaBase {
  tipo: TipoNota; status: StatusNota; valor_servico: number; valor_liquido: number; recebido: number; vencimento: string | null;
}
export interface PedidoBase { valor_total: number; material_cliente?: number; status: StatusPedido }

const r2 = (v: number) => Math.round(v * 100) / 100;
export const falta = (n: NotaBase) => r2(Number(n.valor_liquido) - Number(n.recebido));

export function situacaoNota(n: NotaBase, hoje: string, diasAviso = 7): SituacaoNota {
  if (n.status === 'cancelada') return 'cancelada';
  if (n.status === 'solicitada') return 'solicitada';
  if (falta(n) <= 0.005) return 'recebida';
  if (n.vencimento && n.vencimento < hoje) return 'vencida';
  if (n.vencimento && diasEntre(hoje, n.vencimento) <= diasAviso) return 'em_breve';
  return Number(n.recebido) > 0 ? 'parcial' : 'a_receber';
}

// Resumo de um pedido: o que já foi faturado (notas emitidas), o que está pedido ao escritório, o saldo e o recebido.
export function resumoPedido(p: PedidoBase, notas: NotaBase[]) {
  const vivas = notas.filter((n) => n.status !== 'cancelada');
  const emitidas = vivas.filter((n) => n.status === 'emitida');
  const soma = (l: NotaBase[], f: (n: NotaBase) => number) => r2(l.reduce((s, n) => s + Number(f(n)), 0));
  const faturado = soma(emitidas, (n) => n.valor_servico);
  const solicitado = soma(vivas.filter((n) => n.status === 'solicitada'), (n) => n.valor_servico);
  const recebido = soma(emitidas, (n) => n.recebido);
  const aReceber = soma(emitidas, (n) => falta(n));
  const aprovado = Number(p.valor_total);
  const material = Number(p.material_cliente ?? 0);
  const total = r2(Math.max(0, aprovado - material)); // valor que a Fabriaço fatura (aprovado − material do cliente)
  return {
    aprovado, material, total, faturado, solicitado, recebido, aReceber,
    saldoFaturar: r2(Math.max(0, total - faturado - solicitado)),
    pctFaturado: total > 0 ? Math.min(100, Math.round((faturado / total) * 1000) / 10) : 0,
    retido: r2(soma(emitidas, (n) => n.valor_servico) - soma(emitidas, (n) => n.valor_liquido)),
  };
}

// Mensagem para o grupo do escritório (opção 1): para quem, valor, descrição, prazo de pagamento e pedido.
export interface DadosMensagem {
  cliente: string; cnpj: string; descricao: string; valor: number;
  vencimento: string | null; prazoDias: number | null; dadosBancarios: string;
}
// Modelo pedido pelo Gabriel (08/12/2026). Pedido e "parcial" vão na descrição; ISS e retenções o escritório decide.
export function montarMensagem(d: DadosMensagem): string {
  const linhas = [
    'Emitir NFS-e – Fabriaço',
    `Tomador: ${d.cliente}${d.cnpj ? ` – CNPJ ${formatarCNPJ(d.cnpj)}` : ''}`,
    `Descrição: ${d.descricao}`,
    `Valor: ${moeda(d.valor)}`,
    `Vencimento: ${d.vencimento ? dataBR(d.vencimento) : 'a combinar'}${d.prazoDias != null ? ` (${d.prazoDias} dias)` : ''}`,
    d.dadosBancarios ? `Dados bancários: ${d.dadosBancarios}` : '',
  ];
  return linhas.filter(Boolean).join('\n').replace(/\u00a0/g, ' ');
}

// Descrição sugerida, no formato que o escritório já usa: "PEDIDO 1.234.567 SERVIÇO PRESTADO Parcial ...".
export function descricaoSugerida(pedidoCliente: string, titulo: string, parcial: boolean): string {
  return [pedidoCliente && `PEDIDO ${pedidoCliente}`, 'SERVIÇO PRESTADO', parcial ? 'Parcial' : '', titulo].filter(Boolean).join(' ').trim();
}

// ---------- Leitura da DANFSe (PDF do Emissor Nacional) ----------
// Recebe as células de texto do PDF (posição x, y e texto) e procura cada rótulo com o valor logo abaixo, na mesma coluna.
export interface Celula { x: number; y: number; s: string }
export interface NfLida {
  numero?: string; chave_acesso?: string; competencia?: string; emitida_em?: string; dps_numero?: string; dps_serie?: string;
  tomador_cnpj?: string; tomador_nome?: string; descricao?: string; pedido?: string; vencimento?: string;
  valor_servico?: number; iss_aliquota?: number; iss_retido?: boolean; iss_valor?: number; retencoes_federais?: number; valor_liquido?: number;
}

const brParaIso = (s: string | undefined) => {
  const m = s?.match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
  if (!m) return undefined;
  const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
};
const valorBR = (s: string | undefined): number | undefined => {
  if (!s) return undefined;
  const t = s.replace(/R\$|%/g, '').trim();
  if (!t || t === '-') return 0;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

export function lerDanfse(celulas: Celula[]): NfLida {
  const cel = celulas.map((c) => ({ ...c, s: c.s.trim() })).filter((c) => c.s);
  const abaixo = (rotulo: string, normal = (s: string) => s.toUpperCase()) => {
    const r = cel.find((c) => normal(c.s) === normal(rotulo));
    if (!r) return undefined;
    return cel.filter((c) => Math.abs(c.x - r.x) <= 4 && c.y < r.y && r.y - c.y <= 14).sort((a, b) => b.y - a.y)[0]?.s;
  };
  const tudo = cel.map((c) => c.s).join(' ');
  const out: NfLida = {};
  out.chave_acesso = tudo.match(/\b\d{50}\b/)?.[0];
  out.numero = abaixo('NÚMERO DA NFS-e')?.match(/\d+/)?.[0];
  out.competencia = brParaIso(abaixo('COMPETÊNCIA DA NFS-e'));
  out.emitida_em = brParaIso(abaixo('DATA E HORA DA EMISSÃO DA NFS-e'));
  out.dps_numero = abaixo('NÚMERO DA DPS')?.match(/\d+/)?.[0];
  out.dps_serie = abaixo('SÉRIE DA DPS')?.match(/\d+/)?.[0];
  // Tomador: o bloco começa no rótulo "TOMADOR / ADQUIRENTE"; o CNPJ e o nome vêm nas linhas logo abaixo.
  const tom = cel.find((c) => c.s.toUpperCase() === 'TOMADOR / ADQUIRENTE');
  if (tom) {
    const bloco = cel.filter((c) => c.y <= tom.y + 2 && c.y >= tom.y - 40);
    out.tomador_cnpj = bloco.map((c) => c.s.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2}/)?.[0]).find(Boolean)?.replace(/\D/g, '');
    const rotNome = bloco.find((c) => c.s === 'Nome / Nome Empresarial');
    if (rotNome) out.tomador_nome = cel.filter((c) => Math.abs(c.x - rotNome.x) <= 4 && c.y < rotNome.y && rotNome.y - c.y <= 14)[0]?.s;
  }
  out.descricao = abaixo('Descrição do Serviço');
  out.pedido = out.descricao?.match(/PEDIDO\s*N?[º°.]?\s*([\d./-]+)/i)?.[1]?.replace(/[.-]$/, '');
  out.vencimento = brParaIso(out.descricao?.match(/VENC(?:IMENTO|TO)?\.?:?\s*(\d{2}\/\d{2}\/\d{2,4})/i)?.[1]);
  out.valor_servico = valorBR(abaixo('VALOR DA OPERAÇÃO / SERVIÇO'));
  out.iss_aliquota = valorBR(abaixo('Alíquota Aplicada'));
  const retencao = abaixo('Retenção do ISSQN');
  out.iss_retido = retencao ? /retido/i.test(retencao) && !/não/i.test(retencao) : undefined;
  const issApurado = valorBR(abaixo('ISSQN Apurado'));
  out.iss_valor = out.iss_retido === false ? 0 : issApurado;
  const fed = ['IRRF', 'Contribuição Previdenciária - Retida', 'Contribuições Sociais - Retidas'].map((r) => valorBR(abaixo(r)) ?? 0);
  out.retencoes_federais = Math.round(fed.reduce((a, b) => a + b, 0) * 100) / 100;
  out.valor_liquido = valorBR(abaixo('VALOR LÍQUIDO DA NFS-e'));
  return out;
}

// Diferenças entre o que foi pedido ao escritório e o que veio na nota (aviso antes de salvar).
export function conferirNf(lida: NfLida, esperado: { valor: number; cnpj: string }): string[] {
  const avisos: string[] = [];
  if (lida.valor_servico != null && Math.abs(lida.valor_servico - esperado.valor) > 0.005) {
    avisos.push(`O valor da nota (${moeda(lida.valor_servico)}) é diferente do solicitado (${moeda(esperado.valor)}).`);
  }
  if (lida.tomador_cnpj && esperado.cnpj && lida.tomador_cnpj !== esperado.cnpj.replace(/\D/g, '')) {
    avisos.push(`O CNPJ do tomador na nota (${formatarCNPJ(lida.tomador_cnpj)}) não é o do cliente do pedido (${formatarCNPJ(esperado.cnpj)}).`);
  }
  if (lida.valor_servico != null && lida.valor_liquido != null && lida.iss_valor != null) {
    const calc = Math.round((lida.valor_servico - lida.iss_valor - (lida.retencoes_federais ?? 0)) * 100) / 100;
    if (Math.abs(calc - lida.valor_liquido) > 0.02) avisos.push('O valor líquido lido não fecha com o valor menos as retenções. Confira.');
  }
  return avisos;
}

// Valor por extenso, para o recibo ("mil duzentos e trinta e quatro reais e cinquenta e seis centavos").
const UN = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CEM = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
function ate999(n: number): string {
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100), r = n % 100, d = Math.floor(r / 10), u = r % 10;
  const resto = r < 20 ? UN[r] : [DEZ[d], UN[u]].filter(Boolean).join(' e ');
  return [CEM[c], resto].filter(Boolean).join(' e ');
}
function inteiroPorExtenso(n: number): string {
  if (n === 0) return 'zero';
  const grupos: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 1000)) grupos.push(x % 1000);
  const nomes: [string, string][] = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões']];
  const partes = grupos.map((g, i) => {
    if (!g) return '';
    if (i === 1 && g === 1) return 'mil';
    return [ate999(g), g === 1 ? nomes[i][0] : nomes[i][1]].filter(Boolean).join(' ');
  });
  const usados = partes.map((p, i) => ({ p, g: grupos[i] })).filter((x) => x.p).reverse();
  return usados.map((x, k) => {
    const ultimo = k === usados.length - 1;
    return (k > 0 && ultimo && (x.g < 100 || x.g % 100 === 0) ? 'e ' : '') + x.p;
  }).join(' ').replace(/ e e /g, ' e ');
}
export function porExtenso(valor: number): string {
  const centavosTotais = Math.round(valor * 100);
  const reais = Math.floor(centavosTotais / 100), cent = centavosTotais % 100;
  const milhoes = reais >= 1_000_000 && reais % 1_000_000 === 0;
  const parteReais = reais ? `${inteiroPorExtenso(reais)}${milhoes ? ' de' : ''} ${reais === 1 ? 'real' : 'reais'}` : '';
  const parteCent = cent ? `${inteiroPorExtenso(cent)} ${cent === 1 ? 'centavo' : 'centavos'}` : '';
  return [parteReais, parteCent].filter(Boolean).join(' e ') || 'zero reais';
}

// ---------- Envio da NF ao cliente (decisão 154) ----------
export const ROTULO_ENVIO: Record<'portal' | 'email' | 'outro', string> = { portal: 'Portal do cliente', email: 'E-mail', outro: 'Outro' };

// E-mail pronto para o cliente: assunto e texto. O PDF da NF vai anexado à mão.
export function emailNf(d: { numero: string; pedidoCliente: string; cliente: string; valor: number; vencimento: string | null; descricao: string }) {
  const assunto = ['NFS-e ' + d.numero, 'Fabriaço', d.pedidoCliente && 'Pedido ' + d.pedidoCliente].filter(Boolean).join(' – ');
  const corpo = [
    'Prezados,', '',
    `Segue em anexo a NFS-e nº ${d.numero}${d.pedidoCliente ? `, referente ao pedido ${d.pedidoCliente}` : ''}.`, '',
    `Descrição: ${d.descricao}`,
    `Valor: ${moeda(d.valor).replace(/\u00a0/g, ' ')}`,
    d.vencimento ? `Vencimento: ${dataBR(d.vencimento)}` : '',
    '', 'Atenciosamente,', 'Fabriaço Brasil',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  return { assunto, corpo };
}

