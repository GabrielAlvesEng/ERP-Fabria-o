import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Truck } from 'lucide-react';
import { supabase } from '@/shared/lib/supabase';
import { dataBR } from '@/shared/lib/formato';
import { Cartao } from '@/shared/ui';
import { DetalheApontamento } from './ApontamentosPage';
import { fmtHoras } from './regras';

// Financeiro → pedido avulso que veio de um pacote de munck (decisão 150): mostra os apontamentos assinados.
export function MunckDoPedido({ receberId }: { receberId: string }) {
  const [ver, setVer] = useState<string | null>(null);
  const { data = [] } = useQuery({
    queryKey: ['munck', 'pedido', receberId],
    queryFn: async () => {
      const { data: pac } = await supabase.from('munck_pacotes').select('id').eq('receber_id', receberId).maybeSingle();
      if (!pac) return [];
      const { data: ap, error } = await supabase.from('munck_apontamentos').select('id, data, horas, responsavel_nome, descricao').eq('pacote_id', pac.id).order('data');
      if (error) throw error;
      return (ap ?? []) as { id: string; data: string; horas: number; responsavel_nome: string; descricao: string }[];
    },
  });
  if (!data.length) return null;
  return (
    <Cartao>
      <h2 className="mb-2 flex items-center gap-2 font-semibold"><Truck size={16} /> Apontamentos do munck neste pedido</h2>
      <ul className="divide-y divide-borda text-sm">
        {data.map((a) => (
          <li key={a.id} className="flex items-center gap-3 py-1.5">
            <span className="w-24 tabular-nums">{dataBR(a.data)}</span>
            <span className="w-16 text-right font-medium tabular-nums">{fmtHoras(Number(a.horas))}</span>
            <span className="min-w-0 flex-1 truncate text-suave">assinado por {a.responsavel_nome}{a.descricao && ` · ${a.descricao}`}</span>
            <button className="text-xs text-roxo-600 hover:underline dark:text-roxo-100" onClick={() => setVer(a.id)}>ver assinatura</button>
          </li>
        ))}
      </ul>
      {ver && <DetalheApontamento id={ver} operador="" onFechar={() => setVer(null)} />}
    </Cartao>
  );
}
