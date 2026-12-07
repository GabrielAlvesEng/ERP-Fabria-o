import { dataBR, formatarCNPJ, moeda } from '@/shared/lib/formato';
import type { DadosEmpresaFabriaco } from '@/modules/vendas/documentos/modelo';
import type { Nota, Pedido } from './api';
import { porExtenso } from './regras';

const esc = (s: string | null | undefined) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const porData = (iso: string) => { const [a, m, d] = iso.split('-'); return `${Number(d)} de ${MESES[Number(m) - 1]} de ${a}`; };

// Recibo simples (resposta 5 do Gabriel): faturamento pequeno sem NF. Abre a versão para imprimir; o navegador salva em PDF.
export function imprimirRecibo(nota: Nota, pedido: Pedido, e: DadosEmpresaFabriaco) {
  const data = nota.emitida_em ?? nota.criado_em.slice(0, 10);
  const cidade = (e.cep_cidade.split('/')[1] ?? 'Mococa-SP').trim();
  const corpo = `
<header><img src="${location.origin}${import.meta.env.BASE_URL}marca/fabriaco-logo-cor.svg" alt="Fabriaço"><div><h1>RECIBO ${esc(nota.numero)}</h1><div class="valor">${moeda(nota.valor_servico)}</div></div></header>
<p class="texto">Recebemos de <b>${esc(pedido.cliente_nome)}</b>${pedido.cliente_cnpj ? `, CNPJ ${esc(formatarCNPJ(pedido.cliente_cnpj))}` : ''},
a importância de <b>${moeda(nota.valor_servico)}</b> (${esc(porExtenso(Number(nota.valor_servico)))}), referente a ${esc(nota.descricao || pedido.titulo || 'serviços prestados')}${pedido.pedido_cliente ? ` (pedido ${esc(pedido.pedido_cliente)})` : ''}.</p>
${nota.vencimento ? `<p class="texto">Vencimento: ${dataBR(nota.vencimento)}.</p>` : ''}
<p class="texto">Para clareza, firmamos o presente.</p>
<p class="local">${esc(cidade)}, ${porData(data)}.</p>
<div class="ass"><div>${esc(e.razao_social)}<br>CNPJ ${esc(e.cnpj)}</div></div>
<footer>${[e.endereco, e.bairro, e.cep_cidade, e.telefone, e.email].filter(Boolean).map(esc).join(' · ')}</footer>`;
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Recibo ${esc(nota.numero)}</title><style>
  @page { size: A4; margin: 20mm 18mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1e2235; font-size: 13px; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #5b32d6; padding-bottom: 10px; margin-bottom: 28px; }
  header img { height: 54px; }
  h1 { font-size: 22px; margin: 0; color: #5b32d6; text-align: right; }
  .valor { text-align: right; font-size: 18px; font-weight: bold; margin-top: 6px; }
  .texto { line-height: 1.8; text-align: justify; }
  .local { margin-top: 28px; }
  .ass { margin-top: 70px; display: flex; justify-content: center; }
  .ass div { width: 60%; border-top: 1px solid #1e2235; text-align: center; padding-top: 6px; }
  footer { margin-top: 60px; color: #777; font-size: 10px; text-align: center; }
</style></head><body>${corpo}<script>window.onload = () => setTimeout(() => window.print(), 300);</script></body></html>`;
  const w = window.open('', '_blank');
  if (!w) { alert('Libere as janelas pop-up para imprimir o recibo.'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}
