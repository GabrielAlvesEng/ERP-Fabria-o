import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { consultarCNPJ, type DadosCNPJ } from '@/shared/lib/cnpj';
import { apenasDigitos, cnpjValido, mensagemErro } from '@/shared/lib/formato';
import { cpfValido, formatarDocumento } from '@/shared/lib/documento';
import { Aviso, Campo, Entrada } from '@/shared/ui';

// Campo "CNPJ ou CPF": CNPJ completo e válido busca na Receita e devolve os dados (onDados); CPF só confere e formata.
export function CampoDocumento({ valor, onChange, onDados, autoFocus }: {
  valor: string; onChange: (v: string) => void; onDados: (d: DadosCNPJ) => void; autoFocus?: boolean;
}) {
  const [info, setInfo] = useState<{ tipo: 'info' | 'erro'; texto: string } | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [ultimo, setUltimo] = useState(apenasDigitos(valor));
  const mudar = async (v: string) => {
    const dig = apenasDigitos(v).slice(0, 14);
    onChange(formatarDocumento(v));
    setInfo(null);
    if (dig.length === 11) {
      if (!cpfValido(dig)) setInfo({ tipo: 'erro', texto: 'CPF inválido.' });
      else setInfo({ tipo: 'info', texto: 'CPF: preencha nome e endereço à mão (a Receita não libera consulta de CPF).' });
      return;
    }
    if (dig.length !== 14 || dig === ultimo) return;
    if (!cnpjValido(dig)) return setInfo({ tipo: 'erro', texto: 'CNPJ inválido.' });
    setUltimo(dig); setConsultando(true);
    try {
      const r = await consultarCNPJ(dig);
      onDados(r);
      setInfo({ tipo: 'info', texto: `Dados preenchidos pela Receita Federal${r.situacao ? ` · situação: ${r.situacao}` : ''}. Confira antes de salvar.` });
    } catch (e) {
      setUltimo(''); setInfo({ tipo: 'erro', texto: mensagemErro(e) });
    } finally { setConsultando(false); }
  };
  return (
    <div className="space-y-2">
      <Campo rotulo="CNPJ ou CPF (CNPJ preenche o resto sozinho)">
        <div className="relative">
          <Entrada value={valor} onChange={(e) => void mudar(e.target.value)} placeholder="00.000.000/0000-00 ou 000.000.000-00" inputMode="numeric" autoFocus={autoFocus} />
          {consultando && <Loader2 size={16} className="absolute right-3 top-2.5 animate-spin text-roxo-500" />}
        </div>
      </Campo>
      {info && <Aviso tipo={info.tipo}>{info.texto}</Aviso>}
    </div>
  );
}

// Campos do cliente a partir do CNPJ: preenche só o que estiver vazio.
export function dadosDoCnpj(r: DadosCNPJ) {
  return {
    nome: r.nome_fantasia || r.razao_social, razao_social: r.razao_social,
    endereco: [[r.logradouro, r.numero].filter(Boolean).join(', '), r.complemento, r.bairro, r.cep && `CEP ${r.cep}`].filter(Boolean).join(' · '),
    cidade: [r.cidade, r.uf].filter(Boolean).join('/'),
    telefone: r.telefones.split(/[,;/]/)[0]?.trim() ?? '', email: r.emails.split(/[,;\s]/)[0]?.trim() ?? '',
  };
}
export function preencherVazios<T extends Record<string, unknown>>(atual: T, vindo: Partial<Record<keyof T, string>>): T {
  const novo = { ...atual };
  for (const k of Object.keys(vindo) as (keyof T)[]) if (!String(novo[k] ?? '').trim() && vindo[k]) (novo as Record<keyof T, unknown>)[k] = vindo[k];
  return novo;
}
