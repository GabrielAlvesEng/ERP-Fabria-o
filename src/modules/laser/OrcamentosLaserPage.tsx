import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Image as Imagem, Pencil, Plus, Printer, Settings2, UserPlus, X } from 'lucide-react';
import { dataBR, hojeISO, mensagemErro, moeda } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Campo, Cartao, Entrada, EsqueletoTabela, Modal, Selecao, Selo, Vazio } from '@/shared/ui';
import { EMPRESA_PADRAO } from '@/modules/vendas/documentos/modelo';
import { abrirJanela } from '@/modules/munck/documentos';
import { reduzirFoto } from '@/modules/munck/fotos';
import { useEmpresaFabriaco } from '@/modules/munck/OrcamentosPage';
import {
  enviarFotoMaquina, fotoMaquinaDataUrl, obterOrcamentoLaser, salvarModeloLaser, salvarOrcamentoLaser, statusOrcamentoLaser, urlLaser, useClientesLaser,
  useModeloLaser, useOrcamentosLaser, usePrecosLaser, type ClienteLaser, type ModeloLaser, type OrcamentoLaser,
} from './api';
import { CamposValores, ClienteLaserModal, textoParaValores, valoresParaTexto } from './ClientesLaserPage';
import { imprimirOrcamentoLaser } from './documentos';
import { SoValoresLaser } from './LaserLayout';
import { TIPOS_CORTE, type Valores } from './regras';

const COR = { emitido: 'azul', aprovado: 'verde', recusado: 'vermelho', cancelado: 'cinza' } as const;
const ROTULO = { emitido: 'Enviado', aprovado: 'Aprovado', recusado: 'Recusado', cancelado: 'Cancelado' } as const;

// Laser → Orçamentos (decisão 160): valor da hora de máquina por material e gás, e R$/kg se o material for nosso.
export function OrcamentosLaserPage() {
  return <SoValoresLaser><Orcamentos /></SoValoresLaser>;
}

const resumo = (v: Valores) => TIPOS_CORTE.filter((t) => v[t.id] != null).map((t) => `${t.rotulo.replace('nitrogênio', 'N₂').replace('oxigênio', 'O₂')} ${moeda(v[t.id]!)}`).join(' · ');

function Orcamentos() {
  const { data: lista = [], isLoading, error } = useOrcamentosLaser();
  const { data: clientes = [] } = useClientesLaser();
  const { data: modelo } = useModeloLaser();
  const { data: empresa = EMPRESA_PADRAO } = useEmpresaFabriaco();
  const qc = useQueryClient();
  const [editando, setEditando] = useState<Partial<OrcamentoLaser> | null>(null);
  const [vendoModelo, setVendoModelo] = useState(false);
  const [erro, setErro] = useState('');
  const cliente = (id: string) => clientes.find((c) => c.id === id);
  const imprimir = async (o: OrcamentoLaser, janela?: Window | null) => {
    if (!modelo) return;
    const w = janela === undefined ? abrirJanela() : janela;
    const foto = await fotoMaquinaDataUrl(modelo.foto_caminho);
    imprimirOrcamentoLaser(w, o, cliente(o.cliente_id), modelo, empresa, foto);
  };
  const status = async (o: OrcamentoLaser, s: OrcamentoLaser['status']) => {
    setErro('');
    try { await statusOrcamentoLaser(o.id, s); await qc.invalidateQueries({ queryKey: ['laser'] }); } catch (e) { setErro(mensagemErro(e)); }
  };
  return (
    <div className="space-y-4">
      <Cabecalho titulo="Orçamentos do laser" subtitulo="Orçamento padrão de corte a laser: valor da hora de máquina por material e gás (mínimo de 1 h por pedido) e, se o material for nosso, o valor do kg."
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
                  <th className="px-2 py-2 font-medium">Valores da hora</th><th className="px-2 py-2 font-medium">Situação</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.map((o) => (
                  <tr key={o.id} className="hover:bg-pagina">
                    <td className="whitespace-nowrap px-4 py-2 font-mono font-medium">{o.numero}</td>
                    <td className="px-2 py-2"><div className="font-medium">{cliente(o.cliente_id)?.nome ?? '—'}</div>{o.servico && <div className="max-w-xs truncate text-xs text-suave">{o.servico}</div>}</td>
                    <td className="whitespace-nowrap px-2 py-2">{dataBR(o.data)}<div className="text-xs text-suave">validade {o.validade_dias} dias</div></td>
                    <td className="px-2 py-2 text-xs">{resumo(o.valores) || '—'}{(o.valores.kg_inox != null || o.valores.kg_carbono != null) && <div className="text-suave">kg: inox {o.valores.kg_inox != null ? moeda(o.valores.kg_inox) : '—'} · carbono {o.valores.kg_carbono != null ? moeda(o.valores.kg_carbono) : '—'}</div>}</td>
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
      <p className="text-xs text-suave">Ao marcar "Aprovado", os valores do orçamento passam a ser os do cliente e já vêm preenchidos no fechamento.</p>
      {editando && <OrcamentoModal inicial={editando} clientes={clientes} modelo={modelo} onFechar={() => setEditando(null)}
        onSalvo={async (o, w) => { setEditando(null); await imprimir(o, w); }} />}
      {vendoModelo && modelo && <ModeloModal modelo={modelo} onFechar={() => setVendoModelo(false)} />}
    </div>
  );
}

function OrcamentoModal({ inicial, clientes, modelo, onFechar, onSalvo }: {
  inicial: Partial<OrcamentoLaser>; clientes: ClienteLaser[]; modelo?: ModeloLaser; onFechar: () => void; onSalvo: (o: OrcamentoLaser, w: Window | null) => void;
}) {
  const qc = useQueryClient();
  const { data: precos = new Map<string, Valores>() } = usePrecosLaser();
  const [f, setF] = useState({
    cliente_id: inicial.cliente_id ?? '', data: inicial.data ?? hojeISO(), validade_dias: String(inicial.validade_dias ?? modelo?.validade_dias ?? 15),
    servico: inicial.servico ?? '', previsao: inicial.previsao ?? '', observacoes: inicial.observacoes ?? '',
  });
  const [v, setV] = useState(() => valoresParaTexto(inicial.valores));
  const [novoCliente, setNovoCliente] = useState(false);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const valores = textoParaValores(v);
  const temHora = TIPOS_CORTE.some((t) => valores[t.id] != null);
  const escolher = (id: string) => {
    setF({ ...f, cliente_id: id });
    const p = precos.get(id);
    if (!inicial.id && p && !Object.values(v).some(Boolean)) setV(valoresParaTexto(p));
  };
  const salvar = async () => {
    setErro(''); setSalvando(true);
    const w = abrirJanela();
    try {
      const id = await salvarOrcamentoLaser({ ...f, id: inicial.id ?? '', valores });
      await qc.invalidateQueries({ queryKey: ['laser'] });
      onSalvo(await obterOrcamentoLaser(id), w);
    } catch (e) { w?.close(); setErro(mensagemErro(e)); } finally { setSalvando(false); }
  };
  return (
    <Modal aberto titulo={inicial.id ? `Orçamento ${inicial.numero}` : 'Novo orçamento do laser'} onFechar={onFechar} largura="max-w-2xl">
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
        <div className="rounded-lg border border-borda p-3">
          <div className="mb-2 text-sm font-semibold">Valores <span className="font-normal text-suave">(deixe em branco o que não entra neste orçamento)</span></div>
          <CamposValores v={v} onChange={setV} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Data"><Entrada type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} /></Campo>
          <Campo rotulo="Validade (dias)"><Entrada inputMode="numeric" value={f.validade_dias} onChange={(e) => setF({ ...f, validade_dias: e.target.value.replace(/\D/g, '') })} /></Campo>
          <Campo rotulo="Previsão"><Entrada value={f.previsao} onChange={(e) => setF({ ...f, previsao: e.target.value })} placeholder="Ex.: 3 dias após os arquivos" /></Campo>
        </div>
        <Campo rotulo="Serviço solicitado"><AreaTexto value={f.servico} onChange={(e) => setF({ ...f, servico: e.target.value })} placeholder="Opcional: o que o cliente pediu (ex.: 40 flanges em inox 6,35 mm)" /></Campo>
        <Campo rotulo="Observações (só deste orçamento)"><AreaTexto value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao onClick={salvar} disabled={salvando || !f.cliente_id || !temHora}><Printer size={15} /> Salvar e gerar PDF</Botao></div>
      </div>
      {novoCliente && <ClienteLaserModal inicial={{}} onFechar={() => setNovoCliente(false)} onSalvo={(id) => setF((x) => ({ ...x, cliente_id: id }))} />}
    </Modal>
  );
}

function ModeloModal({ modelo, onFechar }: { modelo: ModeloLaser; onFechar: () => void }) {
  const qc = useQueryClient();
  const [m, setM] = useState(modelo);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const { data: url } = useQuery({ queryKey: ['laser', 'foto-maquina', m.foto_caminho], enabled: !!m.foto_caminho, queryFn: () => urlLaser(m.foto_caminho) });
  const trocarFoto = async (a: File | undefined) => {
    if (!a) return;
    setErro(''); setEnviandoFoto(true);
    try {
      const caminho = a.type === 'image/png' && a.size < 8_000_000
        ? await enviarFotoMaquina(a, 'png')
        : await enviarFotoMaquina(await (await fetch(await reduzirFoto(a, 1800, 0.82))).blob(), 'jpg');
      setM((x) => ({ ...x, foto_caminho: caminho }));
    } catch (e) { setErro(mensagemErro(e)); } finally { setEnviandoFoto(false); }
  };
  const salvar = async () => {
    setErro(''); setSalvando(true);
    try { await salvarModeloLaser({ ...m, validade_dias: Number(m.validade_dias) || 15 }); await qc.invalidateQueries({ queryKey: ['laser', 'modelo'] }); onFechar(); }
    catch (e) { setErro(mensagemErro(e)); } finally { setSalvando(false); }
  };
  const linha = (k: 'equipamento' | 'mesa' | 'potencia' | 'chapas' | 'tubos' | 'cabecote', rotulo: string) => (
    <Campo rotulo={rotulo}><Entrada value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} /></Campo>
  );
  const area = (k: 'servico' | 'cobranca' | 'material' | 'arquivos' | 'condicoes', rotulo: string) => (
    <Campo rotulo={rotulo}><AreaTexto rows={3} value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} /></Campo>
  );
  return (
    <Modal aberto titulo="Modelo do orçamento do laser" onFechar={onFechar} largura="max-w-3xl">
      <div className="space-y-3">
        <p className="text-sm text-suave">Vale para todos os orçamentos do laser. Os dados da Fabriaço vêm de Administração → Modelos de proposta; os dados bancários, do Financeiro.</p>
        <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Foto da máquina</span>
            <label className="flex h-40 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-slate-300 bg-pagina text-xs text-suave dark:border-marinho-500">
              {enviandoFoto ? <span className="flex flex-col items-center gap-1"><Imagem size={20} />Enviando…</span>
                : <img src={url ?? `${import.meta.env.BASE_URL}laser/maquina-laser.png`} alt="Máquina de corte a laser" className="h-full w-full object-contain p-1" />}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { void trocarFoto(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <p className="mt-1 text-xs text-suave">Clique na foto para trocar. PNG sem fundo fica melhor.</p>
          </div>
          <div className="space-y-3">
            {linha('equipamento', 'Equipamento')}
            <div className="grid gap-3 sm:grid-cols-2">
              {linha('mesa', 'Mesa de corte')}
              {linha('potencia', 'Potência')}
              {linha('cabecote', 'Cabeçote (tubos e perfis)')}
              <Campo rotulo="Validade padrão (dias)"><Entrada inputMode="numeric" value={String(m.validade_dias)} onChange={(e) => setM({ ...m, validade_dias: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Campo>
            </div>
          </div>
        </div>
        {linha('chapas', 'Chapas')}
        {linha('tubos', 'Tubos e perfis')}
        {area('servico', 'Como é nosso serviço')}
        {area('cobranca', 'Como cobramos (hora de máquina, mínimo de 1 h)')}
        {area('material', 'Material por nossa conta')}
        {area('arquivos', 'Arquivos que o cliente manda')}
        {area('condicoes', 'Condições')}
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={salvar} disabled={salvando || enviandoFoto}>Salvar modelo</Botao></div>
      </div>
    </Modal>
  );
}
