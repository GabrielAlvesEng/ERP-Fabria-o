import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, FileSearch, MessageCircle, Printer } from 'lucide-react';
import { AreaTexto, Aviso, Botao, Campo, CampoArquivo, CampoData, CampoInteiro, Entrada, EntradaMoeda, Modal, Selecao } from '@/shared/ui';
import { formatarCNPJ, hojeISO, mensagemErro, moeda } from '@/shared/lib/formato';
import { lerPadroes } from '@/modules/vendas/documentos/api';
import { EMPRESA_PADRAO } from '@/modules/vendas/documentos/modelo';
import { lerValor } from '../regras';
import {
  cancelarNota, criarAvulso, definirDadosBancarios, editarPedido, estornarRecebimento, faturar, lerCelulasPdf, listarClientesFaturamento,
  listarEmpresas, obterDadosBancarios, registrarNf, registrarRecebimento, salvarClienteFaturamento,
  type ClienteFaturamento, type Nota, type Pedido,
} from './api';
import {
  COR_SITUACAO, ROTULO_FORMA_REC, ROTULO_SITUACAO, conferirNf, descricaoSugerida, falta, lerDanfse, montarMensagem, resumoPedido, somarDias,
  type FormaRecebimento, type NfLida, type SituacaoNota,
} from './regras';
import { imprimirRecibo } from './recibo';

const fmt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const invalidar = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ['financeiro'] });

export function SeloSituacao({ s }: { s: SituacaoNota }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${COR_SITUACAO[s]}`}>{ROTULO_SITUACAO[s]}</span>;
}

export function BarraPedido({ pct }: { pct: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-marinho-700">
      <div className="h-full rounded-full bg-petroleo-500" style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

export const useClientesFaturamento = () => useQuery({ queryKey: ['financeiro', 'clientes_faturamento'], queryFn: listarClientesFaturamento });
export const useDadosBancarios = () => useQuery({ queryKey: ['financeiro', 'dados_bancarios'], queryFn: obterDadosBancarios });
export const useEmpresaFabriaco = () =>
  useQuery({ queryKey: ['financeiro', 'empresa'], queryFn: () => lerPadroes().then((x) => x.empresa).catch(() => EMPRESA_PADRAO), staleTime: 30 * 60_000 });

function useSalvar(onFechar: () => void) {
  const qc = useQueryClient();
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  async function executar(f: () => Promise<unknown>, fechar = true) {
    setSalvando(true);
    setErro('');
    try {
      await f();
      await invalidar(qc);
      if (fechar) onFechar();
      return true;
    } catch (e) {
      setErro(mensagemErro(e));
      return false;
    } finally {
      setSalvando(false);
    }
  }
  return { erro, setErro, salvando, executar };
}

function Rodape({ onFechar, salvando, rotulo, onSalvar }: { onFechar: () => void; salvando: boolean; rotulo: string; onSalvar: () => void }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
      <Botao onClick={onSalvar} disabled={salvando}>{salvando ? 'Salvando…' : rotulo}</Botao>
    </div>
  );
}

// ---------- Faturar: NF (mensagem ao escritório) ou recibo ----------
export function FaturarModal({ pedido, onFechar }: { pedido: Pedido; onFechar: () => void }) {
  const { data: clientes = [] } = useClientesFaturamento();
  const { data: banco = '' } = useDadosBancarios();
  const { data: empresa = EMPRESA_PADRAO } = useEmpresaFabriaco();
  const cf = clientes.find((c) => c.empresa_id === pedido.empresa_id);
  const r = resumoPedido(pedido, pedido.fin_notas);
  const jaPedido = r.faturado + r.solicitado;
  const [tipo, setTipo] = useState<'nfse' | 'recibo'>('nfse');
  const [modo, setModo] = useState<'saldo' | 'pct' | 'valor'>('saldo');
  const [pct, setPct] = useState<number | null>(50);
  const [valorTxt, setValorTxt] = useState('');
  const prazo = pedido.prazo_dias ?? cf?.prazo_dias ?? null;
  const [vencimento, setVencimento] = useState(prazo != null ? somarDias(hojeISO(), prazo) : '');
  const [issRetido, setIssRetido] = useState(cf?.retem_iss ?? true);
  const [aliquota, setAliquota] = useState(String(cf?.iss_aliquota ?? 5).replace('.', ','));
  const [motivo, setMotivo] = useState('');
  const valor = modo === 'saldo' ? r.saldoFaturar : modo === 'pct' ? Math.round(r.total * (pct ?? 0)) / 100 : lerValor(valorTxt);
  const parcial = valor < r.total - 0.005 || jaPedido > 0;
  const [descricao, setDescricao] = useState(descricaoSugerida(pedido.pedido_cliente, pedido.titulo, r.saldoFaturar < r.total - 0.005));
  const excede = valor > r.saldoFaturar + 0.005;
  const aliq = lerValor(aliquota) || 0;
  const mensagem = montarMensagem({
    cliente: pedido.cliente_nome, cnpj: pedido.cliente_cnpj, pedidoCliente: pedido.pedido_cliente, propostaCodigo: pedido.proposta_codigo,
    descricao, valor: valor || 0, vencimento: vencimento || null, prazoDias: prazo, total: r.total, jaFaturado: jaPedido,
    dadosBancarios: banco, issRetido, issAliquota: aliq,
  });
  const [feito, setFeito] = useState<string | null>(null);
  const { erro, setErro, salvando, executar } = useSalvar(onFechar);
  const [copiado, setCopiado] = useState(false);

  async function salvar() {
    if (!(valor > 0)) return setErro('Informe o valor a faturar.');
    if (!descricao.trim()) return setErro('Informe a descrição do serviço.');
    if (excede && motivo.trim().length < 5) return setErro('O valor passa do saldo a faturar. Informe o motivo (ex.: aditivo).');
    await executar(async () => {
      const id = await faturar(pedido.id, {
        tipo, valor, descricao: descricao.trim(), vencimento: vencimento || null, iss_retido: tipo === 'nfse' && issRetido,
        iss_aliquota: aliq, mensagem: tipo === 'nfse' ? mensagem : '', motivo_excedente: excede ? motivo.trim() : '',
      });
      setFeito(id);
    }, false);
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(mensagem); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { setErro('Não deu para copiar. Selecione o texto e copie.'); }
  }

  if (feito) {
    return (
      <Modal aberto titulo={tipo === 'nfse' ? 'Mensagem para o escritório' : 'Recibo emitido'} onFechar={onFechar} largura="max-w-xl">
        {tipo === 'nfse' ? (
          <div className="space-y-3">
            <p className="text-sm text-suave">A NF ficou como "Aguardando o escritório". Mande a mensagem no grupo e, quando o PDF voltar, use "Anexar NF" na nota.</p>
            <pre className="whitespace-pre-wrap rounded-lg bg-pagina p-3 text-sm ring-1 ring-borda">{mensagem}</pre>
            {erro && <Aviso>{erro}</Aviso>}
            <div className="flex flex-wrap justify-end gap-2">
              <Botao variante="secundario" onClick={onFechar}>Fechar</Botao>
              <a href={`https://wa.me/?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-texto ring-1 ring-borda hover:bg-pagina"><MessageCircle size={15} /> Abrir no WhatsApp</a>
              <Botao onClick={copiar}>{copiado ? <><Check size={15} /> Copiada</> : <><Copy size={15} /> Copiar mensagem</>}</Botao>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm">O recibo saiu com a numeração do ERP e já está "A receber". Imprima ou salve em PDF para enviar ao cliente.</p>
            <div className="flex justify-end gap-2">
              <Botao variante="secundario" onClick={onFechar}>Fechar</Botao>
              <Botao onClick={() => {
                const n = pedido.fin_notas.find((x) => x.id === feito);
                if (n) imprimirRecibo(n, pedido, empresa); else onFechar();
              }}><Printer size={15} /> Imprimir recibo</Botao>
            </div>
            <p className="text-xs text-suave">Se o botão não abrir, feche esta janela e use "Recibo" na nota.</p>
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal aberto titulo={`Faturar · ${pedido.cliente_nome}`} onFechar={onFechar} largura="max-w-xl">
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2 rounded-lg bg-pagina p-3 text-center text-xs ring-1 ring-borda">
          <div><div className="text-suave">Total do pedido</div><div className="font-semibold tabular-nums">{moeda(r.total)}</div></div>
          <div><div className="text-suave">Já faturado ou pedido</div><div className="font-semibold tabular-nums">{moeda(jaPedido)}</div></div>
          <div><div className="text-suave">Saldo a faturar</div><div className="font-semibold tabular-nums text-petroleo-600 dark:text-teal-200">{moeda(r.saldoFaturar)}</div></div>
        </div>
        <Campo rotulo="Documento">
          <div className="flex gap-2">
            {(['nfse', 'recibo'] as const).map((t) => (
              <button key={t} type="button" onClick={() => setTipo(t)}
                className={`rounded-full px-3 py-1 text-sm ring-1 ${tipo === t ? 'bg-roxo-600 font-semibold text-white ring-roxo-600' : 'ring-borda'}`}>
                {t === 'nfse' ? 'Nota fiscal (pelo escritório)' : 'Recibo simples'}
              </button>
            ))}
          </div>
        </Campo>
        <Campo rotulo="Quanto faturar">
          <div className="flex flex-wrap items-center gap-2">
            <Selecao value={modo} onChange={(e) => setModo(e.target.value as typeof modo)} className="w-48">
              <option value="saldo">Todo o saldo</option><option value="pct">Porcentagem do pedido</option><option value="valor">Valor</option>
            </Selecao>
            {modo === 'pct' && <CampoInteiro valor={pct} onChange={setPct} min={1} max={100} sufixo="%" className="w-32" />}
            {modo === 'valor' && <EntradaMoeda value={valorTxt} onChange={setValorTxt} className="w-44" />}
            <span className="text-sm font-semibold tabular-nums">{valor > 0 ? moeda(valor) : ''}</span>
          </div>
        </Campo>
        {excede && <Campo rotulo="O valor passa do saldo. Motivo (ex.: aditivo) *"><Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>}
        <Campo rotulo="Descrição do serviço (vai na NF)"><AreaTexto value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={2} /></Campo>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo={`Vencimento${prazo != null ? ` (prazo ${prazo} dias)` : ''}`}><CampoData value={vencimento} onChange={setVencimento} /></Campo>
          {tipo === 'nfse' && (
            <Campo rotulo="ISS">
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm"><input type="checkbox" checked={issRetido} onChange={(e) => setIssRetido(e.target.checked)} /> Retido pelo cliente</label>
                {issRetido && <Entrada value={aliquota} onChange={(e) => setAliquota(e.target.value)} className="w-16 text-right" aria-label="Alíquota do ISS" />}
                {issRetido && <span className="text-sm">%</span>}
              </div>
            </Campo>
          )}
        </div>
        {tipo === 'nfse' && valor > 0 && (
          <p className="text-xs text-suave">A receber (estimado): {moeda(valor - (issRetido ? Math.round(valor * aliq) / 100 : 0))}{issRetido ? ` (menos ISS de ${moeda(Math.round(valor * aliq) / 100)})` : ''}. O valor certo vem da nota anexada.</p>
        )}
        {parcial && <p className="text-xs text-suave">Faturamento parcial: o restante continua no saldo a faturar.</p>}
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando} rotulo={tipo === 'nfse' ? 'Gerar mensagem para o escritório' : 'Emitir recibo'} onSalvar={salvar} />
      </div>
    </Modal>
  );
}

// ---------- Anexar a NF que o escritório devolveu (lê o PDF) ----------
export function AnexarNfModal({ nota, pedido, onFechar }: { nota: Nota; pedido: Pedido; onFechar: () => void }) {
  const [pdf, setPdf] = useState<File | null>(null);
  const [xml, setXml] = useState<File | null>(null);
  const [lida, setLida] = useState<NfLida | null>(null);
  const [lendo, setLendo] = useState(false);
  const [f, setF] = useState({
    numero: nota.numero, chave_acesso: nota.chave_acesso, emitida_em: nota.emitida_em ?? hojeISO(), vencimento: nota.vencimento ?? '',
    valor_servico: fmt(Number(nota.valor_servico)), iss_valor: fmt(Number(nota.iss_valor)), retencoes_federais: fmt(Number(nota.retencoes_federais)),
    valor_liquido: fmt(Number(nota.valor_liquido)), competencia: nota.competencia ?? '', dps_numero: '', dps_serie: '',
  });
  const { erro, setErro, salvando, executar } = useSalvar(onFechar);
  const avisos = useMemo(() => lida ? conferirNf(lida, { valor: Number(nota.valor_servico), cnpj: pedido.cliente_cnpj }) : [], [lida, nota, pedido]);

  async function escolherPdf(a: File | null) {
    setPdf(a);
    setLida(null);
    if (!a) return;
    setLendo(true);
    setErro('');
    try {
      const l = lerDanfse(await lerCelulasPdf(a));
      if (!l.numero && !l.valor_servico) { setErro('Não reconheci este PDF como uma NFS-e do Emissor Nacional. Preencha os dados à mão.'); return; }
      setLida(l);
      setF((x) => ({
        ...x,
        numero: l.numero ?? x.numero, chave_acesso: l.chave_acesso ?? x.chave_acesso, emitida_em: l.emitida_em ?? x.emitida_em,
        competencia: l.competencia ?? x.competencia, dps_numero: l.dps_numero ?? '', dps_serie: l.dps_serie ?? '',
        vencimento: l.vencimento ?? x.vencimento,
        valor_servico: l.valor_servico != null ? fmt(l.valor_servico) : x.valor_servico,
        iss_valor: l.iss_valor != null ? fmt(l.iss_valor) : x.iss_valor,
        retencoes_federais: l.retencoes_federais != null ? fmt(l.retencoes_federais) : x.retencoes_federais,
        valor_liquido: l.valor_liquido != null ? fmt(l.valor_liquido) : x.valor_liquido,
      }));
    } catch {
      setErro('Não consegui ler o PDF. Preencha os dados à mão.');
    } finally {
      setLendo(false);
    }
  }

  async function salvar() {
    if (!pdf && !nota.pdf_caminho) return setErro('Anexe o PDF da NF.');
    if (!f.numero.trim()) return setErro('Informe o número da NF.');
    const serv = lerValor(f.valor_servico), iss = lerValor(f.iss_valor) || 0, fed = lerValor(f.retencoes_federais) || 0, liq = lerValor(f.valor_liquido);
    if (!(serv > 0) || !(liq >= 0)) return setErro('Confira o valor do serviço e o valor líquido.');
    await executar(() => registrarNf(nota, {
      numero: f.numero.trim(), chave_acesso: f.chave_acesso, emitida_em: f.emitida_em, competencia: f.competencia || null, vencimento: f.vencimento || null,
      dps_numero: f.dps_numero, dps_serie: f.dps_serie, valor_servico: serv, iss_valor: iss, retencoes_federais: fed, valor_liquido: liq,
      iss_aliquota: lida?.iss_aliquota ?? null,
    }, pdf, xml));
  }
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  return (
    <Modal aberto titulo={`Anexar NF · ${pedido.cliente_nome}`} onFechar={onFechar} largura="max-w-xl">
      <div className="space-y-3">
        <Campo rotulo="PDF da NF (o ERP lê os dados sozinho) *"><CampoArquivo arquivo={pdf} onChange={escolherPdf} accept="application/pdf" /></Campo>
        {lendo && <p className="flex items-center gap-1.5 text-sm text-suave"><FileSearch size={15} /> Lendo a nota…</p>}
        {lida && avisos.length === 0 && <Aviso tipo="info">Dados lidos da nota. Confira antes de salvar.</Aviso>}
        {avisos.map((a) => <Aviso key={a}>{a}</Aviso>)}
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Nº da NF *"><Entrada value={f.numero} onChange={(e) => set('numero')(e.target.value)} /></Campo>
          <Campo rotulo="Emitida em"><CampoData value={f.emitida_em} onChange={set('emitida_em')} /></Campo>
          <Campo rotulo="Vencimento"><CampoData value={f.vencimento} onChange={set('vencimento')} /></Campo>
        </div>
        <Campo rotulo="Chave de acesso"><Entrada value={f.chave_acesso} onChange={(e) => set('chave_acesso')(e.target.value)} className="font-mono text-xs" /></Campo>
        <div className="grid gap-3 sm:grid-cols-4">
          <Campo rotulo="Valor do serviço"><EntradaMoeda value={f.valor_servico} onChange={set('valor_servico')} /></Campo>
          <Campo rotulo="ISS retido"><EntradaMoeda value={f.iss_valor} onChange={set('iss_valor')} /></Campo>
          <Campo rotulo="Outras retenções"><EntradaMoeda value={f.retencoes_federais} onChange={set('retencoes_federais')} /></Campo>
          <Campo rotulo="Valor líquido"><EntradaMoeda value={f.valor_liquido} onChange={set('valor_liquido')} /></Campo>
        </div>
        <Campo rotulo="XML da NF (opcional)"><CampoArquivo arquivo={xml} onChange={setXml} accept=".xml,text/xml,application/xml" /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando || lendo} rotulo="Salvar NF" onSalvar={salvar} />
      </div>
    </Modal>
  );
}

// ---------- Baixa (recebimento) ----------
export function RecebimentoModal({ nota, onFechar }: { nota: Nota; onFechar: () => void }) {
  const [data, setData] = useState(hojeISO());
  const [valor, setValor] = useState(fmt(falta(nota)));
  const [forma, setForma] = useState<FormaRecebimento>('transferencia');
  const [obs, setObs] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const { erro, setErro, salvando, executar } = useSalvar(onFechar);
  async function salvar() {
    const v = lerValor(valor);
    if (!(v > 0)) return setErro('Informe o valor recebido.');
    if (v > falta(nota) + 0.005) return setErro(`O valor passa do que falta receber (${moeda(falta(nota))}).`);
    await executar(() => registrarRecebimento(nota, { data, valor: v, forma, observacao: obs, comprovante: arquivo }));
  }
  return (
    <Modal aberto titulo={`Dar baixa · ${nota.tipo === 'recibo' ? 'Recibo' : 'NF'} ${nota.numero}`} onFechar={onFechar}>
      <div className="space-y-3">
        <p className="text-sm text-suave">Falta receber {moeda(falta(nota))} (valor líquido {moeda(nota.valor_liquido)}).</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Data do recebimento"><CampoData value={data} onChange={setData} required /></Campo>
          <Campo rotulo="Valor recebido"><EntradaMoeda value={valor} onChange={setValor} /></Campo>
          <Campo rotulo="Forma">
            <Selecao value={forma} onChange={(e) => setForma(e.target.value as FormaRecebimento)}>
              {Object.entries(ROTULO_FORMA_REC).map(([k, r]) => <option key={k} value={k}>{r}</option>)}
            </Selecao>
          </Campo>
        </div>
        <Campo rotulo="Comprovante (opcional)"><CampoArquivo arquivo={arquivo} onChange={setArquivo} accept="application/pdf,image/png,image/jpeg,image/webp" /></Campo>
        <Campo rotulo="Observação"><AreaTexto value={obs} onChange={(e) => setObs(e.target.value)} rows={2} /></Campo>
        {lerValor(valor) > 0 && lerValor(valor) < falta(nota) - 0.005 && <p className="text-xs text-suave">Recebimento parcial: fica {moeda(falta(nota) - lerValor(valor))} a receber.</p>}
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando} rotulo="Dar baixa" onSalvar={salvar} />
      </div>
    </Modal>
  );
}

// ---------- Motivo (cancelar nota, estornar recebimento) ----------
export function MotivoModal({ titulo, texto, rotulo, acao, onFechar }: { titulo: string; texto: string; rotulo: string; acao: (motivo: string) => Promise<void>; onFechar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const { erro, setErro, salvando, executar } = useSalvar(onFechar);
  return (
    <Modal aberto titulo={titulo} onFechar={onFechar}>
      <div className="space-y-3">
        <p className="text-sm text-suave">{texto}</p>
        <Campo rotulo="Motivo *"><AreaTexto value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando} rotulo={rotulo}
          onSalvar={() => (motivo.trim().length < 5 ? setErro('Escreva o motivo (pelo menos 5 letras).') : executar(() => acao(motivo.trim())))} />
      </div>
    </Modal>
  );
}
export const cancelarNotaAcao = (id: string) => (m: string) => cancelarNota(id, m);
export const estornarAcao = (id: string) => (m: string) => estornarRecebimento(id, m);

// ---------- Pedido avulso (faturamento sem proposta) ----------
export function AvulsoModal({ onFechar, onCriado }: { onFechar: () => void; onCriado: (id: string) => void }) {
  const { data: empresas = [] } = useQuery({ queryKey: ['financeiro', 'empresas'], queryFn: listarEmpresas });
  const [f, setF] = useState({ empresa_id: '', cliente_nome: '', cliente_cnpj: '', pedido_cliente: '', titulo: '', valor: '' });
  const [prazo, setPrazo] = useState<number | null>(null);
  const { erro, setErro, salvando, executar } = useSalvar(onFechar);
  async function salvar() {
    if (!f.empresa_id && !f.cliente_nome.trim()) return setErro('Escolha a empresa ou escreva o nome do cliente.');
    if (!(lerValor(f.valor) > 0)) return setErro('Informe o valor.');
    let id = '';
    const ok = await executar(async () => {
      id = await criarAvulso({ ...f, valor_total: lerValor(f.valor), prazo_dias: prazo });
    });
    if (ok) onCriado(id);
  }
  return (
    <Modal aberto titulo="Faturamento avulso" onFechar={onFechar}>
      <div className="space-y-3">
        <p className="text-sm text-suave">Para faturar algo que não passou por proposta no ERP (serviço pequeno, pedido antigo). Depois é só "Faturar" com NF ou recibo.</p>
        <Campo rotulo="Cliente (empresa cadastrada)">
          <Selecao value={f.empresa_id} onChange={(e) => setF({ ...f, empresa_id: e.target.value })}>
            <option value="">Outro (digitar abaixo)</option>
            {empresas.map((e) => <option key={e.id} value={e.id}>{e.razao_social}{e.cnpj ? ` · ${formatarCNPJ(e.cnpj)}` : ''}</option>)}
          </Selecao>
        </Campo>
        {!f.empresa_id && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Nome do cliente *"><Entrada value={f.cliente_nome} onChange={(e) => setF({ ...f, cliente_nome: e.target.value })} /></Campo>
            <Campo rotulo="CNPJ ou CPF"><Entrada value={f.cliente_cnpj} onChange={(e) => setF({ ...f, cliente_cnpj: e.target.value })} /></Campo>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Nº do pedido do cliente"><Entrada value={f.pedido_cliente} onChange={(e) => setF({ ...f, pedido_cliente: e.target.value })} /></Campo>
          <Campo rotulo="Valor total *"><EntradaMoeda value={f.valor} onChange={(v) => setF({ ...f, valor: v })} /></Campo>
        </div>
        <Campo rotulo="Serviço (título)"><Entrada value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} /></Campo>
        <Campo rotulo="Prazo de pagamento (dias após a NF)"><CampoInteiro valor={prazo} onChange={setPrazo} min={0} max={365} sufixo="dias" className="w-40" /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando} rotulo="Criar" onSalvar={salvar} />
      </div>
    </Modal>
  );
}

// ---------- Editar dados do pedido ----------
export function EditarPedidoModal({ pedido, onFechar }: { pedido: Pedido; onFechar: () => void }) {
  const [f, setF] = useState({ pedido_cliente: pedido.pedido_cliente, titulo: pedido.titulo, valor: fmt(Number(pedido.valor_total)) });
  const [prazo, setPrazo] = useState<number | null>(pedido.prazo_dias);
  const { erro, salvando, executar } = useSalvar(onFechar);
  const avulso = pedido.origem === 'avulso';
  return (
    <Modal aberto titulo="Dados do pedido" onFechar={onFechar}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Nº do pedido do cliente"><Entrada value={f.pedido_cliente} onChange={(e) => setF({ ...f, pedido_cliente: e.target.value })} /></Campo>
          <Campo rotulo="Prazo de pagamento (dias)"><CampoInteiro valor={prazo} onChange={setPrazo} min={0} max={365} sufixo="dias" /></Campo>
        </div>
        {avulso && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Serviço (título)"><Entrada value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} /></Campo>
            <Campo rotulo="Valor total"><EntradaMoeda value={f.valor} onChange={(v) => setF({ ...f, valor: v })} /></Campo>
          </div>
        )}
        {!avulso && <p className="text-xs text-suave">O valor do pedido vem da aprovação da proposta em Vendas.</p>}
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando} rotulo="Salvar" onSalvar={() => executar(() => editarPedido(pedido.id, {
          pedido_cliente: f.pedido_cliente.trim(), prazo_dias: prazo ?? '', ...(avulso ? { titulo: f.titulo.trim(), valor_total: lerValor(f.valor) } : {}),
        }))} />
      </div>
    </Modal>
  );
}

// ---------- Faturamento do cliente (ISS e prazo, resposta 2) ----------
export function ClienteFaturamentoModal({ empresaId, nome, atual, onFechar }: { empresaId: string; nome: string; atual?: ClienteFaturamento; onFechar: () => void }) {
  const [f, setF] = useState<ClienteFaturamento>(atual ?? { empresa_id: empresaId, retem_iss: true, iss_aliquota: 5, prazo_dias: null, email_nf: '', observacoes: '' });
  const [aliq, setAliq] = useState(String(f.iss_aliquota).replace('.', ','));
  const { erro, salvando, executar } = useSalvar(onFechar);
  return (
    <Modal aberto titulo={`Faturamento · ${nome}`} onFechar={onFechar}>
      <div className="space-y-3">
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={f.retem_iss} onChange={(e) => setF({ ...f, retem_iss: e.target.checked })} /> O cliente retém o ISS</label>
        <div className="grid gap-3 sm:grid-cols-2">
          {f.retem_iss && <Campo rotulo="Alíquota do ISS (%)"><Entrada value={aliq} onChange={(e) => setAliq(e.target.value)} /></Campo>}
          <Campo rotulo="Prazo padrão (dias após a NF)"><CampoInteiro valor={f.prazo_dias} onChange={(v) => setF({ ...f, prazo_dias: v })} min={0} max={365} sufixo="dias" /></Campo>
        </div>
        <Campo rotulo="E-mail para a NF"><Entrada value={f.email_nf} onChange={(e) => setF({ ...f, email_nf: e.target.value })} /></Campo>
        <Campo rotulo="Observações"><AreaTexto value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} rows={2} /></Campo>
        <p className="text-xs text-suave">Vale como sugestão ao faturar; o prazo informado na aprovação da proposta tem preferência e o valor da nota anexada sempre prevalece.</p>
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando} rotulo="Salvar"
          onSalvar={() => executar(() => salvarClienteFaturamento({ ...f, iss_aliquota: lerValor(aliq) || 0 }))} />
      </div>
    </Modal>
  );
}

// ---------- Dados bancários da mensagem ----------
export function DadosBancariosModal({ atual, onFechar }: { atual: string; onFechar: () => void }) {
  const [t, setT] = useState(atual);
  const { erro, salvando, executar } = useSalvar(onFechar);
  return (
    <Modal aberto titulo="Dados bancários na mensagem" onFechar={onFechar}>
      <div className="space-y-3">
        <p className="text-sm text-suave">Este texto vai no fim de toda mensagem para o escritório e entra na NF.</p>
        <Campo rotulo="Dados bancários"><AreaTexto value={t} onChange={(e) => setT(e.target.value)} rows={2} /></Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <Rodape onFechar={onFechar} salvando={salvando} rotulo="Salvar" onSalvar={() => executar(() => definirDadosBancarios(t))} />
      </div>
    </Modal>
  );
}
