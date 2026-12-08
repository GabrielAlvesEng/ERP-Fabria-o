import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { useAuth } from '@/shared/auth/AuthProvider';
import { hojeISO, moeda } from '@/shared/lib/formato';
import { listarContas } from './api';
import { emAberto, prazoParcela, saldo } from './regras';
import { SeloPrazo, useDiasAviso } from './componentes';
import { listarNotas } from './receber/api';
import { diasEntre } from './regras';
import { COR_SITUACAO, ROTULO_SITUACAO, falta, situacaoNota } from './receber/regras';

// À receber (decisão 147): NF que já deveria ter voltado do escritório depois destes dias aparece no sino.
const DIAS_ESCRITORIO = 3;

// Sino do Financeiro (decisão 105): contas vencidas, que vencem hoje e nos próximos dias do aviso (decisão 109), para quem tem financeiro.ler.
// Uma vez por dia, se a pessoa permitir, também sai um aviso do Windows com o resumo.
export function VencimentosFinanceiroSino({ bloqueado = false }: { bloqueado?: boolean }) {
  const { pode } = useAuth();
  const navigate = useNavigate();
  const local = useLocation();
  const [aberto, setAberto] = useState(false);
  const [permissao, setPermissao] = useState<NotificationPermission | 'indisponivel'>(() => ('Notification' in window ? Notification.permission : 'indisponivel'));
  const ativo = pode('financeiro', 'ler') && !bloqueado;
  const hoje = hojeISO();
  const dias = useDiasAviso(ativo);
  const { data: contas = [] } = useQuery({ queryKey: ['financeiro', 'contas'], queryFn: listarContas, enabled: ativo, refetchInterval: 30 * 60_000 });
  const { data: notas = [] } = useQuery({ queryKey: ['financeiro', 'notas'], queryFn: listarNotas, enabled: ativo, refetchInterval: 30 * 60_000 });
  useEffect(() => setAberto(false), [local.pathname]);
  const receber = notas.map((n) => ({ n, s: situacaoNota(n, hoje, dias) }))
    .filter(({ n, s }) => s === 'vencida' || s === 'em_breve' || (s === 'solicitada' && diasEntre(n.criado_em.slice(0, 10), hoje) >= DIAS_ESCRITORIO))
    .sort((a, b) => (a.n.vencimento ?? a.n.criado_em).localeCompare(b.n.vencimento ?? b.n.criado_em));
  const aEnviar = notas.filter((n) => n.envio_pendente && n.status === 'emitida');

  const avisos = contas.filter((c) => c.status === 'aberta')
    .flatMap((c) => emAberto(c.fin_parcelas).map((p) => ({ p, c, prazo: prazoParcela(p, hoje, dias) })))
    .filter((x) => x.prazo === 'vencida' || x.prazo === 'hoje' || x.prazo === 'em_breve')
    .sort((a, b) => (a.p.vencimento ?? '').localeCompare(b.p.vencimento ?? ''));
  const vencidas = avisos.filter((x) => x.prazo === 'vencida').length;
  const deHoje = avisos.filter((x) => x.prazo === 'hoje').length;

  useEffect(() => {
    if (permissao !== 'granted' || !(vencidas || deHoje)) return;
    const chave = `erp-financeiro-${hoje}`;
    try {
      if (localStorage.getItem(chave)) return;
      localStorage.setItem(chave, '1');
    } catch {
      return;
    }
    const n = new Notification('Financeiro: contas a pagar', { body: [vencidas && `${vencidas} vencida(s)`, deHoje && `${deHoje} vence(m) hoje`].filter(Boolean).join(' · '), tag: chave });
    n.onclick = () => { window.focus(); navigate('/financeiro/contas'); n.close(); };
  }, [permissao, vencidas, deHoje, hoje, navigate]);

  if (!ativo) return null;

  return (
    <div className="relative">
      <button onClick={() => setAberto(!aberto)} className="relative rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-marinho-700" aria-label={`Contas a pagar com aviso: ${avisos.length}`} title="Contas a pagar e a receber">
        <Wallet size={18} />
        {avisos.length + receber.length + aEnviar.length > 0 && (
          <span className={`absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white ${vencidas || receber.some((x) => x.s === 'vencida') ? 'bg-red-600' : deHoje ? 'bg-orange-500' : 'bg-amber-500'}`}>{avisos.length + receber.length + aEnviar.length}</span>
        )}
      </button>
      {aberto && (
        <>
          <div className="fixed inset-0 z-30" onMouseDown={() => setAberto(false)} />
          <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-superficie p-2 shadow-lg ring-1 ring-borda">
            <div className="px-2 py-1 text-sm font-semibold">Contas a pagar</div>
            {avisos.length === 0 ? (
              <div className="px-2 py-3 text-sm text-suave">Nada vencido nem vencendo nos próximos {dias} dias.</div>
            ) : (
              <ul className="max-h-80 overflow-y-auto">
                {avisos.map(({ p, c, prazo }) => (
                  <li key={p.id}>
                    <button onClick={() => navigate(`/financeiro/contas/${c.id}`)} className="flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-pagina">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{c.fornecedor_nome}</span>
                        <span className="block text-xs text-suave">{c.pedido_codigo} · {moeda(saldo(p))}</span>
                      </span>
                      <SeloPrazo prazo={prazo} data={p.vencimento} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {permissao === 'default' && (
              <button onClick={() => Notification.requestPermission().then(setPermissao)} className="mt-1 w-full rounded-lg bg-roxo-50 px-2 py-1.5 text-xs font-medium text-roxo-700 hover:bg-roxo-100 dark:bg-roxo-700/30 dark:text-roxo-100">
                Ativar aviso do Windows de contas vencidas
              </button>
            )}
            {receber.length > 0 && (
              <>
                <div className="mt-2 border-t border-borda px-2 pb-1 pt-2 text-sm font-semibold">A receber</div>
                <ul className="max-h-60 overflow-y-auto">
                  {receber.map(({ n, s }) => (
                    <li key={n.id}>
                      <button onClick={() => navigate(`/financeiro/receber/${n.receber_id}`)} className="flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-pagina">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{n.fin_receber.cliente_nome}</span>
                          <span className="block text-xs text-suave">{s === 'solicitada' ? `NF pedida há ${diasEntre(n.criado_em.slice(0, 10), hoje)} dias` : `${n.tipo === 'recibo' ? n.numero : `NF ${n.numero}`} · ${moeda(falta(n))}`}</span>
                        </span>
                        <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${COR_SITUACAO[s]}`}>{ROTULO_SITUACAO[s]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {aEnviar.length > 0 && (
              <>
                <div className="mt-2 border-t border-borda px-2 pb-1 pt-2 text-sm font-semibold">Enviar NF ao cliente</div>
                <ul className="max-h-40 overflow-y-auto">
                  {aEnviar.map((n) => (
                    <li key={n.id}>
                      <button onClick={() => navigate(`/financeiro/receber/${n.receber_id}`)} className="flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-pagina">
                        <span className="min-w-0"><span className="block truncate font-medium">{n.fin_receber.cliente_nome}</span><span className="block text-xs text-suave">NF {n.numero}</span></span>
                        <span className="inline-flex shrink-0 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">A enviar</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <button onClick={() => navigate('/financeiro/contas')} className="mt-1 w-full rounded-lg bg-roxo-50 px-2 py-1.5 text-xs font-medium text-roxo-700 hover:bg-roxo-100 dark:bg-roxo-700/30 dark:text-roxo-100">
              Abrir as contas a pagar
            </button>
          </div>
        </>
      )}
    </div>
  );
}
