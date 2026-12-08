import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabase';
import { montarZip } from '@/shared/lib/zip';
import type { Setor, StatusPeca } from './regras';

// Peças de produção (decisão 149). Leitura por prod_pecas_listar (traz projeto e a situação em Compras);
// a Engenharia cria e edita os dados direto na tabela; situação e quantidade feita só pelas funções prod_*.

function ok<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data as T;
}

export interface Peca {
  id: string; projeto_id: string; projeto_codigo: string; projeto_titulo: string; cliente: string; setor: Setor;
  codigo: string; descricao: string; material: string; espessura: string; forma: string;
  quantidade: number; feito: number; prioridade: 'normal' | 'urgente'; necessario_em: string | null; observacoes: string;
  arquivo_caminho: string | null; arquivo_nome: string; revisao: number; status: StatusPeca; destino: 'interno' | 'terceiro';
  revisado: boolean; devolvida_motivo: string; requisicao_id: string | null; compras_status: string | null;
  liberada_em: string | null; concluida_em: string | null; criado_em: string;
  lote_id: string | null; lote_nome: string; lote_numero: number | null;
}

// Lotes (decisão 152): a Engenharia junta as peças do projeto num lote e envia o lote inteiro para a produção.
export interface Lote { id: string; projeto_id: string; numero: number; nome: string; status: 'aberto' | 'enviado'; observacoes: string; prazo: string | null; enviado_em: string | null; criado_em: string }
export async function listarLotes(projeto: string): Promise<Lote[]> {
  return (ok(await supabase.from('prod_lotes').select('id, projeto_id, numero, nome, status, observacoes, prazo, enviado_em, criado_em')
    .eq('projeto_id', projeto).is('excluido_em', null).order('numero')) as Lote[]) ?? [];
}
export const useLotesProjeto = (projeto: string) => useQuery({ queryKey: ['producao', 'lotes', projeto], queryFn: () => listarLotes(projeto) });
export const criarLote = async (projeto: string, nome?: string) => ok(await supabase.rpc('prod_criar_lote', { p_projeto: projeto, p_nome: nome ?? null })) as string;
export const salvarLote = async (lote: string, nome: string, prazo: string | null) => { ok(await supabase.rpc('prod_salvar_lote', { p_lote: lote, p_nome: nome, p_prazo: prazo })); };
export const excluirLote = async (lote: string) => { ok(await supabase.rpc('prod_excluir_lote', { p_lote: lote })); };
export const enviarLote = async (lote: string) => ok(await supabase.rpc('prod_enviar_lote', { p_lote: lote })) as number;
export type DadosPeca = Partial<Pick<Peca, 'codigo' | 'descricao' | 'material' | 'espessura' | 'forma' | 'quantidade' | 'prioridade' | 'necessario_em' | 'observacoes'>>;

const normalizar = (r: Peca): Peca => ({ ...r, quantidade: Number(r.quantidade), feito: Number(r.feito) });

export async function listarPecas(setor: Setor | null, projeto: string | null): Promise<Peca[]> {
  const r = ok(await supabase.rpc('prod_pecas_listar', { p_setor: setor, p_projeto: projeto })) as Peca[];
  return (r ?? []).map(normalizar);
}
export const usePecasSetor = (setor: Setor) => useQuery({ queryKey: ['producao', 'setor', setor], queryFn: () => listarPecas(setor, null), refetchInterval: 60_000 });
export const usePecasProjeto = (projeto: string) => useQuery({ queryKey: ['producao', 'projeto', projeto], queryFn: () => listarPecas(null, projeto) });

export async function criarPeca(projeto: string, lote: string, setor: Setor, dados: DadosPeca): Promise<string> {
  const r = ok(await supabase.from('prod_pecas').insert({ projeto_id: projeto, lote_id: lote, setor, ...dados }).select('id').single()) as { id: string };
  return r.id;
}
export const editarPeca = async (id: string, dados: DadosPeca) => { ok(await supabase.from('prod_pecas').update(dados).eq('id', id)); };
export const excluirPeca = async (id: string) => { ok(await supabase.from('prod_pecas').update({ excluido_em: new Date().toISOString() }).eq('id', id)); };

// Tipo enviado ao Storage pela extensão (o navegador costuma mandar DXF/IGES sem tipo ou com um tipo qualquer).
function tipoDoArquivo(nome: string): string {
  const ext = nome.slice(nome.lastIndexOf('.') + 1).toLowerCase();
  return ext === 'pdf' ? 'application/pdf' : ext === 'dxf' ? 'application/dxf' : ext === 'igs' || ext === 'iges' ? 'model/iges'
    : ext === 'stp' || ext === 'step' ? 'model/step' : 'application/octet-stream';
}

// Arquivo da peça: bucket 'engenharia', pasta producao/<id da peça>/.
export async function enviarArquivo(pecaId: string, arquivo: File): Promise<void> {
  const nome = arquivo.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_');
  const caminho = `producao/${pecaId}/${Date.now()}_${nome}`;
  const { error } = await supabase.storage.from('engenharia').upload(caminho, arquivo, { contentType: tipoDoArquivo(arquivo.name) });
  if (error) throw error;
  ok(await supabase.rpc('prod_registrar_arquivo', { p_peca: pecaId, p_caminho: caminho, p_nome: arquivo.name }));
}

export const liberarPecas = async (ids: string[]) => ok(await supabase.rpc('prod_liberar', { p_ids: ids })) as number;
export const terceirizarPecas = async (ids: string[], obs: string) => ok(await supabase.rpc('prod_terceirizar', { p_ids: ids, p_observacoes: obs })) as number;
export const apontarPeca = async (id: string, qtd: number) => { ok(await supabase.rpc('prod_apontar', { p_peca: id, p_quantidade: qtd })); };
export const reabrirPeca = async (id: string) => { ok(await supabase.rpc('prod_reabrir', { p_peca: id })); };
export const devolverPeca = async (id: string, motivo: string) => { ok(await supabase.rpc('prod_devolver', { p_peca: id, p_motivo: motivo })); };

export async function urlArquivo(caminho: string, baixarComo?: string): Promise<string> {
  const { data, error } = await supabase.storage.from('engenharia').createSignedUrl(caminho, 600, baixarComo ? { download: baixarComo } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

export async function abrirArquivo(p: Pick<Peca, 'arquivo_caminho' | 'arquivo_nome'>, baixar = false) {
  if (!p.arquivo_caminho) return;
  const janela = baixar ? null : window.open('', '_blank');
  const url = await urlArquivo(p.arquivo_caminho, baixar ? p.arquivo_nome || undefined : undefined);
  if (janela) janela.location.href = url; else window.location.href = url;
}

// "Baixar todos" de um grupo: um .zip com os arquivos (nome original).
export async function baixarZip(pecas: Peca[], nomeZip: string) {
  const arquivos = [];
  for (const p of pecas) {
    if (!p.arquivo_caminho) continue;
    const { data, error } = await supabase.storage.from('engenharia').download(p.arquivo_caminho);
    if (error) throw error;
    arquivos.push({ nome: p.arquivo_nome || p.arquivo_caminho.split('/').pop()!, dados: new Uint8Array(await data.arrayBuffer()) });
  }
  const url = URL.createObjectURL(montarZip(arquivos));
  const a = document.createElement('a');
  a.href = url; a.download = `${nomeZip.replace(/[\\/:*?"<>|]+/g, '_')}.zip`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
