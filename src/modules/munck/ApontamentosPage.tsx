import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Printer } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, mensagemErro } from '@/shared/lib/formato';
import { Aviso, Botao, Cabecalho, Cartao, Entrada, EsqueletoTabela, Modal, Selecao, Selo, Vazio } from '@/shared/ui';
import { cancelarApontamento, corrigirApontamento, obterApontamento, useApontamentos, useFotosApontamento, useOperadores, type Apontamento } from './api';
import { fmtHoras, lerHoras } from './regras';

const COR = { aberto: 'amarelo', fechado: 'verde', cancelado: 'cinza' } as const;
const ROTULO = { aberto: 'Aberto', fechado: 'No pacote', cancelado: 'Cancelado' } as const;

// Munck → Apontamentos (decisão 150): tudo o que os operadores apontaram, com a assinatura do cliente.
export function ApontamentosPage() {
  const { data: lista = [], isLoading, error } = useApontamentos();
  const { data: operadores = [] } = useOperadores();
  const [status, setStatus] = useState('aberto');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);
  const nomeOp = (id: string) => operadores.find((o) => o.id === id)?.nome ?? '';
  const filtrada = useMemo(() => lista.filter((a) => (!status || a.status === status) && (!busca || `${a.cliente_nome} ${a.responsavel_nome} ${a.local}`.toLowerCase().includes(busca.toLowerCase()))), [lista, status, busca]);
  const total = filtrada.filter((a) => a.status !== 'cancelado').reduce((s, a) => s + a.horas, 0);
  return (
    <div className="space-y-4">
      <Cabecalho titulo="Apontamentos" subtitulo="Horas de munck apontadas em campo, com a assinatura do responsável do cliente." />
      {error && <Aviso>{mensagemErro(error)}</Aviso>}
      <div className="flex flex-wrap items-center gap-2">
        <Selecao compacto value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="aberto">Abertos (para fechar)</option><option value="fechado">Em pacote</option><option value="cancelado">Cancelados</option><option value="">Todos</option>
        </Selecao>
        <Entrada className="max-w-xs" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente, responsável…" />
        <span className="text-sm text-suave">{filtrada.length} apontamento(s) · {fmtHoras(total)}</span>
      </div>
      <Cartao className="p-0">
        {isLoading ? <div className="p-4"><EsqueletoTabela /></div> : filtrada.length === 0 ? <Vazio>Nenhum apontamento.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr><th className="px-4 py-2 font-medium">Dia</th><th className="px-2 py-2 font-medium">Cliente</th><th className="px-2 py-2 font-medium">Operador</th>
                  <th className="px-2 py-2 font-medium">Horário</th><th className="px-2 py-2 text-right font-medium">Horas</th><th className="px-2 py-2 font-medium">Assinou</th><th className="px-2 py-2 font-medium">Situação</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {filtrada.map((a) => (
                  <tr key={a.id} className="hover:bg-pagina">
                    <td className="whitespace-nowrap px-4 py-2">{dataBR(a.data)}</td>
                    <td className="px-2 py-2"><div className="font-medium">{a.cliente_nome}</div>{a.local && <div className="text-xs text-suave">{a.local}</div>}</td>
                    <td className="px-2 py-2">{nomeOp(a.operador_id)}</td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">{a.inicio ? `${a.inicio.slice(0, 5)}–${a.fim?.slice(0, 5) ?? ''}` : '—'}</td>
                    <td className="px-2 py-2 text-right font-medium tabular-nums">{fmtHoras(a.horas)}</td>
                    <td className="px-2 py-2">{a.responsavel_nome}</td>
                    <td className="px-2 py-2"><Selo cor={COR[a.status]}>{ROTULO[a.status]}</Selo></td>
                    <td className="px-2 py-2 text-right"><Botao variante="fantasma" tamanho="sm" onClick={() => setAberto(a.id)}><Eye size={14} /> Ver</Botao></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      {aberto && <DetalheApontamento id={aberto} operador={nomeOp(lista.find((a) => a.id === aberto)?.operador_id ?? '')} onFechar={() => setAberto(null)} />}
    </div>
  );
}

export function DetalheApontamento({ id, operador, onFechar }: { id: string; operador: string; onFechar: () => void }) {
  const { pode } = useAuth();
  const qc = useQueryClient();
  const { data: a, error } = useQuery({ queryKey: ['munck', 'apontamento', id], queryFn: () => obterApontamento(id) });
  const [horas, setHoras] = useState('');
  const [erro, setErro] = useState('');
  const editar = pode('munck', 'editar') && a?.status === 'aberto';
  const agir = async (f: () => Promise<void>) => { setErro(''); try { await f(); await qc.invalidateQueries({ queryKey: ['munck'] }); } catch (e) { setErro(mensagemErro(e)); } };
  return (
    <Modal aberto titulo="Apontamento de munck" onFechar={onFechar} largura="max-w-xl">
      {error ? <Aviso>{mensagemErro(error)}</Aviso> : !a ? <p className="text-sm text-suave">Carregando…</p> : (
        <div className="space-y-3 text-sm">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <Dado r="Cliente" v={a.cliente_nome} /><Dado r="Dia" v={dataBR(a.data)} />
            <Dado r="Horário" v={a.inicio ? `${a.inicio.slice(0, 5)} às ${a.fim?.slice(0, 5) ?? ''}${a.intervalo_min ? ` (intervalo ${a.intervalo_min} min)` : ''}` : '—'} /><Dado r="Horas" v={fmtHoras(a.horas)} />
            <Dado r="Local" v={a.local || '—'} /><Dado r="Operador" v={operador || '—'} />
            <Dado r="Responsável" v={[a.responsavel_nome, a.responsavel_documento].filter(Boolean).join(' · ')} /><Dado r="Assinado em" v={dataHoraBR(a.assinado_em)} />
          </dl>
          {a.descricao && <p className="rounded-lg bg-pagina p-2">{a.descricao}</p>}
          {a.assinatura && <img src={a.assinatura} alt="Assinatura" className="w-full rounded-lg border border-borda bg-white" />}
          <FotosServico id={a.id} />
          {a.status === 'cancelado' && <Aviso>Cancelado: {a.cancelado_motivo}</Aviso>}
          {erro && <Aviso>{erro}</Aviso>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-borda pt-3">
            <Botao variante="secundario" onClick={() => imprimir(a, operador)}><Printer size={15} /> Imprimir / PDF</Botao>
            {editar && (
              <div className="flex flex-wrap items-center gap-2">
                <Entrada className="w-24" inputMode="decimal" value={horas} onChange={(e) => setHoras(e.target.value)} placeholder={String(a.horas).replace('.', ',')} />
                <Botao variante="secundario" disabled={!lerHoras(horas)} onClick={() => agir(async () => { await corrigirApontamento(a.id, { horas: lerHoras(horas) }); setHoras(''); })}>Corrigir horas</Botao>
                <Botao variante="perigo" onClick={() => { const m = prompt('Motivo do cancelamento:'); if (m) agir(async () => { await cancelarApontamento(a.id, m); onFechar(); }); }}>Cancelar</Botao>
              </div>
            )}
          </div>
          {editar && <p className="text-xs text-suave">A correção fica registrada no histórico (auditoria) com quem mudou e quando.</p>}
        </div>
      )}
    </Modal>
  );
}

function FotosServico({ id }: { id: string }) {
  const { data: fotos = [] } = useFotosApontamento(id);
  if (!fotos.length) return null;
  return (
    <div>
      <div className="mb-1 text-xs text-suave">Fotos do serviço</div>
      <div className="grid grid-cols-3 gap-2">{fotos.map((f) => <a key={f.id} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt="Foto do serviço" className="h-24 w-full rounded-lg object-cover ring-1 ring-borda" /></a>)}</div>
    </div>
  );
}

const Dado = ({ r, v }: { r: string; v: string }) => <div><dt className="text-xs text-suave">{r}</dt><dd className="font-medium">{v}</dd></div>;

// Comprovante simples para mandar ao cliente (o navegador salva como PDF).
function imprimir(a: Apontamento, operador: string) {
  const w = window.open('', '_blank');
  if (!w) return;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Apontamento de munck ${dataBR(a.data)}</title>
  <style>body{font-family:Arial,sans-serif;margin:40px;color:#0f172a}h1{font-size:20px;margin:0 0 4px}p.s{color:#64748b;margin:0 0 24px}
  table{width:100%;border-collapse:collapse;margin-bottom:20px}td{border:1px solid #cbd5e1;padding:8px;font-size:14px}td.r{width:30%;background:#f8fafc;color:#475569}
  .ass{border:1px solid #cbd5e1;padding:8px;text-align:center}.ass img{max-width:100%;height:140px;object-fit:contain}</style></head><body>
  <h1>Fabriaço · Apontamento de serviço de munck</h1><p class="s">Comprovante de horas trabalhadas, assinado em campo pelo responsável do cliente.</p>
  <table>
  <tr><td class="r">Cliente</td><td>${esc(a.cliente_nome)}</td></tr>
  <tr><td class="r">Local</td><td>${esc(a.local || '—')}</td></tr>
  <tr><td class="r">Dia</td><td>${dataBR(a.data)}</td></tr>
  <tr><td class="r">Horário</td><td>${a.inicio ? `${a.inicio.slice(0, 5)} às ${a.fim?.slice(0, 5) ?? ''}${a.intervalo_min ? ` (intervalo de ${a.intervalo_min} min)` : ''}` : '—'}</td></tr>
  <tr><td class="r">Horas trabalhadas</td><td><b>${fmtHoras(a.horas)}</b></td></tr>
  <tr><td class="r">Serviço</td><td>${esc(a.descricao || '—')}</td></tr>
  <tr><td class="r">Operador</td><td>${esc(operador || '—')}</td></tr>
  </table>
  <div class="ass">${a.assinatura ? `<img src="${a.assinatura}" alt="Assinatura">` : ''}<div>${esc(a.responsavel_nome)}${a.responsavel_documento ? ` · ${esc(a.responsavel_documento)}` : ''}</div>
  <div style="color:#64748b;font-size:12px">Assinado em ${dataHoraBR(a.assinado_em)}</div></div>
  <script>window.onload=()=>setTimeout(()=>window.print(),200)</script></body></html>`);
  w.document.close();
}
