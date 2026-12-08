import { CalendarDays, ClipboardList, HandCoins, PenLine } from 'lucide-react';
import { AbasModulo } from '@/shared/ui/AbasModulo';

// Abas do Munck (decisão 150).
const abas = [
  { to: '/munck', rotulo: 'Agenda', icone: CalendarDays, end: true },
  { to: '/munck/apontar', rotulo: 'Apontar', icone: PenLine },
  { to: '/munck/apontamentos', rotulo: 'Apontamentos', icone: ClipboardList },
  { to: '/munck/fechamento', rotulo: 'Fechamento', icone: HandCoins },
];

export function MunckLayout() {
  return <AbasModulo abas={abas} />;
}
