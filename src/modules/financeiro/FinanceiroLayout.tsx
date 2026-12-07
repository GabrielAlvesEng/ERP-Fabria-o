import { FileText, HandCoins, Landmark, LayoutDashboard, ReceiptText } from 'lucide-react';
import { AbasModulo } from '@/shared/ui/AbasModulo';

// Abas do Financeiro (decisões 105 e 147). A conta abre dentro de Contas a pagar; o pedido, dentro de À receber.
const abas = [
  { to: '/financeiro', rotulo: 'Painel', icone: LayoutDashboard, end: true },
  { to: '/financeiro/contas', rotulo: 'Contas a pagar', icone: ReceiptText },
  { to: '/financeiro/receber', rotulo: 'À receber', icone: HandCoins },
  { to: '/financeiro/notas', rotulo: 'Notas fiscais', icone: FileText },
  { to: '/financeiro/fornecedores', rotulo: 'Dados de pagamento', icone: Landmark },
];

export function FinanceiroLayout() {
  return <AbasModulo abas={abas} />;
}
