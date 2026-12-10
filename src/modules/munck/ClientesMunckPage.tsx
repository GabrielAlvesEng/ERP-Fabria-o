import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { CampoDocumento, dadosDoCnpj, preencherVazios } from '@/shared/ui/CampoDocumento';
import { documentoValido } from '@/shared/lib/documento';
import { mensagemErro, moeda, numeroBR } from '@/shared/lib/formato';
import { AreaTexto, Aviso, Botao, Cabecalho, Caixa, Campo, Cartao, Entrada, EntradaMoeda, EsqueletoTabela, Modal, Selo, Vazio } from '@/shared/ui';
import { salvarCliente, useClientesMunck, usePrecosClientes, type ClienteMunck, type PrecoCliente } from './api';
import { SoValores } from './SoValores';

// Munck → Clientes (decisão 158): cadastro próprio do munck, separado das Empresas de Vendas. Valor da hora por cliente.
export function ClientesMunckPage() {
  return <SoValores><Clientes /></SoValores>;
}

function Clientes() {
  const { data: clientes = [], isLoading, error } = useClientesMunck();
  const { data: precos = new Map<string, PrecoCliente>() } = usePrecosClientes();
  const [busca, setBusca] = useState('');
  const [inativos, setInativos] = useState(false);
  const [editando, setEditando] = useState<Partial<ClienteMunck> | null>(null);
  const lista = useMemo(() => clientes.filter((c) => (inativos || c.ativo)
    && (!busca || `${c.nome} ${c.razao_social} ${c.documento} ${c.cidade}`.toLowerCase().includes(busca.toLowerCase()))), [clientes, busca, inativos]);
  return (
    <div className="space-y-4">
      <Cabecalho titulo="Clientes do munck" subtitulo="Cadastro próprio do munck (não é o cadastro de Empresas de Vendas). O valor da hora fica guardado por cliente."
        acoes={<Botao onClick={() => setEditando({})}><Plus size={15} /> Novo cliente</Botao>} />
      {error && <Aviso>{mensagemErro(error)}</Aviso>}
      <div className="flex flex-wrap items-center gap-3">
        <Entrada className="max-w-xs" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, CNPJ, cidade…" />
        <Caixa marcado={inativos} onChange={setInativos}>Mostrar inativos</Caixa>
      </div>
      <Cartao className="p-0">
        {isLoading ? <div className="p-4"><EsqueletoTabela /></div> : lista.length === 0 ? <Vazio>Nenhum cliente cadastrado.</Vazio> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-pagina text-left text-xs text-suave">
                <tr><th className="px-4 py-2 font-medium">Cliente</th><th className="px-2 py-2 font-medium">Contato</th><th className="px-2 py-2 font-medium">Cidade</th>
                  <th className="px-2 py-2 text-right font-medium">Hora munck</th><th className="px-2 py-2 text-right font-medium">Ajudante</th><th className="px-2 py-2 text-right font-medium">Prazo</th><th className="px-2 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.map((c) => {
                  const p = precos.get(c.id);
                  return (
                    <tr key={c.id} className="hover:bg-pagina">
                      <td className="px-4 py-2"><div className="font-medium">{c.nome} {!c.ativo && <Selo cor="cinza">Inativo</Selo>}</div><div className="text-xs text-suave">{[c.razao_social !== c.nome && c.razao_social, c.documento].filter(Boolean).join(' · ')}</div></td>
                      <td className="px-2 py-2"><div>{c.contato}</div><div className="text-xs text-suave">{[c.telefone, c.email].filter(Boolean).join(' · ')}</div></td>
                      <td className="px-2 py-2">{c.cidade}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{p?.valor_hora != null ? moeda(p.valor_hora) : '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{p?.ajudante_valor_hora != null ? moeda(p.ajudante_valor_hora) : '—'}</td>
                      <td className="px-2 py-2 text-right">{c.prazo_dias != null ? `${c.prazo_dias} dias` : '—'}</td>
                      <td className="px-2 py-2 text-right"><Botao variante="fantasma" tamanho="sm" onClick={() => setEditando(c)}><Pencil size={13} /> Editar</Botao></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      {editando && <ClienteModal inicial={editando} preco={editando.id ? precos.get(editando.id) : undefined} onFechar={() => setEditando(null)} />}
    </div>
  );
}

const paraTexto = (n: number | null | undefined) => (n == null ? '' : String(n));
const paraNumero = (t: string) => { const n = Number(numeroBR(t)); return t.trim() && Number.isFinite(n) ? n : null; };

export function ClienteModal({ inicial, preco, onFechar, onSalvo }: { inicial: Partial<ClienteMunck>; preco?: PrecoCliente; onFechar: () => void; onSalvo?: (id: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    nome: inicial.nome ?? '', razao_social: inicial.razao_social ?? '', documento: inicial.documento ?? '', inscricao_estadual: inicial.inscricao_estadual ?? '',
    contato: inicial.contato ?? '', telefone: inicial.telefone ?? '', email: inicial.email ?? '', endereco: inicial.endereco ?? '', cidade: inicial.cidade ?? '',
    prazo_dias: inicial.prazo_dias != null ? String(inicial.prazo_dias) : '', observacoes: inicial.observacoes ?? '', ativo: inicial.ativo ?? true,
  });
  const [valor, setValor] = useState(paraTexto(preco?.valor_hora));
  const [ajudante, setAjudante] = useState(paraTexto(preco?.ajudante_valor_hora));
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
      const id = await salvarCliente({ id: inicial.id ?? '', ...f, prazo_dias: f.prazo_dias.replace(/\D/g, ''), valor_hora: paraNumero(valor) ?? '', ajudante_valor_hora: paraNumero(ajudante) ?? '' });
      await qc.invalidateQueries({ queryKey: ['munck'] });
      onSalvo?.(id); onFechar();
    } catch (e) { setErro(mensagemErro(e)); } finally { setSalvando(false); }
  };
  return (
    <Modal aberto titulo={inicial.id ? `Cliente do munck · ${inicial.nome}` : 'Novo cliente do munck'} onFechar={onFechar} largura="max-w-2xl">
      <div className="space-y-3">
        <CampoDocumento valor={f.documento} autoFocus={!inicial.id} onChange={(x) => setF((a) => ({ ...a, documento: x }))} onDados={(r) => setF((a) => preencherVazios(a, dadosDoCnpj(r)))} />
        <div className="grid gap-3 sm:grid-cols-2">
          {campo('nome', 'Nome (como aparece no ERP) *', 'Ex.: Usina São José')}
          {campo('razao_social', 'Razão social / nome completo')}
          {campo('inscricao_estadual', 'Inscrição estadual')}
          {campo('contato', 'Contato')}
          {campo('telefone', 'Telefone / WhatsApp')}
          {campo('email', 'E-mail')}
          {campo('cidade', 'Cidade / UF', 'Mococa/SP')}
        </div>
        {campo('endereco', 'Endereço')}
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Valor da hora do munck"><EntradaMoeda value={valor} onChange={setValor} /></Campo>
          <Campo rotulo="Hora do ajudante (à parte)"><EntradaMoeda value={ajudante} onChange={setAjudante} /></Campo>
          <Campo rotulo="Prazo de pagamento (dias)"><Entrada inputMode="numeric" value={f.prazo_dias} onChange={(e) => setF({ ...f, prazo_dias: e.target.value.replace(/\D/g, '') })} placeholder="Ex.: 28" /></Campo>
        </div>
        <Campo rotulo="Observações"><AreaTexto value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} /></Campo>
        {inicial.id && <Caixa marcado={f.ativo} onChange={(v) => setF({ ...f, ativo: v })}>Cliente ativo (inativo some da lista do apontamento)</Caixa>}
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex justify-end gap-2"><Botao variante="secundario" onClick={onFechar}>Cancelar</Botao><Botao onClick={salvar} disabled={salvando || f.nome.trim().length < 2}>Salvar</Botao></div>
      </div>
    </Modal>
  );
}
