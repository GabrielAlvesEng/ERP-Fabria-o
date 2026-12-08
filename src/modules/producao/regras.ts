// Regras puras das peças de produção (decisões 149 e 152): Laser chapa, Laser tubo, Dobra e Usinagem, independentes
// entre si, organizadas em lotes por projeto.

export type Setor = 'laser' | 'laser_tubo' | 'dobra' | 'usinagem';
export type StatusPeca = 'rascunho' | 'liberada' | 'concluida' | 'devolvida';

export const SETORES: { id: Setor; rotulo: string; arquivo: string; aceita: string; feito: string; feitos: string }[] = [
  { id: 'laser', rotulo: 'Laser chapa', arquivo: 'DXF ou IGES', aceita: '.dxf,.igs,.iges,.DXF,.IGS,.IGES', feito: 'Cortado', feitos: 'Cortados' },
  { id: 'laser_tubo', rotulo: 'Laser tubo', arquivo: 'DXF, IGES ou STEP', aceita: '.dxf,.igs,.iges,.stp,.step,.DXF,.IGS,.IGES,.STP,.STEP', feito: 'Cortado', feitos: 'Cortados' },
  { id: 'dobra', rotulo: 'Dobra', arquivo: 'PDF', aceita: '.pdf,application/pdf', feito: 'Dobrado', feitos: 'Dobrados' },
  { id: 'usinagem', rotulo: 'Usinagem', arquivo: 'PDF', aceita: '.pdf,application/pdf', feito: 'Usinado', feitos: 'Usinados' },
];
export const infoSetor = (s: Setor) => SETORES.find((x) => x.id === s)!;

export const EXTENSOES: Record<Setor, string[]> = { laser: ['dxf', 'igs', 'iges'], laser_tubo: ['dxf', 'igs', 'iges', 'stp', 'step'], dobra: ['pdf'], usinagem: ['pdf'] };

// Permissão (módulo) de cada setor: o laser tubo usa a do laser (mesma página, aba Tubo).
export const moduloDoSetor = (s: Setor) => (s === 'laser_tubo' ? 'laser' : s);

// Lote enviado não recebe peças novas; aberto recebe e pode ser enviado se todas as peças internas tiverem arquivo.
export function podeEnviarLote(pecas: { destino: string; arquivo_caminho: string | null }[]): { ok: boolean; motivo: string } {
  if (!pecas.length) return { ok: false, motivo: 'O lote está vazio.' };
  const sem = pecas.filter((p) => p.destino === 'interno' && !p.arquivo_caminho).length;
  if (sem) return { ok: false, motivo: `${sem} peça(s) sem arquivo.` };
  return { ok: true, motivo: '' };
}

export function extensao(nome: string): string {
  const i = nome.lastIndexOf('.');
  return i < 0 ? '' : nome.slice(i + 1).toLowerCase();
}
export const arquivoAceito = (setor: Setor, nome: string) => EXTENSOES[setor].includes(extensao(nome));

// Nome do arquivo sem a extensão: "26-01-001 P-01.dxf" → "26-01-001 P-01".
export function codigoDoArquivo(nome: string): string {
  const i = nome.lastIndexOf('.');
  return (i > 0 ? nome.slice(0, i) : nome).trim();
}

// Padrão de nome da Engenharia: 26-04-022-0A-07-007-01-01.dxf
//   26-04-022 = pedido (projeto) · 0A-07-007-01 = modelagem · 01 (último) = quantidade de peças.
// O código da peça fica sem a quantidade (26-04-022-0A-07-007-01). Fora do padrão: nome inteiro e quantidade nula.
export function lerNomePeca(nome: string): { codigo: string; pedido: string | null; quantidade: number | null } {
  const base = codigoDoArquivo(nome).replace(/\s+/g, '');
  const m = /^(\d{2}-\d{2}-\d{3})-((?:[0-9A-Za-z]+-)+)(\d{1,4})$/.exec(base);
  if (!m || Number(m[3]) <= 0) return { codigo: codigoDoArquivo(nome), pedido: null, quantidade: null };
  return { codigo: `${m[1]}-${m[2].slice(0, -1)}`, pedido: m[1], quantidade: Number(m[3]) };
}

const chave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_]+/g, ' ').trim();

// Arquivos arrastados: os que têm o mesmo nome de uma peça (rascunho, devolvida ou na fila) trocam o arquivo dela;
// os outros viram peças novas.
export function casarArquivos<P extends { id: string; codigo: string }>(nomes: string[], pecas: P[]):
  { nome: string; peca: P | null; codigo: string; pedido: string | null; quantidade: number | null }[] {
  const porCodigo = new Map(pecas.map((p) => [chave(p.codigo), p]));
  return nomes.map((nome) => {
    const { codigo, pedido, quantidade } = lerNomePeca(nome);
    return { nome, codigo, pedido, quantidade, peca: porCodigo.get(chave(codigo)) ?? null };
  });
}

export interface PecaResumo {
  status: StatusPeca; destino: 'interno' | 'terceiro'; quantidade: number; feito: number; compras_status: string | null;
}

// Feita: concluída em casa ou recebida do terceiro.
export const pecaFeita = (p: PecaResumo) => (p.destino === 'terceiro' ? p.compras_status === 'recebido' : p.status === 'concluida');

export type Situacao = { rotulo: string; cor: 'cinza' | 'roxo' | 'verde' | 'vermelho' | 'amarelo' | 'azul' };
export function situacao(p: PecaResumo & { revisado?: boolean }, setor: Setor): Situacao {
  if (p.destino === 'terceiro') {
    if (p.compras_status === 'recebido') return { rotulo: 'Recebida do terceiro', cor: 'verde' };
    if (p.compras_status === 'comprado') return { rotulo: 'No terceiro', cor: 'azul' };
    if (p.compras_status === 'cancelado') return { rotulo: 'Cancelada em Compras', cor: 'vermelho' };
    return { rotulo: 'Compras orçando', cor: 'amarelo' };
  }
  if (p.status === 'rascunho') return { rotulo: 'Rascunho', cor: 'cinza' };
  if (p.status === 'devolvida') return { rotulo: 'Devolvida', cor: 'vermelho' };
  if (p.status === 'concluida') return { rotulo: infoSetor(setor).feito, cor: 'verde' };
  if (p.feito > 0) return { rotulo: `Parcial ${fmtQtd(p.feito)}/${fmtQtd(p.quantidade)}`, cor: 'roxo' };
  return { rotulo: p.revisado ? 'Revisado' : 'Na fila', cor: p.revisado ? 'amarelo' : 'roxo' };
}

// Andamento do projeto por setor: feitas / total (sem rascunho).
export function progresso(pecas: PecaResumo[]): { feitas: number; total: number } {
  const validas = pecas.filter((p) => p.status !== 'rascunho');
  return { feitas: validas.filter(pecaFeita).length, total: validas.length };
}

// Espessura em mm para ordenar: '1/2"' → 12,7; '3/16' → 4,76; '1 1/4"' → 31,75; '3,00 mm' → 3; '#14' fica no fim.
export function espessuraMm(txt: string): number {
  const t = txt.trim().toLowerCase().replace(',', '.');
  const m = /(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:\.\d+)?)/.exec(t);
  if (!m) return Number.POSITIVE_INFINITY;
  if (m[1]) return (Number(m[1]) + Number(m[2]) / Number(m[3])) * 25.4; // 1 1/4"
  if (m[4]) return (Number(m[4]) / Number(m[5])) * 25.4;               // 1/2" (fração é sempre polegada)
  const v = Number(m[6]);
  return /["”]|''|pol/.test(t) ? v * 25.4 : v;                          // 1" ou 3 mm
}

// Engenharia: peças do lote em grupos de material e espessura (espessura da menor para a maior).
export function gruposMaterialEspessura<P extends { material: string; espessura: string; codigo: string }>(pecas: P[]): { chave: string; titulo: string; pecas: P[] }[] {
  const grupos = new Map<string, { chave: string; titulo: string; mat: string; mm: number; pecas: P[] }>();
  for (const p of pecas) {
    const k = chave(`${p.material}|${p.espessura}`);
    if (!grupos.has(k)) grupos.set(k, { chave: k, titulo: [p.material || 'Sem material', p.espessura || 'sem espessura'].join(' · '), mat: chave(p.material) || '~', mm: espessuraMm(p.espessura), pecas: [] });
    grupos.get(k)!.pecas.push(p);
  }
  return [...grupos.values()]
    .sort((a, b) => (a.mat === b.mat ? a.mm - b.mm : a.mat === '~' ? 1 : b.mat === '~' ? -1 : a.mat.localeCompare(b.mat, 'pt-BR')))
    .map((g) => ({ chave: g.chave, titulo: g.titulo, pecas: g.pecas.sort((x, y) => x.codigo.localeCompare(y.codigo, 'pt-BR', { numeric: true })) }));
}

export const fmtQtd = (n: number) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

// Agrupamentos da fila do operador.
export type Agrupar = 'material' | 'espessura' | 'projeto';
export function agrupar<P extends { material: string; espessura: string; projeto_codigo: string; projeto_titulo: string; forma: string; lote_nome?: string; lote_numero?: number | null }>(
  pecas: P[], modo: Agrupar,
): { chave: string; titulo: string; pecas: P[] }[] {
  const grupos = new Map<string, { chave: string; titulo: string; mat: string; mm: number; pecas: P[] }>();
  for (const p of pecas) {
    let k: string; let t: string;
    if (modo === 'projeto') {
      k = `${p.projeto_codigo}|${String(p.lote_numero ?? 0).padStart(4, '0')}`;
      t = [p.projeto_codigo, p.lote_nome, p.projeto_titulo].filter(Boolean).join(' · ');
    }
    else if (modo === 'espessura') { k = chave(p.espessura) || '~'; t = p.espessura ? `Espessura ${p.espessura}` : 'Sem espessura'; }
    else {
      const partes = [p.material || 'Sem material', p.espessura].filter(Boolean);
      k = p.material || p.espessura ? chave(`${p.material}|${p.espessura}`) : '~'; t = partes.join(' · ');
    }
    if (!grupos.has(k)) grupos.set(k, { chave: k, titulo: t, mat: modo === 'material' ? chave(p.material) || '\uffff' : '', mm: espessuraMm(p.espessura), pecas: [] });
    grupos.get(k)!.pecas.push(p);
  }
  return [...grupos.values()].sort((a, b) => {
    if (a.chave === '~') return 1;
    if (b.chave === '~') return -1;
    if (modo === 'projeto') return a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true });
    return a.mat === b.mat ? a.mm - b.mm : a.mat.localeCompare(b.mat, 'pt-BR');
  }).map(({ chave: c, titulo, pecas: l }) => ({ chave: c, titulo, pecas: l }));
}
