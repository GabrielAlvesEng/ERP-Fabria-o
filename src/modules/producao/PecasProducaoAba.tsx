import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Factory, FileUp, FolderOpen, Layers, Pencil, Plus, Send, Trash2, Undo2, Upload } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, mensagemErro } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Caixa, CampoCelula, Cartao, EsqueletoTabela, Modal, Selo, Vazio } from '@/shared/ui';
import { abrirArquivo, criarLote, criarPeca, editarPeca, enviarArquivo, enviarLote, excluirLote, excluirPeca, liberarPecas, reabrirPeca, salvarLote, terceirizarPecas, useLotesProjeto, usePecasProjeto, type DadosPeca, type Peca } from './api';
import { arquivoAceito, casarArquivos, extensao, fmtQtd, gruposMaterialEspessura, infoSetor, PERFIS_TUBO, podeEnviarLote, progresso, SETORES, situacao, type Setor } from './regras';

// Engenharia → projeto → "Peças de produção" (decisões 149 e 152). As peças ficam em lotes: a Engenharia cria o lote,
// adiciona as peças de laser chapa, laser tubo, dobra e usinagem (sempre com arquivo) e envia o lote inteiro para a produção.
// Lote enviado não recebe peça nova (cria-se outro lote); ainda dá para trocar arquivo, terceirizar e liberar devolvidas.
export function PecasProducaoAba({ projetoId, projetoCodigo }: { projetoId: string; projetoCodigo: string }) {
  const { pode } = useAuth();
  const editar = pode('engenharia', 'editar');
  const qc = useQueryClient();
  const { data: pecas = [], isLoading } = usePecasProjeto(projetoId);
  const { data: lotes = [], isLoading: carregandoLotes } = useLotesProjeto(projetoId);
  const [loteEscolhido, setLoteEscolhido] = useState<string | null>(null);
  const [setor, setSetor] = useState<Setor>('laser');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [terceirizar, setTerceirizar] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [pasta, setPasta] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const info = infoSetor(setor);
  // Lote na tela: o escolhido, ou o último aberto, ou o último.
  const lote = lotes.find((l) => l.id === loteEscolhido) ?? [...lotes].reverse().find((l) => l.status === 'aberto') ?? lotes[lotes.length - 1] ?? null;
  const aberto = lote?.status === 'aberto';
  const doLote = useMemo(() => pecas.filter((p) => p.lote_id === lote?.id), [pecas, lote?.id]);
  const doSetor = useMemo(() => doLote.filter((p) => p.setor === setor), [doLote, setor]);
  const atualizar = () => qc.invalidateQueries({ queryKey: ['producao'] });
  const agir = async (f: () => Promise<unknown>, msg = '') => {
    setErro(''); setAviso(''); setOcupado(true);
    try { await f(); if (msg) setAviso(msg); return true; } catch (e) { setErro(mensagemErro(e)); return false; } finally { setOcupado(false); await atualizar(); }
  };
  const escolherLote = (id: string) => { setLoteEscolhido(id); setSel(new Set()); setErro(''); setAviso(''); };
  const apagarLote = (id: string, nome: string, n: number) => {
    if (!confirm(n ? `Apagar o ${nome} e as ${n} peça(s) dele?` : `Apagar o ${nome}?`)) return;
    agir(async () => { await excluirLote(id); setLoteEscolhido(null); }, `${nome} apagado.`);
  };
  const novoLote = () => agir(async () => { const id = await criarLote(projetoId); setLoteEscolhido(id); setSel(new Set()); });

  // Envia vários arquivos: o nome diz pedido, código e quantidade (lerNomePeca). Arquivo de outro pedido é ignorado.
  // "extra" vem do "Adicionar pasta" (material e espessura iguais para a pasta toda). Lote enviado só troca arquivos.
  const enviarVarios = (lista: File[], extra: DadosPeca = {}) => agir(async () => {
    if (!lote) throw new Error('Crie um lote primeiro.');
    const aceitos = lista.filter((f) => arquivoAceito(setor, f.name));
    const recusados = lista.length - aceitos.length;
    if (!aceitos.length) throw new Error(`${info.rotulo} aceita só ${info.arquivo}.`);
    const alvos = doSetor.filter((p) => p.destino === 'interno');
    let novas = 0; let trocados = 0; let outroPedido = 0; let foraDoLote = 0;
    const forma = setor === 'laser' ? 'chapa' : setor === 'laser_tubo' ? 'tubo' : '';
    for (const c of casarArquivos(aceitos.map((f) => f.name), alvos)) {
      if (c.pedido && c.pedido !== projetoCodigo) { outroPedido++; continue; }
      if (!c.peca && !aberto) { foraDoLote++; continue; }
      const arquivo = aceitos.find((f) => f.name === c.nome)!;
      const dados: DadosPeca = { ...extra, ...(c.quantidade ? { quantidade: c.quantidade } : {}) };
      const id = c.peca?.id ?? await criarPeca(projetoId, lote.id, setor, { codigo: c.codigo, forma, necessario_em: lote.prazo, ...dados });
      if (c.peca) await editarPeca(id, { ...dados, codigo: c.codigo });
      await enviarArquivo(id, arquivo);
      if (c.peca) trocados++; else novas++;
    }
    setAviso([novas && `${novas} peça(s) nova(s)`, trocados && `${trocados} arquivo(s) trocado(s)`,
      outroPedido && `${outroPedido} arquivo(s) de outro pedido ignorado(s)`,
      foraDoLote && `${foraDoLote} peça(s) nova(s) ignorada(s): ${lote.nome} já foi enviado, crie outro lote`,
      recusados && `${recusados} arquivo(s) ignorado(s) (só ${info.arquivo})`].filter(Boolean).join(', ') + '.');
  });

  const marcaveis = doSetor.filter((p) => p.destino === 'interno' && p.status !== 'concluida');
  const selecionadas = doSetor.filter((p) => sel.has(p.id));
  const devolvidasSel = selecionadas.filter((p) => p.destino === 'interno' && p.status === 'devolvida');
  const paraTerceiro = selecionadas.filter((p) => p.destino === 'interno' && p.status !== 'concluida');
  const trocar = (id: string, v: boolean) => setSel((s) => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; });
  const envio = podeEnviarLote(doLote);

  if (carregandoLotes || isLoading) return <EsqueletoTabela />;

  return (
    <div className="space-y-4">
      {/* Lotes do projeto */}
      <div className="flex flex-wrap items-center gap-2">
        {lotes.map((l) => {
          const n = pecas.filter((p) => p.lote_id === l.id).length;
          const ativo = l.id === lote?.id;
          return (
            <button key={l.id} onClick={() => escolherLote(l.id)}
              className={`rounded-lg px-3 py-2 text-left text-sm ring-1 transition ${ativo ? 'bg-roxo-50 ring-roxo-300 dark:bg-roxo-700/20' : 'bg-superficie ring-borda hover:ring-roxo-200'}`}>
              <div className="flex items-center gap-2 font-semibold">{l.nome}
                {l.status === 'aberto' ? <Selo cor="amarelo">Aberto</Selo> : <Selo cor="verde">Enviado</Selo>}
                {editar && l.status === 'aberto' && (
                  <span role="button" tabIndex={0} title={`Apagar o ${l.nome}`} className="rounded p-0.5 text-suave hover:bg-red-50 hover:text-red-600"
                    onClick={(e) => { e.stopPropagation(); apagarLote(l.id, l.nome, n); }}><Trash2 size={14} /></span>
                )}</div>
              <div className="text-xs text-suave">{n} peça(s){l.enviado_em ? ` · enviado ${dataBR(l.enviado_em.slice(0, 10))}` : ''}</div>
            </button>
          );
        })}
        {editar && <Botao variante="secundario" onClick={novoLote} disabled={ocupado}><Plus size={14} /> Novo lote</Botao>}
      </div>

      {!lote ? (
        <Cartao><Vazio>
          <Layers className="mx-auto mb-2 text-suave" size={28} />
          Nenhum lote neste projeto.{editar && <><br />Crie o Lote 1, adicione as peças de laser chapa, laser tubo, dobra e usinagem e envie o lote para a produção.</>}
        </Vazio></Cartao>
      ) : (
        <>
          <Cartao className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <div className="flex items-center gap-2 text-lg font-semibold">{lote.nome}
                {editar && <button className="rounded p-1 text-suave hover:text-texto" title="Renomear lote"
                  onClick={() => { const nome = prompt('Nome do lote', lote.nome); if (nome && nome.trim() && nome.trim() !== lote.nome) agir(() => salvarLote(lote.id, nome.trim(), lote.prazo)); }}><Pencil size={14} /></button>}
              </div>
              <div className="text-sm text-suave">
                {aberto ? 'Aberto: adicione as peças de cada setor e envie o lote quando estiver completo.' : `Enviado para a produção em ${dataBR(lote.enviado_em?.slice(0, 10) ?? null)}. Para peças novas, crie outro lote.`}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-sm"><span className="text-suave">Prazo do lote</span>
                {editar ? <input type="date" value={lote.prazo ?? ''} disabled={ocupado} onChange={(e) => agir(() => salvarLote(lote.id, lote.nome, e.target.value || null))}
                  className="rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 text-sm dark:border-marinho-500" />
                  : <b>{dataBR(lote.prazo)}</b>}
              </label>
              {editar && aberto && (
                <>
                  <Botao variante="secundario" tamanho="sm" disabled={ocupado} className="text-red-600" onClick={() => apagarLote(lote.id, lote.nome, doLote.length)}>
                    <Trash2 size={14} /> Apagar lote
                  </Botao>
                  <Botao disabled={ocupado || !envio.ok} title={envio.motivo} onClick={() => setEnviando(true)}><Send size={15} /> Fechar e enviar para produção</Botao>
                </>
              )}
            </div>
          </Cartao>
          {aberto && !envio.ok && doLote.length > 0 && <Aviso tipo="info">Para enviar: {envio.motivo}</Aviso>}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SETORES.map((s) => {
              const lista = doLote.filter((p) => p.setor === s.id);
              const pr = progresso(lista);
              const dev = lista.filter((p) => p.status === 'devolvida').length;
              const sem = lista.filter((p) => p.destino === 'interno' && !p.arquivo_caminho).length;
              return (
                <button key={s.id} onClick={() => { setSetor(s.id); setSel(new Set()); setErro(''); setAviso(''); }}
                  className={`rounded-xl p-4 text-left ring-1 transition ${setor === s.id ? 'bg-roxo-50 ring-roxo-300 dark:bg-roxo-700/20' : 'bg-superficie ring-borda hover:ring-roxo-200'}`}>
                  <div className="flex items-center justify-between"><span className="font-semibold">{s.rotulo}</span><span className="text-xs text-suave">{s.arquivo}</span></div>
                  <div className="mt-1 text-sm tabular-nums">{!lista.length ? 'Nenhuma peça' : aberto ? `${lista.length} peça(s)` : `${pr.feitas}/${pr.total} ${s.feitos.toLowerCase()}`}</div>
                  <div className="mt-1 flex gap-1.5">{sem > 0 && <Selo cor="vermelho">{sem} sem arquivo</Selo>}{dev > 0 && <Selo cor="vermelho">{dev} devolvida(s)</Selo>}</div>
                </button>
              );
            })}
          </div>

          <Cartao className="p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
              <div className="font-semibold">{info.rotulo} <span className="font-normal text-suave">· {lote.nome} · {doSetor.length} peça(s)</span></div>
              {editar && (
                <div className="flex flex-wrap gap-2">
                  {aberto && <Botao variante="secundario" tamanho="sm" onClick={() => setPasta(true)} disabled={ocupado}><FolderOpen size={14} /> Adicionar pasta</Botao>}
                  <Botao variante="secundario" tamanho="sm" onClick={() => input.current?.click()} disabled={ocupado}><Upload size={14} /> {aberto ? `Enviar ${info.arquivo}` : 'Trocar arquivos'}</Botao>
                  {devolvidasSel.length > 0 && (
                    <Botao tamanho="sm" disabled={ocupado} onClick={() => agir(async () => { const n = await liberarPecas(devolvidasSel.map((p) => p.id)); setSel(new Set()); setAviso(`${n} peça(s) de volta para a fila.`); })}>
                      <Send size={14} /> Liberar de novo ({devolvidasSel.length})
                    </Botao>
                  )}
                  <Botao variante="secundario" tamanho="sm" onClick={() => setTerceirizar(true)} disabled={ocupado || !paraTerceiro.length}><Factory size={14} /> Terceirizar{paraTerceiro.length ? ` (${paraTerceiro.length})` : ''}</Botao>
                  <input ref={input} type="file" multiple accept={info.aceita} className="sr-only" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) enviarVarios(f); }} />
                </div>
              )}
            </div>
            {(erro || aviso) && <div className="px-4 pt-3">{erro ? <Aviso>{erro}</Aviso> : <Aviso tipo="info">{aviso}</Aviso>}</div>}
            <div
              onDragOver={(e) => { if (!editar) return; e.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => { if (!editar) return; e.preventDefault(); setArrastando(false); const f = [...e.dataTransfer.files]; if (f.length) enviarVarios(f); }}
              className={arrastando ? 'bg-roxo-50/60 outline-dashed outline-2 -outline-offset-4 outline-roxo-300 dark:bg-roxo-700/10' : ''}
            >
              {doSetor.length === 0 ? (
                <Vazio>
                  <FileUp className="mx-auto mb-2 text-suave" size={28} />
                  {editar && aberto ? <>Use "Adicionar pasta" ou arraste aqui os arquivos {info.arquivo} de {info.rotulo.toLowerCase()} do {lote.nome}.<br />O código é o nome do arquivo; o último número depois do "-" é a quantidade.</> : 'Nenhuma peça neste lote.'}
                </Vazio>
              ) : (
                <TabelaPecas pecas={doSetor} setor={setor} editar={editar} sel={sel} trocar={trocar} todos={marcaveis}
                  setTodos={(v) => setSel(v ? new Set(marcaveis.map((p) => p.id)) : new Set())} agir={agir} />
              )}
              {editar && doSetor.length > 0 && <p className="px-4 py-2 text-xs text-suave">Dica: arraste arquivos {info.arquivo} em cima da lista. Mesmo código = troca o arquivo da peça (se já estava na produção, volta para a fila como "Revisado").</p>}
            </div>
          </Cartao>

          <Modal aberto={enviando} titulo={`Enviar ${lote.nome} para a produção`} onFechar={() => setEnviando(false)}>
            <div className="space-y-3 text-sm">
              <p>As peças internas vão para a fila de cada setor. Depois de enviado, o lote não recebe peças novas (crie outro lote).</p>
              <ul className="space-y-1">
                {SETORES.map((s) => {
                  const lista = doLote.filter((p) => p.setor === s.id);
                  const terc = lista.filter((p) => p.destino === 'terceiro').length;
                  return <li key={s.id} className="flex justify-between"><span>{s.rotulo}</span><span className="tabular-nums text-suave">{lista.length - terc} peça(s){terc ? ` + ${terc} terceirizada(s)` : ''}</span></li>;
                })}
              </ul>
              <div className="flex justify-end gap-2">
                <Botao variante="secundario" onClick={() => setEnviando(false)}>Cancelar</Botao>
                <Botao disabled={ocupado} onClick={() => agir(async () => { const n = await enviarLote(lote.id); setEnviando(false); setAviso(`${lote.nome} enviado: ${n} peça(s) na fila da produção.`); })}><Send size={15} /> Enviar lote</Botao>
              </div>
            </div>
          </Modal>
          <PastaModal aberto={pasta} setor={setor} projetoCodigo={projetoCodigo} pecas={doSetor.filter((p) => p.destino === 'interno')} onFechar={() => setPasta(false)}
            onConfirmar={async (arquivos, extra) => { setPasta(false); await enviarVarios(arquivos, extra); }} />
          <TerceirizarModal aberto={terceirizar} pecas={paraTerceiro} setor={setor} projetoCodigo={projetoCodigo} onFechar={() => setTerceirizar(false)}
            onConfirmar={(obs) => agir(async () => { const n = await terceirizarPecas(paraTerceiro.map((p) => p.id), obs); setSel(new Set()); setTerceirizar(false); setAviso(`${n} peça(s) enviadas para Compras orçar.`); })} />
        </>
      )}
    </div>
  );
}

function TabelaPecas({ pecas, setor, editar, sel, trocar, todos, setTodos, agir }: {
  pecas: Peca[]; setor: Setor; editar: boolean; sel: Set<string>; trocar: (id: string, v: boolean) => void; todos: Peca[]; setTodos: (v: boolean) => void;
  agir: (f: () => Promise<unknown>, msg?: string) => Promise<boolean>;
}) {
  const salvar = (p: Peca, d: DadosPeca) => agir(() => editarPeca(p.id, d));
  const trocarArquivo = useRef<{ peca: Peca | null; el: HTMLInputElement | null }>({ peca: null, el: null });
  const info = infoSetor(setor);
  return (
    <div className="overflow-x-auto">
      <input ref={(el) => { trocarArquivo.current.el = el; }} type="file" accept={info.aceita} className="sr-only"
        onChange={(e) => { const f = e.target.files?.[0]; const p = trocarArquivo.current.peca; e.target.value = ''; if (f && p) agir(() => enviarArquivo(p.id, f), 'Arquivo enviado.'); }} />
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-pagina text-left text-xs text-suave">
          <tr>
            <th className="w-8 px-3 py-2">{editar && <Caixa marcado={todos.length > 0 && todos.every((p) => sel.has(p.id))} onChange={setTodos} />}</th>
            <th className="px-2 py-2 font-medium">Peça</th>
            <th className="px-2 py-2 font-medium">Material</th>
            {setor !== 'usinagem' && <th className={`${setor === 'laser_tubo' ? 'min-w-[220px]' : 'w-24'} px-2 py-2 font-medium`}>{info.medida}</th>}
            <th className="w-20 px-2 py-2 text-right font-medium">Qtd</th>
            <th className="px-2 py-2 font-medium">Arquivo</th>
            <th className="px-2 py-2 font-medium">Situação</th>
            <th className="w-16 px-2 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {gruposMaterialEspessura(pecas).flatMap((g) => [
            <tr key={`g-${g.chave}`} className="bg-pagina/60">
              <td className="px-3 py-1.5">{editar && <Caixa marcado={g.pecas.filter((p) => p.destino === 'interno' && p.status !== 'concluida').every((p) => sel.has(p.id)) && g.pecas.some((p) => sel.has(p.id))}
                onChange={(v) => g.pecas.filter((p) => p.destino === 'interno' && p.status !== 'concluida').forEach((p) => trocar(p.id, v))} />}</td>
              <td colSpan={20} className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-suave">{g.titulo} <span className="font-normal normal-case">· {g.pecas.length} peça(s), {fmtQtd(g.pecas.reduce((s, p) => s + p.quantidade, 0))} un</span></td>
            </tr>,
            ...g.pecas.map((p) => {
            const pode = editar && p.destino === 'interno';
            const s = situacao(p, setor);
            return (
              <tr key={p.id} className="align-middle hover:bg-pagina">
                <td className="px-3 py-1.5">{pode && p.status !== 'concluida' && <Caixa marcado={sel.has(p.id)} onChange={(v) => trocar(p.id, v)} />}</td>
                <td className="whitespace-nowrap px-2 py-1 font-mono text-[15px] font-semibold">{p.codigo}</td>
                <td className="min-w-[140px] px-1 py-1"><CampoCelula valor={p.material} disabled={!pode} lista="prod-materiais" placeholder="Ex.: Aço carbono" onConfirmar={(v) => salvar(p, { material: v })} /></td>
                {setor !== 'usinagem' && <td className="px-1 py-1"><CampoCelula valor={p.espessura} disabled={!pode} lista={setor === 'laser_tubo' ? 'prod-perfis' : undefined} placeholder={info.exemploMedida} onConfirmar={(v) => salvar(p, { espessura: v })} /></td>}
                <td className="px-1 py-1 text-right"><CampoCelula valor={fmtQtd(p.quantidade)} disabled={!pode} onConfirmar={(v) => { const n = Number(v.replace(/\./g, '').replace(',', '.')); if (n > 0) salvar(p, { quantidade: n }); }} /></td>
                <td className="px-2 py-1">
                  <div className="flex items-center gap-1.5">
                    {p.arquivo_caminho ? (
                      <button onClick={() => abrirArquivo(p, setor === 'laser' || setor === 'laser_tubo')} className="inline-flex items-center gap-1 whitespace-nowrap text-roxo-600 hover:underline dark:text-roxo-100" title={p.arquivo_nome}>
                        <Download size={13} className="shrink-0" /> {extensao(p.arquivo_nome).toUpperCase() || 'Arquivo'}
                      </button>
                    ) : <span className="text-xs text-red-600">sem arquivo</span>}
                    {p.revisao > 1 && <span className="text-[10px] text-suave">rev {p.revisao}</span>}
                    {pode && <button className="text-xs text-suave hover:text-texto" onClick={() => { trocarArquivo.current.peca = p; trocarArquivo.current.el?.click(); }}>{p.arquivo_caminho ? 'trocar' : 'enviar'}</button>}
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-1">
                  <Selo cor={s.cor}>{s.rotulo}</Selo>
                  {p.status === 'devolvida' && p.devolvida_motivo && <div className="mt-0.5 max-w-[220px] text-xs text-red-600">{p.devolvida_motivo}</div>}
                </td>
                <td className="px-2 py-1 text-right">
                  {pode && (p.status === 'rascunho' || p.status === 'devolvida') && (
                    <button className="rounded p-1 text-suave hover:text-red-600" title="Excluir peça" onClick={() => confirm(`Excluir a peça ${p.codigo}?`) && agir(() => excluirPeca(p.id))}><Trash2 size={15} /></button>
                  )}
                  {pode && p.feito > 0 && (
                    <button className="rounded p-1 text-suave hover:text-texto" title="Desfazer a marcação do operador" onClick={() => confirm('Voltar a peça para a fila (quantidade feita volta para zero)?') && agir(() => reabrirPeca(p.id))}><Undo2 size={15} /></button>
                  )}
                </td>
              </tr>
            );
          })])}
        </tbody>
      </table>
      <datalist id="prod-perfis">{PERFIS_TUBO.map((m) => <option key={m} value={`${m} `} />)}</datalist>
      <datalist id="prod-materiais">{['Aço carbono', 'Inox 304', 'Inox 316', 'Alumínio', 'Galvanizado'].map((m) => <option key={m} value={m} />)}</datalist>
    </div>
  );
}

function TerceirizarModal({ aberto, pecas, setor, projetoCodigo, onFechar, onConfirmar }: {
  aberto: boolean; pecas: Peca[]; setor: Setor; projetoCodigo: string; onFechar: () => void; onConfirmar: (obs: string) => void;
}) {
  const [obs, setObs] = useState('');
  const semArquivo = pecas.filter((p) => !p.arquivo_caminho);
  return (
    <Modal aberto={aberto} titulo={`Terceirizar ${infoSetor(setor).rotulo.toLowerCase()}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <p>As peças abaixo saem da fila do operador e viram uma solicitação de serviço em <b>Compras</b> (projeto {projetoCodigo}), com o arquivo anexado, para orçar com um terceiro.</p>
        <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-suave">{pecas.map((p) => <li key={p.id}>{p.codigo} · {fmtQtd(p.quantidade - p.feito)} un</li>)}</ul>
        {semArquivo.length > 0 && <Aviso>Envie o arquivo antes: {semArquivo.map((p) => p.codigo).join(', ')}.</Aviso>}
        <label className="block"><span className="mb-1 block text-xs font-medium text-suave">Observação para Compras (opcional)</span>
          <AreaTexto value={obs} onChange={(e) => setObs(e.target.value)} placeholder='Ex.: chapa de 1", nosso laser não corta' />
        </label>
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={() => onConfirmar(obs)} disabled={!pecas.length || semArquivo.length > 0}><Factory size={15} /> Enviar para Compras</Botao></div>
      </div>
    </Modal>
  );
}

// "Adicionar pasta": a Engenharia escolhe material e espessura e seleciona a pasta do computador.
// O ERP lê os arquivos da pasta, mostra código e quantidade de cada peça e só grava ao confirmar.
function PastaModal({ aberto, setor, projetoCodigo, pecas, onFechar, onConfirmar }: {
  aberto: boolean; setor: Setor; projetoCodigo: string; pecas: Peca[];
  onFechar: () => void; onConfirmar: (arquivos: File[], extra: DadosPeca) => Promise<void>;
}) {
  const info = infoSetor(setor);
  const [material, setMaterial] = useState('');
  const [espessura, setEspessura] = useState('');
  const exigeMedida = setor !== 'usinagem';
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [nomePasta, setNomePasta] = useState('');
  const [salvando, setSalvando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const aceitos = arquivos.filter((f) => arquivoAceito(setor, f.name));
  const linhas = casarArquivos(aceitos.map((f) => f.name), pecas).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }));
  const validas = linhas.filter((l) => !l.pedido || l.pedido === projetoCodigo);
  const fechar = () => { setArquivos([]); setNomePasta(''); onFechar(); };
  const confirmar = async () => {
    setSalvando(true);
    try {
      const extra: DadosPeca = { material: material.trim(), espessura: espessura.trim() };
      await onConfirmar(aceitos, extra); setArquivos([]); setNomePasta('');
    } finally { setSalvando(false); }
  };
  return (
    <Modal aberto={aberto} titulo={`Adicionar pasta · ${info.rotulo}`} onFechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm"><span className="mb-1 block font-medium">Material *</span>
            <datalist id="prod-materiais-pasta">{['Aço carbono', 'Inox 304', 'Inox 316', 'Alumínio', 'Galvanizado'].map((m) => <option key={m} value={m} />)}</datalist>
            <input list="prod-materiais-pasta" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="Ex.: Aço carbono"
              className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-marinho-500" />
          </label>
          <label className="block text-sm"><span className="mb-1 block font-medium">{info.medida}{exigeMedida ? ' *' : ''}</span>
            <datalist id="prod-perfis-pasta">{PERFIS_TUBO.map((m) => <option key={m} value={`${m} `} />)}</datalist>
            <input value={espessura} onChange={(e) => setEspessura(e.target.value)} placeholder={`Ex.: ${info.exemploMedida}`} list={setor === 'laser_tubo' ? 'prod-perfis-pasta' : undefined}
              className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-marinho-500" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Botao variante="secundario" onClick={() => entrada.current?.click()}><FolderOpen size={14} /> {nomePasta ? 'Trocar pasta' : 'Selecionar pasta'}</Botao>
          {nomePasta && <span className="text-sm text-suave">Pasta <b className="text-texto">{nomePasta}</b>: {aceitos.length} arquivo(s) {info.arquivo}{arquivos.length > aceitos.length ? `, ${arquivos.length - aceitos.length} outro(s) ignorado(s)` : ''}</span>}
          <input ref={entrada} type="file" multiple className="sr-only"
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => {
              const f = [...(e.target.files ?? [])]; e.target.value = '';
              setArquivos(f); setNomePasta(f[0]?.webkitRelativePath.split('/')[0] ?? '');
            }} />
        </div>
        {linhas.length > 0 && (
          <div className="max-h-72 overflow-auto rounded-lg ring-1 ring-borda">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-superficie text-left text-xs text-suave"><tr><th className="px-3 py-2">Código da peça</th><th className="px-3 py-2 text-right">Qtd.</th><th className="px-3 py-2">Situação</th></tr></thead>
              <tbody>
                {linhas.map((l) => {
                  const outro = l.pedido && l.pedido !== projetoCodigo;
                  return (
                    <tr key={l.nome} className="border-t border-borda">
                      <td className="px-3 py-1.5 font-mono text-xs">{l.codigo}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{l.quantidade ?? <span className="text-suave">1</span>}</td>
                      <td className="px-3 py-1.5">{outro ? <Selo cor="vermelho">Outro pedido ({l.pedido}), ignorado</Selo> : l.peca ? <Selo cor="amarelo">Troca o arquivo da peça</Selo> : <Selo cor="verde">Nova</Selo>}
                        {!l.quantidade && !outro && <span className="ml-1 text-xs text-suave">sem quantidade no nome (fica 1)</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-suave">O código da peça é o nome inteiro do arquivo (ex.: 26-04-022-0A-07-007-01-01). O último número depois do "-" é sempre a quantidade; se não houver, fica 1.</p>
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={fechar}>Cancelar</Botao>
        <Botao onClick={confirmar} disabled={salvando || !validas.length || !material.trim() || (exigeMedida && !espessura.trim())}>
          <FolderOpen size={14} /> Adicionar {validas.length} peça(s)
        </Botao></div>
      </div>
    </Modal>
  );
}

