import { useMemo, useState } from 'react';
import { Camera, CheckCircle2, CloudOff, RefreshCw, Send, WifiOff, X } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, hojeISO } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Campo, CampoEscolha, Cartao, Entrada, Selecao } from '@/shared/ui';
import { Assinatura } from './Assinatura';
import { guardarNaFila, novoUuid, useAgendamentos, useClientesMunck, useFilaMunck, useOperadores, useVeiculos, type ApontamentoLocal } from './api';
import { reduzirFoto } from './fotos';
import { calcularHoras, fmtHoras, lerHoras } from './regras';

const MAX_FOTOS = 5;

// Munck → Apontar (decisão 150): o operador preenche no celular, na obra, e o responsável do cliente assina na tela.
// Sem sinal, fica guardado no celular e é enviado sozinho quando o sinal voltar.
export function ApontarPage() {
  const { session, pode } = useAuth();
  const eu = session?.user.id ?? '';
  const { fila, enviar, enviando, uid } = useFilaMunck();
  const { data: ags = [] } = useAgendamentos();
  const { data: clientes = [] } = useClientesMunck();
  const { data: veiculos = [] } = useVeiculos();
  const { data: operadores = [] } = useOperadores();
  const ativos = clientes.filter((c) => c.ativo);
  const hoje = hojeISO();
  // Serviços agendados de hoje para trás (ainda não apontados), primeiro os meus.
  const meus = useMemo(() => ags.filter((a) => a.status === 'agendado' && a.data <= hoje)
    .sort((a, b) => Number(b.operador_id === eu) - Number(a.operador_id === eu) || b.data.localeCompare(a.data)), [ags, hoje, eu]);
  const vazio = { agendamento_id: '', cliente: '', cliente_id: null as string | null, local: '', data: hoje, inicio: '', fim: '', intervalo: '0', horas: '', descricao: '', responsavel: '', documento: '', veiculo_id: '', operador_id: eu };
  const [f, setF] = useState(vazio);
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [fotos, setFotos] = useState<string[]>([]);
  const [lendoFoto, setLendoFoto] = useState(false);
  const [chave, setChave] = useState(0);
  const [erro, setErro] = useState('');
  const [salvo, setSalvo] = useState('');
  const calculadas = calcularHoras(f.inicio, f.fim, Number(f.intervalo) || 0);
  const horas = f.horas ? lerHoras(f.horas) : calculadas;
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;

  const escolherAgendamento = (id: string) => {
    const a = ags.find((x) => x.id === id);
    setF(a ? { ...f, agendamento_id: id, cliente: a.cliente_nome, cliente_id: a.munck_cliente_id, local: a.local, data: a.data, veiculo_id: a.veiculo_id ?? '', descricao: a.descricao, operador_id: a.operador_id ?? f.operador_id } : { ...f, agendamento_id: '' });
  };
  const escolherCliente = (nome: string) => {
    const c = clientes.find((x) => x.nome.toLowerCase() === nome.trim().toLowerCase());
    setF({ ...f, cliente: c?.nome ?? nome, cliente_id: c?.id ?? null });
  };
  // Um caminhão munck só: já vem escolhido.
  const veiculo = f.veiculo_id || (veiculos.length === 1 ? veiculos[0].id : '');
  const anexarFotos = async (lista: FileList | null) => {
    if (!lista?.length) return;
    setLendoFoto(true); setErro('');
    try {
      const novas: string[] = [];
      for (const a of [...lista].slice(0, MAX_FOTOS - fotos.length)) novas.push(await reduzirFoto(a));
      setFotos((x) => [...x, ...novas].slice(0, MAX_FOTOS));
    } catch { setErro('Não consegui ler a foto. Tente tirar de novo.'); } finally { setLendoFoto(false); }
  };

  const salvar = async () => {
    setErro(''); setSalvo('');
    if (!f.cliente.trim()) return setErro('Preencha o cliente. Sem cliente o apontamento não é salvo.');
    if (!horas || horas <= 0) return setErro('Preencha as horas trabalhadas (início e fim, ou o total). Sem horas o apontamento não é salvo.');
    if (horas > 24) return setErro('Horas trabalhadas acima de 24 no dia. Confira o início e o fim.');
    if (!f.operador_id) return setErro('Escolha o operador.');
    if (f.responsavel.trim().length < 2) return setErro('Escreva o nome do responsável que vai assinar.');
    if (!assinatura) return setErro('Falta a assinatura do responsável.');
    const a: ApontamentoLocal = {
      id: novoUuid(), agendamento_id: f.agendamento_id || null, munck_cliente_id: f.cliente_id, cliente_nome: f.cliente.trim(), local: f.local, data: f.data,
      inicio: f.inicio, fim: f.fim, intervalo_min: Number(f.intervalo) || 0, horas, descricao: f.descricao, responsavel_nome: f.responsavel.trim(),
      responsavel_documento: f.documento, assinatura, assinado_em: new Date().toISOString(), veiculo_id: veiculo || null,
      operador_id: f.operador_id, fotos,
    };
    // Primeiro guarda no celular; depois tenta enviar. Assim nada se perde se o sinal cair no meio.
    try { guardarNaFila(uid, a); } catch {
      return setErro('A memória do celular encheu com as fotos. Tire menos fotos ou envie os apontamentos guardados antes.');
    }
    setF(vazio); setAssinatura(null); setFotos([]); setChave((k) => k + 1);
    setSalvo(navigator.onLine ? 'Apontamento salvo. Enviando…' : 'Apontamento guardado no celular. Ele será enviado sozinho quando o sinal voltar.');
    await enviar();
  };

  if (!pode('munck', 'criar') && navigator.onLine) return <Aviso>Você não tem permissão para apontar serviços de munck.</Aviso>;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Cabecalho titulo="Apontar serviço" subtitulo="Preencha na obra e peça para o responsável do cliente assinar na tela." />
      {offline && <Aviso tipo="info"><span className="inline-flex items-center gap-1.5"><WifiOff size={14} /> Sem internet: pode preencher normalmente, o apontamento fica guardado no celular.</span></Aviso>}
      {fila.length > 0 && (
        <Cartao className="border-l-4 border-amber-400">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium"><CloudOff size={16} className="text-amber-600" /> {fila.length} apontamento(s) aguardando envio</div>
            <Botao variante="secundario" tamanho="sm" onClick={() => void enviar()} disabled={enviando}><RefreshCw size={13} className={enviando ? 'animate-spin' : ''} /> Enviar agora</Botao>
          </div>
          <ul className="mt-2 space-y-1 text-xs text-suave">
            {fila.map((a) => <li key={a.id}>{dataBR(a.data)} · {a.cliente_nome} · {fmtHoras(a.horas)} · assinado {dataHoraBR(a.assinado_em)}{a.erro && <span className="block text-red-600">Não aceito: {a.erro}</span>}</li>)}
          </ul>
          <p className="mt-2 text-xs text-suave">Não desinstale o aplicativo nem limpe os dados do navegador antes de enviar.</p>
        </Cartao>
      )}
      {salvo && <Aviso tipo="info"><span className="inline-flex items-center gap-1.5"><CheckCircle2 size={14} /> {salvo}</span></Aviso>}

      <Cartao className="space-y-3">
        {meus.length > 0 && (
          <Campo rotulo="Serviço agendado">
            <Selecao value={f.agendamento_id} onChange={(e) => escolherAgendamento(e.target.value)}>
              <option value="">Sem agendamento</option>
              {meus.map((a) => <option key={a.id} value={a.id}>{dataBR(a.data).slice(0, 5)} · {a.cliente_nome}{a.local ? ` · ${a.local}` : ''}</option>)}
            </Selecao>
          </Campo>
        )}
        <Campo rotulo="Cliente *"><CampoEscolha celula={false} valor={f.cliente} placeholder="Para quem foi o serviço" opcoes={ativos.map((c) => ({ valor: c.nome }))} onConfirmar={escolherCliente} /></Campo>
        {f.cliente && !f.cliente_id && <p className="-mt-2 text-xs text-amber-600">Cliente fora do cadastro do munck. Pode salvar; no fechamento ele é ligado ao cadastro.</p>}
        <Campo rotulo="Local"><Entrada value={f.local} onChange={(e) => setF({ ...f, local: e.target.value })} /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Dia *"><Entrada type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} /></Campo>
          <Campo rotulo="Caminhão munck"><Selecao value={veiculo} onChange={(e) => setF({ ...f, veiculo_id: e.target.value })}><option value="">—</option>{veiculos.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</Selecao></Campo>
        </div>
        <Campo rotulo="Operador *"><Selecao value={f.operador_id} onChange={(e) => setF({ ...f, operador_id: e.target.value })}><option value="">—</option>{operadores.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}</Selecao></Campo>
        <div className="grid grid-cols-3 gap-3">
          <Campo rotulo="Início"><Entrada type="time" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value, horas: '' })} /></Campo>
          <Campo rotulo="Fim"><Entrada type="time" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value, horas: '' })} /></Campo>
          <Campo rotulo="Intervalo (min)"><Entrada inputMode="numeric" value={f.intervalo} onChange={(e) => setF({ ...f, intervalo: e.target.value.replace(/\D/g, ''), horas: '' })} /></Campo>
        </div>
        <Campo rotulo="Horas trabalhadas *">
          <Entrada inputMode="decimal" value={f.horas || (calculadas != null ? String(calculadas).replace('.', ',') : '')} onChange={(e) => setF({ ...f, horas: e.target.value })} placeholder="Ex.: 8 ou 8,5" />
        </Campo>
        <Campo rotulo="O que foi feito"><AreaTexto value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></Campo>
        <div>
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Fotos do serviço (se precisar)</span>
          <div className="flex flex-wrap gap-2">
            {fotos.map((src, i) => (
              <div key={i} className="relative h-20 w-20 overflow-hidden rounded-lg ring-1 ring-borda">
                <img src={src} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
                <button type="button" aria-label="Tirar foto" onClick={() => setFotos((x) => x.filter((_, j) => j !== i))} className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"><X size={12} /></button>
              </div>
            ))}
            {fotos.length < MAX_FOTOS && (
              <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 text-[11px] text-suave hover:bg-pagina dark:border-marinho-500">
                <Camera size={18} />{lendoFoto ? 'Lendo…' : 'Anexar'}
                <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void anexarFotos(e.target.files); e.target.value = ''; }} />
              </label>
            )}
          </div>
          <p className="mt-1 text-xs text-suave">Até {MAX_FOTOS} fotos. Sem sinal, elas ficam guardadas junto com o apontamento.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Responsável do cliente *"><Entrada value={f.responsavel} onChange={(e) => setF({ ...f, responsavel: e.target.value })} placeholder="Nome" /></Campo>
          <Campo rotulo="Documento / cargo"><Entrada value={f.documento} onChange={(e) => setF({ ...f, documento: e.target.value })} placeholder="Opcional" /></Campo>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Assinatura do responsável *</span>
          <Assinatura key={chave} onChange={setAssinatura} />
          {horas ? <p className="mt-1 text-xs text-suave">Ao assinar, o responsável confirma {fmtHoras(horas)} de serviço de munck em {dataBR(f.data)}.</p> : null}
        </div>
        {erro && <Aviso>{erro}</Aviso>}
        <Botao className="h-11 w-full text-base" onClick={salvar}><Send size={16} /> Salvar apontamento</Botao>
      </Cartao>
    </div>
  );
}
