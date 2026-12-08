import { supabase } from '@/shared/lib/supabase';
import type { Celula, FormaRecebimento, StatusNota, StatusPedido, TipoNota } from './regras';

// À receber (decisão 147). Leitura pelas tabelas (RLS financeiro.ler); toda mudança pelas funções fin_* do banco.

function ok<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data as T;
}

export interface Nota {
  id: string; receber_id: string; tipo: TipoNota; status: StatusNota; descricao: string; valor_servico: number; iss_retido: boolean;
  iss_aliquota: number; iss_valor: number; retencoes_federais: number; valor_liquido: number; vencimento: string | null; numero: string;
  chave_acesso: string; emitida_em: string | null; competencia: string | null; mensagem: string; pdf_caminho: string | null; xml_caminho: string | null;
  recebido: number; recebido_em: string | null; observacao: string; cancelado_motivo: string; criado_em: string;
  tomador: { nome?: string; cnpj?: string };
  envio_pendente: boolean; enviada_cliente_em: string | null; envio_obs: string; envio_comprovante: string | null;
}
export interface Pedido {
  id: string; origem: 'proposta' | 'avulso'; proposta_id: string | null; empresa_id: string | null; cliente_nome: string; cliente_cnpj: string;
  proposta_codigo: string; titulo: string; pedido_cliente: string; valor_total: number; material_cliente: number; prazo_dias: number | null; status: StatusPedido;
  cancelado_motivo: string; criado_em: string; fin_notas: Nota[];
}
export interface Recebimento {
  id: string; nota_id: string; data: string; valor: number; forma: FormaRecebimento; comprovante_caminho: string | null; observacao: string;
  lancado_em: string; estornado_em: string | null; estorno_motivo: string; lancador?: { nome: string } | null;
}
export interface EventoReceber { id: string; tipo: string; descricao: string; criado_em: string; usuarios?: { nome: string } | null }
export type FormaEnvio = 'portal' | 'email' | 'outro';
export interface ClienteFaturamento {
  empresa_id: string; retem_iss: boolean; iss_aliquota: number; prazo_dias: number | null; email_nf: string; observacoes: string;
  envio_forma: FormaEnvio | null; envio_portal_url: string; envio_instrucao: string;
}
export interface MaterialCliente {
  id: string; receber_id: string; descricao: string; valor: number; fornecedor: string; referencia: string; data: string | null;
  arquivo_caminho: string | null; criado_em: string; desfeito_em: string | null; desfeito_motivo: string;
}
export type NotaComPedido = Nota & { fin_receber: Pick<Pedido, 'id' | 'cliente_nome' | 'proposta_codigo' | 'pedido_cliente' | 'titulo' | 'origem' | 'empresa_id'> };

const PEDIDO = '*, fin_notas(*)';
export const listarPedidos = async (): Promise<Pedido[]> => ok(await supabase.from('fin_receber').select(PEDIDO).order('criado_em', { ascending: false }));
export const obterPedido = async (id: string): Promise<Pedido> => ok(await supabase.from('fin_receber').select(PEDIDO).eq('id', id).single());
export const listarNotas = async (): Promise<NotaComPedido[]> =>
  ok(await supabase.from('fin_notas').select('*, fin_receber(id, cliente_nome, proposta_codigo, pedido_cliente, titulo, origem, empresa_id)').order('criado_em', { ascending: false }));
export const listarRecebimentos = async (notas: string[]): Promise<Recebimento[]> => notas.length === 0 ? [] :
  ok(await supabase.from('fin_recebimentos').select('*, lancador:usuarios!fin_recebimentos_lancado_por_fkey(nome)').in('nota_id', notas).order('data'));
export const listarEventosPedido = async (id: string): Promise<EventoReceber[]> =>
  ok(await supabase.from('fin_receber_eventos').select('*, usuarios(nome)').eq('receber_id', id).order('criado_em', { ascending: false }));

export const listarEmpresas = async (): Promise<{ id: string; razao_social: string; cnpj: string | null }[]> =>
  ok(await supabase.from('empresas').select('id, razao_social, cnpj').is('excluido_em', null).order('razao_social'));
export const listarClientesFaturamento = async (): Promise<ClienteFaturamento[]> => ok(await supabase.from('clientes_faturamento').select('*'));
export async function salvarClienteFaturamento(d: ClienteFaturamento): Promise<void> {
  ok(await supabase.from('clientes_faturamento').upsert(d, { onConflict: 'empresa_id' }));
}

export async function obterDadosBancarios(): Promise<string> {
  const r = ok<{ valor: unknown } | null>(await supabase.from('configuracoes').select('valor').eq('chave', 'financeiro_dados_bancarios').maybeSingle());
  return typeof r?.valor === 'string' ? r.valor : '';
}
export async function definirDadosBancarios(texto: string): Promise<void> {
  ok(await supabase.rpc('fin_definir_dados_bancarios', { p_texto: texto }));
}

// ---------- Ações ----------
export const faturar = async (pedido: string, dados: Record<string, unknown>): Promise<string> =>
  ok(await supabase.rpc('fin_faturar', { p_receber: pedido, p_dados: dados }));
export const criarAvulso = async (dados: Record<string, unknown>): Promise<string> => ok(await supabase.rpc('fin_criar_avulso', { p_dados: dados }));
export async function editarPedido(pedido: string, dados: Record<string, unknown>): Promise<void> {
  ok(await supabase.rpc('fin_editar_receber', { p_receber: pedido, p_dados: dados }));
}
export async function cancelarNota(nota: string, motivo: string): Promise<void> {
  ok(await supabase.rpc('fin_cancelar_nota', { p_nota: nota, p_motivo: motivo }));
}
export async function estornarRecebimento(id: string, motivo: string): Promise<void> {
  ok(await supabase.rpc('fin_estornar_recebimento', { p_id: id, p_motivo: motivo }));
}
export async function definirPrazoPedido(proposta: string, dias: number | null): Promise<void> {
  ok(await supabase.rpc('fin_definir_prazo_pedido', { p_proposta: proposta, p_dias: dias }));
}

// Arquivos no bucket privado "financeiro", pasta receber/<pedido>/.
export async function enviarArquivoPedido(pedido: string, arquivo: File | Blob, nome: string): Promise<string> {
  const limpo = nome.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(-80);
  const caminho = `receber/${pedido}/${crypto.randomUUID()}-${limpo}`;
  ok(await supabase.storage.from('financeiro').upload(caminho, arquivo, { contentType: arquivo.type || 'application/octet-stream' }));
  return caminho;
}

export async function registrarNf(nota: Nota, dados: Record<string, unknown>, pdf: File | null, xml: File | null): Promise<void> {
  const pdf_caminho = pdf ? await enviarArquivoPedido(nota.receber_id, pdf, pdf.name) : nota.pdf_caminho;
  const xml_caminho = xml ? await enviarArquivoPedido(nota.receber_id, xml, xml.name) : nota.xml_caminho;
  ok(await supabase.rpc('fin_registrar_nf', { p_nota: nota.id, p_dados: { ...dados, pdf_caminho, xml_caminho } }));
}

export async function registrarRecebimento(nota: Nota, d: { data: string; valor: number; forma: FormaRecebimento; observacao: string; comprovante: File | null }): Promise<void> {
  const caminho = d.comprovante ? await enviarArquivoPedido(nota.receber_id, d.comprovante, d.comprovante.name) : null;
  ok(await supabase.rpc('fin_registrar_recebimento', {
    p_nota: nota.id, p_data: d.data, p_valor: d.valor, p_forma: d.forma, p_comprovante: caminho, p_obs: d.observacao,
  }));
}

// Lê as células de texto da 1ª página do PDF (para a DANFSe). O leitor de PDF só é carregado quando precisa.
export async function lerCelulasPdf(arquivo: File): Promise<Celula[]> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
  const conteudo = await (await doc.getPage(1)).getTextContent();
  return conteudo.items.flatMap((i) => ('str' in i ? [{ x: i.transform[4] as number, y: i.transform[5] as number, s: i.str }] : []));
}

// Vendas (Kanban): só a porcentagem faturada e recebida de cada proposta aprovada, sem valores (decisão 147).
export const listarFaturamentoVendas = async (): Promise<{ proposta_id: string; faturado_pct: number; recebido_pct: number }[]> =>
  ok(await supabase.rpc('vendas_faturamento'));

export const listarRecebimentosDesde = async (desde: string): Promise<{ valor: number; data: string }[]> =>
  ok(await supabase.from('fin_recebimentos').select('valor, data').gte('data', desde).is('estornado_em', null));

// ---------- Material comprado pelo cliente (decisão 154) ----------
export const listarMateriais = async (pedido: string): Promise<MaterialCliente[]> =>
  ok(await supabase.from('fin_materiais_cliente').select('*').eq('receber_id', pedido).order('criado_em'));
export async function lancarMaterial(pedido: string, d: Record<string, unknown>, arquivo: File | null): Promise<void> {
  const arquivo_caminho = arquivo ? await enviarArquivoPedido(pedido, arquivo, arquivo.name) : null;
  ok(await supabase.rpc('fin_material_lancar', { p_receber: pedido, p_dados: { ...d, arquivo_caminho } }));
}
export async function desfazerMaterial(id: string, motivo: string): Promise<void> {
  ok(await supabase.rpc('fin_material_desfazer', { p_id: id, p_motivo: motivo }));
}

// ---------- Envio da NF ao cliente (decisão 154) ----------
export async function marcarNfEnviada(nota: Nota, d: { data: string; obs: string }, comprovante: File | null): Promise<void> {
  const caminho = comprovante ? await enviarArquivoPedido(nota.receber_id, comprovante, comprovante.name) : null;
  ok(await supabase.rpc('fin_marcar_nf_enviada', { p_nota: nota.id, p_dados: { ...d, comprovante: caminho } }));
}
export async function desmarcarNfEnviada(nota: string): Promise<void> {
  ok(await supabase.rpc('fin_desmarcar_nf_enviada', { p_nota: nota }));
}

