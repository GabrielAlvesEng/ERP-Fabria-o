import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, HandCoins, RotateCcw, UserPlus } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { supabase } from '@/shared/lib/supabase';
import { dataBR, dataHoraBR, mensagemErro, moeda, numeroBR } from '@/shared/lib/formato';
import { Aviso, Botao, Caixa, Cabecalho, Campo, Cartao, Entrada, EntradaMoeda, EsqueletoTabela, Modal, Selecao, Selo, Vazio } from '@/shared/ui';
import { obterDadosBancarios } from '@/modules/financeiro/receber/api';
import { EMPRESA_PADRAO } from '@/modules/vendas/documentos/modelo';
import {
  apontamentosComAssinatura, apontamentosDoPacote, fecharPacote, fotoComoDataUrl, reabrirPacote, useApontamentos, useClientesMunck, useOperadores,
  usePacotes, usePrecosClientes, type Apontamento, type ClienteMunck, type Pacote, type PrecoCliente,
} from './api';
import { abertosPorCliente, fmtHoras, totalPacote } from './regras';
import { DetalheApontamento } from './ApontamentosPage';
import { ClienteModal } from './ClientesMunckPage';
import { abrirJanela, imprimirFechamento } from './documentos';
import { useEmpresaFabriaco } from './OrcamentosPage';
import { SoValores } from './SoValores';

const COR_SIT: Record<string, 'amarelo' | 'azul' | 'verde' | 'vermelho' | 'roxo' | 'cinza'> = {
  'Aguardando NF': 'amarelo', 'NF pedida ao escritório': 'roxo', 'NF emitida': 'azul', Pago: 'verde', 'Cancelado no Financeiro': 'vermelho', Reaberto: 'cinza',
};
type Grupo = ReturnType<typeof abertosPorCliente<Apontamento>>[number];

// Documento do fechamento para o cliente confirmar (decisão 158): dias, horas, serviço, assinaturas, valor e dados de pagamento.
function useRelatorio() {
  const { data: clientes = [] } = useClientesMunck();
  const { data: operadores = [] } = useOperadores();
  const { data: empresa = EMPRESA_PADRAO } = useEmpresaFabriaco();
  return async (titulo: string, clienteId: string | null, clienteNome: string, carregar: () => Promise<Apontamento[]>, valorHora: number | null, extras: number, extrasDescricao: string) => {
    const w = abrirJanela();
    try {
      const itens = await carregar();
      const [bancarios, fotosLinhas] = await Promise.all([
        obterDadosBancarios().catch(() => ''),
        supabase.from('munck_apontamento_fotos').select('caminho').in('apontamento_id', itens.map((i) => i.id)).order('criado_em').limit(8),
      ]);
      const fotos = (await Promise.all((fotosLinhas.data ?? []).map((f) => fotoComoDataUrl((f as { caminho: string }).caminho)))).filter(Boolean);
      const cliente = clientes.find((c) => c.id === clienteId);
      imprimirFechamento(w, {
        titulo, cliente, clienteNome, itens, operadores: new Map(operadores.map((o) => [o.id, o.nome])), valorHora, extras, extrasDescricao,
        bancarios, prazoDias: cliente?.prazo_dias ?? null, fotos,
      }, empresa);
    } catch (e) { w?.close(); alert(mensagemErro(e)); }
  };
}

// Munck → Fechamento (decisões 150 e 158): horas abertas por cliente; fechar o pacote manda para o À receber do Financeiro.
export function FechamentoPage() {
  return <SoValores><Fechamento /></SoValores>;
}

function Fechamento() {
  const { pode } = useAuth();
  const qc = useQueryClient();
  const { data: lista = [], isLoading } = useApontamentos();
  const { data: pacotes = [] } = usePacotes();
  const { data: precos = new Map<string, PrecoCliente>() } = usePrecosClientes();
  const relatorio = useRelatorio();
  const grupos = useMemo(() => abertosPorCliente(lista), [lista]);
  const [fechando, setFechando] = useState<{ grupo: Grupo; ids: string[] } | null>(null);
  const [ver, setVer] = useState<string | null>(null);
  const [reabrindo, setReabrindo] = useState<Pacote | null>(null);
  const [erro, setErro] = useState('');
  const [recemFechado, setRecemFechado] = useState<Pacote | null>(null);

  const relatorioPacote = (p: Pacote) => relatorio(`Pacote fechado em ${dataBR(p.criado_em.slice(0, 10))}`, p.empresa_id, p.cliente_nome,
    () => apontamentosDoPacote(p.id), p.valor_hora, p.extras, p.extras_descricao);

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Fechamento" subtitulo="Horas de munck que ainda não foram cobradas, por cliente. Gere o relatório para o cliente confirmar e feche o pacote: ele vai para o Financeiro (À receber) emitir a NF." />
      {erro && <Aviso>{erro}</Aviso>}
      {recemFechado && (
        <Cartao className="flex flex-wrap items-center justify-between gap-2 border-l-4 border-petroleo-500">
          <span>Pacote de <b>{recemFechado.cliente_nome}</b> fechado ({fmtHoras(recemFechado.horas)}, {moeda(recemFechado.valor_total)}). Mande o relatório para o cliente confirmar.</span>
          <div className="flex gap-2">
            <Botao onClick={() => void relatorioPacote(recemFechado)}><FileText size={15} /> Relatório para o cliente</Botao>
            <Botao variante="fantasma" onClick={() => setRecemFechado(null)}>Ok</Botao>
          </div>
        </Cartao>
      )}
      {isLoading ? <EsqueletoTabela /> : grupos.length === 0 ? <Cartao><Vazio>Nenhuma hora em aberto.</Vazio></Cartao> : grupos.map((g) => (
        <GrupoCliente key={g.chave} grupo={g} valorHora={g.cliente_id ? precos.get(g.cliente_id)?.valor_hora ?? undefined : undefined}
          onFechar={(ids) => setFechando({ grupo: g, ids })} onVer={setVer}
          onPrevia={(ids) => void relatorio('Prévia para conferência', g.cliente_id, g.cliente, () => apontamentosComAssinatura(ids), g.cliente_id ? precos.get(g.cliente_id)?.valor_hora ?? null : null, 0, '')} />
      ))}

      <Cartao className="p-0">
        <div className="border-b border-borda px-4 py-3 font-semibold">Pacotes fechados</div>
        {pacotes.length === 0 ? <Vazio>Nenhum pacote fechado ainda.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr><th className="px-4 py-2 font-medium">Fechado em</th><th className="px-2 py-2 font-medium">Cliente</th><th className="px-2 py-2 text-right font-medium">Horas</th>
                  <th className="px-2 py-2 text-right font-medium">Valor</th><th className="px-2 py-2 font-medium">Situação no Financeiro</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {pacotes.map((p) => {
                  const reaberto = p.situacao === 'Reaberto';
                  const podeReabrir = p.situacao === 'Aguardando NF' || p.situacao === 'Cancelado no Financeiro';
                  return (
                    <tr key={p.id} className={`hover:bg-pagina ${reaberto ? 'text-suave' : ''}`}>
                      <td className="whitespace-nowrap px-4 py-2">{dataHoraBR(p.criado_em)}<div className="text-xs text-suave">{p.criado_por_nome}</div></td>
                      <td className="px-2 py-2 font-medium">{p.cliente_nome}<div className="text-xs font-normal text-suave">{p.apontamentos} apontamento(s) · {moeda(p.valor_hora)}/h{p.extras > 0 && ` + ${p.extras_descricao || 'extras'} ${moeda(p.extras)}`}</div></td>
                      <td className="px-2 py-2 text-right tabular-nums">{fmtHoras(p.horas)}</td>
                      <td className="px-2 py-2 text-right font-medium tabular-nums">{moeda(p.valor_total)}</td>
                      <td className="px-2 py-2"><Selo cor={COR_SIT[p.situacao] ?? 'cinza'}>{p.situacao}</Selo></td>
                      <td className="px-2 py-2">
                        <div className="flex justify-end gap-1">
                          {!reaberto && <Botao variante="secundario" tamanho="sm" onClick={() => void relatorioPacote(p)}><FileText size={13} /> Relatório p/ cliente</Botao>}
                          {podeReabrir && <Botao variante="fantasma" tamanho="sm" onClick={() => setReabrindo(p)}><RotateCcw size={13} /> Reabrir</Botao>}
                          {p.receber_id && !reaberto && pode('financeiro', 'ler') && <Link to={`/financeiro/receber/${p.receber_id}`} className="self-center px-1 text-xs text-roxo-600 hover:underline dark:text-roxo-100">Financeiro</Link>}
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
      {fechando && <FecharModal grupo={fechando.grupo} ids={fechando.ids} preco={fechando.grupo.cliente_id ? precos.get(fechando.grupo.cliente_id) : undefined}
        onFechar={() => setFechando(null)}
        onFechado={(p) => { setFechando(null); setRecemFechado(p); }} />}
      {ver && <DetalheApontamento id={ver} operador="" onFechar={() => setVer(null)} />}
      {reabrindo && <ReabrirModal pacote={reabrindo} onFechar={() => setReabrindo(null)}
        onConfirmar={async (motivo) => {
          setErro('');
          await reabrirPacote(reabrindo.id, motivo);
          await qc.invalidateQueries({ queryKey: ['munck'] }); await qc.invalidateQueries({ queryKey: ['financeiro'] });
          setReabrindo(null);
        }} />}
    </div>
  );
}

function GrupoCliente({ grupo, valorHora, onFechar, onVer, onPrevia }: {
  grupo: Grupo; valorHora?: number; onFechar: (ids: string[]) => void; onVer: (id: string) => void; onPrevia: (ids: string[]) => void;
}) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(grupo.itens.map((i) => i.id)));
  const escolhidos = grupo.itens.filter((i) => sel.has(i.id));
  const horas = Math.round(escolhidos.reduce((s, i) => s + i.horas, 0) * 100) / 100;
  return (
    <Cartao className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
        <div>
          <div className="font-semibold">{grupo.cliente}{!grupo.cliente_id && <span className="ml-2 text-xs font-normal text-amber-600">fora do cadastro de clientes do munck</span>}</div>
          <div className="text-sm text-suave">{grupo.itens.length} apontamento(s) · {fmtHoras(grupo.horas)} em aberto{valorHora != null && ` · ${moeda(valorHora)}/h`}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Botao variante="secundario" disabled={!escolhidos.length} onClick={() => onPrevia(escolhidos.map((i) => i.id))}><FileText size={15} /> Prévia do relatório</Botao>
          <Botao disabled={!escolhidos.length} onClick={() => onFechar(escolhidos.map((i) => i.id))}><HandCoins size={15} /> Fechar pacote ({fmtHoras(horas)})</Botao>
        </div>
      </div>
      <ul className="divide-y divide-borda text-sm">
        {grupo.itens.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-4 py-2">
            <Caixa marcado={sel.has(i.id)} onChange={(v) => setSel((s) => { const n = new Set(s); if (v) n.add(i.id); else n.delete(i.id); return n; })} />
            <span className="w-24 tabular-nums">{dataBR(i.data)}</span>
            <span className="w-16 text-right font-medium tabular-nums">{fmtHoras(i.horas)}</span>
            <span className="min-w-0 flex-1 truncate text-suave">{[i.descricao, `assinado por ${i.responsavel_nome}`].filter(Boolean).join(' · ')}</span>
            <button className="text-xs text-roxo-600 hover:underline dark:text-roxo-100" onClick={() => onVer(i.id)}>ver</button>
          </li>
        ))}
      </ul>
    </Cartao>
  );
}

const paraNumero = (t: string) => { const n = Number(numeroBR(t)); return t.trim() && Number.isFinite(n) ? n : null; };

function FecharModal({ grupo, ids, preco, onFechar, onFechado }: { grupo: Grupo; ids: string[]; preco?: PrecoCliente; onFechar: () => void; onFechado: (p: Pacote) => void }) {
  const qc = useQueryClient();
  const { data: clientes = [] } = useClientesMunck();
  const { data: precos = new Map<string, PrecoCliente>() } = usePrecosClientes();
  const itens = grupo.itens.filter((i) => ids.includes(i.id));
  const horas = Math.round(itens.reduce((s, i) => s + i.horas, 0) * 100) / 100;
  const [clienteId, setClienteId] = useState(grupo.cliente_id ?? '');
  const [novoCliente, setNovoCliente] = useState(false);
  const [valorTxt, setValorTxt] = useState(preco?.valor_hora != null ? String(preco.valor_hora) : '');
  const [extrasTxt, setExtrasTxt] = useState('');
  const valor = paraNumero(valorTxt);
  const extras = paraNumero(extrasTxt);
  const [extrasDesc, setExtrasDesc] = useState('');
  const [pedido, setPedido] = useState('');
  const [salvarValor, setSalvarValor] = useState(true);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const total = totalPacote(horas, valor ?? 0, extras ?? 0);
  const ajudante = clienteId ? precos.get(clienteId)?.ajudante_valor_hora : null;
  const ligar = (id: string) => {
    setClienteId(id);
    const p = precos.get(id);
    if (p?.valor_hora != null && !valorTxt) setValorTxt(String(p.valor_hora));
  };
  const confirmar = async () => {
    setErro(''); setOcupado(true);
    try {
      const id = await fecharPacote(ids, { valor_hora: valor, extras: extras ?? 0, extras_descricao: extrasDesc, pedido_cliente: pedido, munck_cliente_id: clienteId, guardar_valor: salvarValor });
      await qc.invalidateQueries({ queryKey: ['munck'] }); await qc.invalidateQueries({ queryKey: ['financeiro'] });
      const c = clientes.find((x) => x.id === clienteId);
      onFechado({ id, empresa_id: clienteId || null, cliente_nome: c?.razao_social || c?.nome || grupo.cliente, horas, valor_hora: valor ?? 0, extras: extras ?? 0,
        extras_descricao: extrasDesc, valor_total: total, criado_em: new Date().toISOString(), criado_por_nome: null, receber_id: null, situacao: 'Aguardando NF', apontamentos: ids.length });
    } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
  };
  return (
    <Modal aberto titulo={`Fechar pacote · ${grupo.cliente}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <p>{itens.length} apontamento(s), dias {itens.map((i) => dataBR(i.data).slice(0, 5)).join(', ')}: <b>{fmtHoras(horas)}</b>.</p>
        {!grupo.cliente_id && (
          <div className="flex items-end gap-2">
            <Campo rotulo="Cliente do cadastro do munck" className="flex-1">
              <Selecao value={clienteId} onChange={(e) => ligar(e.target.value)}>
                <option value="">Sem cadastro (só o nome "{grupo.cliente}")</option>
                {clientes.filter((c) => c.ativo).map((c: ClienteMunck) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </Selecao>
            </Campo>
            <Botao variante="secundario" onClick={() => setNovoCliente(true)}><UserPlus size={15} /> Cadastrar</Botao>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Valor da hora *"><EntradaMoeda value={valorTxt} onChange={setValorTxt} /></Campo>
          <Campo rotulo="Nº do pedido do cliente"><Entrada value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Opcional" /></Campo>
          <Campo rotulo="Extras (ajudante, deslocamento…)"><EntradaMoeda value={extrasTxt} onChange={setExtrasTxt} /></Campo>
          <Campo rotulo="Descrição do extra"><Entrada value={extrasDesc} onChange={(e) => setExtrasDesc(e.target.value)} placeholder={ajudante != null ? `Ex.: ajudante 8h × ${moeda(ajudante)}` : 'Ex.: ajudante 8h'} /></Campo>
        </div>
        {clienteId && <Caixa marcado={salvarValor} onChange={setSalvarValor}>Guardar este valor da hora no cadastro do cliente</Caixa>}
        <div className="rounded-lg bg-pagina p-3 text-base">
          {fmtHoras(horas)} × {moeda(valor ?? 0)}{extras ? ` + ${moeda(extras)}` : ''} = <b>{moeda(total)}</b>
        </div>
        <p className="text-xs text-suave">Vira um faturamento avulso no Financeiro → À receber. Depois aparece o botão do relatório para mandar ao cliente confirmar. Dá para reabrir enquanto não houver NF pedida.</p>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={confirmar} disabled={ocupado || valor == null || total <= 0}><HandCoins size={15} /> Fechar e mandar para o Financeiro</Botao></div>
      </div>
      {novoCliente && <ClienteModal inicial={{ nome: grupo.cliente }} onFechar={() => setNovoCliente(false)} onSalvo={(id) => setClienteId(id)} />}
    </Modal>
  );
}

function ReabrirModal({ pacote, onFechar, onConfirmar }: { pacote: Pacote; onFechar: () => void; onConfirmar: (motivo: string) => Promise<void> }) {
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  return (
    <Modal aberto titulo={`Reabrir pacote · ${pacote.cliente_nome}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <p>Os {pacote.apontamentos} apontamento(s) ({fmtHoras(pacote.horas)}) voltam para "em aberto", para juntar com os novos e fechar tudo de novo.
          O faturamento de {moeda(pacote.valor_total)} no À receber fica cancelado (com o motivo).</p>
        <Campo rotulo="Motivo *"><Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: cliente pediu mais serviço e quer tudo junto" /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao disabled={ocupado || motivo.trim().length < 3} onClick={async () => { setErro(''); setOcupado(true); try { await onConfirmar(motivo); } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); } }}><RotateCcw size={15} /> Reabrir pacote</Botao></div>
      </div>
    </Modal>
  );
}
