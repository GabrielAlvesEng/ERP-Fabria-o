import { Briefcase, Cylinder, FileText, HandCoins, RectangleHorizontal, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { AbasModulo } from '@/shared/ui/AbasModulo';
import { Aviso, EsqueletoTabela } from '@/shared/ui';
import { usePodeValoresLaser } from './api';

// Abas do Laser: filas da Engenharia (Chapa, Tubo) e o serviço para clientes de fora (decisão 160).
// Orçamentos, Clientes e Fechamento têm valores: só "Laser: aprovar" (Gabriel, Pedro, Caio, Guilherme e Fabiano).
const abas = [
  { to: '/laser', rotulo: 'Chapa', icone: RectangleHorizontal, end: true },
  { to: '/laser/tubo', rotulo: 'Tubo', icone: Cylinder },
  { to: '/laser/servicos', rotulo: 'Serviços de clientes', icone: Briefcase },
];
const abasValores = [
  { to: '/laser/orcamentos', rotulo: 'Orçamentos', icone: FileText },
  { to: '/laser/clientes', rotulo: 'Clientes', icone: Users },
  { to: '/laser/fechamento', rotulo: 'Fechamento', icone: HandCoins },
];

export function LaserLayout() {
  const { data: valores = false } = usePodeValoresLaser();
  return <AbasModulo abas={valores ? [...abas, ...abasValores] : abas} />;
}

export function SoValoresLaser({ children }: { children: ReactNode }) {
  const { data: pode, isLoading } = usePodeValoresLaser();
  if (isLoading) return <EsqueletoTabela />;
  if (!pode) return <Aviso tipo="info"><span className="inline-flex items-center gap-1.5"><Lock size={14} /> Esta parte do laser tem valores e é só para quem tem a permissão "Laser: aprovar".</span></Aviso>;
  return <>{children}</>;
}
