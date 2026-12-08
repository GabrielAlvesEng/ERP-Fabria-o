import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { HandCoins, Lock } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, mensagemErro, moeda, numeroBR } from '@/shared/lib/formato';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Cartao, Entrada, EntradaMoeda, EsqueletoTabela, Modal, Selo, Vazio } from '@/shared/ui';
import { definirValor, fecharPacote, useApontamentos, usePacotes, usePodeFechar, useValores, type Apontamento } from './api';
import { abertosPorCliente, fmtHoras, totalPacote } from './regras';
import { DetalheApontamento } from './ApontamentosPage';

const COR_SIT: Record<string, 'amarelo' | 'azul' | 'verde' | 'vermelho' | 'roxo'> = {
  'Aguardando NF': 'amarelo', 'NF pedida ao escritório': 'roxo', 'NF emitida': 'azul', Pago: 'verde', 'Cancelado no Financeiro': 'vermelho',
};

// Munck → Fechamento (decisão 150): horas abertas por cliente; fechar o pacote manda para o À receber do Financeiro.
export function FechamentoPage() {
  const { pode } = useAuth();
  const { data: lista = [], isLoading } = useApontamentos();
  const { data: pacotes = [] } = usePacotes();
  const { data: podeFechar = false } = usePodeFechar();
  const { data: valores = new Map<string, number>() } = useValores();
  const grupos = useMemo(() => abertosPorCliente(lista), [lista]);
  const [fechando, setFechando] = useState<{ grupo: (typeof grupos)[number]; ids: string[] } | null>(null);
  const [ver, setVer] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Fechamento" subtitulo="Horas de munck que ainda não foram cobradas, por cliente. Ao fechar o pacote, ele vai para o Financeiro (À receber) para emitir a NF." />
      {!podeFechar && <Aviso tipo="info"><span className="inline-flex items-center gap-1.5"><Lock size={14} /> Só Gabriel, Pedro e Fabiano fecham pacotes (permissão "Munck: aprovar" no RH).</span></Aviso>}
      {isLoading ? <EsqueletoTabela /> : grupos.length === 0 ? <Cartao><Vazio>Nenhuma hora em aberto.</Vazio></Cartao> : grupos.map((g) => (
        <GrupoCliente key={g.chave} grupo={g} valorHora={g.empresa_id ? valores.get(g.empresa_id) : undefined} podeFechar={podeFechar}
          onFechar={(ids) => setFechando({ grupo: g, ids })} onVer={setVer} />
      ))}

      <Cartao className="p-0">
        <div className="border-b border-borda px-4 py-3 font-semibold">Pacotes fechados</div>
        {pacotes.length === 0 ? <Vazio>Nenhum pacote fechado ainda.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr><th className="px-4 py-2 font-medium">Fechado em</th><th className="px-2 py-2 font-medium">Cliente</th><th className="px-2 py-2 text-right font-medium">Horas</th>
                  <th className="px-2 py-2 text-right font-medium">Valor</th><th className="px-2 py-2 font-medium">Situação no Financeiro</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {pacotes.map((p) => (
                  <tr key={p.id} className="hover:bg-pagina">
                    <td className="whitespace-nowrap px-4 py-2">{dataHoraBR(p.criado_em)}<div className="text-xs text-suave">{p.criado_por_nome}</div></td>
                    <td className="px-2 py-2 font-medium">{p.cliente_nome}<div className="text-xs font-normal text-suave">{p.apontamentos} apontamento(s) · {moeda(p.valor_hora)}/h{p.extras > 0 && ` + ${p.extras_descricao || 'extras'} ${moeda(p.extras)}`}</div></td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtHoras(p.horas)}</td>
                    <td className="px-2 py-2 text-right font-medium tabular-nums">{moeda(p.valor_total)}</td>
                    <td className="px-2 py-2"><Selo cor={COR_SIT[p.situacao] ?? 'cinza'}>{p.situacao}</Selo></td>
                    <td className="px-2 py-2 text-right">{p.receber_id && pode('financeiro', 'ler') && <Link to={`/financeiro/receber/${p.receber_id}`} className="text-xs text-roxo-600 hover:underline dark:text-roxo-100">Abrir no Financeiro</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      {fechando && <FecharModal grupo={fechando.grupo} ids={fechando.ids} valorPadrao={fechando.grupo.empresa_id ? valores.get(fechando.grupo.empresa_id) : undefined} onFechar={() => setFechando(null)} />}
      {ver && <DetalheApontamento id={ver} operador="" onFechar={() => setVer(null)} />}
    </div>
  );
}

function GrupoCliente({ grupo, valorHora, podeFechar, onFechar, onVer }: {
  grupo: { cliente: string; empresa_id: string | null; horas: number; itens: Apontamento[] }; valorHora?: number; podeFechar: boolean;
  onFechar: (ids: string[]) => void; onVer: (id: string) => void;
}) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(grupo.itens.map((i) => i.id)));
  const escolhidos = grupo.itens.filter((i) => sel.has(i.id));
  const horas = Math.round(escolhidos.reduce((s, i) => s + i.horas, 0) * 100) / 100;
  return (
    <Cartao className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
        <div>
          <div className="font-semibold">{grupo.cliente}{!grupo.empresa_id && <span className="ml-2 text-xs font-normal text-amber-600">fora do cadastro de Empresas</span>}</div>
          <div className="text-sm text-suave">{grupo.itens.length} apontamento(s) · {fmtHoras(grupo.horas)} em aberto{valorHora != null && ` · ${moeda(valorHora)}/h`}</div>
        </div>
        {podeFechar && <Botao disabled={!escolhidos.length} onClick={() => onFechar(escolhidos.map((i) => i.id))}><HandCoins size={15} /> Fechar pacote ({fmtHoras(horas)})</Botao>}
      </div>
      <ul className="divide-y divide-borda text-sm">
        {grupo.itens.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-4 py-2">
            {podeFechar && <Caixa marcado={sel.has(i.id)} onChange={(v) => setSel((s) => { const n = new Set(s); if (v) n.add(i.id); else n.delete(i.id); return n; })} />}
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

function FecharModal({ grupo, ids, valorPadrao, onFechar }: { grupo: { cliente: string; empresa_id: string | null; itens: Apontamento[] }; ids: string[]; valorPadrao?: number; onFechar: () => void }) {
  const qc = useQueryClient();
  const itens = grupo.itens.filter((i) => ids.includes(i.id));
  const horas = Math.round(itens.reduce((s, i) => s + i.horas, 0) * 100) / 100;
  const [valorTxt, setValorTxt] = useState(valorPadrao != null ? String(valorPadrao) : '');
  const [extrasTxt, setExtrasTxt] = useState('');
  const paraNumero = (t: string) => { const n = Number(numeroBR(t)); return t.trim() && Number.isFinite(n) ? n : null; };
  const valor = paraNumero(valorTxt);
  const extras = paraNumero(extrasTxt);
  const [extrasDesc, setExtrasDesc] = useState('');
  const [pedido, setPedido] = useState('');
  const [salvarValor, setSalvarValor] = useState(true);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const total = totalPacote(horas, valor ?? 0, extras ?? 0);
  const confirmar = async () => {
    setErro(''); setOcupado(true);
    try {
      await fecharPacote(ids, { valor_hora: valor, extras: extras ?? 0, extras_descricao: extrasDesc, pedido_cliente: pedido });
      if (salvarValor && grupo.empresa_id && valor != null && valor !== valorPadrao) await definirValor(grupo.empresa_id, valor);
      await qc.invalidateQueries({ queryKey: ['munck'] }); await qc.invalidateQueries({ queryKey: ['financeiro'] });
      onFechar();
    } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
  };
  return (
    <Modal aberto titulo={`Fechar pacote · ${grupo.cliente}`} onFechar={onFechar}>
      <div className="space-y-3 text-sm">
        <p>{itens.length} apontamento(s), dias {itens.map((i) => dataBR(i.data).slice(0, 5)).join(', ')}: <b>{fmtHoras(horas)}</b>.</p>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Valor da hora *"><EntradaMoeda value={valorTxt} onChange={setValorTxt} /></Campo>
          <Campo rotulo="Nº do pedido do cliente"><Entrada value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Opcional" /></Campo>
          <Campo rotulo="Extras (deslocamento…)"><EntradaMoeda value={extrasTxt} onChange={setExtrasTxt} /></Campo>
          <Campo rotulo="Descrição do extra"><Entrada value={extrasDesc} onChange={(e) => setExtrasDesc(e.target.value)} placeholder="Ex.: deslocamento" /></Campo>
        </div>
        {grupo.empresa_id && <Caixa marcado={salvarValor} onChange={setSalvarValor}>Guardar este valor da hora para {grupo.cliente}</Caixa>}
        <div className="rounded-lg bg-pagina p-3 text-base">
          {fmtHoras(horas)} × {moeda(valor ?? 0)}{extras ? ` + ${moeda(extras)}` : ''} = <b>{moeda(total)}</b>
        </div>
        <p className="text-xs text-suave">Vira um faturamento avulso no Financeiro → À receber, com os dias na descrição. Os apontamentos ficam travados.</p>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={confirmar} disabled={ocupado || valor == null || total <= 0}><HandCoins size={15} /> Fechar e mandar para o Financeiro</Botao></div>
      </div>
    </Modal>
  );
}
