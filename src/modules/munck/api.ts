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
  id: string; empresa_id: string | null; cliente_nome: string; local: string; data: string; hora: string | null;
  operador_id: string | null; veiculo_id: string | null; descricao: string; status: 'agendado' | 'realizado' | 'cancelado'; cancelado_motivo: string;
}
export interface Apontamento {
  id: string; agendamento_id: string | null; empresa_id: string | null; cliente_nome: string; local: string; data: string;
  inicio: string | null; fim: string | null; intervalo_min: number; horas: number; descricao: string;
  responsavel_nome: string; responsavel_documento: string; assinatura?: string; assinado_em: string;
  operador_id: string; veiculo_id: string | null; status: 'aberto' | 'fechado' | 'cancelado'; cancelado_motivo: string; pacote_id: string | null; enviado_em: string;
}
export interface Pacote {
  id: string; empresa_id: string | null; cliente_nome: string; horas: number; valor_hora: number; extras: number; extras_descricao: string;
  valor_total: number; criado_em: string; criado_por_nome: string | null; receber_id: string | null; situacao: string; apontamentos: number;
}
export interface Opcao { id: string; nome: string }

const CAMPOS_APONT = 'id, agendamento_id, empresa_id, cliente_nome, local, data, inicio, fim, intervalo_min, horas, descricao, responsavel_nome, responsavel_documento, assinado_em, operador_id, veiculo_id, status, cancelado_motivo, pacote_id, enviado_em';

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

export const useEmpresasMunck = () => {
  const { session } = useAuth();
  return useQuery({ queryKey: ['munck', 'empresas'], staleTime: 5 * 60_000, queryFn: comCache(session?.user.id, 'empresas', async () =>
    (ok(await supabase.from('empresas').select('id, nome_fantasia').order('nome_fantasia')) as { id: string; nome_fantasia: string }[]).map((e) => ({ id: e.id, nome: e.nome_fantasia }))) });
};
export const useOperadores = () => {
  const { session } = useAuth();
  return useQuery({ queryKey: ['munck', 'operadores'], staleTime: 5 * 60_000, queryFn: comCache(session?.user.id, 'operadores', async () =>
    ok(await supabase.from('usuarios').select('id, nome').eq('ativo', true).order('nome')) as Opcao[]) });
};
export const useVeiculos = () => {
  const { session } = useAuth();
  return useQuery({ queryKey: ['munck', 'veiculos'], staleTime: 5 * 60_000, queryFn: comCache(session?.user.id, 'veiculos', async () =>
    (ok(await supabase.from('ref_veiculos').select('id, nome, placa, tipo').eq('ativo', true).order('nome')) as { id: string; nome: string; placa: string; tipo: string }[])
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
export const useValores = () => useQuery({ queryKey: ['munck', 'valores'], queryFn: async () =>
  new Map((ok(await supabase.from('munck_valores').select('empresa_id, valor_hora')) as { empresa_id: string; valor_hora: number }[]).map((v) => [v.empresa_id, Number(v.valor_hora)])) });
export const usePodeFechar = () => useQuery({ queryKey: ['munck', 'pode-fechar'], staleTime: 5 * 60_000, queryFn: async () => Boolean(ok(await supabase.rpc('munck_pode_fechar'))) });

export const salvarAgendamento = async (d: Record<string, unknown>) => ok(await supabase.rpc('munck_agendar', { p_dados: d })) as string;
export const cancelarAgendamento = async (id: string, motivo: string) => { ok(await supabase.rpc('munck_cancelar_agendamento', { p_id: id, p_motivo: motivo })); };
export const corrigirApontamento = async (id: string, d: Record<string, unknown>) => { ok(await supabase.rpc('munck_corrigir_apontamento', { p_id: id, p_dados: d })); };
export const cancelarApontamento = async (id: string, motivo: string) => { ok(await supabase.rpc('munck_cancelar_apontamento', { p_id: id, p_motivo: motivo })); };
export const definirValor = async (empresa: string, valor: number) => { ok(await supabase.rpc('munck_definir_valor', { p_empresa: empresa, p_valor: valor })); };
export const fecharPacote = async (ids: string[], d: Record<string, unknown>) => ok(await supabase.rpc('munck_fechar_pacote', { p_ids: ids, p_dados: d })) as string;

// ---- Fila do celular (resposta 3 do Gabriel: obra sem sinal) ----
// O apontamento assinado fica guardado no aparelho até o banco confirmar. Reenviar não duplica (o id vem daqui).
export interface ApontamentoLocal {
  id: string; agendamento_id: string | null; empresa_id: string | null; cliente_nome: string; local: string; data: string;
  inicio: string; fim: string; intervalo_min: number; horas: number; descricao: string; responsavel_nome: string; responsavel_documento: string;
  assinatura: string; assinado_em: string; veiculo_id: string | null;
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

let enviando = false;
// Tenta mandar tudo o que está guardado. Erro de rede: fica para depois. Erro do banco: fica com a mensagem.
export async function enviarFila(uid: string): Promise<{ enviados: number; pendentes: number }> {
  if (enviando) return { enviados: 0, pendentes: lerFila(uid).length };
  enviando = true;
  let enviados = 0;
  try {
    for (const a of lerFila(uid)) {
      const { erro: _e, tentado_em: _t, ...dados } = a;
      const { error } = await supabase.rpc('munck_registrar_apontamento', { p_dados: dados });
      if (!error) { gravarFila(uid, lerFila(uid).filter((x) => x.id !== a.id)); enviados++; continue; }
      if (ehErroDeRede(error)) break;
      gravarFila(uid, lerFila(uid).map((x) => (x.id === a.id ? { ...x, erro: error.message, tentado_em: new Date().toISOString() } : x)));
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
