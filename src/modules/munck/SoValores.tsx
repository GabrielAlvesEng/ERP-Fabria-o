import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Aviso, EsqueletoTabela } from '@/shared/ui';
import { usePodeFechar } from './api';

// Tudo que envolve valor no munck (orçamento, clientes com valor da hora, fechamento) só para quem tem a permissão
// individual "Munck: aprovar" (decisão 158): Gabriel, Pedro, Caio e Fabiano. O banco também bloqueia.
export function SoValores({ children }: { children: ReactNode }) {
  const { data: pode, isLoading } = usePodeFechar();
  if (isLoading) return <EsqueletoTabela />;
  if (!pode) return <Aviso tipo="info"><span className="inline-flex items-center gap-1.5"><Lock size={14} /> Esta parte do munck tem valores e é só para Gabriel, Pedro, Caio e Fabiano (permissão "Munck: aprovar").</span></Aviso>;
  return <>{children}</>;
}
