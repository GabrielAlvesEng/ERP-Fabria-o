import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, HandCoins, RotateCcw } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, mensagemErro, moeda, numeroBR } from '@/shared/lib/formato';
import { Aviso, Botao, Caixa, Cabecalho, Campo, Cartao, Entrada, EntradaMoeda, EsqueletoTabela, Modal, Selo, Vazio } from '@/shared/ui';
import { obterDadosBancarios } from '@/modules/financeiro/receber/api';
import { EMPRESA_PADRAO } from '@/modules/vendas/documentos/modelo';
import { abrirJanela } from '@/modules/munck/documentos';
import { useEmpresaFabriaco } from '@/modules/munck/OrcamentosPage';
import {
  fecharPacoteLaser, itensDoPacote, reabrirPacoteLaser, servicosPorIds, useClientesLaser, usePacotesLaser, usePrecosLaser, useServicosLaser,
  type ClienteLaser, type PacoteLaser, type ServicoLaser,
} from './api';
import { CamposValores, textoParaValores, valoresParaTexto } from './ClientesLaserPage';
import { imprimirFechamentoLaser, type LinhaFechamento } from './documentos';
import { SoValoresLaser } from './LaserLayout';
import { chaveKg, fmtMin, minutosCobrados, rotuloCorte, valorServico, type Valores } from './regras';

const COR_SIT: Record<string, 'amarelo' | 'azul' | 'verde' | 'vermelho' | 'roxo' | 'cinza'> = {
  'Aguardando NF': 'amarelo', 'NF pedida ao escritório': 'roxo', 'NF emitida': 'azul', Pago: 'verde', 'Cancelado no Financeiro': 'vermelho', Reaberto: 'cinza',
};
interface Grupo { cliente: ClienteLaser | undefined; cliente_id: string; itens: ServicoLaser[] }

// Laser → Fechamento (decisão 160): serviços cortados por cliente; junta os que quiser, quando quiser, e manda para o À receber.
export function FechamentoLaserPage() {
  return <SoValoresLaser><Fechamento /></SoValoresLaser>;
}

function useRelatorio() {
  const { data: empresa = EMPRESA_PADRAO } = useEmpresaFabriaco();
  return async (titulo: string, cliente: ClienteLaser | undefined, nome: string, carregar: () => Promise<LinhaFechamento[]>, extras: number, extrasDescricao: string) => {
    const w = abrirJanela();
    try {
      const [linhas, bancarios] = await Promise.all([carregar(), obterDadosBancarios().catch(() => '')]);
      imprimirFechamentoLaser(w, { titulo, cliente, clienteNome: nome, linhas, extras, extrasDescricao, bancarios, prazoDias: cliente?.prazo_dias ?? null }, empresa);
    } catch (e) { w?.close(); alert(mensagemErro(e)); }
  };
}

function Fechamento() {
  const { pode } = useAuth();
  const qc = useQueryClient();
  const { data: servicos = [], isLoading } = useServicosLaser();
  const { data: clientes = [] } = useClientesLaser();
  const { data: pacotes = [] } = usePacotesLaser();
  const { data: precos = new Map<string, Valores>() } = usePrecosLaser();
  const relatorio = useRelatorio();
  const [fechando, setFechando] = useState<{ grupo: Grupo; ids: string[] } | null>(null);
  const [reabrindo, setReabrindo] = useState<PacoteLaser | null>(null);
  const [recemFechado, setRecemFechado] = useState<PacoteLaser | null>(null);
  const grupos = useMemo(() => {
    const m = new Map<string, Grupo>();
    for (const s of servicos.filter((x) => x.status === 'cortado' && !x.pacote_id)) {
      const g = m.get(s.cliente_id) ?? { cliente: clientes.find((c) => c.id === s.cliente_id), cliente_id: s.cliente_id, itens: [] };
      g.itens.push(s); m.set(s.cliente_id, g);
    }
    return [...m.values()].sort((a, b) => (a.cliente?.nome ?? '').localeCompare(b.cliente?.nome ?? ''));
  }, [servicos, clientes]);

  const relatorioPacote = (p: PacoteLaser) => relatorio(`Pacote fechado em ${dataBR(p.criado_em.slice(0, 10))}`, clientes.find((c) => c.id === p.cliente_id), p.cliente_nome,
    async () => {
      const itens = await itensDoPacote(p.id);
      const svs = await servicosPorIds(itens.map((i) => i.servico_id));
      return itens.map((i) => ({ servico: svs.find((s) => s.id === i.servico_id)!, item: i })).filter((l) => l.servico)
        .sort((a, b) => a.servico.numero.localeCompare(b.servico.numero));
    }, p.extras, p.extras_descricao);

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Fechamento do laser" subtitulo="Serviços cortados que ainda não foram cobrados, por cliente. Escolha quais juntar, informe os kg do material (quando é nosso) e feche: vai para o Financeiro (À receber)." />
      {recemFechado && (
        <Cartao className="flex flex-wrap items-center justify-between gap-2 border-l-4 border-petroleo-500">
          <span>Pacote de <b>{recemFechado.cliente_nome}</b> fechado ({moeda(recemFechado.valor_total)}). Mande o relatório para o cliente conferir.</span>
          <div className="flex gap-2">
            <Botao onClick={() => void relatorioPacote(recemFechado)}><FileText size={15} /> Relatório para o cliente</Botao>
            <Botao variante="fantasma" onClick={() => setRecemFechado(null)}>Ok</Botao>
          </div>
        </Cartao>
      )}
      {isLoading ? <EsqueletoTabela /> : grupos.length === 0 ? <Cartao><Vazio>Nenhum serviço cortado esperando fechamento.</Vazio></Cartao> : grupos.map((g) => (
        <GrupoCliente key={g.cliente_id} grupo={g} onFechar={(ids) => setFechando({ grupo: g, ids })}
          onPrevia={(ids) => void relatorio('Prévia para conferência', g.cliente, g.cliente?.nome ?? '', async () => g.itens.filter((s) => ids.includes(s.id)).map((s) => ({ servico: s, item: null })), 0, '')} />
      ))}

      <Cartao className="p-0">
        <div className="border-b border-borda px-4 py-3 font-semibold">Pacotes fechados</div>
        {pacotes.length === 0 ? <Vazio>Nenhum pacote fechado ainda.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr><th className="px-4 py-2 font-medium">Fechado em</th><th className="px-2 py-2 font-medium">Cliente</th><th className="px-2 py-2 text-right font-medium">Tempo cobrado</th>
                  <th className="px-2 py-2 text-right font-medium">Valor</th><th className="px-2 py-2 font-medium">Situação no Financeiro</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {pacotes.map((p) => {
                  const reaberto = p.situacao === 'Reaberto';
                  const podeReabrir = p.situacao === 'Aguardando NF' || p.situacao === 'Cancelado no Financeiro';
                  return (
                    <tr key={p.id} className={`hover:bg-pagina ${reaberto ? 'text-suave' : ''}`}>
                      <td className="whitespace-nowrap px-4 py-2">{dataHoraBR(p.criado_em)}<div className="text-xs text-suave">{p.criado_por_nome}</div></td>
                      <td className="px-2 py-2 font-medium">{p.cliente_nome}<div className="text-xs font-normal text-suave">{p.servicos} serviço(s) · corte {moeda(p.valor_corte)}{p.valor_material > 0 && ` + material ${moeda(p.valor_material)}`}{p.extras > 0 && ` + ${p.extras_descricao || 'extras'} ${moeda(p.extras)}`}</div></td>
                      <td className="px-2 py-2 text-right tabular-nums">{fmtMin(p.minutos_cobrados)}</td>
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
      {fechando && <FecharModal grupo={fechando.grupo} ids={fechando.ids} valores={precos.get(fechando.grupo.cliente_id)} onFechar={() => setFechando(null)}
        onFechado={(p) => { setFechando(null); setRecemFechado(p); }} />}
      {reabrindo && <ReabrirModal pacote={reabrindo} onFechar={() => setReabrindo(null)}
        onConfirmar={async (motivo) => {
          await reabrirPacoteLaser(reabrindo.id, motivo);
          await qc.invalidateQueries({ queryKey: ['laser'] }); await qc.invalidateQueries({ queryKey: ['financeiro'] });
          setReabrindo(null);
        }} />}
    </div>
  );
}

function GrupoCliente({ grupo, onFechar, onPrevia }: { grupo: Grupo; onFechar: (ids: string[]) => void; onPrevia: (ids: string[]) => void }) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(grupo.itens.map((i) => i.id)));
  const escolhidos = grupo.itens.filter((i) => sel.has(i.id));
  const minutos = escolhidos.reduce((s, i) => s + minutosCobrados(i.minutos), 0);
  return (
    <Cartao className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
        <div>
          <div className="font-semibold">{grupo.cliente?.nome ?? '—'}</div>
          <div className="text-sm text-suave">{grupo.itens.length} serviço(s) cortado(s)</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Botao variante="secundario" disabled={!escolhidos.length} onClick={() => onPrevia(escolhidos.map((i) => i.id))}><FileText size={15} /> Prévia do relatório</Botao>
          <Botao disabled={!escolhidos.length} onClick={() => onFechar(escolhidos.map((i) => i.id))}><HandCoins size={15} /> Fechar pacote ({fmtMin(minutos)})</Botao>
        </div>
      </div>
      <ul className="divide-y divide-borda text-sm">
        {grupo.itens.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-4 py-2">
            <Caixa marcado={sel.has(i.id)} onChange={(v) => setSel((s) => { const n = new Set(s); if (v) n.add(i.id); else n.delete(i.id); return n; })} />
            <span className="w-24 font-mono text-xs">{i.numero}</span>
            <span className="w-20 text-right font-medium tabular-nums">{fmtMin(i.minutos)}</span>
            <span className="min-w-0 flex-1 truncate text-suave">{[i.descricao, rotuloCorte(i.tipo_corte), i.espessura, i.material_nosso && 'material Fabriaço'].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
      </ul>
    </Cartao>
  );
}

const paraNumero = (t: string) => { const n = Number(numeroBR(t)); return t.trim() && Number.isFinite(n) ? n : null; };

function FecharModal({ grupo, ids, valores, onFechar, onFechado }: { grupo: Grupo; ids: string[]; valores?: Valores; onFechar: () => void; onFechado: (p: PacoteLaser) => void }) {
  const qc = useQueryClient();
  const itens = grupo.itens.filter((i) => ids.includes(i.id));
  const [v, setV] = useState(() => valoresParaTexto(valores));
  const [kg, setKg] = useState<Record<string, string>>({});
  const [extrasTxt, setExtrasTxt] = useState('');
  const [extrasDesc, setExtrasDesc] = useState('');
  const [pedido, setPedido] = useState('');
  const [guardar, setGuardar] = useState(true);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const val = textoParaValores(v);
  const extras = paraNumero(extrasTxt) ?? 0;
  const linhas = itens.map((s) => {
    const hora = val[s.tipo_corte];
    const vkg = s.material_nosso ? val[chaveKg(s.tipo_corte)] : 0;
    const k = s.material_nosso ? paraNumero(kg[s.id] ?? '') ?? 0 : 0;
    return { s, hora, vkg, k, conta: hora != null ? valorServico(s.minutos, hora, k, vkg ?? 0) : null, falta: hora == null || (s.material_nosso && (!k || vkg == null)) };
  });
  const total = Math.round((linhas.reduce((t, l) => t + (l.conta?.total ?? 0), 0) + extras) * 100) / 100;
  const pronto = linhas.every((l) => !l.falta) && total > 0;
  const confirmar = async () => {
    setErro(''); setOcupado(true);
    try {
      const id = await fecharPacoteLaser(ids, { valores: val, kg: Object.fromEntries(linhas.filter((l) => l.k > 0).map((l) => [l.s.id, l.k])), extras, extras_descricao: extrasDesc, pedido_cliente: pedido, guardar_valores: guardar });
      await qc.invalidateQueries({ queryKey: ['laser'] }); await qc.invalidateQueries({ queryKey: ['financeiro'] });
      const corte = linhas.reduce((t, l) => t + (l.conta?.corte ?? 0), 0), material = linhas.reduce((t, l) => t + (l.conta?.material ?? 0), 0);
      onFechado({ id, cliente_id: grupo.cliente_id, cliente_nome: grupo.cliente?.razao_social || grupo.cliente?.nome || '', valores: val, minutos_cobrados: linhas.reduce((t, l) => t + minutosCobrados(l.s.minutos), 0),
        valor_corte: corte, valor_material: material, extras, extras_descricao: extrasDesc, valor_total: total, criado_em: new Date().toISOString(), criado_por_nome: null, receber_id: null, situacao: 'Aguardando NF', servicos: ids.length });
    } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
  };
  return (
    <Modal aberto titulo={`Fechar pacote · ${grupo.cliente?.nome ?? ''}`} onFechar={onFechar} largura="max-w-3xl">
      <div className="space-y-3 text-sm">
        <details className="rounded-lg border border-borda p-3" open={!valores}>
          <summary className="cursor-pointer font-semibold">Valores deste fechamento <span className="font-normal text-suave">(vêm do cliente; dá para ajustar)</span></summary>
          <div className="mt-2"><CamposValores v={v} onChange={setV} /></div>
        </details>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-pagina text-left text-xs text-suave">
              <tr><th className="px-2 py-1.5 font-medium">Serviço</th><th className="px-2 py-1.5 text-right font-medium">Tempo</th><th className="px-2 py-1.5 text-right font-medium">Cobra</th>
                <th className="px-2 py-1.5 text-right font-medium">Hora</th><th className="px-2 py-1.5 font-medium">Material (kg)</th><th className="px-2 py-1.5 text-right font-medium">Valor</th></tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {linhas.map((l) => (
                <tr key={l.s.id}>
                  <td className="px-2 py-1.5"><span className="font-mono text-xs">{l.s.numero}</span><div className="text-xs text-suave">{[l.s.descricao, rotuloCorte(l.s.tipo_corte), l.s.espessura].filter(Boolean).join(' · ')}</div></td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{fmtMin(l.s.minutos)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{fmtMin(minutosCobrados(l.s.minutos))}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{l.hora != null ? moeda(l.hora) : <span className="text-red-600">falta</span>}</td>
                  <td className="px-2 py-1.5">{l.s.material_nosso
                    ? <div className="flex items-center gap-1"><Entrada inputMode="decimal" className="w-20" value={kg[l.s.id] ?? ''} onChange={(e) => setKg({ ...kg, [l.s.id]: e.target.value })} placeholder="kg" />
                        <span className="whitespace-nowrap text-xs text-suave">× {l.vkg != null ? moeda(l.vkg) : <span className="text-red-600">falta R$/kg</span>}</span></div>
                    : <span className="text-xs text-suave">do cliente</span>}</td>
                  <td className="px-2 py-1.5 text-right font-medium tabular-nums">{l.conta ? moeda(l.conta.total) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Extras (frete, etc.)"><EntradaMoeda value={extrasTxt} onChange={setExtrasTxt} /></Campo>
          <Campo rotulo="Descrição do extra"><Entrada value={extrasDesc} onChange={(e) => setExtrasDesc(e.target.value)} placeholder="Opcional" /></Campo>
          <Campo rotulo="Nº do pedido do cliente"><Entrada value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Opcional" /></Campo>
        </div>
        <Caixa marcado={guardar} onChange={setGuardar}>Guardar estes valores no cadastro do cliente</Caixa>
        <div className="rounded-lg bg-pagina p-3 text-base">Total do pacote: <b>{moeda(total)}</b></div>
        <p className="text-xs text-suave">Mínimo de 1 h por serviço. Vira um faturamento avulso no Financeiro → À receber. Dá para reabrir enquanto não houver NF pedida.</p>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao onClick={confirmar} disabled={ocupado || !pronto}><HandCoins size={15} /> Fechar e mandar para o Financeiro</Botao></div>
      </div>
    </Modal>
  );
}

function ReabrirModal({ pacote, onFechar, onConfirmar }: { pacote: PacoteLaser; onFechar: () => void; onConfirmar: (motivo: string) => Promise<void> }) {
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  return (
    <Modal aberto titulo={`Reabrir pacote · ${pacote.cliente_nome}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <p>Os {pacote.servicos} serviço(s) voltam para "cortados", para juntar com os novos e fechar de novo. O faturamento de {moeda(pacote.valor_total)} no À receber fica cancelado (com o motivo).</p>
        <Campo rotulo="Motivo *"><Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: cliente mandou mais peças e quer tudo junto" /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao disabled={ocupado || motivo.trim().length < 3} onClick={async () => { setErro(''); setOcupado(true); try { await onConfirmar(motivo); } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); } }}><RotateCcw size={15} /> Reabrir pacote</Botao></div>
      </div>
    </Modal>
  );
}
