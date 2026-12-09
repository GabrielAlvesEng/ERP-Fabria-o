import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, Check, Download, FileUp, Pause, Pencil, Play, Plus, Search, Timer, Undo2 } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, hojeISO, mensagemErro } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Caixa, Campo, Cartao, Entrada, EsqueletoTabela, Modal, Selecao, Selo, Vazio } from '@/shared/ui';
import {
  baixarArquivo, cancelarServico, enviarArquivoServico, salvarServico, tempoServico, useArquivosLaser, useClientesLaser, useServicosLaser, useUsuarios,
  type ArquivoLaser, type ServicoLaser,
} from './api';
import { fmtMin, lerTempo, minutosCorridos, rotuloCorte, TIPOS_CORTE, type TipoCorte } from './regras';

// Laser → Serviços de clientes (decisão 160): o ADM ou o operador lança o serviço com os arquivos do cliente;
// o operador corta, marca o tempo (cronômetro ou digitado) e o serviço vai para o fechamento. Sem valores aqui.
type Aba = 'fila' | 'cortado' | 'fechado' | 'cancelado';
const ABAS: [Aba, string][] = [['fila', 'Na fila'], ['cortado', 'Cortados (para fechar)'], ['fechado', 'Fechados'], ['cancelado', 'Cancelados']];

export function ServicosLaserPage() {
  const { pode } = useAuth();
  const operar = pode('laser', 'criar') || pode('laser', 'editar');
  const qc = useQueryClient();
  const { data: servicos = [], isLoading, error } = useServicosLaser();
  const { data: arquivos = [] } = useArquivosLaser();
  const { data: clientes = [] } = useClientesLaser();
  const { data: usuarios = [] } = useUsuarios();
  const [aba, setAba] = useState<Aba>('fila');
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<Partial<ServicoLaser> | null>(null);
  const [tempo, setTempo] = useState<ServicoLaser | null>(null);
  const [cancelando, setCancelando] = useState<ServicoLaser | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [, tique] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tique((x) => x + 1), 15_000); return () => window.clearInterval(t); }, []);

  const nomeCliente = (id: string) => clientes.find((c) => c.id === id)?.nome ?? '—';
  const nomeUsuario = (id: string | null) => usuarios.find((u) => u.id === id)?.nome ?? '';
  const arquivosDe = useMemo(() => {
    const m = new Map<string, ArquivoLaser[]>();
    for (const a of arquivos) m.set(a.servico_id, [...(m.get(a.servico_id) ?? []), a]);
    return m;
  }, [arquivos]);
  const daAba = (s: ServicoLaser) => (aba === 'fila' ? s.status === 'fila' || s.status === 'cortando' : s.status === aba);
  const termo = busca.trim().toLowerCase();
  const lista = servicos.filter(daAba).filter((s) => !termo || [s.numero, s.descricao, s.espessura, nomeCliente(s.cliente_id), rotuloCorte(s.tipo_corte)].join(' ').toLowerCase().includes(termo))
    .sort((a, b) => (aba === 'fila' ? (a.prazo ?? '9999').localeCompare(b.prazo ?? '9999') || a.numero.localeCompare(b.numero) : (b.cortado_em ?? b.criado_em).localeCompare(a.cortado_em ?? a.criado_em)));
  const contar = (a: Aba) => servicos.filter((s) => (a === 'fila' ? s.status === 'fila' || s.status === 'cortando' : s.status === a)).length;

  const agir = async (f: () => Promise<unknown>) => {
    setErro(''); setOcupado(true);
    try { await f(); return true; } catch (e) { setErro(mensagemErro(e)); return false; } finally { setOcupado(false); await qc.invalidateQueries({ queryKey: ['laser'] }); }
  };
  const hoje = hojeISO();

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Serviços de clientes" subtitulo="Corte a laser para clientes de fora: lance o serviço com os DXF/IGES do cliente, corte, informe o tempo e ele vai para o fechamento."
        acoes={operar && <Botao onClick={() => setEditando({})}><Plus size={15} /> Novo serviço</Botao>} />
      {error && <Aviso>{mensagemErro(error)}</Aviso>}
      {erro && <Aviso>{erro}</Aviso>}
      <div className="flex flex-wrap items-center gap-2">
        <div className="abas flex gap-1 rounded-lg bg-pagina p-1 ring-1 ring-borda">
          {ABAS.map(([id, rotulo]) => (
            <button key={id} onClick={() => setAba(id)} className={`rounded-md px-3 py-1.5 text-sm ${aba === id ? 'bg-superficie font-semibold shadow-sm' : 'text-suave hover:text-texto'}`}>
              {rotulo} <span className="tabular-nums text-suave">{contar(id)}</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-suave" />
          <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente, serviço, nº…" className="pl-8" />
        </div>
      </div>

      {isLoading ? <EsqueletoTabela /> : lista.length === 0 ? <Cartao><Vazio>{aba === 'fila' ? 'Nenhum serviço na fila.' : 'Nada aqui.'}</Vazio></Cartao> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {lista.map((s) => {
            const rodando = !!s.cronometro_inicio;
            const corrido = minutosCorridos(s.minutos, s.cronometro_inicio);
            const atrasado = s.prazo && s.prazo < hoje && (s.status === 'fila' || s.status === 'cortando');
            const arqs = arquivosDe.get(s.id) ?? [];
            return (
              <Cartao key={s.id} className={`space-y-2 ${rodando ? 'border-l-4 border-petroleo-500' : ''}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs text-suave"><span className="font-mono font-medium text-texto">{s.numero}</span> · lançado {dataBR(s.criado_em.slice(0, 10))}</div>
                    <div className="font-semibold">{nomeCliente(s.cliente_id)}</div>
                    {s.descricao && <div className="text-sm">{s.descricao}</div>}
                  </div>
                  <div className="text-right">
                    {s.prazo && <div className={`text-sm ${atrasado ? 'font-semibold text-red-600' : 'text-suave'}`}>Prazo {dataBR(s.prazo)}</div>}
                    {(s.status === 'fila' || s.status === 'cortando') && (corrido > 0 || rodando) && (
                      <div className={`inline-flex items-center gap-1 text-sm tabular-nums ${rodando ? 'font-semibold text-petroleo-600 dark:text-petroleo-300' : 'text-suave'}`}><Timer size={14} /> {fmtMin(corrido)}{rodando ? ' cortando' : ' (pausado)'}</div>
                    )}
                    {(s.status === 'cortado' || s.status === 'fechado') && <div className="text-sm"><b className="tabular-nums">{fmtMin(s.minutos)}</b> de corte</div>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Selo cor="azul">{s.forma === 'tubo' ? 'Tubo / perfil' : 'Chapa'}</Selo>
                  <Selo cor="roxo">{rotuloCorte(s.tipo_corte)}</Selo>
                  {s.espessura && <Selo>{s.espessura}</Selo>}
                  <Selo cor={s.material_nosso ? 'amarelo' : 'verde'}>{s.material_nosso ? 'Material da Fabriaço' : 'Material do cliente'}</Selo>
                </div>
                {s.observacoes && <p className="whitespace-pre-line text-sm text-suave">{s.observacoes}</p>}
                {arqs.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {arqs.map((a) => <button key={a.id} onClick={() => void agir(() => baixarArquivo(a))} className="inline-flex items-center gap-1 rounded-md bg-pagina px-2 py-1 text-xs ring-1 ring-borda hover:text-roxo-600"><Download size={12} /> {a.nome}</button>)}
                  </div>
                )}
                {s.status === 'cancelado' && <p className="text-sm text-red-600">Cancelado: {s.cancelado_motivo}</p>}
                {(s.cortado_em || s.operador_id) && s.status !== 'fila' && <p className="text-xs text-suave">{[s.operador_id && `Operador: ${nomeUsuario(s.operador_id)}`, s.cortado_em && `cortado em ${dataHoraBR(s.cortado_em)}`].filter(Boolean).join(' · ')}</p>}
                {operar && (s.status === 'fila' || s.status === 'cortando' || s.status === 'cortado') && (
                  <div className="flex flex-wrap gap-1.5 border-t border-borda pt-2">
                    {s.status !== 'cortado' && (rodando
                      ? <Botao tamanho="sm" variante="secundario" disabled={ocupado} onClick={() => void agir(() => tempoServico(s.id, 'pausar'))}><Pause size={13} /> Pausar</Botao>
                      : <Botao tamanho="sm" variante="secundario" disabled={ocupado} onClick={() => void agir(() => tempoServico(s.id, 'iniciar'))}><Play size={13} /> {corrido > 0 ? 'Continuar' : 'Iniciar corte'}</Botao>)}
                    {s.status !== 'cortado'
                      ? <Botao tamanho="sm" disabled={ocupado} onClick={() => setTempo(s)}><Check size={13} /> Cortado</Botao>
                      : <>
                          <Botao tamanho="sm" variante="secundario" disabled={ocupado} onClick={() => setTempo(s)}><Timer size={13} /> Corrigir tempo</Botao>
                          <Botao tamanho="sm" variante="fantasma" disabled={ocupado} onClick={() => void agir(() => tempoServico(s.id, 'voltar'))}><Undo2 size={13} /> Voltar para a fila</Botao>
                        </>}
                    <Botao tamanho="sm" variante="fantasma" onClick={() => setEditando(s)}><Pencil size={13} /> Editar</Botao>
                    <Botao tamanho="sm" variante="fantasma" onClick={() => setCancelando(s)}><Ban size={13} /> Cancelar</Botao>
                  </div>
                )}
              </Cartao>
            );
          })}
        </div>
      )}
      {editando && <ServicoModal inicial={editando} arquivos={editando.id ? arquivosDe.get(editando.id) ?? [] : []} onFechar={() => setEditando(null)} />}
      {tempo && <TempoModal servico={tempo} onFechar={() => setTempo(null)}
        onConfirmar={async (min) => { if (await agir(() => tempoServico(tempo.id, 'concluir', min))) setTempo(null); }} />}
      {cancelando && <CancelarModal servico={cancelando} onFechar={() => setCancelando(null)}
        onConfirmar={async (m) => { if (await agir(() => cancelarServico(cancelando.id, m))) setCancelando(null); }} />}
    </div>
  );
}

function ServicoModal({ inicial, arquivos, onFechar }: { inicial: Partial<ServicoLaser>; arquivos: ArquivoLaser[]; onFechar: () => void }) {
  const qc = useQueryClient();
  const { data: clientes = [] } = useClientesLaser();
  const [f, setF] = useState({
    cliente_id: inicial.cliente_id ?? '', descricao: inicial.descricao ?? '', forma: inicial.forma ?? 'chapa', tipo_corte: (inicial.tipo_corte ?? '') as TipoCorte | '',
    espessura: inicial.espessura ?? '', material_nosso: inicial.material_nosso ?? false, prazo: inicial.prazo ?? '', observacoes: inicial.observacoes ?? '',
  });
  const [novos, setNovos] = useState<File[]>([]);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const salvar = async () => {
    setErro(''); setSalvando(true);
    try {
      const id = await salvarServico({ id: inicial.id ?? '', ...f });
      for (const a of novos) await enviarArquivoServico(id, a);
      await qc.invalidateQueries({ queryKey: ['laser'] });
      onFechar();
    } catch (e) { setErro(mensagemErro(e)); await qc.invalidateQueries({ queryKey: ['laser'] }); } finally { setSalvando(false); }
  };
  const aceita = f.forma === 'tubo' ? '.igs,.iges,.stp,.step,.pdf' : '.dxf,.pdf';
  return (
    <Modal aberto titulo={inicial.id ? `Serviço ${inicial.numero}` : 'Novo serviço de laser'} onFechar={onFechar} largura="max-w-2xl">
      <div className="space-y-3">
        <Campo rotulo="Cliente *">
          <Selecao value={f.cliente_id} onChange={(e) => setF({ ...f, cliente_id: e.target.value })}>
            <option value="">Escolha o cliente</option>
            {clientes.filter((c) => c.ativo || c.id === f.cliente_id).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </Selecao>
        </Campo>
        {clientes.length === 0 && <p className="-mt-2 text-xs text-suave">O cliente é cadastrado em Laser → Clientes (quem cuida dos valores).</p>}
        <Campo rotulo="O que cortar"><Entrada value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} placeholder="Ex.: 40 flanges 6,35 mm" /></Campo>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Forma">
            <Selecao value={f.forma} onChange={(e) => setF({ ...f, forma: e.target.value as 'chapa' | 'tubo' })}>
              <option value="chapa">Chapa</option><option value="tubo">Tubo / perfil</option>
            </Selecao>
          </Campo>
          <Campo rotulo="Material e gás *">
            <Selecao value={f.tipo_corte} onChange={(e) => setF({ ...f, tipo_corte: e.target.value as TipoCorte })}>
              <option value="">Escolha</option>
              {TIPOS_CORTE.map((t) => <option key={t.id} value={t.id}>{t.rotulo} ({t.faixa})</option>)}
            </Selecao>
          </Campo>
          <Campo rotulo={f.forma === 'tubo' ? 'Tubo / perfil' : 'Espessura'}><Entrada value={f.espessura} onChange={(e) => setF({ ...f, espessura: e.target.value })} placeholder={f.forma === 'tubo' ? 'Ex.: tubo 50x50x2' : 'Ex.: 6,35 mm'} /></Campo>
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <Campo rotulo="Prazo"><Entrada type="date" value={f.prazo ?? ''} onChange={(e) => setF({ ...f, prazo: e.target.value })} /></Campo>
          <div className="pb-2"><Caixa marcado={f.material_nosso} onChange={(v) => setF({ ...f, material_nosso: v })}>Material por conta da Fabriaço (cobra o kg no fechamento)</Caixa></div>
        </div>
        <Campo rotulo="Observações"><AreaTexto value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} /></Campo>
        <div>
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Arquivos do cliente ({f.forma === 'tubo' ? 'IGES/STEP' : 'DXF'}, ou PDF)</span>
          {arquivos.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{arquivos.map((a) => <Selo key={a.id}>{a.nome}</Selo>)}</div>}
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-pagina p-3 text-sm text-suave hover:text-texto dark:border-marinho-500">
            <FileUp size={16} /> {novos.length ? `${novos.length} arquivo(s): ${novos.map((a) => a.name).join(', ')}` : 'Escolher arquivos'}
            <input type="file" multiple accept={aceita} className="hidden" onChange={(e) => { setNovos([...novos, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
        </div>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao onClick={salvar} disabled={salvando || !f.cliente_id || !f.tipo_corte}>{salvando ? 'Salvando…' : 'Salvar'}</Botao></div>
      </div>
    </Modal>
  );
}

function TempoModal({ servico, onFechar, onConfirmar }: { servico: ServicoLaser; onFechar: () => void; onConfirmar: (min: number) => Promise<void> }) {
  const corrido = Math.round(minutosCorridos(servico.minutos, servico.cronometro_inicio));
  const [txt, setTxt] = useState(corrido > 0 ? fmtMin(corrido).replace(' min', '') : '');
  const min = lerTempo(txt);
  const [ocupado, setOcupado] = useState(false);
  return (
    <Modal aberto titulo={`Tempo de corte · ${servico.numero}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        {corrido > 0 && <p>O cronômetro marcou <b>{fmtMin(corrido)}</b>. Confira ou corrija.</p>}
        <Campo rotulo="Tempo de máquina cortando *"><Entrada autoFocus value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Ex.: 1h20, 1:20 ou 80" /></Campo>
        <p className="text-xs text-suave">{min ? `= ${fmtMin(min)}. ` : ''}A cobrança mínima é de 1 h por pedido (é aplicada no fechamento).</p>
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao disabled={!min || ocupado} onClick={async () => { setOcupado(true); await onConfirmar(min!); setOcupado(false); }}><Check size={15} /> Marcar como cortado</Botao></div>
      </div>
    </Modal>
  );
}

function CancelarModal({ servico, onFechar, onConfirmar }: { servico: ServicoLaser; onFechar: () => void; onConfirmar: (motivo: string) => Promise<void> }) {
  const [motivo, setMotivo] = useState('');
  return (
    <Modal aberto titulo={`Cancelar serviço ${servico.numero}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <Campo rotulo="Motivo *"><Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: cliente desistiu" /></Campo>
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Voltar</Botao>
          <Botao disabled={motivo.trim().length < 3} onClick={() => void onConfirmar(motivo)}><Ban size={15} /> Cancelar serviço</Botao></div>
      </div>
    </Modal>
  );
}
