import { CalendarDays, ClipboardList, FileText, HandCoins, PenLine, Users } from 'lucide-react';
import { AbasModulo } from '@/shared/ui/AbasModulo';
import { usePodeFechar } from './api';

// Abas do Munck (decisões 150 e 158). Orçamentos, Clientes e Fechamento (valores) só para "Munck: aprovar".
const abas = [
  { to: '/munck', rotulo: 'Agenda', icone: CalendarDays, end: true },
  { to: '/munck/apontar', rotulo: 'Apontar', icone: PenLine },
  { to: '/munck/apontamentos', rotulo: 'Apontamentos', icone: ClipboardList },
];
const abasValores = [
  { to: '/munck/orcamentos', rotulo: 'Orçamentos', icone: FileText },
  { to: '/munck/clientes', rotulo: 'Clientes', icone: Users },
  { to: '/munck/fechamento', rotulo: 'Fechamento', icone: HandCoins },
];

export function MunckLayout() {
  const { data: valores = false } = usePodeFechar();
  return <AbasModulo abas={valores ? [...abas, ...abasValores] : abas} />;
}
