import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, CheckCheck, Download, FileText, FolderDown, Search, Undo2 } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, hojeISO, mensagemErro } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Caixa, Cartao, Cabecalho, Entrada, EsqueletoTabela, Modal, Selecao, Selo, Vazio } from '@/shared/ui';
import { abrirArquivo, apontarPeca, baixarZip, devolverPeca, reabrirPeca, usePecasSetor, type Peca } from './api';
import { agrupar, subgrupos, extensao, fmtQtd, infoSetor, moduloDoSetor, situacao, type Agrupar, type Setor } from './regras';
import { NavLink } from 'react-router-dom';

// Páginas Laser, Dobra e Usinagem (decisão 149): a fila de cada operador, independente das outras.
const AGRUPAR_PADRAO: Record<Setor, Agrupar> = { laser: 'material', laser_tubo: 'material', dobra: 'espessura', usinagem: 'projeto' };
const OPCOES_AGRUPAR: Record<Setor, [Agrupar, string][]> = {
  laser: [['material', 'Material e espessura'], ['projeto', 'Projeto e lote']],
  laser_tubo: [['material', 'Material e perfil'], ['projeto', 'Projeto e lote']],
  dobra: [['espessura', 'Espessura'], ['projeto', 'Projeto e lote']],
  usinagem: [['projeto', 'Projeto e lote'], ['material', 'Material']],
};
type Aba = 'pendentes' | 'feitos' | 'terceiros';

export function FilaSetorPage({ setor }: { setor: Setor }) {
  const info = infoSetor(setor);
  const { pode } = useAuth();
  const operar = pode(moduloDoSetor(setor), 'editar');
  const ehLaser = setor === 'laser' || setor === 'laser_tubo';
  const qc = useQueryClient();
  const { data: pecas = [], isLoading, error } = usePecasSetor(setor);
  const [aba, setAba] = useState<Aba>('pendentes');
  const [modo, setModo] = useState<Agrupar>(AGRUPAR_PADRAO[setor]);
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [parcial, setParcial] = useState<Peca | null>(null);
  const [devolver, setDevolver] = useState<Peca | null>(null);

  const agir = async (f: () => Promise<unknown>) => {
    setErro(''); setOcupado(true);
    try { await f(); return true; } catch (e) { setErro(mensagemErro(e)); return false; } finally { setOcupado(false); await qc.invalidateQueries({ queryKey: ['producao'] }); }
  };

  const termo = busca.trim().toLowerCase();
  const filtrar = (l: Peca[]) => (termo ? l.filter((p) => [p.codigo, p.descricao, p.material, p.espessura, p.projeto_codigo, p.projeto_titulo, p.cliente].join(' ').toLowerCase().includes(termo)) : l);
  const pendentes = useMemo(() => pecas.filter((p) => p.destino === 'interno' && p.status === 'liberada')
    .sort((a, b) => (a.prioridade === b.prioridade ? (a.necessario_em ?? '9999').localeCompare(b.necessario_em ?? '9999') : a.prioridade === 'urgente' ? -1 : 1)), [pecas]);
  const feitos = useMemo(() => pecas.filter((p) => p.destino === 'interno' && p.status === 'concluida').sort((a, b) => (b.concluida_em ?? '').localeCompare(a.concluida_em ?? '')), [pecas]);
  const terceiros = useMemo(() => pecas.filter((p) => p.destino === 'terceiro'), [pecas]);
  const devolvidas = pecas.filter((p) => p.status === 'devolvida');
  const grupos = agrupar(filtrar(pendentes), modo);
  const marcar = (id: string, v: boolean) => setSel((s) => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; });
  const selecionadas = pendentes.filter((p) => sel.has(p.id));
  const hoje = hojeISO();

  const abas: [Aba, string, number][] = [['pendentes', 'Pendentes', pendentes.length], ['feitos', info.feitos, feitos.length], ['terceiros', 'Terceiros', terceiros.length]];

  return (
    <div className="space-y-4">
      <Cabecalho titulo={ehLaser ? 'Laser' : info.rotulo} subtitulo={`Peças dos lotes enviados pela Engenharia para ${info.rotulo.toLowerCase()}. Baixe o ${info.arquivo}, faça a peça e marque "${info.feito}".`} />
      {ehLaser && (
        <div><div className="inline-flex gap-1 rounded-lg bg-pagina p-1 ring-1 ring-borda">
          {[['/laser', 'Chapa'], ['/laser/tubo', 'Tubo']].map(([to, r]) => (
            <NavLink key={to} to={to} end className={({ isActive }) => `rounded-md px-4 py-1.5 text-sm ${isActive ? 'bg-superficie font-semibold shadow-sm' : 'text-suave hover:text-texto'}`}>{r}</NavLink>
          ))}
        </div></div>
      )}
      {error && <Aviso>{mensagemErro(error)}</Aviso>}
      {erro && <Aviso>{erro}</Aviso>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="abas flex gap-1 rounded-lg bg-pagina p-1 ring-1 ring-borda">
          {abas.map(([id, rotulo, n]) => (
            <button key={id} onClick={() => setAba(id)} className={`rounded-md px-3 py-1.5 text-sm ${aba === id ? 'bg-superficie font-semibold shadow-sm' : 'text-suave hover:text-texto'}`}>
              {rotulo} <span className="tabular-nums text-suave">{n}</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-suave" />
          <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar peça, projeto, material…" className="pl-8" />
        </div>
        {aba === 'pendentes' && (
          <>
            <span className="text-xs text-suave">Agrupar por</span>
            <Selecao compacto value={modo} onChange={(e) => setModo(e.target.value as Agrupar)}>
              {OPCOES_AGRUPAR[setor].map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </Selecao>
            {operar && selecionadas.length > 0 && (
              <Botao tamanho="sm" disabled={ocupado} onClick={() => agir(async () => { for (const p of selecionadas) await apontarPeca(p.id, p.quantidade - p.feito); setSel(new Set()); })}>
                <CheckCheck size={14} /> Marcar {selecionadas.length} como {info.feito.toLowerCase()}
              </Botao>
            )}
          </>
        )}
      </div>

      {devolvidas.length > 0 && aba === 'pendentes' && (
        <Aviso tipo="info">{devolvidas.length} peça(s) devolvida(s) aguardando a Engenharia: {devolvidas.map((p) => `${p.projeto_codigo} ${p.codigo}`).join(', ')}.</Aviso>
      )}

      {isLoading ? <EsqueletoTabela /> : aba === 'pendentes' ? (
        grupos.length === 0 ? <Cartao><Vazio>Nenhuma peça na fila de {info.rotulo.toLowerCase()}.</Vazio></Cartao> : grupos.map((g) => (
          <Cartao key={g.chave} className="p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-2.5">
              <div className="flex items-center gap-2">
                {operar && <Caixa marcado={g.pecas.every((p) => sel.has(p.id))} onChange={(v) => g.pecas.forEach((p) => marcar(p.id, v))} />}
                <span className="font-semibold">{g.titulo}</span>
                <span className="text-sm text-suave">· {g.pecas.length} peça(s), {fmtQtd(g.pecas.reduce((s, p) => s + p.quantidade - p.feito, 0))} un</span>
              </div>
              <Botao variante="fantasma" tamanho="sm" disabled={ocupado} onClick={() => agir(() => baixarZip(g.pecas, `${info.rotulo} - ${g.titulo}`))}><FolderDown size={14} /> Baixar todos</Botao>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-xs text-suave">
                  <tr>
                    <th className="w-8 px-4 py-2" />
                    <th className="px-2 py-2 font-medium">Peça</th>
                    {modo === 'espessura' && <th className="px-2 py-2 font-medium">Material</th>}
                    <th className="px-2 py-2 text-right font-medium">Qtd</th>
                    {modo === 'projeto' && <th className="px-2 py-2 font-medium">Prazo</th>}
                    <th className="px-2 py-2 font-medium">Arquivo</th><th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {subgrupos(g.pecas, modo).flatMap((sg) => [
                    <tr key={`sg-${sg.chave}`} className="bg-pagina/70">
                      <td className="px-4 py-1.5">{operar && <Caixa marcado={sg.pecas.every((p) => sel.has(p.id))} onChange={(v) => sg.pecas.forEach((p) => marcar(p.id, v))} />}</td>
                      <td colSpan={10} className="px-2 py-1.5 text-xs">
                        <span className="font-mono font-semibold text-texto">{sg.titulo}</span>
                        {sg.detalhe && <span className="ml-2 text-suave">{sg.detalhe}</span>}
                        {sg.prazo && <span className={`ml-2 ${sg.prazo < hoje ? 'font-medium text-red-600' : 'text-suave'}`}>· prazo {dataBR(sg.prazo)}</span>}
                        <span className="ml-2 text-suave">· {sg.pecas.length} peça(s)</span>
                      </td>
                    </tr>,
                    ...sg.pecas.map((p) => (
                    <tr key={p.id} className="hover:bg-pagina">
                      <td className="px-4 py-2">{operar && <Caixa marcado={sel.has(p.id)} onChange={(v) => marcar(p.id, v)} />}</td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-1.5 whitespace-nowrap font-mono text-[15px] font-semibold">{p.codigo}
                          {p.prioridade === 'urgente' && <Selo cor="vermelho">Urgente</Selo>}
                          {p.revisado && <Selo cor="amarelo"><AlertTriangle size={11} className="mr-0.5" /> Revisado</Selo>}
                        </div>
                        {(p.descricao || p.observacoes) && <div className="max-w-[240px] text-xs text-suave">{[p.descricao, p.observacoes].filter(Boolean).join(' · ')}</div>}
                      </td>
                      {modo === 'espessura' && <td className="whitespace-nowrap px-2 py-2">{p.material || '—'}</td>}
                      <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{p.feito > 0 ? <><span className="text-suave">{fmtQtd(p.feito)}/</span>{fmtQtd(p.quantidade)}</> : fmtQtd(p.quantidade)}</td>
                      {modo === 'projeto' && <td className={`whitespace-nowrap px-2 py-2 ${p.necessario_em && p.necessario_em < hoje ? 'font-medium text-red-600' : ''}`}>{dataBR(p.necessario_em)}</td>}
                      <td className="px-2 py-2">
                        <button onClick={() => agir(() => abrirArquivo(p, ehLaser))} className="inline-flex items-center gap-1 whitespace-nowrap text-roxo-600 hover:underline dark:text-roxo-100" title={p.arquivo_nome}>
                          {ehLaser ? <Download size={14} className="shrink-0" /> : <FileText size={14} className="shrink-0" />}{extensao(p.arquivo_nome).toUpperCase() || 'Arquivo'}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right">
                        {operar && (
                          <div className="flex justify-end gap-1">
                            {/* Parcial à esquerda; quando não cabe parcial, o espaço fica reservado para os botões alinharem. */}
                            <Botao variante="secundario" tamanho="sm" disabled={ocupado || p.quantidade - p.feito <= 1} onClick={() => setParcial(p)}
                              className={p.quantidade - p.feito > 1 ? '' : 'invisible'} aria-hidden={p.quantidade - p.feito <= 1}>Parcial</Botao>
                            <Botao tamanho="sm" disabled={ocupado} onClick={() => agir(() => apontarPeca(p.id, p.quantidade - p.feito))}><Check size={14} /> {info.feito}</Botao>
                            <Botao variante="fantasma" tamanho="sm" disabled={ocupado} onClick={() => setDevolver(p)} title="Não consigo fazer: devolver para a Engenharia"><Undo2 size={14} /></Botao>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))])}
                </tbody>
              </table>
            </div>
          </Cartao>
        ))
      ) : (
        <Cartao className="p-0">
          {(aba === 'feitos' ? filtrar(feitos) : filtrar(terceiros)).length === 0 ? <Vazio>{aba === 'feitos' ? `Nenhuma peça ${info.feito.toLowerCase()} ainda.` : 'Nenhuma peça terceirizada.'}</Vazio> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-pagina text-left text-xs text-suave">
                  <tr><th className="px-4 py-2 font-medium">Peça</th><th className="px-2 py-2 font-medium">Projeto</th><th className="px-2 py-2 font-medium">Material</th>
                    <th className="px-2 py-2 text-right font-medium">Qtd</th><th className="px-2 py-2 font-medium">{aba === 'feitos' ? 'Concluída em' : 'Situação'}</th><th className="px-2 py-2" /></tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {(aba === 'feitos' ? filtrar(feitos) : filtrar(terceiros)).map((p) => {
                    const s = situacao(p, setor);
                    return (
                      <tr key={p.id} className="hover:bg-pagina">
                        <td className="whitespace-nowrap px-4 py-2 font-mono font-semibold">{p.codigo}</td>
                        <td className="whitespace-nowrap px-2 py-2 font-mono text-xs">{p.projeto_codigo}{p.lote_nome && <span className="ml-1 font-sans text-suave">· {p.lote_nome}</span>}</td>
                        <td className="px-2 py-2">{[p.material, p.espessura].filter(Boolean).join(' · ') || '—'}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{fmtQtd(p.quantidade)}</td>
                        <td className="px-2 py-2">{aba === 'feitos' ? dataHoraBR(p.concluida_em) : <Selo cor={s.cor}>{s.rotulo}</Selo>}</td>
                        <td className="px-2 py-2 text-right">
                          {aba === 'feitos' && operar && <Botao variante="fantasma" tamanho="sm" disabled={ocupado} onClick={() => confirm(`Desfazer: a peça ${p.codigo} volta para a fila?`) && agir(() => reabrirPeca(p.id))}><Undo2 size={14} /> Desfazer</Botao>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      )}

      <ParcialModal peca={parcial} feito={info.feito} onFechar={() => setParcial(null)} onConfirmar={(q) => agir(async () => { await apontarPeca(parcial!.id, q); setParcial(null); })} />
      <DevolverModal peca={devolver} onFechar={() => setDevolver(null)} onConfirmar={(m) => agir(async () => { await devolverPeca(devolver!.id, m); setDevolver(null); })} />
    </div>
  );
}

function ParcialModal({ peca, feito, onFechar, onConfirmar }: { peca: Peca | null; feito: string; onFechar: () => void; onConfirmar: (q: number) => void }) {
  const [q, setQ] = useState('');
  const falta = peca ? peca.quantidade - peca.feito : 0;
  const n = Number(q.replace(',', '.'));
  return (
    <Modal aberto={!!peca} titulo={`${feito} parcial · ${peca?.codigo ?? ''}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <p>Faltam <b>{fmtQtd(falta)}</b> de {fmtQtd(peca?.quantidade ?? 0)}. Quantas você fez agora?</p>
        <Entrada inputMode="decimal" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Quantidade" />
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao disabled={!(n > 0 && n <= falta)} onClick={() => { onConfirmar(n); setQ(''); }}>Salvar</Botao></div>
      </div>
    </Modal>
  );
}

function DevolverModal({ peca, onFechar, onConfirmar }: { peca: Peca | null; onFechar: () => void; onConfirmar: (m: string) => void }) {
  const [m, setM] = useState('');
  return (
    <Modal aberto={!!peca} titulo={`Devolver ${peca?.codigo ?? ''} para a Engenharia`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <p>A peça sai da sua fila e volta para a Engenharia, que corrige o arquivo e libera de novo, ou terceiriza.</p>
        <AreaTexto autoFocus value={m} onChange={(e) => setM(e.target.value)} placeholder="Por que não dá para fazer? Ex.: espessura acima da capacidade, desenho com erro…" />
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao variante="perigo" disabled={m.trim().length < 3} onClick={() => { onConfirmar(m.trim()); setM(''); }}>Devolver</Botao></div>
      </div>
    </Modal>
  );
}
