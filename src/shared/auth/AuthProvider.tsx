import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabase';

type Acao = 'ler' | 'criar' | 'editar' | 'aprovar' | 'excluir' | 'critica';

interface AuthCtx {
  session: Session | null;
  carregando: boolean;
  pode: (modulo: string, acao: Acao) => boolean;
  permissoesProntas: boolean;
  sair: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

// Sessão que o Supabase guardou no navegador (chave sb-<projeto>-auth-token), para abrir o ERP sem internet.
function sessaoGuardada(): Session | null {
  try {
    const chave = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const s = chave ? JSON.parse(localStorage.getItem(chave) ?? 'null') : null;
    return s && s.user && s.access_token ? (s as Session) : null;
  } catch { return null; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      // Decisão 150: sem internet, a sessão vencida não renova; usa a última guardada para o ERP abrir (o operador do
      // munck aponta na obra sem sinal). Quando o sinal volta, o Supabase renova sozinho e avisa pelo onAuthStateChange.
      setSession(data.session ?? (navigator.onLine ? null : sessaoGuardada()));
      setCarregando(false);
    });
    const { data } = supabase.auth.onAuthStateChange((e, s) => setSession(s ?? (e !== 'SIGNED_OUT' && !navigator.onLine ? sessaoGuardada() : null)));
    return () => data.subscription.unsubscribe();
  }, []);

  // A interface só esconde/desabilita; quem garante é o RLS e as RPCs no banco.
  const { data: permissoes = [], isSuccess: permissoesProntas } = useQuery({
    queryKey: ['minhas_permissoes', session?.user.id],
    enabled: Boolean(session),
    queryFn: async () => {
      // Guarda a última lista no aparelho: sem internet, o menu e as telas continuam abrindo (decisão 150).
      const chave = `permissoes:${session?.user.id}`;
      const { data, error } = await supabase.rpc('minhas_permissoes');
      if (error) {
        const guardada = !navigator.onLine || /fetch|network/i.test(error.message) ? localStorage.getItem(chave) : null;
        if (guardada) return JSON.parse(guardada) as { modulo: string; acao: string }[];
        throw error;
      }
      try { localStorage.setItem(chave, JSON.stringify(data ?? [])); } catch { /* sem espaço */ }
      return (data ?? []) as { modulo: string; acao: string }[];
    },
  });

  const pode = (modulo: string, acao: Acao) => permissoes.some((p) => p.modulo === modulo && p.acao === acao);
  const sair = async () => {
    await supabase.auth.signOut();
  };

  return <Ctx.Provider value={{ session, carregando, pode, permissoesProntas, sair }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth fora do AuthProvider');
  return c;
}
