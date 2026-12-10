import { apenasDigitos, cnpjValido, formatarCNPJ } from './formato';

// CPF ou CNPJ no mesmo campo (clientes do munck e do laser, pedido do Gabriel 10/12/2026).
export function cpfValido(cpf: string): boolean {
  const d = apenasDigitos(cpf);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}
export const formatarCPF = (cpf: string) => { const d = apenasDigitos(cpf); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : cpf; };

// Formata quando o número está completo; deixa como digitado enquanto não está.
export function formatarDocumento(v: string): string {
  const d = apenasDigitos(v);
  if (d.length === 11 && !/[./-]{2}/.test(v)) return formatarCPF(d);
  if (d.length === 14) return formatarCNPJ(d);
  return v;
}
export function documentoValido(v: string): boolean {
  const d = apenasDigitos(v);
  return !d || (d.length === 11 ? cpfValido(d) : d.length === 14 ? cnpjValido(d) : false);
}
