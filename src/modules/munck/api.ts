import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/shared/auth/AuthProvider';
import { supabase } from '@/shared/lib/supabase';
import { ehErroDeRede } from './regras';

// Munck (decisão 150). Gravação só pelas funções munck_* do banco.

function ok<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data as T;
}

export interface Agendamento {
  id: string; empresa_id: string | null; munck_cliente_id: string | null; cliente_nome: string; local: string; data: string; hora: string | null;
  operador_id: string | null; veiculo_id: string | null; descricao: string; status: 'agendado' | 'realizado' | 'cancelado'; cancelado_motivo: string;
}
export interface Apontamento {
  id: string; agendamento_id: string | null; empresa_id: string | null; munck_cliente_id: string | null; cliente_nome: string; local: string; data: string;
  inicio: string | null; fim: string | null; intervalo_min: number; horas: number; descricao: string;
  responsavel_nome: string; responsavel_documento: string; assinatura?: string; assinado_em: string;
  operador_id: string; veiculo_id: string | null; status: 'aberto' | 'fechado' | 'cancelado'; cancelado_motivo: string; pacote_id: string | null; enviado_em: string;
}
export interface Pacote {
  id: string; empresa_id: string | null; cliente_nome: string; horas: number; valor_hora: number; extras: number; extras_descricao: string;
  valor_total: number; criado_em: string; criado_por_nome: string | null; receber_id: string | null; situacao: string; apontamentos: number;
}
export interface Opcao { id: string; nome: string }

const CAMPOS_APONT = 'id, agendamento_id, empresa_id, munck_cliente_id, cliente_nome, local, data, inicio, fim, intervalo_min, horas, descricao, responsavel_nome, responsavel_documento, assinado_em, operador_id, veiculo_id, status, cancelado_motivo, pacote_id, enviado_em';

// Cópia local para o celular sem sinal (clientes, operadores, veículos e agendamentos).
const chaveCache = (uid: string, nome: string) => `munck-cache:${uid}:${nome}`;
function comCache<T>(uid: string | undefined, nome: string, f: () => Promise<T>): () => Promise<T> {
  return async () => {
    try {
      const r = await f();
      if (uid) try { localStorage.setItem(chaveCache(uid, nome), JSON.stringify(r)); } catch { /* cheio */ }
      return r;
    } catch (e) {
      const c = uid && ehErroDeRede(e) ? localStorage.getItem(chaveCache(uid, nome)) : null;
      if (c) return JSON.parse(c) as T;
      throw e;
    }
  };
}

// Clientes do munck (decisão 158): cadastro próprio, separado das Empresas de Vendas. Sem valores (o operador também lê).
export interface ClienteMunck {
  id: string; nome: string; razao_social: string; documento: string; inscricao_estadual: string; contato: string; telefone: string; email: string;
  endereco: string; cidade: string; prazo_dias: number | null; observacoes: string; ativo: boolean;
}
export const useClientesMunck = () => {
  const { session } = useAuth();
  return useQuery({ queryKey: ['munck', 'clientes'], staleTime: 60_000, queryFn: comCache(session?.user.id, 'clientes', async () =>
    ok(await supabase.from('munck_clientes').select('id, nome, razao_social, documento, inscricao_estadual, contato, telefone, email, endereco, cidade, prazo_dias, observacoes, ativo').order('nome')) as ClienteMunck[]) });
};
// Valor da hora por cliente: só quem tem "Munck: aprovar" consegue ler (o banco devolve vazio para os outros).
export interface PrecoCliente { valor_hora: number | null; ajudante_valor_hora: number | null }
export const usePrecosClientes = (ativo = true) => useQuery({ queryKey: ['munck', 'precos'], enabled: ativo, queryFn: async () =>
  new Map((ok(await supabase.from('munck_cliente_precos').select('cliente_id, valor_hora, ajudante_valor_hora')) as { cliente_id: string; valor_hora: number | null; ajudante_valor_hora: number | null }[])
    .map((p) => [p.cliente_id, { valor_hora: p.valor_hora == null ? null : Number(p.valor_hora), ajudante_valor_hora: p.ajudante_valor_hora == null ? null : Number(p.ajudante_valor_hora) }])) });
export const salvarCliente = async (d: Record<string, unknown>) => ok(await supabase.rpc('munck_cliente_salvar', { p_dados: d })) as string;

export const useOperadores = () => {
  const { session } = useAuth();
  return useQuery({ queryKey: ['munck', 'operadores'], staleTime: 5 * 60_000, queryFn: comCache(session?.user.id, 'operadores', async () =>
    ok(await supabase.from('usuarios').select('id, nome').eq('ativo', true).order('nome')) as Opcao[]) });
};
// Só os caminhões munck da Frota (tipo "munck"), não a frota inteira.
export const useVeiculos = () => {
  const { session } = useAuth();
  return useQuery({ queryKey: ['munck', 'caminhoes'], staleTime: 5 * 60_000, queryFn: comCache(session?.user.id, 'caminhoes', async () =>
    (ok(await supabase.from('ref_veiculos').select('id, nome, placa, tipo').eq('ativo', true).eq('tipo', 'munck').order('nome')) as { id: string; nome: string; placa: string; tipo: string }[])
      .map((v) => ({ id: v.id, nome: [v.nome, v.placa].filter(Boolean).join(' · '), tipo: v.tipo }))) });
};
export const useAgendamentos = () => {
  const { session } = useAuth();
  return useQuery({ queryKey: ['munck', 'agendamentos'], queryFn: comCache(session?.user.id, 'agendamentos', async () => {
    const desde = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
    return ok(await supabase.from('munck_agendamentos').select('*').gte('data', desde).order('data').order('hora')) as Agendamento[];
  }) });
};
export const useApontamentos = () => useQuery({ queryKey: ['munck', 'apontamentos'], queryFn: async () =>
  (ok(await supabase.from('munck_apontamentos').select(CAMPOS_APONT).order('data', { ascending: false }).order('enviado_em', { ascending: false }).limit(1000)) as Apontamento[])
    .map((a) => ({ ...a, horas: Number(a.horas) })) });
export const obterApontamento = async (id: string) => {
  const a = ok(await supabase.from('munck_apontamentos').select(`${CAMPOS_APONT}, assinatura`).eq('id', id).single()) as Apontamento;
  return { ...a, horas: Number(a.horas) };
};
export const usePacotes = () => useQuery({ queryKey: ['munck', 'pacotes'], queryFn: async () =>
  (ok(await supabase.rpc('munck_pacotes_listar')) as Pacote[]).map((p) => ({ ...p, horas: Number(p.horas), valor_hora: Number(p.valor_hora), extras: Number(p.extras), valor_total: Number(p.valor_total) })) });
export const usePodeFechar = () => useQuery({ queryKey: ['munck', 'pode-fechar'], staleTime: 5 * 60_000, queryFn: async () => Boolean(ok(await supabase.rpc('munck_pode_fechar'))) });

export const salvarAgendamento = async (d: Record<string, unknown>) => ok(await supabase.rpc('munck_agendar', { p_dados: d })) as string;
export const cancelarAgendamento = async (id: string, motivo: string) => { ok(await supabase.rpc('munck_cancelar_agendamento', { p_id: id, p_motivo: motivo })); };
export const corrigirApontamento = async (id: string, d: Record<string, unknown>) => { ok(await supabase.rpc('munck_corrigir_apontamento', { p_id: id, p_dados: d })); };
export const cancelarApontamento = async (id: string, motivo: string) => { ok(await supabase.rpc('munck_cancelar_apontamento', { p_id: id, p_motivo: motivo })); };
export const fecharPacote = async (ids: string[], d: Record<string, unknown>) => ok(await supabase.rpc('munck_fechar_pacote', { p_ids: ids, p_dados: d })) as string;

// ---- Orçamento do munck (decisão 158): só quem tem "Munck: aprovar" ----
export interface Orcamento {
  id: string; numero: string; cliente_id: string; data: string; validade_dias: number; valor_hora: number; ajudante_valor_hora: number | null;
  local: string; servico: string; previsao: string; observacoes: string; status: 'emitido' | 'aprovado' | 'recusado' | 'cancelado'; criado_em: string;
}
export const useOrcamentos = () => useQuery({ queryKey: ['munck', 'orcamentos'], queryFn: async () =>
  (ok(await supabase.from('munck_orcamentos').select('id, numero, cliente_id, data, validade_dias, valor_hora, ajudante_valor_hora, local, servico, previsao, observacoes, status, criado_em')
    .order('data', { ascending: false }).order('numero', { ascending: false })) as Orcamento[])
    .map((o) => ({ ...o, valor_hora: Number(o.valor_hora), ajudante_valor_hora: o.ajudante_valor_hora == null ? null : Number(o.ajudante_valor_hora) })) });
export const obterOrcamento = async (id: string) => {
  const o = ok(await supabase.from('munck_orcamentos').select('id, numero, cliente_id, data, validade_dias, valor_hora, ajudante_valor_hora, local, servico, previsao, observacoes, status, criado_em').eq('id', id).single()) as Orcamento;
  return { ...o, valor_hora: Number(o.valor_hora), ajudante_valor_hora: o.ajudante_valor_hora == null ? null : Number(o.ajudante_valor_hora) };
};
export const salvarOrcamento = async (d: Record<string, unknown>) => ok(await supabase.rpc('munck_orcamento_salvar', { p_dados: d })) as string;
export const mudarStatusOrcamento = async (id: string, status: Orcamento['status']) => { ok(await supabase.rpc('munck_orcamento_status', { p_id: id, p_status: status })); };

// Modelo do orçamento: dados do equipamento, foto e textos fixos (configuracoes 'munck_orcamento').
export interface LinhaCarga { alcance: number; carga: number }
export interface ModeloOrcamento {
  equipamento: string; guindaste: string; capacidade: string; alcance: string; altura: string; foto_caminho: string;
  tabela_carga: LinhaCarga[];
  servico: string; apontamento: string; ajudante: string; condicoes: string; validade_dias: number;
}
export const MODELO_PADRAO: ModeloOrcamento = {
  equipamento: 'Caminhão Volkswagen Constellation 31.320 6x4 com guindaste articulado PHD 45007',
  // Placa de carga do guindaste (foto do Gabriel, 09/12/2026).
  guindaste: 'PHD 45007, giro de 360°',
  capacidade: '45.000 kg·m (22.500 kg a 2,00 m)',
  alcance: '17,18 m na horizontal (1.000 kg)',
  altura: 'cerca de 20 m',
  foto_caminho: '',
  tabela_carga: [
    { alcance: 2.0, carga: 22500 }, { alcance: 4.2, carga: 10270 }, { alcance: 6.0, carga: 6770 }, { alcance: 7.8, carga: 4720 }, { alcance: 9.6, carga: 3440 },
    { alcance: 11.4, carga: 2570 }, { alcance: 13.23, carga: 1950 }, { alcance: 15.16, carga: 1450 }, { alcance: 17.18, carga: 1000 },
  ],
  servico: 'Locação de caminhão munck com operador habilitado para içamento, movimentação, carga e descarga de equipamentos, estruturas e materiais.\n\nO operador conduz o caminhão e opera o guindaste seguindo as normas de segurança (NR-11 e NR-12). O cliente indica o local, a carga e as condições de acesso; o içamento só é feito com a área isolada e o terreno firme e nivelado para a patola.',
  apontamento: 'As horas são contadas da chegada do caminhão no local até a liberação pelo cliente, descontado o intervalo de almoço. O valor do serviço é a soma das horas assinadas multiplicada pelo valor da hora deste orçamento.',
  ajudante: 'Se o serviço precisar de ajudante (sinaleiro/amarrador), ele é cobrado à parte, por hora, apontado da mesma forma.',
  condicoes: 'Pagamento por depósito ou PIX, conforme o prazo combinado, após a emissão da nota fiscal de serviço.\nO cliente é responsável pela liberação do acesso, pela informação correta do peso da carga e pelos pontos de amarração.\nNão inclui: plano de rigging assinado, ART, licenças de via pública e escolta, quando necessários.',
  validade_dias: 15,
};
export const useModeloOrcamento = () => useQuery({ queryKey: ['munck', 'modelo'], staleTime: 5 * 60_000, queryFn: async () => {
  const r = ok(await supabase.from('configuracoes').select('valor').eq('chave', 'munck_orcamento').maybeSingle()) as { valor: Partial<ModeloOrcamento> } | null;
  return { ...MODELO_PADRAO, ...(r?.valor ?? {}) } as ModeloOrcamento;
} });
export const salvarModelo = async (m: ModeloOrcamento) => { ok(await supabase.rpc('munck_salvar_modelo', { p_valor: m })); };
export async function enviarFotoEquipamento(arquivo: Blob, ext: 'jpg' | 'png' = 'jpg'): Promise<string> {
  const caminho = `equipamento/${novoUuid()}.${ext}`;
  ok(await supabase.storage.from('munck').upload(caminho, arquivo, { contentType: ext === 'png' ? 'image/png' : 'image/jpeg' }));
  return caminho;
}
// Foto do bucket como data URL (para o documento impresso abrir sem login).
export async function fotoComoDataUrl(caminho: string): Promise<string> {
  if (!caminho) return '';
  const { data, error } = await supabase.storage.from('munck').download(caminho);
  if (error || !data) return '';
  return await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(''); r.readAsDataURL(data); });
}
export async function urlFoto(caminho: string): Promise<string> {
  const { data, error } = await supabase.storage.from('munck').createSignedUrl(caminho, 3600);
  if (error) throw error;
  return data.signedUrl;
}
export const useFotosApontamento = (id: string) => useQuery({ queryKey: ['munck', 'fotos', id], queryFn: async () => {
  const lista = ok(await supabase.from('munck_apontamento_fotos').select('id, caminho').eq('apontamento_id', id).order('criado_em')) as { id: string; caminho: string }[];
  if (!lista.length) return [] as { id: string; caminho: string; url: string }[];
  const { data } = await supabase.storage.from('munck').createSignedUrls(lista.map((f) => f.caminho), 3600);
  return lista.map((f, i) => ({ ...f, url: data?.[i]?.signedUrl ?? '' }));
} });
export const novoUuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

// ---- Fila do celular (resposta 3 do Gabriel: obra sem sinal) ----
// O apontamento assinado fica guardado no aparelho até o banco confirmar. Reenviar não duplica (o id vem daqui).
export interface ApontamentoLocal {
  id: string; agendamento_id: string | null; munck_cliente_id: string | null; cliente_nome: string; local: string; data: string;
  inicio: string; fim: string; intervalo_min: number; horas: number; descricao: string; responsavel_nome: string; responsavel_documento: string;
  assinatura: string; assinado_em: string; veiculo_id: string | null; operador_id: string;
  // Fotos do serviço (JPEG reduzido, data URL) que ainda faltam subir. registrado: o apontamento já foi aceito pelo banco.
  fotos?: string[]; registrado?: boolean;
  erro?: string; tentado_em?: string;
}
const chaveFila = (uid: string) => `munck-fila:${uid}`;
export function lerFila(uid: string): ApontamentoLocal[] {
  try { return JSON.parse(localStorage.getItem(chaveFila(uid)) ?? '[]') as ApontamentoLocal[]; } catch { return []; }
}
function gravarFila(uid: string, f: ApontamentoLocal[]) {
  localStorage.setItem(chaveFila(uid), JSON.stringify(f));
  window.dispatchEvent(new CustomEvent('munck-fila'));
}
export function guardarNaFila(uid: string, a: ApontamentoLocal) { gravarFila(uid, [...lerFila(uid).filter((x) => x.id !== a.id), a]); }

// Nome estável da foto (para reenviar sem duplicar): um resumo simples do conteúdo.
function fotoId(d: string): string {
  let h1 = 0x811c9dc5, h2 = 0;
  for (let i = 0; i < d.length; i += 7) { const c = d.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = (h2 * 31 + c) >>> 0; }
  return `${h1.toString(16)}${h2.toString(16)}${d.length.toString(16)}`;
}
function dataUrlParaBlob(d: string): Blob {
  const [cab, b64] = d.split(',');
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: /data:([^;]+)/.exec(cab)?.[1] ?? 'image/jpeg' });
}

let enviando = false;
// Tenta mandar tudo o que está guardado. Erro de rede: fica para depois. Erro do banco: fica com a mensagem.
export async function enviarFila(uid: string): Promise<{ enviados: number; pendentes: number }> {
  if (enviando) return { enviados: 0, pendentes: lerFila(uid).length };
  enviando = true;
  let enviados = 0;
  try {
    for (const a of lerFila(uid)) {
      const { erro: _e, tentado_em: _t, fotos = [], registrado, ...dados } = a;
      if (!registrado) {
        const { error } = await supabase.rpc('munck_registrar_apontamento', { p_dados: dados });
        if (error) {
          if (ehErroDeRede(error)) break;
          gravarFila(uid, lerFila(uid).map((x) => (x.id === a.id ? { ...x, erro: error.message, tentado_em: new Date().toISOString() } : x)));
          continue;
        }
        gravarFila(uid, lerFila(uid).map((x) => (x.id === a.id ? { ...x, registrado: true, erro: undefined } : x)));
      }
      // Fotos: uma por vez; a que subiu sai da fila. Repetir não duplica (o caminho é fixo).
      let parou = false;
      for (let i = 0; i < fotos.length; i++) {
        const caminho = `apontamentos/${a.id}/${fotoId(fotos[i])}.jpg`;
        const up = await supabase.storage.from('munck').upload(caminho, dataUrlParaBlob(fotos[i]), { contentType: 'image/jpeg' });
        if (up.error && !/exist|duplicate/i.test(up.error.message)) { parou = true; break; }
        const { error } = await supabase.rpc('munck_foto_registrar', { p_apontamento: a.id, p_caminho: caminho });
        if (error) { parou = true; break; }
        gravarFila(uid, lerFila(uid).map((x) => (x.id === a.id ? { ...x, fotos: (x.fotos ?? []).filter((f) => f !== fotos[i]) } : x)));
      }
      if (parou) { if (!navigator.onLine) break; continue; }
      gravarFila(uid, lerFila(uid).filter((x) => x.id !== a.id)); enviados++;
    }
  } catch (e) {
    if (!ehErroDeRede(e)) console.warn('fila munck', e);
  } finally { enviando = false; }
  return { enviados, pendentes: lerFila(uid).length };
}

// Fila do usuário logado: atualiza sozinha, envia ao voltar o sinal e a cada 30 s.
export function useFilaMunck() {
  const { session } = useAuth();
  const uid = session?.user.id ?? '';
  const qc = useQueryClient();
  const [fila, setFila] = useState<ApontamentoLocal[]>(() => (uid ? lerFila(uid) : []));
  const [enviandoAgora, setEnviandoAgora] = useState(false);
  const enviar = useCallback(async () => {
    if (!uid || !lerFila(uid).length) return;
    setEnviandoAgora(true);
    const r = await enviarFila(uid);
    setEnviandoAgora(false);
    if (r.enviados) await qc.invalidateQueries({ queryKey: ['munck'] });
  }, [uid, qc]);
  useEffect(() => {
    if (!uid) return;
    const ler = () => setFila(lerFila(uid));
    ler();
    window.addEventListener('munck-fila', ler);
    window.addEventListener('storage', ler);
    window.addEventListener('online', enviar);
    const t = window.setInterval(enviar, 30_000);
    void enviar();
    return () => { window.removeEventListener('munck-fila', ler); window.removeEventListener('storage', ler); window.removeEventListener('online', enviar); window.clearInterval(t); };
  }, [uid, enviar]);
  return { fila, enviar, enviando: enviandoAgora, uid };
}

export const reabrirPacote = async (id: string, motivo: string) => { ok(await supabase.rpc('munck_reabrir_pacote', { p_id: id, p_motivo: motivo })); };
// Apontamentos de um pacote (para o documento do fechamento), com a assinatura.
export const apontamentosDoPacote = async (pacote: string) =>
  (ok(await supabase.from('munck_apontamentos').select(`${CAMPOS_APONT}, assinatura`).eq('pacote_id', pacote).order('data')) as Apontamento[]).map((a) => ({ ...a, horas: Number(a.horas) }));
export const apontamentosComAssinatura = async (ids: string[]) =>
  (ok(await supabase.from('munck_apontamentos').select(`${CAMPOS_APONT}, assinatura`).in('id', ids).order('data')) as Apontamento[]).map((a) => ({ ...a, horas: Number(a.horas) }));
