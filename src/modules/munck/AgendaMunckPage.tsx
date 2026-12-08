import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Clock, MapPin, Pencil, Plus, Truck, User, X } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, hojeISO, mensagemErro } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Campo, CampoEscolha, Cartao, Entrada, Modal, Selecao, Selo, Vazio } from '@/shared/ui';
import { cancelarAgendamento, salvarAgendamento, useAgendamentos, useClientesMunck, useOperadores, useVeiculos, type Agendamento } from './api';
import { diasDoMes } from './regras';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const COR: Record<Agendamento['status'], 'amarelo' | 'verde' | 'cinza'> = { agendado: 'amarelo', realizado: 'verde', cancelado: 'cinza' };
const ROTULO: Record<Agendamento['status'], string> = { agendado: 'Agendado', realizado: 'Realizado', cancelado: 'Cancelado' };

// Munck → Agenda (decisão 150): o cliente pede um dia, a gente agenda e não esquece. Entra também na Agenda do operador.
export function AgendaMunckPage() {
  const { pode } = useAuth();
  const criar = pode('munck', 'criar');
  const qc = useQueryClient();
  const hoje = hojeISO();
  const [ano, setAno] = useState(Number(hoje.slice(0, 4)));
  const [mes, setMes] = useState(Number(hoje.slice(5, 7)) - 1);
  const [dia, setDia] = useState(hoje);
  const [editando, setEditando] = useState<Partial<Agendamento> | null>(null);
  const [erro, setErro] = useState('');
  const { data: ags = [], error } = useAgendamentos();
  const { data: operadores = [] } = useOperadores();
  const { data: veiculos = [] } = useVeiculos();
  const nomeOp = (id: string | null) => operadores.find((o) => o.id === id)?.nome ?? '';
  const nomeVeic = (id: string | null) => veiculos.find((v) => v.id === id)?.nome ?? '';
  const porDia = useMemo(() => {
    const m = new Map<string, Agendamento[]>();
    for (const a of ags) { if (!m.has(a.data)) m.set(a.data, []); m.get(a.data)!.push(a); }
    return m;
  }, [ags]);
  const mudarMes = (d: number) => { const n = mes + d; setAno(ano + Math.floor(n / 12)); setMes(((n % 12) + 12) % 12); };
  const proximos = ags.filter((a) => a.status === 'agendado' && a.data >= hoje).slice(0, 8);
  const doDia = porDia.get(dia) ?? [];

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Agenda do munck" subtitulo="Serviços pedidos pelos clientes. Cada agendamento também aparece na Agenda do operador, com os lembretes."
        acoes={criar && <Botao onClick={() => setEditando({ data: dia, hora: '07:00' })}><Plus size={15} /> Novo agendamento</Botao>} />
      {(error || erro) && <Aviso>{erro || mensagemErro(error)}</Aviso>}
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Cartao className="p-3 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <button className="rounded-lg p-1.5 hover:bg-pagina" onClick={() => mudarMes(-1)} aria-label="Mês anterior"><ChevronLeft size={18} /></button>
            <div className="font-semibold">{MESES[mes]} de {ano}</div>
            <button className="rounded-lg p-1.5 hover:bg-pagina" onClick={() => mudarMes(1)} aria-label="Próximo mês"><ChevronRight size={18} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-suave">{['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <div key={d}>{d}</div>)}</div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {diasDoMes(ano, mes).map((d, i) => {
              if (!d) return <div key={i} />;
              const lista = (porDia.get(d) ?? []).filter((a) => a.status !== 'cancelado');
              return (
                <button key={d} onClick={() => setDia(d)}
                  className={`flex min-h-[64px] flex-col items-stretch rounded-lg p-1 text-left text-xs ring-1 transition sm:min-h-[84px] ${d === dia ? 'bg-roxo-50 ring-roxo-300 dark:bg-roxo-700/20' : 'ring-borda hover:bg-pagina'}`}>
                  <span className={`mb-0.5 self-end rounded-full px-1.5 tabular-nums ${d === hoje ? 'bg-roxo-500 font-semibold text-white' : 'text-suave'}`}>{Number(d.slice(8))}</span>
                  {lista.slice(0, 2).map((a) => (
                    <span key={a.id} className={`truncate rounded px-1 py-0.5 text-[10px] font-medium ${a.status === 'realizado' ? 'bg-petroleo-50 text-petroleo-600 dark:bg-petroleo-600/30 dark:text-teal-100' : 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200'}`}>
                      {a.hora?.slice(0, 5)} {a.cliente_nome}
                    </span>
                  ))}
                  {lista.length > 2 && <span className="text-[10px] text-suave">+{lista.length - 2}</span>}
                </button>
              );
            })}
          </div>
        </Cartao>
        <div className="space-y-4">
          <Cartao>
            <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">{dataBR(dia)}</h2>
              {criar && <Botao variante="fantasma" tamanho="sm" onClick={() => setEditando({ data: dia, hora: '07:00' })}><Plus size={14} /> Agendar</Botao>}</div>
            {doDia.length === 0 ? <p className="text-sm text-suave">Nada agendado neste dia.</p> : (
              <ul className="space-y-2">{doDia.map((a) => <ItemAgenda key={a.id} a={a} operador={nomeOp(a.operador_id)} veiculo={nomeVeic(a.veiculo_id)} podeEditar={criar} onEditar={() => setEditando(a)}
                onCancelar={async () => { const m = prompt('Motivo do cancelamento (opcional):'); if (m === null) return; try { await cancelarAgendamento(a.id, m); await qc.invalidateQueries({ queryKey: ['munck'] }); } catch (e) { setErro(mensagemErro(e)); } }} />)}</ul>
            )}
          </Cartao>
          <Cartao>
            <h2 className="mb-2 font-semibold">Próximos serviços</h2>
            {proximos.length === 0 ? <Vazio>Nenhum serviço agendado.</Vazio> : (
              <ul className="divide-y divide-borda text-sm">{proximos.map((a) => (
                <li key={a.id} className="flex cursor-pointer items-center justify-between gap-2 py-2 hover:text-roxo-600" onClick={() => { setDia(a.data); setAno(Number(a.data.slice(0, 4))); setMes(Number(a.data.slice(5, 7)) - 1); }}>
                  <span className="min-w-0"><span className="font-medium">{a.cliente_nome}</span><span className="block truncate text-xs text-suave">{nomeOp(a.operador_id) || 'Sem operador'}{a.local && ` · ${a.local}`}</span></span>
                  <span className="shrink-0 text-xs tabular-nums text-suave">{dataBR(a.data).slice(0, 5)} {a.hora?.slice(0, 5)}</span>
                </li>
              ))}</ul>
            )}
          </Cartao>
        </div>
      </div>
      {editando && <AgendamentoModal inicial={editando} onFechar={() => setEditando(null)} />}
    </div>
  );
}

function ItemAgenda({ a, operador, veiculo, podeEditar, onEditar, onCancelar }: { a: Agendamento; operador: string; veiculo: string; podeEditar: boolean; onEditar: () => void; onCancelar: () => void }) {
  return (
    <li className="rounded-lg p-3 ring-1 ring-borda">
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium">{a.cliente_nome}</div>
        <Selo cor={COR[a.status]}>{ROTULO[a.status]}</Selo>
      </div>
      <div className="mt-1 space-y-0.5 text-xs text-suave">
        <div className="flex items-center gap-1"><Clock size={12} /> {a.hora ? a.hora.slice(0, 5) : 'Dia todo'}</div>
        {a.local && <div className="flex items-center gap-1"><MapPin size={12} /> {a.local}</div>}
        <div className="flex items-center gap-1"><User size={12} /> {operador || 'Sem operador'}</div>
        {veiculo && <div className="flex items-center gap-1"><Truck size={12} /> {veiculo}</div>}
        {a.descricao && <div className="pt-1 text-texto">{a.descricao}</div>}
        {a.status === 'cancelado' && a.cancelado_motivo && <div>Motivo: {a.cancelado_motivo}</div>}
      </div>
      {podeEditar && a.status === 'agendado' && (
        <div className="mt-2 flex gap-1">
          <Botao variante="secundario" tamanho="sm" onClick={onEditar}><Pencil size={13} /> Alterar</Botao>
          <Botao variante="fantasma" tamanho="sm" onClick={onCancelar}><X size={13} /> Cancelar</Botao>
        </div>
      )}
    </li>
  );
}

function AgendamentoModal({ inicial, onFechar }: { inicial: Partial<Agendamento>; onFechar: () => void }) {
  const qc = useQueryClient();
  const { data: clientes = [] } = useClientesMunck();
  const { data: operadores = [] } = useOperadores();
  const { data: veiculos = [] } = useVeiculos();
  const [f, setF] = useState({
    cliente: inicial.cliente_nome ?? '', cliente_id: inicial.munck_cliente_id ?? null as string | null, local: inicial.local ?? '', data: inicial.data ?? hojeISO(),
    hora: inicial.hora?.slice(0, 5) ?? '', operador_id: inicial.operador_id ?? '', veiculo_id: inicial.veiculo_id ?? '', descricao: inicial.descricao ?? '',
  });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const escolherCliente = (nome: string) => {
    const c = clientes.find((x) => x.nome.toLowerCase() === nome.trim().toLowerCase());
    setF({ ...f, cliente: c?.nome ?? nome, cliente_id: c?.id ?? null });
  };
  const salvar = async () => {
    setErro(''); setSalvando(true);
    try {
      await salvarAgendamento({ id: inicial.id ?? '', munck_cliente_id: f.cliente_id ?? '', cliente_nome: f.cliente, local: f.local, data: f.data, hora: f.hora, operador_id: f.operador_id, veiculo_id: f.veiculo_id, descricao: f.descricao });
      await qc.invalidateQueries({ queryKey: ['munck'] }); await qc.invalidateQueries({ queryKey: ['agenda'] });
      onFechar();
    } catch (e) { setErro(mensagemErro(e)); } finally { setSalvando(false); }
  };
  return (
    <Modal aberto titulo={inicial.id ? 'Alterar agendamento' : 'Novo agendamento do munck'} onFechar={onFechar}>
      <div className="space-y-3">
        <Campo rotulo="Cliente *"><CampoEscolha celula={false} valor={f.cliente} placeholder="Escolha da lista ou digite" opcoes={clientes.filter((c) => c.ativo).map((c) => ({ valor: c.nome }))} onConfirmar={escolherCliente} /></Campo>
        {!f.cliente_id && f.cliente && <p className="-mt-2 text-xs text-amber-600">Cliente fora do cadastro do munck (aba Clientes). Dá para agendar; no fechamento ele é ligado ao cadastro.</p>}
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Dia *"><Entrada type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} /></Campo>
          <Campo rotulo="Hora (vazio = dia todo)"><Entrada type="time" value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} /></Campo>
        </div>
        <Campo rotulo="Local / endereço"><Entrada value={f.local} onChange={(e) => setF({ ...f, local: e.target.value })} placeholder="Onde vai ser o serviço" /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Operador"><Selecao value={f.operador_id} onChange={(e) => setF({ ...f, operador_id: e.target.value })}><option value="">—</option>{operadores.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}</Selecao></Campo>
          <Campo rotulo="Caminhão munck"><Selecao value={f.veiculo_id} onChange={(e) => setF({ ...f, veiculo_id: e.target.value })}><option value="">—</option>{veiculos.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</Selecao></Campo>
        </div>
        <Campo rotulo="O que vai ser feito"><AreaTexto value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={salvar} disabled={salvando || !f.cliente.trim() || !f.data}>Salvar</Botao></div>
      </div>
    </Modal>
  );
}
