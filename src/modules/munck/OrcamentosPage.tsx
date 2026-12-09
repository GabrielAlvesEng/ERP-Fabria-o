import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Image as Imagem, Pencil, Plus, Printer, Settings2, UserPlus, X } from 'lucide-react';
import { dataBR, hojeISO, mensagemErro, moeda, numeroBR } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Campo, Cartao, Entrada, EntradaMoeda, EsqueletoTabela, Modal, Selecao, Selo, Vazio } from '@/shared/ui';
import { lerPadroes } from '@/modules/vendas/documentos/api';
import { EMPRESA_PADRAO } from '@/modules/vendas/documentos/modelo';
import {
  enviarFotoEquipamento, fotoComoDataUrl, mudarStatusOrcamento, obterOrcamento, salvarModelo, salvarOrcamento, urlFoto, useClientesMunck, useModeloOrcamento,
  useOrcamentos, usePrecosClientes, type ClienteMunck, type ModeloOrcamento, type Orcamento, type PrecoCliente,
} from './api';
import { ClienteModal } from './ClientesMunckPage';
import { abrirJanela, imprimirOrcamento } from './documentos';
import { reduzirFoto } from './fotos';
import { SoValores } from './SoValores';

const COR = { emitido: 'azul', aprovado: 'verde', recusado: 'vermelho', cancelado: 'cinza' } as const;
const ROTULO = { emitido: 'Enviado', aprovado: 'Aprovado', recusado: 'Recusado', cancelado: 'Cancelado' } as const;

export const useEmpresaFabriaco = () => useQuery({ queryKey: ['munck', 'empresa'], staleTime: 30 * 60_000,
  queryFn: () => lerPadroes().then((x) => x.empresa).catch(() => EMPRESA_PADRAO) });

// Munck → Orçamentos (decisão 158): orçamento padrão antes do cliente fechar o serviço; só muda o valor da hora.
export function OrcamentosMunckPage() {
  return <SoValores><Orcamentos /></SoValores>;
}

function Orcamentos() {
  const { data: lista = [], isLoading, error } = useOrcamentos();
  const { data: clientes = [] } = useClientesMunck();
  const { data: modelo } = useModeloOrcamento();
  const { data: empresa = EMPRESA_PADRAO } = useEmpresaFabriaco();
  const qc = useQueryClient();
  const [editando, setEditando] = useState<Partial<Orcamento> | null>(null);
  const [vendoModelo, setVendoModelo] = useState(false);
  const [erro, setErro] = useState('');
  const cliente = (id: string) => clientes.find((c) => c.id === id);
  const imprimir = async (o: Orcamento, janela?: Window | null) => {
    if (!modelo) return;
    const w = janela === undefined ? abrirJanela() : janela;
    const foto = await fotoComoDataUrl(modelo.foto_caminho);
    imprimirOrcamento(w, o, cliente(o.cliente_id), modelo, empresa, foto);
  };
  const status = async (o: Orcamento, s: Orcamento['status']) => {
    setErro('');
    try { await mudarStatusOrcamento(o.id, s); await qc.invalidateQueries({ queryKey: ['munck'] }); } catch (e) { setErro(mensagemErro(e)); }
  };
  return (
    <div className="space-y-4">
      <Cabecalho titulo="Orçamentos do munck" subtitulo="Orçamento padrão para o cliente antes de fechar o serviço. Só muda o valor da hora (e do ajudante, cobrado à parte)."
        acoes={<div className="flex flex-wrap gap-2">
          <Botao variante="secundario" onClick={() => setVendoModelo(true)}><Settings2 size={15} /> Modelo do orçamento</Botao>
          <Botao onClick={() => setEditando({})}><Plus size={15} /> Novo orçamento</Botao>
        </div>} />
      {(error || erro) && <Aviso>{erro || mensagemErro(error)}</Aviso>}
      <Cartao className="p-0">
        {isLoading ? <div className="p-4"><EsqueletoTabela /></div> : lista.length === 0 ? <Vazio>Nenhum orçamento ainda.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr><th className="px-4 py-2 font-medium">Nº</th><th className="px-2 py-2 font-medium">Cliente</th><th className="px-2 py-2 font-medium">Data</th>
                  <th className="px-2 py-2 text-right font-medium">Hora munck</th><th className="px-2 py-2 text-right font-medium">Ajudante</th><th className="px-2 py-2 font-medium">Situação</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.map((o) => (
                  <tr key={o.id} className="hover:bg-pagina">
                    <td className="whitespace-nowrap px-4 py-2 font-mono font-medium">{o.numero}</td>
                    <td className="px-2 py-2"><div className="font-medium">{cliente(o.cliente_id)?.nome ?? '—'}</div>{(o.servico || o.local) && <div className="max-w-xs truncate text-xs text-suave">{[o.local, o.servico].filter(Boolean).join(' · ')}</div>}</td>
                    <td className="whitespace-nowrap px-2 py-2">{dataBR(o.data)}<div className="text-xs text-suave">validade {o.validade_dias} dias</div></td>
                    <td className="px-2 py-2 text-right font-medium tabular-nums">{moeda(o.valor_hora)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{o.ajudante_valor_hora != null ? moeda(o.ajudante_valor_hora) : 'à parte'}</td>
                    <td className="px-2 py-2"><Selo cor={COR[o.status]}>{ROTULO[o.status]}</Selo></td>
                    <td className="px-2 py-2">
                      <div className="flex justify-end gap-1">
                        <Botao variante="secundario" tamanho="sm" onClick={() => void imprimir(o)}><Printer size={13} /> PDF</Botao>
                        {o.status !== 'cancelado' && <Botao variante="fantasma" tamanho="sm" onClick={() => setEditando(o)} aria-label="Editar"><Pencil size={13} /></Botao>}
                        {o.status === 'emitido' && <>
                          <Botao variante="fantasma" tamanho="sm" onClick={() => void status(o, 'aprovado')}><Check size={13} /> Aprovado</Botao>
                          <Botao variante="fantasma" tamanho="sm" onClick={() => void status(o, 'recusado')}><X size={13} /> Recusado</Botao>
                        </>}
                        {o.status !== 'emitido' && o.status !== 'cancelado' && <Botao variante="fantasma" tamanho="sm" onClick={() => void status(o, 'emitido')}>Voltar</Botao>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      <p className="text-xs text-suave">Ao marcar "Aprovado", o valor da hora (e do ajudante) passa a ser o do cliente e já vem preenchido no fechamento.</p>
      {editando && <OrcamentoModal inicial={editando} clientes={clientes} modelo={modelo} onFechar={() => setEditando(null)}
        onSalvo={async (o, w) => { setEditando(null); await imprimir(o, w); }} />}
      {vendoModelo && modelo && <ModeloModal modelo={modelo} onFechar={() => setVendoModelo(false)} />}
    </div>
  );
}

const paraTexto = (n: number | null | undefined) => (n == null ? '' : String(n));
const paraNumero = (t: string) => { const n = Number(numeroBR(t)); return t.trim() && Number.isFinite(n) ? n : null; };

function OrcamentoModal({ inicial, clientes, modelo, onFechar, onSalvo }: {
  inicial: Partial<Orcamento>; clientes: ClienteMunck[]; modelo?: ModeloOrcamento; onFechar: () => void; onSalvo: (o: Orcamento, w: Window | null) => void;
}) {
  const qc = useQueryClient();
  const { data: precos = new Map<string, PrecoCliente>() } = usePrecosClientes();
  const [f, setF] = useState({
    cliente_id: inicial.cliente_id ?? '', data: inicial.data ?? hojeISO(), validade_dias: String(inicial.validade_dias ?? modelo?.validade_dias ?? 15),
    local: inicial.local ?? '', servico: inicial.servico ?? '', previsao: inicial.previsao ?? '', observacoes: inicial.observacoes ?? '',
  });
  const [valor, setValor] = useState(paraTexto(inicial.valor_hora));
  const [ajudante, setAjudante] = useState(paraTexto(inicial.ajudante_valor_hora));
  const [novoCliente, setNovoCliente] = useState(false);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const escolher = (id: string) => {
    setF({ ...f, cliente_id: id });
    const p = precos.get(id);
    if (!inicial.id && p) { if (p.valor_hora != null && !valor) setValor(String(p.valor_hora)); if (p.ajudante_valor_hora != null && !ajudante) setAjudante(String(p.ajudante_valor_hora)); }
  };
  const salvar = async () => {
    setErro(''); setSalvando(true);
    const w = abrirJanela();
    try {
      const dados = { ...f, id: inicial.id ?? '', valor_hora: paraNumero(valor), ajudante_valor_hora: paraNumero(ajudante) ?? '' };
      const id = await salvarOrcamento(dados);
      await qc.invalidateQueries({ queryKey: ['munck'] });
      onSalvo(await obterOrcamento(id), w);
    } catch (e) { w?.close(); setErro(mensagemErro(e)); } finally { setSalvando(false); }
  };
  return (
    <Modal aberto titulo={inicial.id ? `Orçamento ${inicial.numero}` : 'Novo orçamento do munck'} onFechar={onFechar} largura="max-w-2xl">
      <div className="space-y-3">
        <div className="flex items-end gap-2">
          <Campo rotulo="Cliente *" className="flex-1">
            <Selecao value={f.cliente_id} onChange={(e) => escolher(e.target.value)}>
              <option value="">Escolha o cliente</option>
              {clientes.filter((c) => c.ativo || c.id === f.cliente_id).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </Selecao>
          </Campo>
          <Botao variante="secundario" onClick={() => setNovoCliente(true)}><UserPlus size={15} /> Novo cliente</Botao>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Campo rotulo="Valor da hora *"><EntradaMoeda value={valor} onChange={setValor} /></Campo>
          <Campo rotulo="Hora do ajudante"><EntradaMoeda value={ajudante} onChange={setAjudante} /></Campo>
          <Campo rotulo="Data"><Entrada type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} /></Campo>
          <Campo rotulo="Validade (dias)"><Entrada inputMode="numeric" value={f.validade_dias} onChange={(e) => setF({ ...f, validade_dias: e.target.value.replace(/\D/g, '') })} /></Campo>
        </div>
        <p className="-mt-1 text-xs text-suave">Sem valor do ajudante, o orçamento diz que ele é cobrado à parte, se precisar.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Local do serviço"><Entrada value={f.local} onChange={(e) => setF({ ...f, local: e.target.value })} placeholder="Opcional" /></Campo>
          <Campo rotulo="Previsão"><Entrada value={f.previsao} onChange={(e) => setF({ ...f, previsao: e.target.value })} placeholder="Ex.: 2 dias, a partir de 15/12" /></Campo>
        </div>
        <Campo rotulo="Serviço solicitado"><AreaTexto value={f.servico} onChange={(e) => setF({ ...f, servico: e.target.value })} placeholder="Opcional: o que o cliente pediu (ex.: descarga de tanque de 6 t)" /></Campo>
        <Campo rotulo="Observações (só deste orçamento)"><AreaTexto value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao onClick={salvar} disabled={salvando || !f.cliente_id || paraNumero(valor) == null}><Printer size={15} /> Salvar e gerar PDF</Botao></div>
      </div>
      {novoCliente && <ClienteModal inicial={{}} onFechar={() => setNovoCliente(false)} onSalvo={(id) => setF((x) => ({ ...x, cliente_id: id }))} />}
    </Modal>
  );
}

function ModeloModal({ modelo, onFechar }: { modelo: ModeloOrcamento; onFechar: () => void }) {
  const qc = useQueryClient();
  const [m, setM] = useState(modelo);
  const [tabelaTxt, setTabelaTxt] = useState(() => (modelo.tabela_carga ?? []).map((l) => `${String(l.alcance).replace('.', ',')} ; ${l.carga}`).join('\n'));
  const lerTabela = () => tabelaTxt.split('\n').map((l) => l.split(/[;\t]/).map((x) => Number(x.trim().replace(/\./g, '').replace(',', '.'))))
    .filter(([a, c]) => a > 0 && c > 0).map(([alcance, carga]) => ({ alcance, carga }));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const { data: url } = useQuery({ queryKey: ['munck', 'foto-equip', m.foto_caminho], enabled: !!m.foto_caminho, queryFn: () => urlFoto(m.foto_caminho) });
  const trocarFoto = async (a: File | undefined) => {
    if (!a) return;
    setErro(''); setEnviandoFoto(true);
    try {
      // PNG (ex.: foto sem fundo) vai como está, para manter a transparência.
      const caminho = a.type === 'image/png' && a.size < 8_000_000
        ? await enviarFotoEquipamento(a, 'png')
        : await enviarFotoEquipamento(await (await fetch(await reduzirFoto(a, 1800, 0.82))).blob(), 'jpg');
      setM((x) => ({ ...x, foto_caminho: caminho }));
    } catch (e) { setErro(mensagemErro(e)); } finally { setEnviandoFoto(false); }
  };
  const salvar = async () => {
    setErro(''); setSalvando(true);
    try { await salvarModelo({ ...m, tabela_carga: lerTabela(), validade_dias: Number(m.validade_dias) || 15 }); await qc.invalidateQueries({ queryKey: ['munck', 'modelo'] }); onFechar(); }
    catch (e) { setErro(mensagemErro(e)); } finally { setSalvando(false); }
  };
  const area = (k: 'servico' | 'apontamento' | 'ajudante' | 'condicoes', rotulo: string) => (
    <Campo rotulo={rotulo}><AreaTexto rows={4} value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} /></Campo>
  );
  return (
    <Modal aberto titulo="Modelo do orçamento do munck" onFechar={onFechar} largura="max-w-3xl">
      <div className="space-y-3">
        <p className="text-sm text-suave">Vale para todos os orçamentos. Os dados da Fabriaço vêm de Administração → Modelos de proposta; os dados bancários, do Financeiro.</p>
        <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Foto do caminhão munck</span>
            <label className="flex h-40 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-slate-300 bg-pagina text-xs text-suave dark:border-marinho-500">
              {enviandoFoto ? <span className="flex flex-col items-center gap-1"><Imagem size={20} />Enviando…</span>
                : <img src={url ?? `${import.meta.env.BASE_URL}munck/caminhao-munck.png`} alt="Caminhão munck" className="h-full w-full object-contain p-1" />}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { void trocarFoto(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <p className="mt-1 text-xs text-suave">Clique na foto para trocar. PNG sem fundo fica melhor.</p>
          </div>
          <div className="space-y-3">
            <Campo rotulo="Equipamento"><Entrada value={m.equipamento} onChange={(e) => setM({ ...m, equipamento: e.target.value })} /></Campo>
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo rotulo="Guindaste"><Entrada value={m.guindaste} onChange={(e) => setM({ ...m, guindaste: e.target.value })} /></Campo>
              <Campo rotulo="Capacidade"><Entrada value={m.capacidade} onChange={(e) => setM({ ...m, capacidade: e.target.value })} /></Campo>
              <Campo rotulo="Alcance máximo"><Entrada value={m.alcance} onChange={(e) => setM({ ...m, alcance: e.target.value })} /></Campo>
              <Campo rotulo="Altura de içamento"><Entrada value={m.altura} onChange={(e) => setM({ ...m, altura: e.target.value })} /></Campo>
              <Campo rotulo="Validade padrão (dias)"><Entrada inputMode="numeric" value={String(m.validade_dias)} onChange={(e) => setM({ ...m, validade_dias: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Campo>
            </div>
          </div>
        </div>
        <Campo rotulo="Tabela de carga (uma linha por ponto: distância em m ; carga em kg)">
          <AreaTexto rows={5} value={tabelaTxt} onChange={(e) => setTabelaTxt(e.target.value)} placeholder={'2,00 ; 22500\n4,20 ; 10270'} />
        </Campo>
        {area('servico', 'Como é nosso serviço')}
        {area('apontamento', 'Como as horas são apontadas e cobradas')}
        {area('ajudante', 'Ajudante (quando não tem valor no orçamento)')}
        {area('condicoes', 'Condições')}
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={salvar} disabled={salvando || enviandoFoto}>Salvar modelo</Botao></div>
      </div>
    </Modal>
  );
}
