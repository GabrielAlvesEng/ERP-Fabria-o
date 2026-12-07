import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Landmark, Plus, Search } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { formatarCNPJ, hojeISO, moeda } from '@/shared/lib/formato';
import { Botao, Cabecalho, Entrada, EsqueletoTabela, Selecao, Vazio } from '@/shared/ui';
import { useDiasAviso } from '../componentes';
import { listarPedidos, type Pedido } from './api';
import { resumoPedido, situacaoNota } from './regras';
import { AvulsoModal, BarraPedido, DadosBancariosModal, useDadosBancarios } from './componentes';

type Filtro = 'faturar' | 'receber' | 'vencidas' | 'abertos' | 'concluidos' | 'cancelados' | 'todos';
const FILTROS: [Filtro, string][] = [
  ['abertos', 'Em aberto'], ['faturar', 'Com saldo a faturar'], ['receber', 'Com valor a receber'], ['vencidas', 'Com NF vencida'],
  ['concluidos', 'Concluídos'], ['cancelados', 'Cancelados'], ['todos', 'Todos'],
];

// Financeiro → À receber (decisão 147): um pedido por proposta aprovada (ou avulso), com total, faturado, saldo e recebido.
export function ReceberPage() {
  const { pode } = useAuth();
  const navigate = useNavigate();
  const { data: pedidos = [], isLoading } = useQuery({ queryKey: ['financeiro', 'receber'], queryFn: listarPedidos });
  const { data: banco = '' } = useDadosBancarios();
  const [filtro, setFiltro] = useState<Filtro>('abertos');
  const [busca, setBusca] = useState('');
  const [cliente, setCliente] = useState('');
  const [modal, setModal] = useState<'avulso' | 'banco' | null>(null);
  const hoje = hojeISO();
  const dias = useDiasAviso();
  const editar = pode('financeiro', 'editar');

  const clientes = useMemo(() => [...new Set(pedidos.map((p) => p.cliente_nome).filter(Boolean))].sort(), [pedidos]);
  const comResumo = pedidos.map((p) => ({ p, r: resumoPedido(p, p.fin_notas), vencida: p.fin_notas.some((n) => situacaoNota(n, hoje, dias) === 'vencida') }));
  const lista = comResumo.filter(({ p, r, vencida }) =>
    (!cliente || p.cliente_nome === cliente)
    && (!busca || `${p.cliente_nome} ${p.proposta_codigo} ${p.pedido_cliente} ${p.titulo} ${p.fin_notas.map((n) => n.numero).join(' ')}`.toLowerCase().includes(busca.toLowerCase()))
    && (filtro === 'todos' || (filtro === 'cancelados' ? p.status === 'cancelado' : filtro === 'concluidos' ? p.status === 'concluido'
      : p.status === 'aberto' && (filtro === 'abertos' || (filtro === 'faturar' && r.saldoFaturar > 0) || (filtro === 'receber' && r.aReceber > 0) || (filtro === 'vencidas' && vencida)))));
  const abertos = comResumo.filter((x) => x.p.status === 'aberto');
  const soma = (f: (x: typeof comResumo[number]) => number) => abertos.reduce((s, x) => s + f(x), 0);

  return (
    <>
      <Cabecalho titulo="À receber" subtitulo="Pedidos aprovados em Vendas e faturamentos avulsos: o que falta faturar, o que está a receber e o que já entrou."
        acoes={editar && <div className="flex flex-wrap gap-2">
          <Botao variante="secundario" onClick={() => setModal('banco')}><Landmark size={15} /> Dados bancários</Botao>
          <Botao onClick={() => setModal('avulso')}><Plus size={15} /> Faturamento avulso</Botao>
        </div>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Saldo a faturar', soma((x) => x.r.saldoFaturar), ''],
          ['Aguardando o escritório', soma((x) => x.r.solicitado), ''],
          ['A receber (líquido)', soma((x) => x.r.aReceber), 'text-marinho-500 dark:text-slate-100'],
          ['Recebido nestes pedidos', soma((x) => x.r.recebido), 'text-petroleo-600 dark:text-teal-200'],
        ].map(([rot, v, cor]) => (
          <div key={rot as string} className="rounded-xl bg-superficie p-4 shadow-sm ring-1 ring-borda">
            <div className="text-xs text-suave">{rot}</div>
            <div className={`mt-1 text-xl font-semibold tabular-nums ${cor || 'text-texto'}`}>{moeda(v as number)}</div>
          </div>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-suave" />
          <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cliente, proposta, pedido, nº da NF…" className="pl-9" />
        </div>
        <Selecao value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} className="w-52">
          {FILTROS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}
        </Selecao>
        <Selecao value={cliente} onChange={(e) => setCliente(e.target.value)} className="w-60">
          <option value="">Todos os clientes</option>
          {clientes.map((c) => <option key={c}>{c}</option>)}
        </Selecao>
      </div>
      {isLoading ? <EsqueletoTabela /> : lista.length === 0 ? <Vazio>Nenhum pedido neste filtro.</Vazio> : (
        <div className="overflow-x-auto rounded-xl bg-superficie shadow-sm ring-1 ring-borda">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-pagina text-left text-xs text-suave">
              <tr>
                <th className="px-3 py-2 font-medium">Cliente / pedido</th><th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2 font-medium">Faturado</th><th className="px-3 py-2 text-right font-medium">Saldo a faturar</th>
                <th className="px-3 py-2 text-right font-medium">A receber</th><th className="px-3 py-2 text-right font-medium">Recebido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {lista.map(({ p, r, vencida }) => <Linha key={p.id} p={p} r={r} vencida={vencida} />)}
            </tbody>
          </table>
        </div>
      )}
      {modal === 'avulso' && <AvulsoModal onFechar={() => setModal(null)} onCriado={(id) => navigate(`/financeiro/receber/${id}`)} />}
      {modal === 'banco' && <DadosBancariosModal atual={banco} onFechar={() => setModal(null)} />}
    </>
  );
}

function Linha({ p, r, vencida }: { p: Pedido; r: ReturnType<typeof resumoPedido>; vencida: boolean }) {
  return (
    <tr className={`hover:bg-pagina ${p.status === 'cancelado' ? 'opacity-60' : ''}`}>
      <td className="px-3 py-2.5">
        <Link to={`/financeiro/receber/${p.id}`} className="block">
          <span className="font-medium hover:text-roxo-600">{p.cliente_nome || '—'}</span>
          <span className="block text-xs text-suave">
            {p.origem === 'avulso' ? 'Avulso' : `Proposta ${p.proposta_codigo}`}{p.pedido_cliente && ` · Pedido ${p.pedido_cliente}`}{p.titulo && ` · ${p.titulo}`}
            {p.cliente_cnpj && ` · ${formatarCNPJ(p.cliente_cnpj)}`}
          </span>
          {vencida && <span className="mt-0.5 inline-block rounded-full bg-red-50 px-2 text-[11px] font-semibold text-red-700 dark:bg-red-900/40 dark:text-red-200">NF vencida</span>}
          {p.status === 'concluido' && <span className="mt-0.5 inline-block rounded-full bg-petroleo-50 px-2 text-[11px] font-semibold text-petroleo-600 dark:bg-petroleo-600/30 dark:text-teal-100">Concluído</span>}
          {p.status === 'cancelado' && <span className="mt-0.5 inline-block rounded-full bg-slate-100 px-2 text-[11px] font-semibold text-slate-600">Cancelado</span>}
        </Link>
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums">{moeda(r.total)}</td>
      <td className="w-40 px-3 py-2.5">
        <BarraPedido pct={r.pctFaturado} />
        <span className="text-xs text-suave">{r.pctFaturado.toLocaleString('pt-BR')}%{r.solicitado > 0 ? ` · ${moeda(r.solicitado)} no escritório` : ''}</span>
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums">{moeda(r.saldoFaturar)}</td>
      <td className="px-3 py-2.5 text-right font-medium tabular-nums">{moeda(r.aReceber)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums text-petroleo-600 dark:text-teal-200">{moeda(r.recebido)}</td>
    </tr>
  );
}
