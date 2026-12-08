// Regras puras das peças de produção (decisões 149 e 152): Laser chapa, Laser tubo, Dobra e Usinagem, independentes
// entre si, organizadas em lotes por projeto.

export type Setor = 'laser' | 'laser_tubo' | 'dobra' | 'usinagem';
export type StatusPeca = 'rascunho' | 'liberada' | 'concluida' | 'devolvida';

// medida: o que vai na coluna "espessura" (no laser tubo é a especificação do tubo ou perfil).
export const SETORES: { id: Setor; rotulo: string; arquivo: string; aceita: string; feito: string; feitos: string; medida: string; exemploMedida: string }[] = [
  { id: 'laser', rotulo: 'Laser chapa', arquivo: 'DXF', aceita: '.dxf,.DXF', feito: 'Cortado', feitos: 'Cortados', medida: 'Espessura', exemploMedida: '1/2" ou 3 mm' },
  { id: 'laser_tubo', rotulo: 'Laser tubo', arquivo: 'IGES', aceita: '.igs,.iges,.IGS,.IGES', feito: 'Cortado', feitos: 'Cortados', medida: 'Tubo / perfil', exemploMedida: 'Tubo redondo 1.1/2" x 2,00' },
  { id: 'dobra', rotulo: 'Dobra', arquivo: 'PDF', aceita: '.pdf,application/pdf', feito: 'Dobrado', feitos: 'Dobrados', medida: 'Espessura', exemploMedida: '3/16" ou 5 mm' },
  { id: 'usinagem', rotulo: 'Usinagem', arquivo: 'PDF', aceita: '.pdf,application/pdf', feito: 'Usinado', feitos: 'Usinados', medida: 'Medida', exemploMedida: 'Ø 2" x 150 mm' },
];
export const infoSetor = (s: Setor) => SETORES.find((x) => x.id === s)!;

export const EXTENSOES: Record<Setor, string[]> = { laser: ['dxf'], laser_tubo: ['igs', 'iges'], dobra: ['pdf'], usinagem: ['pdf'] };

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

// Nome do arquivo (Gabriel, 08/12): o código da peça é o nome inteiro, quantidade incluída, ex.: 26-04-022-0A-07-007-01-01.
//   26-04-022 = pedido (projeto) e, em qualquer código, o último pedaço depois do "-" é a quantidade de peças.
// "base" é o código sem a quantidade: serve para achar a mesma peça quando o arquivo volta com outra quantidade.
export function lerNomePeca(nome: string): { codigo: string; base: string; pedido: string | null; quantidade: number | null } {
  const codigo = codigoDoArquivo(nome).replace(/\s+/g, '');
  const pedido = /^(\d{2}-\d{2}-\d{3})(?:-|$)/.exec(codigo)?.[1] ?? null;
  const m = /^(.+)-(\d{1,4})$/.exec(codigo);
  if (!m || Number(m[2]) <= 0) return { codigo, base: codigo, pedido, quantidade: null };
  return { codigo, base: m[1], pedido, quantidade: Number(m[2]) };
}
// Código da peça sem a quantidade (mesma regra do nome do arquivo).
export const baseDoCodigo = (codigo: string) => lerNomePeca(`${codigo}.x`).base;

const chave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_]+/g, '').trim();

// Arquivos arrastados: os que têm o mesmo nome de uma peça (rascunho, devolvida ou na fila) trocam o arquivo dela;
// os outros viram peças novas.
export function casarArquivos<P extends { id: string; codigo: string }>(nomes: string[], pecas: P[]):
  { nome: string; peca: P | null; codigo: string; pedido: string | null; quantidade: number | null }[] {
  const porBase = new Map(pecas.map((p) => [chave(baseDoCodigo(p.codigo)), p]));
  return nomes.map((nome) => {
    const { codigo, base, pedido, quantidade } = lerNomePeca(nome);
    return { nome, codigo, pedido, quantidade, peca: porBase.get(chave(base)) ?? null };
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
// Sugestões de tubo e perfil para o laser tubo.
export const PERFIS_TUBO = ['Tubo redondo', 'Tubo quadrado', 'Tubo retangular', 'Viga "U"', 'Viga "I"', 'Viga "W"', 'Cantoneira', 'Barra chata', 'Metalon'];

export function espessuraMm(txt: string): number {
  const t = txt.trim().toLowerCase().replace(',', '.');
  if (/^[a-zà-ú]/i.test(t) && !/^#/.test(t)) return Number.NaN; // especificação de tubo/perfil: ordena pelo texto
  const m = /(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:\.\d+)?)/.exec(t);
  if (!m) return Number.POSITIVE_INFINITY;
  if (m[1]) return (Number(m[1]) + Number(m[2]) / Number(m[3])) * 25.4; // 1 1/4"
  if (m[4]) return (Number(m[4]) / Number(m[5])) * 25.4;               // 1/2" (fração é sempre polegada)
  const v = Number(m[6]);
  return /["”]|''|pol/.test(t) ? v * 25.4 : v;                          // 1" ou 3 mm
}

// Medida em mm quando dá (menor primeiro); texto (tubo/perfil) em ordem alfabética com números.
function compararMedida(a: number, b: number, ta: string, tb: string): number {
  if (Number.isNaN(a) || Number.isNaN(b)) return ta.localeCompare(tb, 'pt-BR', { numeric: true });
  return a - b;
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
    .sort((a, b) => (a.mat === b.mat ? compararMedida(a.mm, b.mm, a.titulo, b.titulo) : a.mat === '~' ? 1 : b.mat === '~' ? -1 : a.mat.localeCompare(b.mat, 'pt-BR')))
    .map((g) => ({ chave: g.chave, titulo: g.titulo, pecas: g.pecas.sort((x, y) => x.codigo.localeCompare(y.codigo, 'pt-BR', { numeric: true })) }));
}

// Fila do operador: dentro de cada bloco, as peças separadas pelo que o bloco não mostra (decisão 156).
// Bloco de material/espessura → separa por projeto, lote e cliente; bloco de projeto → separa por material e espessura.
export function subgrupos<P extends { material: string; espessura: string; codigo: string; projeto_codigo: string; projeto_titulo: string; cliente: string; lote_nome?: string; lote_numero?: number | null; necessario_em: string | null }>(
  pecas: P[], modo: Agrupar,
): { chave: string; titulo: string; detalhe: string; prazo: string | null; pecas: P[] }[] {
  if (modo === 'projeto') return gruposMaterialEspessura(pecas).map((g) => ({ ...g, detalhe: '', prazo: null }));
  const grupos = new Map<string, { chave: string; titulo: string; detalhe: string; prazo: string | null; pecas: P[] }>();
  for (const p of pecas) {
    const k = `${p.projeto_codigo}|${String(p.lote_numero ?? 0).padStart(4, '0')}`;
    if (!grupos.has(k)) grupos.set(k, { chave: k, titulo: [p.projeto_codigo, p.lote_nome].filter(Boolean).join(' · '), detalhe: p.cliente || p.projeto_titulo, prazo: p.necessario_em, pecas: [] });
    const g = grupos.get(k)!;
    if (p.necessario_em && (!g.prazo || p.necessario_em < g.prazo)) g.prazo = p.necessario_em;
    g.pecas.push(p);
  }
  return [...grupos.values()].sort((a, b) => a.chave.localeCompare(b.chave, 'pt-BR', { numeric: true }))
    .map((g) => ({ ...g, pecas: g.pecas.sort((x, y) => x.codigo.localeCompare(y.codigo, 'pt-BR', { numeric: true })) }));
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
    return a.mat === b.mat ? compararMedida(a.mm, b.mm, a.titulo, b.titulo) : a.mat.localeCompare(b.mat, 'pt-BR');
  }).map(({ chave: c, titulo, pecas: l }) => ({ chave: c, titulo, pecas: l }));
}
