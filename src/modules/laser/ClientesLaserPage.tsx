import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { CampoDocumento, dadosDoCnpj, preencherVazios } from '@/shared/ui/CampoDocumento';
import { documentoValido } from '@/shared/lib/documento';
import { mensagemErro, moeda, numeroBR } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Caixa, Campo, Cartao, Entrada, EntradaMoeda, EsqueletoTabela, Modal, Selo, Vazio } from '@/shared/ui';
import { salvarClienteLaser, useClientesLaser, usePrecosLaser, type ClienteLaser } from './api';
import { SoValoresLaser } from './LaserLayout';
import { TIPOS_CORTE, type ChaveValor, type Valores } from './regras';

// Laser → Clientes (decisão 160): cadastro próprio do laser (separado do munck), com o valor da hora por material e gás.
export function ClientesLaserPage() {
  return <SoValoresLaser><Clientes /></SoValoresLaser>;
}

function Clientes() {
  const { data: clientes = [], isLoading, error } = useClientesLaser();
  const { data: precos = new Map<string, Valores>() } = usePrecosLaser();
  const [busca, setBusca] = useState('');
  const [inativos, setInativos] = useState(false);
  const [editando, setEditando] = useState<Partial<ClienteLaser> | null>(null);
  const lista = useMemo(() => clientes.filter((c) => (inativos || c.ativo)
    && (!busca || `${c.nome} ${c.razao_social} ${c.documento} ${c.cidade}`.toLowerCase().includes(busca.toLowerCase()))), [clientes, busca, inativos]);
  return (
    <div className="space-y-4">
      <Cabecalho titulo="Clientes do laser" subtitulo="Cadastro próprio do serviço de corte a laser (separado do munck e das Empresas de Vendas). Os valores ficam guardados por cliente."
        acoes={<Botao onClick={() => setEditando({})}><Plus size={15} /> Novo cliente</Botao>} />
      {error && <Aviso>{mensagemErro(error)}</Aviso>}
      <div className="flex flex-wrap items-center gap-3">
        <Entrada className="max-w-xs" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, CNPJ, cidade…" />
        <Caixa marcado={inativos} onChange={setInativos}>Mostrar inativos</Caixa>
      </div>
      <Cartao className="p-0">
        {isLoading ? <div className="p-4"><EsqueletoTabela /></div> : lista.length === 0 ? <Vazio>Nenhum cliente cadastrado.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr><th className="px-4 py-2 font-medium">Cliente</th><th className="px-2 py-2 font-medium">Contato</th>
                  {TIPOS_CORTE.map((t) => <th key={t.id} className="px-2 py-2 text-right font-medium">{t.rotulo}</th>)}
                  <th className="px-2 py-2 text-right font-medium">Kg inox / carbono</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.map((c) => {
                  const p = precos.get(c.id) ?? {};
                  return (
                    <tr key={c.id} className="hover:bg-pagina">
                      <td className="px-4 py-2"><div className="font-medium">{c.nome} {!c.ativo && <Selo cor="cinza">Inativo</Selo>}</div><div className="text-xs text-suave">{[c.razao_social !== c.nome && c.razao_social, c.documento, c.cidade].filter(Boolean).join(' · ')}</div></td>
                      <td className="px-2 py-2"><div>{c.contato}</div><div className="text-xs text-suave">{[c.telefone, c.email].filter(Boolean).join(' · ')}</div></td>
                      {TIPOS_CORTE.map((t) => <td key={t.id} className="px-2 py-2 text-right tabular-nums">{p[t.id] != null ? moeda(p[t.id]!) : '—'}</td>)}
                      <td className="px-2 py-2 text-right tabular-nums">{p.kg_inox != null ? moeda(p.kg_inox) : '—'} / {p.kg_carbono != null ? moeda(p.kg_carbono) : '—'}</td>
                      <td className="px-2 py-2 text-right"><Botao variante="fantasma" tamanho="sm" onClick={() => setEditando(c)}><Pencil size={13} /> Editar</Botao></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      {editando && <ClienteLaserModal inicial={editando} valores={editando.id ? precos.get(editando.id) : undefined} onFechar={() => setEditando(null)} />}
    </div>
  );
}

const paraNumero = (t: string) => { const n = Number(numeroBR(t)); return t.trim() && Number.isFinite(n) ? n : null; };
export const CHAVES: { id: ChaveValor; rotulo: string }[] = [
  ...TIPOS_CORTE.map((t) => ({ id: t.id as ChaveValor, rotulo: `${t.rotulo} (${t.faixa}) · hora` })),
  { id: 'kg_inox', rotulo: 'Material inox · kg' }, { id: 'kg_carbono', rotulo: 'Material carbono · kg' },
];
export const valoresParaTexto = (v?: Valores) => Object.fromEntries(CHAVES.map((c) => [c.id, v?.[c.id] != null ? String(v[c.id]) : ''])) as Record<ChaveValor, string>;
export const textoParaValores = (t: Record<ChaveValor, string>) => Object.fromEntries(CHAVES.map((c) => [c.id, paraNumero(t[c.id])])) as Valores;

export function CamposValores({ v, onChange }: { v: Record<ChaveValor, string>; onChange: (v: Record<ChaveValor, string>) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {CHAVES.map((c) => <Campo key={c.id} rotulo={c.rotulo}><EntradaMoeda value={v[c.id]} onChange={(x) => onChange({ ...v, [c.id]: x })} /></Campo>)}
    </div>
  );
}

export function ClienteLaserModal({ inicial, valores, onFechar, onSalvo }: { inicial: Partial<ClienteLaser>; valores?: Valores; onFechar: () => void; onSalvo?: (id: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    nome: inicial.nome ?? '', razao_social: inicial.razao_social ?? '', documento: inicial.documento ?? '', inscricao_estadual: inicial.inscricao_estadual ?? '',
    contato: inicial.contato ?? '', telefone: inicial.telefone ?? '', email: inicial.email ?? '', endereco: inicial.endereco ?? '', cidade: inicial.cidade ?? '',
    prazo_dias: inicial.prazo_dias != null ? String(inicial.prazo_dias) : '', observacoes: inicial.observacoes ?? '', ativo: inicial.ativo ?? true,
  });
  const [v, setV] = useState(() => valoresParaTexto(valores));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const campo = (k: keyof typeof f, rotulo: string, ph = '') => (
    <Campo rotulo={rotulo}><Entrada value={String(f[k])} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Campo>
  );
  const salvar = async () => {
    setErro('');
    if (!documentoValido(f.documento)) return setErro('CNPJ ou CPF inválido.');
    setSalvando(true);
    try {
      const id = await salvarClienteLaser({ id: inicial.id ?? '', ...f, prazo_dias: f.prazo_dias.replace(/\D/g, ''), valores: textoParaValores(v) });
      await qc.invalidateQueries({ queryKey: ['laser'] });
      onSalvo?.(id); onFechar();
    } catch (e) { setErro(mensagemErro(e)); } finally { setSalvando(false); }
  };
  return (
    <Modal aberto titulo={inicial.id ? `Cliente do laser · ${inicial.nome}` : 'Novo cliente do laser'} onFechar={onFechar} largura="max-w-2xl">
      <div className="space-y-3">
        <CampoDocumento valor={f.documento} autoFocus={!inicial.id} onChange={(x) => setF((a) => ({ ...a, documento: x }))} onDados={(r) => setF((a) => preencherVazios(a, dadosDoCnpj(r)))} />
        <div className="grid gap-3 sm:grid-cols-2">
          {campo('nome', 'Nome (como aparece no ERP) *', 'Ex.: Metalúrgica Silva')}
          {campo('razao_social', 'Razão social / nome completo')}
          {campo('inscricao_estadual', 'Inscrição estadual')}
          {campo('contato', 'Contato')}
          {campo('telefone', 'Telefone / WhatsApp')}
          {campo('email', 'E-mail')}
          {campo('cidade', 'Cidade / UF', 'Mococa/SP')}
        </div>
        {campo('endereco', 'Endereço')}
        <div className="rounded-lg border border-borda p-3">
          <div className="mb-2 text-sm font-semibold">Valores do cliente <span className="font-normal text-suave">(vêm preenchidos no orçamento e no fechamento)</span></div>
          <CamposValores v={v} onChange={setV} />
        </div>
        <Campo rotulo="Prazo de pagamento (dias)" className="sm:max-w-[220px]"><Entrada inputMode="numeric" value={f.prazo_dias} onChange={(e) => setF({ ...f, prazo_dias: e.target.value.replace(/\D/g, '') })} placeholder="Ex.: 28" /></Campo>
        <Campo rotulo="Observações"><AreaTexto value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} /></Campo>
        {inicial.id && <Caixa marcado={f.ativo} onChange={(x) => setF({ ...f, ativo: x })}>Cliente ativo (inativo some da lista de serviços)</Caixa>}
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={salvar} disabled={salvando || f.nome.trim().length < 2}>Salvar</Botao></div>
      </div>
    </Modal>
  );
}
