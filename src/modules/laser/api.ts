import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabase';
import type { TipoCorte, Valores } from './regras';

// Laser para clientes de fora (decisão 160). Gravação só pelas funções laser_* do banco.

function ok<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data as T;
}
const numeros = (v: Record<string, unknown> | null | undefined): Valores =>
  Object.fromEntries(Object.entries(v ?? {}).map(([k, x]) => [k, x == null || x === '' ? null : Number(x)])) as Valores;

export const usePodeValoresLaser = () => useQuery({ queryKey: ['laser', 'pode-valores'], staleTime: 5 * 60_000,
  queryFn: async () => Boolean(ok(await supabase.rpc('laser_pode_valores'))) });

// ---- Clientes (cadastro próprio do laser, separado do munck e das Empresas) ----
export interface ClienteLaser {
  id: string; nome: string; razao_social: string; documento: string; inscricao_estadual: string; contato: string; telefone: string; email: string;
  endereco: string; cidade: string; prazo_dias: number | null; observacoes: string; ativo: boolean;
}
export const useClientesLaser = () => useQuery({ queryKey: ['laser', 'clientes'], staleTime: 60_000, queryFn: async () =>
  ok(await supabase.from('laser_clientes').select('id, nome, razao_social, documento, inscricao_estadual, contato, telefone, email, endereco, cidade, prazo_dias, observacoes, ativo').order('nome')) as ClienteLaser[] });
export const usePrecosLaser = (ativo = true) => useQuery({ queryKey: ['laser', 'precos'], enabled: ativo, queryFn: async () =>
  new Map((ok(await supabase.from('laser_cliente_precos').select('cliente_id, valores')) as { cliente_id: string; valores: Record<string, unknown> }[])
    .map((p) => [p.cliente_id, numeros(p.valores)])) });
export const salvarClienteLaser = async (d: Record<string, unknown>) => ok(await supabase.rpc('laser_cliente_salvar', { p_dados: d })) as string;

// ---- Orçamentos ----
export interface OrcamentoLaser {
  id: string; numero: string; cliente_id: string; data: string; validade_dias: number; valores: Valores;
  servico: string; previsao: string; observacoes: string; status: 'emitido' | 'aprovado' | 'recusado' | 'cancelado'; criado_em: string;
}
const CAMPOS_ORC = 'id, numero, cliente_id, data, validade_dias, valores, servico, previsao, observacoes, status, criado_em';
const orc = (o: OrcamentoLaser) => ({ ...o, valores: numeros(o.valores as Record<string, unknown>) });
export const useOrcamentosLaser = () => useQuery({ queryKey: ['laser', 'orcamentos'], queryFn: async () =>
  (ok(await supabase.from('laser_orcamentos').select(CAMPOS_ORC).order('data', { ascending: false }).order('numero', { ascending: false })) as OrcamentoLaser[]).map(orc) });
export const obterOrcamentoLaser = async (id: string) => orc(ok(await supabase.from('laser_orcamentos').select(CAMPOS_ORC).eq('id', id).single()) as OrcamentoLaser);
export const salvarOrcamentoLaser = async (d: Record<string, unknown>) => ok(await supabase.rpc('laser_orcamento_salvar', { p_dados: d })) as string;
export const statusOrcamentoLaser = async (id: string, status: OrcamentoLaser['status']) => { ok(await supabase.rpc('laser_orcamento_status', { p_id: id, p_status: status })); };

// Modelo do orçamento (configuracoes 'laser_orcamento'): máquina, foto e textos fixos.
export interface ModeloLaser {
  equipamento: string; mesa: string; potencia: string; chapas: string; tubos: string; cabecote: string; foto_caminho: string;
  servico: string; cobranca: string; material: string; arquivos: string; condicoes: string; validade_dias: number;
}
export const MODELO_LASER_PADRAO: ModeloLaser = {
  equipamento: 'Máquina de corte a laser fibra Rohmes, para chapas e tubos',
  mesa: '1.500 x 3.000 mm',
  potencia: '6.000 W (laser fibra)',
  chapas: 'Inox de 0 a 16 mm (com ou sem nitrogênio) e carbono de 0 a 25 mm (com oxigênio acima de 5 mm)',
  tubos: 'Tubo redondo, tubo quadrado, perfil "U" e cantoneira, em inox e carbono, de 0 a 16 mm',
  cabecote: 'Perfis de até 350 mm',
  foto_caminho: '',
  servico: 'Corte a laser de chapas, tubos e perfis a partir do desenho do cliente. O corte é feito na nossa máquina, por operador treinado, com o gás certo para cada material: o nitrogênio deixa o inox com a borda limpa e sem oxidação; o oxigênio corta o carbono mais grosso.',
  cobranca: 'Cobramos a hora de máquina trabalhando no corte do seu pedido, com o valor da tabela para o material e o gás. O mínimo é de 1 hora por pedido: até 1 hora, cobra 1 hora; acima disso, o tempo real (ex.: 1h20 cobra 1h20).',
  material: 'Se preferir, fornecemos o material. Nesse caso cobramos o peso do material usado no corte, pelo valor do kg informado neste orçamento.',
  arquivos: 'Mande os desenhos em DXF para chapa e em IGES (ou STEP) para tubos e perfis, em escala 1:1 e em milímetros, com a quantidade de cada peça.',
  condicoes: 'Pagamento por depósito ou PIX, conforme o prazo combinado, após a emissão da nota fiscal de serviço.\nO prazo de entrega é combinado no recebimento dos arquivos, conforme a fila da máquina.\nMaterial do cliente: entregue na Fabriaço, com a identificação do pedido.',
  validade_dias: 15,
};
export const useModeloLaser = () => useQuery({ queryKey: ['laser', 'modelo'], staleTime: 5 * 60_000, queryFn: async () => {
  const r = ok(await supabase.from('configuracoes').select('valor').eq('chave', 'laser_orcamento').maybeSingle()) as { valor: Partial<ModeloLaser> } | null;
  return { ...MODELO_LASER_PADRAO, ...(r?.valor ?? {}) } as ModeloLaser;
} });
export const salvarModeloLaser = async (m: ModeloLaser) => { ok(await supabase.rpc('laser_salvar_modelo', { p_valor: m })); };
export async function enviarFotoMaquina(arquivo: Blob, ext: 'jpg' | 'png'): Promise<string> {
  const caminho = `maquina/${novoUuid()}.${ext}`;
  ok(await supabase.storage.from('laser').upload(caminho, arquivo, { contentType: ext === 'png' ? 'image/png' : 'image/jpeg' }));
  return caminho;
}
export async function fotoMaquinaDataUrl(caminho: string): Promise<string> {
  if (!caminho) return '';
  const { data, error } = await supabase.storage.from('laser').download(caminho);
  if (error || !data) return '';
  return await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(''); r.readAsDataURL(data); });
}
export async function urlLaser(caminho: string, baixarComo?: string): Promise<string> {
  const { data, error } = await supabase.storage.from('laser').createSignedUrl(caminho, 600, baixarComo ? { download: baixarComo } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

// ---- Serviços dos clientes na fila do laser (sem valores: o operador lê) ----
export interface ServicoLaser {
  id: string; numero: string; cliente_id: string; descricao: string; forma: 'chapa' | 'tubo'; tipo_corte: TipoCorte; espessura: string; material_nosso: boolean;
  prazo: string | null; observacoes: string; status: 'fila' | 'cortando' | 'cortado' | 'fechado' | 'cancelado'; minutos: number; cronometro_inicio: string | null;
  operador_id: string | null; cortado_em: string | null; cancelado_motivo: string; pacote_id: string | null; criado_em: string;
}
export interface ArquivoLaser { id: string; servico_id: string; nome: string; caminho: string }
export const useServicosLaser = () => useQuery({ queryKey: ['laser', 'servicos'], refetchInterval: 60_000, queryFn: async () =>
  ok(await supabase.from('laser_servicos').select('id, numero, cliente_id, descricao, forma, tipo_corte, espessura, material_nosso, prazo, observacoes, status, minutos, cronometro_inicio, operador_id, cortado_em, cancelado_motivo, pacote_id, criado_em')
    .order('criado_em', { ascending: false }).limit(1000)) as ServicoLaser[] });
export const servicosPorIds = async (ids: string[]) =>
  ok(await supabase.from('laser_servicos').select('id, numero, cliente_id, descricao, forma, tipo_corte, espessura, material_nosso, prazo, observacoes, status, minutos, cronometro_inicio, operador_id, cortado_em, cancelado_motivo, pacote_id, criado_em').in('id', ids)) as ServicoLaser[];
export const useArquivosLaser = () => useQuery({ queryKey: ['laser', 'arquivos'], queryFn: async () =>
  ok(await supabase.from('laser_servico_arquivos').select('id, servico_id, nome, caminho').order('nome')) as ArquivoLaser[] });
export const useUsuarios = () => useQuery({ queryKey: ['laser', 'usuarios'], staleTime: 5 * 60_000, queryFn: async () =>
  ok(await supabase.from('usuarios').select('id, nome').order('nome')) as { id: string; nome: string }[] });

export const salvarServico = async (d: Record<string, unknown>) => ok(await supabase.rpc('laser_servico_salvar', { p_dados: d })) as string;
export const tempoServico = async (id: string, acao: 'iniciar' | 'pausar' | 'concluir' | 'voltar', minutos?: number) => {
  ok(await supabase.rpc('laser_servico_tempo', { p_id: id, p_acao: acao, p_minutos: minutos ?? null }));
};
export const cancelarServico = async (id: string, motivo: string) => { ok(await supabase.rpc('laser_servico_cancelar', { p_id: id, p_motivo: motivo })); };

const tipoArquivo = (nome: string, tipo: string) => {
  if (tipo === 'application/pdf' || /^image\/(png|jpeg|webp)$/.test(tipo)) return tipo;
  return /\.pdf$/i.test(nome) ? 'application/pdf' : 'application/octet-stream';
};
// DXF, IGES, STEP ou PDF do cliente: vai para servicos/<id>/ e fica registrado no serviço.
export async function enviarArquivoServico(servico: string, a: File) {
  const seguro = a.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_');
  const caminho = `servicos/${servico}/${novoUuid().slice(0, 8)}-${seguro}`;
  ok(await supabase.storage.from('laser').upload(caminho, a, { contentType: tipoArquivo(a.name, a.type) }));
  ok(await supabase.rpc('laser_servico_arquivo', { p_servico: servico, p_nome: a.name, p_caminho: caminho }));
}
export async function baixarArquivo(a: ArquivoLaser) {
  window.location.href = await urlLaser(a.caminho, a.nome);
}

// ---- Fechamento ----
export interface PacoteLaser {
  id: string; cliente_id: string; cliente_nome: string; valores: Valores; minutos_cobrados: number; valor_corte: number; valor_material: number;
  extras: number; extras_descricao: string; valor_total: number; criado_em: string; criado_por_nome: string | null; receber_id: string | null; situacao: string; servicos: number;
}
export interface ItemPacote { servico_id: string; minutos: number; minutos_cobrados: number; valor_hora: number; kg: number; valor_kg: number; valor: number }
export const usePacotesLaser = () => useQuery({ queryKey: ['laser', 'pacotes'], queryFn: async () =>
  (ok(await supabase.rpc('laser_pacotes_listar')) as PacoteLaser[]).map((p) => ({ ...p, valores: numeros(p.valores as Record<string, unknown>),
    valor_corte: Number(p.valor_corte), valor_material: Number(p.valor_material), extras: Number(p.extras), valor_total: Number(p.valor_total) })) });
export const itensDoPacote = async (pacote: string) =>
  (ok(await supabase.from('laser_pacote_itens').select('servico_id, minutos, minutos_cobrados, valor_hora, kg, valor_kg, valor').eq('pacote_id', pacote)) as ItemPacote[])
    .map((i) => ({ ...i, valor_hora: Number(i.valor_hora), kg: Number(i.kg), valor_kg: Number(i.valor_kg), valor: Number(i.valor) }));
export const fecharPacoteLaser = async (ids: string[], d: Record<string, unknown>) => ok(await supabase.rpc('laser_fechar_pacote', { p_ids: ids, p_dados: d })) as string;
export const reabrirPacoteLaser = async (id: string, motivo: string) => { ok(await supabase.rpc('laser_reabrir_pacote', { p_id: id, p_motivo: motivo })); };

export const novoUuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
