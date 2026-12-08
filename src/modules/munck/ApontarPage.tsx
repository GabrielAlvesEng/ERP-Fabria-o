import { useMemo, useState } from 'react';
import { CheckCircle2, CloudOff, RefreshCw, Send, WifiOff } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataBR, dataHoraBR, hojeISO } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Campo, CampoEscolha, Cartao, Entrada, Selecao } from '@/shared/ui';
import { Assinatura } from './Assinatura';
import { guardarNaFila, useAgendamentos, useEmpresasMunck, useFilaMunck, useVeiculos, type ApontamentoLocal } from './api';
import { calcularHoras, fmtHoras, lerHoras } from './regras';

const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

// Munck → Apontar (decisão 150): o operador preenche no celular, na obra, e o responsável do cliente assina na tela.
// Sem sinal, fica guardado no celular e é enviado sozinho quando o sinal voltar.
export function ApontarPage() {
  const { session, pode } = useAuth();
  const eu = session?.user.id ?? '';
  const { fila, enviar, enviando, uid } = useFilaMunck();
  const { data: ags = [] } = useAgendamentos();
  const { data: empresas = [] } = useEmpresasMunck();
  const { data: veiculos = [] } = useVeiculos();
  const hoje = hojeISO();
  // Serviços agendados de hoje para trás (ainda não apontados), primeiro os meus.
  const meus = useMemo(() => ags.filter((a) => a.status === 'agendado' && a.data <= hoje)
    .sort((a, b) => Number(b.operador_id === eu) - Number(a.operador_id === eu) || b.data.localeCompare(a.data)), [ags, hoje, eu]);
  const vazio = { agendamento_id: '', cliente: '', empresa_id: null as string | null, local: '', data: hoje, inicio: '', fim: '', intervalo: '0', horas: '', descricao: '', responsavel: '', documento: '', veiculo_id: '' };
  const [f, setF] = useState(vazio);
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [chave, setChave] = useState(0);
  const [erro, setErro] = useState('');
  const [salvo, setSalvo] = useState('');
  const calculadas = calcularHoras(f.inicio, f.fim, Number(f.intervalo) || 0);
  const horas = f.horas ? lerHoras(f.horas) : calculadas;
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;

  const escolherAgendamento = (id: string) => {
    const a = ags.find((x) => x.id === id);
    setF(a ? { ...f, agendamento_id: id, cliente: a.cliente_nome, empresa_id: a.empresa_id, local: a.local, data: a.data, veiculo_id: a.veiculo_id ?? '', descricao: a.descricao } : { ...f, agendamento_id: '' });
  };
  const escolherCliente = (nome: string) => {
    const e = empresas.find((x) => x.nome.toLowerCase() === nome.trim().toLowerCase());
    setF({ ...f, cliente: e?.nome ?? nome, empresa_id: e?.id ?? null });
  };

  const salvar = async () => {
    setErro(''); setSalvo('');
    if (!f.cliente.trim()) return setErro('Escolha o cliente.');
    if (!horas || horas <= 0 || horas > 24) return setErro('Informe a hora de início e de fim (ou o total de horas).');
    if (f.responsavel.trim().length < 2) return setErro('Escreva o nome do responsável que vai assinar.');
    if (!assinatura) return setErro('Falta a assinatura do responsável.');
    const a: ApontamentoLocal = {
      id: novoId(), agendamento_id: f.agendamento_id || null, empresa_id: f.empresa_id, cliente_nome: f.cliente.trim(), local: f.local, data: f.data,
      inicio: f.inicio, fim: f.fim, intervalo_min: Number(f.intervalo) || 0, horas, descricao: f.descricao, responsavel_nome: f.responsavel.trim(),
      responsavel_documento: f.documento, assinatura, assinado_em: new Date().toISOString(), veiculo_id: f.veiculo_id || null,
    };
    // Primeiro guarda no celular; depois tenta enviar. Assim nada se perde se o sinal cair no meio.
    guardarNaFila(uid, a);
    setF(vazio); setAssinatura(null); setChave((k) => k + 1);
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
        <Campo rotulo="Cliente *"><CampoEscolha celula={false} valor={f.cliente} placeholder="Para quem foi o serviço" opcoes={empresas.map((e) => ({ valor: e.nome }))} onConfirmar={escolherCliente} /></Campo>
        <Campo rotulo="Local"><Entrada value={f.local} onChange={(e) => setF({ ...f, local: e.target.value })} /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Dia *"><Entrada type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} /></Campo>
          <Campo rotulo="Caminhão"><Selecao value={f.veiculo_id} onChange={(e) => setF({ ...f, veiculo_id: e.target.value })}><option value="">—</option>{veiculos.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</Selecao></Campo>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Campo rotulo="Início"><Entrada type="time" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value, horas: '' })} /></Campo>
          <Campo rotulo="Fim"><Entrada type="time" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value, horas: '' })} /></Campo>
          <Campo rotulo="Intervalo (min)"><Entrada inputMode="numeric" value={f.intervalo} onChange={(e) => setF({ ...f, intervalo: e.target.value.replace(/\D/g, ''), horas: '' })} /></Campo>
        </div>
        <Campo rotulo="Horas trabalhadas *">
          <Entrada inputMode="decimal" value={f.horas || (calculadas != null ? String(calculadas).replace('.', ',') : '')} onChange={(e) => setF({ ...f, horas: e.target.value })} placeholder="Ex.: 8 ou 8,5" />
        </Campo>
        <Campo rotulo="O que foi feito"><AreaTexto value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></Campo>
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
