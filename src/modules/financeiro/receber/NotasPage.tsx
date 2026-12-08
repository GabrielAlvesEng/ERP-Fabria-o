import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileText, Search } from 'lucide-react';
import { dataBR, hojeISO, mensagemErro, moeda } from '@/shared/lib/formato';
import { Aviso, Cabecalho, Entrada, EsqueletoTabela, Selecao, Vazio } from '@/shared/ui';
import { abrirArquivo } from '../api';
import { useDiasAviso } from '../componentes';
import { listarNotas } from './api';
import { ROTULO_SITUACAO, falta, situacaoNota, type SituacaoNota } from './regras';
import { SeloSituacao } from './componentes';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// Financeiro → Notas fiscais (decisão 147): controle de todas as NF e recibos, com filtro por mês, cliente e situação.
export function NotasPage() {
  const { data: notas = [], isLoading } = useQuery({ queryKey: ['financeiro', 'notas'], queryFn: listarNotas });
  const [params, setParams] = useSearchParams();
  const situacao = (params.get('situacao') ?? '') as SituacaoNota | 'enviar' | '';
  const [mes, setMes] = useState('');
  const [cliente, setCliente] = useState('');
  const [tipo, setTipo] = useState('');
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  const hoje = hojeISO();
  const dias = useDiasAviso();

  const dataRef = (n: (typeof notas)[number]) => (n.emitida_em ?? n.criado_em).slice(0, 7);
  const meses = useMemo(() => [...new Set(notas.map(dataRef))].sort().reverse(), [notas]);
  const clientes = useMemo(() => [...new Set(notas.map((n) => n.fin_receber.cliente_nome).filter(Boolean))].sort(), [notas]);
  const lista = notas.filter((n) => (!mes || dataRef(n) === mes) && (!cliente || n.fin_receber.cliente_nome === cliente) && (!tipo || n.tipo === tipo)
    && (!situacao || (situacao === 'enviar' ? n.envio_pendente && n.status === 'emitida' : situacaoNota(n, hoje, dias) === situacao))
    && (!busca || `${n.numero} ${n.chave_acesso} ${n.descricao} ${n.fin_receber.cliente_nome} ${n.fin_receber.pedido_cliente} ${n.fin_receber.proposta_codigo}`.toLowerCase().includes(busca.toLowerCase())))
    .sort((a, b) => (b.emitida_em ?? b.criado_em).localeCompare(a.emitida_em ?? a.criado_em));
  const validas = lista.filter((n) => n.status === 'emitida');
  const soma = (f: (n: (typeof lista)[number]) => number) => validas.reduce((s, n) => s + Number(f(n)), 0);

  async function abrir(caminho: string) {
    setErro('');
    try { await abrirArquivo('financeiro', caminho); } catch (e) { setErro(mensagemErro(e)); }
  }
  const rotMes = (m: string) => `${MESES[Number(m.slice(5)) - 1]}/${m.slice(0, 4)}`;

  return (
    <>
      <Cabecalho titulo="Notas fiscais" subtitulo="Todas as NF e recibos emitidos, com o que já foi recebido." />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-suave" />
          <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nº, chave, cliente, pedido…" className="pl-9" />
        </div>
        <Selecao value={mes} onChange={(e) => setMes(e.target.value)} className="w-36">
          <option value="">Todos os meses</option>{meses.map((m) => <option key={m} value={m}>{rotMes(m)}</option>)}
        </Selecao>
        <Selecao value={cliente} onChange={(e) => setCliente(e.target.value)} className="w-56">
          <option value="">Todos os clientes</option>{clientes.map((c) => <option key={c}>{c}</option>)}
        </Selecao>
        <Selecao value={situacao} onChange={(e) => setParams(e.target.value ? { situacao: e.target.value } : {})} className="w-48">
          <option value="">Todas as situações</option>{Object.entries(ROTULO_SITUACAO).map(([k, r]) => <option key={k} value={k}>{r}</option>)}<option value="enviar">Enviar ao cliente</option>
        </Selecao>
        <Selecao value={tipo} onChange={(e) => setTipo(e.target.value)} className="w-36">
          <option value="">NF e recibos</option><option value="nfse">Só NF</option><option value="recibo">Só recibos</option>
        </Selecao>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Emitido (bruto)', soma((n) => n.valor_servico)], ['Retido (ISS e outros)', soma((n) => Number(n.valor_servico) - Number(n.valor_liquido))],
          ['Recebido', soma((n) => n.recebido)], ['Falta receber', soma((n) => falta(n))]].map(([rot, v]) => (
          <div key={rot as string} className="rounded-xl bg-superficie p-4 shadow-sm ring-1 ring-borda">
            <div className="text-xs text-suave">{rot}{mes ? ` · ${rotMes(mes)}` : ''}</div><div className="mt-1 text-xl font-semibold tabular-nums">{moeda(v as number)}</div>
          </div>
        ))}
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {isLoading ? <EsqueletoTabela /> : lista.length === 0 ? <Vazio>Nenhuma nota neste filtro.</Vazio> : (
        <div className="overflow-x-auto rounded-xl bg-superficie shadow-sm ring-1 ring-borda">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-pagina text-left text-xs text-suave">
              <tr>
                <th className="px-3 py-2 font-medium">Nº</th><th className="px-3 py-2 font-medium">Emissão</th><th className="px-3 py-2 font-medium">Cliente / pedido</th>
                <th className="px-3 py-2 text-right font-medium">Valor</th><th className="px-3 py-2 text-right font-medium">Retenções</th><th className="px-3 py-2 text-right font-medium">Líquido</th>
                <th className="px-3 py-2 text-right font-medium">Recebido</th><th className="px-3 py-2 font-medium">Vencimento</th><th className="px-3 py-2 font-medium">Situação</th><th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {lista.map((n) => (
                <tr key={n.id} className={`hover:bg-pagina ${n.status === 'cancelada' ? 'opacity-60' : ''}`}>
                  <td className="whitespace-nowrap px-3 py-2 font-medium">{n.tipo === 'recibo' ? n.numero : n.numero ? `NF ${n.numero}` : '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">{n.emitida_em ? dataBR(n.emitida_em) : <span className="text-suave">pedida {dataBR(n.criado_em)}</span>}</td>
                  <td className="min-w-[16rem] px-3 py-2">
                    <Link to={`/financeiro/receber/${n.receber_id}`} className="hover:text-roxo-600">{n.fin_receber.cliente_nome}</Link>
                    <span className="block text-xs text-suave">{[n.fin_receber.proposta_codigo, n.fin_receber.pedido_cliente && `Pedido ${n.fin_receber.pedido_cliente}`].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{moeda(n.valor_servico)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{moeda(Number(n.valor_servico) - Number(n.valor_liquido))}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{moeda(n.valor_liquido)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{moeda(n.recebido)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{dataBR(n.vencimento)}</td>
                  <td className="px-3 py-2"><SeloSituacao s={situacaoNota(n, hoje, dias)} />{n.envio_pendente && n.status === 'emitida' && <div className="mt-0.5 whitespace-nowrap text-xs font-semibold text-amber-600">Enviar ao cliente</div>}</td>
                  <td className="px-3 py-2 text-right">{n.pdf_caminho && <button onClick={() => abrir(n.pdf_caminho!)} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-texto" aria-label="Abrir PDF"><FileText size={15} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
