import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, CheckCircle2, FileText, MessageCircle, Package, Paperclip, Pencil, Printer, ReceiptText, Send, Settings2, Undo2, Wallet } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, formatarCNPJ, hojeISO, mensagemErro, moeda } from '@/shared/lib/formato';
import { Aviso, Botao, Cartao, EsqueletoDetalhe, Modal, Vazio } from '@/shared/ui';
import { abrirArquivo } from '../api';
import { useDiasAviso } from '../componentes';
import { desmarcarNfEnviada, listarEventosPedido, listarMateriais, listarRecebimentos, obterPedido, type Nota } from './api';
import { ROTULO_ENVIO, ROTULO_FORMA_REC, falta, resumoPedido, situacaoNota } from './regras';
import {
  AnexarNfModal, BarraPedido, ClienteFaturamentoModal, EditarPedidoModal, EnviarNfModal, FaturarModal, MaterialModal, MotivoModal, RecebimentoModal, SeloSituacao,
  cancelarNotaAcao, desfazerMaterialAcao, estornarAcao, useClientesFaturamento, useEmpresaFabriaco,
} from './componentes';
import { imprimirRecibo } from './recibo';
import { MunckDoPedido } from '@/modules/munck/MunckDoPedido';

type ModalAberto =
  | { t: 'faturar' } | { t: 'editar' } | { t: 'cliente' } | { t: 'anexar'; nota: Nota } | { t: 'baixa'; nota: Nota }
  | { t: 'cancelar'; nota: Nota } | { t: 'estornar'; id: string } | { t: 'mensagem'; nota: Nota }
  | { t: 'material' } | { t: 'desfazer_material'; id: string } | { t: 'enviar'; nota: Nota };

// Financeiro → À receber → pedido (decisão 147): notas (NF e recibos), recebimentos e histórico.
export function PedidoReceberPage() {
  const { id = '' } = useParams();
  const { pode } = useAuth();
  const { data: p, isLoading, error } = useQuery({ queryKey: ['financeiro', 'receber', id], queryFn: () => obterPedido(id) });
  const notas = p?.fin_notas ?? [];
  const { data: recebimentos = [] } = useQuery({ queryKey: ['financeiro', 'recebimentos', id, notas.map((n) => n.id).join()], queryFn: () => listarRecebimentos(notas.map((n) => n.id)), enabled: !!p });
  const { data: eventos = [] } = useQuery({ queryKey: ['financeiro', 'receber_eventos', id], queryFn: () => listarEventosPedido(id) });
  const { data: materiais = [] } = useQuery({ queryKey: ['financeiro', 'materiais', id], queryFn: () => listarMateriais(id) });
  const { data: clientes = [] } = useClientesFaturamento();
  const qc = useQueryClient();
  const { data: empresa } = useEmpresaFabriaco();
  const [modal, setModal] = useState<ModalAberto | null>(null);
  const [erro, setErro] = useState('');
  const hoje = hojeISO();
  const dias = useDiasAviso();

  if (isLoading) return <EsqueletoDetalhe />;
  if (error || !p) return <Aviso>{error ? mensagemErro(error) : 'Pedido não encontrado.'}</Aviso>;

  const editar = pode('financeiro', 'editar');
  const critica = pode('financeiro', 'critica');
  const r = resumoPedido(p, notas);
  const cf = clientes.find((c) => c.empresa_id === p.empresa_id);
  const ordenadas = [...notas].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  const fechar = () => setModal(null);
  async function abrir(caminho: string) {
    setErro('');
    try { await abrirArquivo('financeiro', caminho); } catch (e) { setErro(mensagemErro(e)); }
  }
  async function desmarcar(n: Nota) {
    setErro('');
    try { await desmarcarNfEnviada(n.id); await qc.invalidateQueries({ queryKey: ['financeiro'] }); } catch (e) { setErro(mensagemErro(e)); }
  }

  return (
    <div className="space-y-5">
      <div>
        <Link to="/financeiro/receber" className="mb-2 inline-flex items-center gap-1 text-sm text-suave hover:text-texto"><ArrowLeft size={15} /> À receber</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-sm text-suave">
              {p.origem === 'avulso' ? 'Faturamento avulso' : <>Proposta <Link to={`/vendas/propostas?abrir=${p.proposta_id}`} className="font-mono hover:text-roxo-600">{p.proposta_codigo}</Link></>}
              {p.pedido_cliente && <> · Pedido do cliente <b className="font-mono text-texto">{p.pedido_cliente}</b></>}
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{p.cliente_nome}</h1>
            <p className="mt-0.5 text-sm text-suave">{[p.titulo, p.cliente_cnpj && `CNPJ ${formatarCNPJ(p.cliente_cnpj)}`, p.prazo_dias != null && `Prazo ${p.prazo_dias} dias`].filter(Boolean).join(' · ')}</p>
          </div>
          {editar && p.status !== 'cancelado' && (
            <div className="flex flex-wrap gap-2">
              <Botao variante="secundario" onClick={() => setModal({ t: 'editar' })}><Pencil size={15} /> Dados do pedido</Botao>
              <Botao variante="secundario" onClick={() => setModal({ t: 'material' })}><Package size={15} /> Material do cliente</Botao>
              <Botao onClick={() => setModal({ t: 'faturar' })}><ReceiptText size={15} /> Faturar</Botao>
            </div>
          )}
        </div>
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {p.status === 'cancelado' && <Aviso>Pedido cancelado{p.cancelado_motivo && `: ${p.cancelado_motivo}`}</Aviso>}
      {p.status === 'concluido' && <Aviso tipo="info">Pedido 100% faturado e recebido.</Aviso>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Cartao className="lg:col-span-2">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[[r.material > 0 ? 'A faturar (sem material)' : 'Total do pedido', r.total], ['Saldo a faturar', r.saldoFaturar], ['A receber (líquido)', r.aReceber], ['Recebido', r.recebido]].map(([rot, v]) => (
              <div key={rot as string}><div className="text-xs text-suave">{rot}</div><div className="mt-1 text-lg font-semibold tabular-nums">{moeda(v as number)}</div></div>
            ))}
          </div>
          <div className="mt-4"><BarraPedido pct={r.pctFaturado} /></div>
          <div className="mt-1 text-xs text-suave">
            {r.material > 0 && `Aprovado ${moeda(r.aprovado)} − material do cliente ${moeda(r.material)} · `}{r.pctFaturado.toLocaleString('pt-BR')}% faturado{r.solicitado > 0 && ` · ${moeda(r.solicitado)} aguardando o escritório`}{r.retido > 0 && ` · ${moeda(r.retido)} retidos (ISS e outros)`}
          </div>
        </Cartao>
        <Cartao>
          <div className="mb-1 flex items-center justify-between"><h2 className="font-semibold">Faturamento do cliente</h2>
            {editar && p.empresa_id && <button onClick={() => setModal({ t: 'cliente' })} className="rounded p-1 text-suave hover:bg-pagina hover:text-texto" aria-label="Editar"><Settings2 size={15} /></button>}</div>
          {!p.empresa_id ? <p className="text-sm text-suave">Cliente sem cadastro de empresa.</p> : (
            <ul className="space-y-0.5 text-sm">
              <li>Prazo padrão: {cf?.prazo_dias != null ? `${cf.prazo_dias} dias` : 'não definido'}</li>
              <li>Envio da NF: {cf?.envio_forma ? ROTULO_ENVIO[cf.envio_forma] : <span className="text-suave">não definido</span>}</li>
              {cf?.envio_instrucao && <li className="text-suave">{cf.envio_instrucao}</li>}
              {cf?.email_nf && <li>E-mail da NF: {cf.email_nf}</li>}
              {cf?.observacoes && <li className="text-suave">{cf.observacoes}</li>}
            </ul>
          )}
        </Cartao>
      </div>

      {p.origem === 'avulso' && <MunckDoPedido receberId={p.id} />}

      {materiais.length > 0 && (
        <Cartao className="p-0">
          <h2 className="px-5 pb-2 pt-5 font-semibold">Material comprado pelo cliente <span className="font-normal text-suave">· {moeda(r.material)} sai do valor a faturar</span></h2>
          <ul className="divide-y divide-borda">
            {materiais.map((m) => (
              <li key={m.id} className={`flex items-center justify-between gap-3 px-5 py-2.5 text-sm ${m.desfeito_em ? 'opacity-60' : ''}`}>
                <span className="min-w-0">
                  <span className="font-medium">{m.descricao}</span> · <span className="tabular-nums">{moeda(m.valor)}</span>
                  <span className="block text-xs text-suave">{[m.data && dataBR(m.data), m.fornecedor, m.referencia].filter(Boolean).join(' · ')}</span>
                  {m.desfeito_em && <span className="block text-xs text-red-600">Desfeito: {m.desfeito_motivo}</span>}
                </span>
                <span className="flex shrink-0 gap-1">
                  {m.arquivo_caminho && <button onClick={() => abrir(m.arquivo_caminho!)} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-texto" title="NF do fornecedor" aria-label="NF do fornecedor"><FileText size={15} /></button>}
                  {editar && !m.desfeito_em && <button onClick={() => setModal({ t: 'desfazer_material', id: m.id })} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-red-600" title="Desfazer" aria-label="Desfazer"><Undo2 size={15} /></button>}
                </span>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      <Cartao className="p-0">
        <h2 className="px-5 pb-2 pt-5 font-semibold">Notas e recibos</h2>
        {ordenadas.length === 0 ? <div className="px-5 pb-5"><Vazio>Nada faturado ainda. Use "Faturar" para gerar a mensagem ao escritório.</Vazio></div> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr>
                  <th className="px-3 py-2 font-medium">Documento</th><th className="px-3 py-2 font-medium">Situação / vencimento</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th><th className="px-3 py-2 text-right font-medium">Líquido</th>
                  <th className="px-3 py-2 text-right font-medium">Falta receber</th><th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {ordenadas.map((n) => {
                  const s = situacaoNota(n, hoje, dias);
                  return (
                    <tr key={n.id} className={n.status === 'cancelada' ? 'opacity-60' : ''}>
                      <td className="px-3 py-2">
                        <div className="font-medium">{n.tipo === 'recibo' ? `Recibo ${n.numero}` : n.numero ? `NF ${n.numero}` : 'NF solicitada'}</div>
                        <div className="max-w-[15rem] truncate text-xs text-suave" title={n.descricao}>{n.emitida_em ? `${dataBR(n.emitida_em)} · ` : `Pedida em ${dataBR(n.criado_em)} · `}{n.descricao}</div>
                        {n.status === 'cancelada' && <div className="text-xs text-red-600">Cancelada: {n.cancelado_motivo}</div>}
                      </td>
                      <td className="px-3 py-2"><SeloSituacao s={s} /><div className="mt-0.5 text-xs text-suave">{n.vencimento ? `vence ${dataBR(n.vencimento)}` : 'sem vencimento'}</div>
                        {n.envio_pendente && n.status === 'emitida' && <div className="mt-0.5 text-xs font-semibold text-amber-600">Enviar ao cliente</div>}
                        {n.enviada_cliente_em && <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-petroleo-600"><CheckCircle2 size={12} /> Enviada {dataBR(n.enviada_cliente_em.slice(0, 10))}
                          {editar && <button onClick={() => desmarcar(n)} className="text-suave underline hover:text-texto" title="Desmarcar o envio">desfazer</button>}</div>}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{moeda(n.valor_servico)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{moeda(n.valor_liquido)}{Number(n.iss_valor) > 0 && <div className="text-[11px] text-suave">ISS {moeda(n.iss_valor)}</div>}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{n.status === 'emitida' ? moeda(falta(n)) : '—'}</td>
                      <td className="w-px whitespace-nowrap px-3 py-2">
                        <div className="flex justify-end gap-1">
                          {n.pdf_caminho && <button onClick={() => abrir(n.pdf_caminho!)} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-texto" title="Abrir o PDF da NF" aria-label="PDF"><FileText size={15} /></button>}
                          {n.xml_caminho && <button onClick={() => abrir(n.xml_caminho!)} className="rounded px-1.5 text-xs font-semibold text-suave hover:bg-pagina hover:text-texto" title="Abrir o XML">XML</button>}
                          {n.tipo === 'recibo' && n.status !== 'cancelada' && empresa && <button onClick={() => imprimirRecibo(n, p, empresa)} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-texto" title="Imprimir o recibo" aria-label="Recibo"><Printer size={15} /></button>}
                          {n.status === 'solicitada' && n.mensagem && <button onClick={() => setModal({ t: 'mensagem', nota: n })} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-texto" title="Ver a mensagem enviada ao escritório" aria-label="Mensagem"><MessageCircle size={15} /></button>}
                          {editar && n.status === 'emitida' && n.envio_pendente && <button onClick={() => setModal({ t: 'enviar', nota: n })} className="rounded p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10" title="Enviar a NF ao cliente" aria-label="Enviar ao cliente"><Send size={15} /></button>}
                          {editar && n.status === 'solicitada' && <Botao tamanho="sm" onClick={() => setModal({ t: 'anexar', nota: n })}><Paperclip size={14} /> Anexar NF</Botao>}
                          {editar && n.status === 'emitida' && falta(n) > 0.005 && <Botao tamanho="sm" onClick={() => setModal({ t: 'baixa', nota: n })}><Wallet size={14} /> Dar baixa</Botao>}
                          {n.status !== 'cancelada' && Number(n.recebido) === 0 && (n.status === 'solicitada' ? editar : critica) && (
                            <button onClick={() => setModal({ t: 'cancelar', nota: n })} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-red-600" aria-label="Cancelar nota" title="Cancelar"><Ban size={15} /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao className="p-0">
          <h2 className="px-5 pb-2 pt-5 font-semibold">Recebimentos</h2>
          {recebimentos.length === 0 ? <p className="px-5 pb-5 text-sm text-suave">Nenhum recebimento lançado.</p> : (
            <ul className="divide-y divide-borda">
              {recebimentos.map((rc) => {
                const n = notas.find((x) => x.id === rc.nota_id);
                return (
                  <li key={rc.id} className={`flex items-center justify-between gap-3 px-5 py-2.5 text-sm ${rc.estornado_em ? 'opacity-60' : ''}`}>
                    <span className="min-w-0">
                      <span className="font-medium tabular-nums">{moeda(rc.valor)}</span> · {dataBR(rc.data)} · {ROTULO_FORMA_REC[rc.forma]}
                      <span className="block text-xs text-suave">{n ? (n.tipo === 'recibo' ? `Recibo ${n.numero}` : `NF ${n.numero}`) : ''}{rc.lancador?.nome && ` · ${rc.lancador.nome}`}{rc.observacao && ` · ${rc.observacao}`}</span>
                      {rc.estornado_em && <span className="block text-xs text-red-600">Estornado: {rc.estorno_motivo}</span>}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      {rc.comprovante_caminho && <button onClick={() => abrir(rc.comprovante_caminho!)} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-texto" aria-label="Comprovante"><FileText size={15} /></button>}
                      {critica && !rc.estornado_em && <button onClick={() => setModal({ t: 'estornar', id: rc.id })} className="rounded p-1.5 text-suave hover:bg-pagina hover:text-red-600" aria-label="Estornar" title="Estornar"><Undo2 size={15} /></button>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Cartao>
        <Cartao className="p-0">
          <h2 className="px-5 pb-2 pt-5 font-semibold">Histórico</h2>
          <ul className="max-h-80 divide-y divide-borda overflow-y-auto">
            {eventos.map((e) => (
              <li key={e.id} className="px-5 py-2 text-sm">{e.descricao}<span className="block text-xs text-suave">{dataHoraBR(e.criado_em)}{e.usuarios?.nome && ` · ${e.usuarios.nome}`}</span></li>
            ))}
          </ul>
        </Cartao>
      </div>

      {modal?.t === 'faturar' && <FaturarModal pedido={p} onFechar={fechar} />}
      {modal?.t === 'editar' && <EditarPedidoModal pedido={p} onFechar={fechar} />}
      {modal?.t === 'cliente' && p.empresa_id && <ClienteFaturamentoModal empresaId={p.empresa_id} nome={p.cliente_nome} atual={cf} onFechar={fechar} />}
      {modal?.t === 'anexar' && <AnexarNfModal nota={modal.nota} pedido={p} onFechar={fechar} />}
      {modal?.t === 'baixa' && <RecebimentoModal nota={modal.nota} onFechar={fechar} />}
      {modal?.t === 'cancelar' && (
        <MotivoModal titulo="Cancelar nota" rotulo="Cancelar nota" acao={cancelarNotaAcao(modal.nota.id)} onFechar={fechar}
          texto={modal.nota.status === 'emitida' ? 'A NF volta para o saldo a faturar. Cancele também no Emissor Nacional (pelo escritório).' : 'A solicitação sai e o valor volta para o saldo a faturar.'} />
      )}
      {modal?.t === 'estornar' && <MotivoModal titulo="Estornar recebimento" rotulo="Estornar" acao={estornarAcao(modal.id)} onFechar={fechar} texto="O valor volta a ficar a receber. O lançamento continua no histórico." />}
      {modal?.t === 'material' && <MaterialModal pedido={p} onFechar={fechar} />}
      {modal?.t === 'desfazer_material' && <MotivoModal titulo="Desfazer material do cliente" rotulo="Desfazer" acao={desfazerMaterialAcao(modal.id)} onFechar={fechar} texto="O valor volta para o saldo a faturar. O lançamento continua no histórico." />}
      {modal?.t === 'enviar' && <EnviarNfModal nota={modal.nota} pedido={p} cliente={cf} onFechar={fechar} onAbrirPdf={modal.nota.pdf_caminho ? () => abrir(modal.nota.pdf_caminho!) : undefined} />}
      {modal?.t === 'mensagem' && (
        <Modal aberto titulo="Mensagem enviada ao escritório" onFechar={fechar} largura="max-w-xl">
          <pre className="whitespace-pre-wrap rounded-lg bg-pagina p-3 text-sm ring-1 ring-borda">{modal.nota.mensagem}</pre>
          <div className="mt-3 flex justify-end gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(modal.nota.mensagem)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium ring-1 ring-borda hover:bg-pagina">Abrir no WhatsApp</a>
            <Botao onClick={() => navigator.clipboard.writeText(modal.nota.mensagem).catch(() => undefined)}>Copiar</Botao>
          </div>
        </Modal>
      )}
    </div>
  );
}
