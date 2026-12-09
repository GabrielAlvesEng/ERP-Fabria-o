import { dataBR, moeda } from '@/shared/lib/formato';
import type { DadosEmpresaFabriaco } from '@/modules/vendas/documentos/modelo';
import type { Apontamento, ClienteMunck, ModeloOrcamento, Orcamento } from './api';
import { fmtHoras } from './regras';

// Documentos do munck para o cliente (decisão 158): orçamento e relatório do fechamento. HTML impresso pelo navegador
// (o cliente recebe em PDF: "Salvar como PDF" na janela de impressão).

const esc = (s: string | null | undefined) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const texto = (s: string) => s.trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
const logo = () => `${location.origin}${import.meta.env.BASE_URL}marca/fabriaco-logo-cor.svg`;
const somaDias = (iso: string, dias: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + dias); return d.toISOString().slice(0, 10); };

const ESTILO = `
  @page { size: A4; margin: 12mm 12mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, Helvetica, sans-serif; color: #1e2235; font-size: 11.5px; line-height: 1.45; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .topo { display: flex; justify-content: space-between; align-items: center; padding-bottom: 10px; border-bottom: 3px solid #5b32d6; }
  .topo img { height: 52px; }
  .topo .doc { text-align: right; }
  .topo .doc h1 { margin: 0; font-size: 19px; color: #1b1f4b; letter-spacing: .01em; }
  .topo .doc .n { color: #5b32d6; font-weight: 700; font-size: 13px; }
  .topo .doc .s { color: #667; font-size: 10.5px; }
  .faixa { margin: 14px 0; border-radius: 10px; background: linear-gradient(120deg, #1b1f4b 0%, #33287a 60%, #5b32d6 100%); color: #fff; display: grid; grid-template-columns: 1.15fr 1fr; overflow: hidden; }
  .faixa .foto { min-height: 210px; background: radial-gradient(ellipse at 50% 60%, #ffffff 0%, #eef0f8 55%, #d9dcee 100%); display: flex; align-items: center; justify-content: center; padding: 10px; }
  .faixa .foto img { width: 100%; max-height: 230px; object-fit: contain; filter: drop-shadow(0 10px 10px rgba(15,18,51,.28)); }
  .faixa .info { padding: 16px 18px; }
  .faixa .rot { text-transform: uppercase; letter-spacing: .12em; font-size: 9.5px; color: #c9bdfa; }
  .faixa h2 { margin: 4px 0 10px; font-size: 16px; line-height: 1.3; }
  .faixa ul { margin: 0; padding: 0; list-style: none; }
  .faixa li { padding: 5px 0; border-top: 1px solid rgba(255,255,255,.14); font-size: 11px; }
  .faixa li b { color: #c9bdfa; font-weight: 600; margin-right: 4px; }
  .blocos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0; }
  .bloco { border: 1px solid #dfe1ec; border-radius: 8px; padding: 9px 11px; }
  .rotulo { display: block; font-size: 9.5px; text-transform: uppercase; color: #5b32d6; margin-bottom: 4px; letter-spacing: .08em; font-weight: 700; }
  h3 { font-size: 12.5px; color: #1b1f4b; margin: 16px 0 6px; padding-left: 8px; border-left: 4px solid #0f8a8a; text-transform: uppercase; letter-spacing: .05em; }
  p { margin: 0 0 6px; }
  .preco { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 8px 0; }
  .preco > div { border-radius: 10px; padding: 12px 14px; }
  .preco .principal { background: #f1effb; border: 1px solid #d9d0fb; }
  .preco .extra { background: #effaf8; border: 1px solid #c4ebe5; }
  .preco .v { font-size: 22px; font-weight: 800; color: #1b1f4b; }
  .preco .v small { font-size: 12px; font-weight: 600; color: #556; }
  .preco .d { font-size: 10.5px; color: #556; }
  .passos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 6px 0 4px; }
  .passo { border: 1px solid #dfe1ec; border-radius: 8px; padding: 8px 10px; }
  .passo .num { display: inline-flex; width: 20px; height: 20px; border-radius: 50%; background: #5b32d6; color: #fff; font-weight: 700; font-size: 11px; align-items: center; justify-content: center; margin-right: 6px; }
  .passo b { font-size: 11px; }
  .passo div { font-size: 10.5px; color: #555; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  th { background: #1b1f4b; color: #fff; text-align: left; font-size: 9.5px; text-transform: uppercase; letter-spacing: .05em; padding: 6px; }
  td { padding: 6px; border-bottom: 1px solid #e5e7ef; vertical-align: middle; }
  tr:nth-child(even) td { background: #fafafe; }
  .dir { text-align: right; white-space: nowrap; }
  .ass-mini { height: 34px; max-width: 120px; object-fit: contain; display: block; }
  .totais { margin-left: auto; width: 300px; margin-top: 10px; border-collapse: collapse; }
  .totais td { border: 0; padding: 4px 8px; background: none !important; }
  .totais tr.total td { font-weight: 800; font-size: 14px; color: #fff; background: #1b1f4b !important; }
  .banco { background: #effaf8; border: 1px solid #c4ebe5; border-radius: 8px; padding: 10px 12px; white-space: pre-line; font-size: 11.5px; }
  .aceite { margin-top: 34px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
  .aceite div { border-top: 1px solid #1e2235; text-align: center; padding-top: 4px; font-size: 10.5px; color: #444; }
  .fotos { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .fotos img { width: 100%; height: 110px; object-fit: cover; border-radius: 6px; }
  .carga { text-align: center; }
  .carga svg { width: 78%; height: auto; }
  .nota { font-size: 10px; color: #666; margin-top: 4px; }
  .rodape { margin-top: 22px; padding-top: 8px; border-top: 1px solid #dfe1ec; color: #777; font-size: 9px; text-align: center; }
  .quebra { break-inside: avoid; }`;

// Abre a janela já no clique (o navegador bloqueia pop-up aberto depois de esperar os dados) e escreve depois.
export function abrirJanela(): Window | null {
  const w = window.open('', '_blank');
  if (!w) { alert('Libere as janelas pop-up para abrir o documento.'); return null; }
  w.document.write('<p style="font-family:Arial;padding:24px;color:#555">Gerando o documento…</p>');
  return w;
}

function abrir(titulo: string, corpo: string, w: Window | null) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>${ESTILO}</style></head><body>
${corpo}
<script>window.onload = () => setTimeout(() => window.print(), 400);</script>
</body></html>`;
  if (!w || w.closed) return;
  w.document.open(); w.document.write(html); w.document.close();
}

const blocoCliente = (c: ClienteMunck | undefined, nome: string) => c ? [
  `<b style="font-size:12.5px">${esc(c.razao_social || c.nome)}</b>`,
  c.razao_social && c.razao_social !== c.nome ? esc(c.nome) : '',
  [c.documento && `CNPJ/CPF ${esc(c.documento)}`, c.inscricao_estadual && `IE ${esc(c.inscricao_estadual)}`].filter(Boolean).join(' · '),
  [c.endereco, c.cidade].filter(Boolean).map(esc).join(' · '),
  c.contato && `A/C ${esc(c.contato)}`,
  [c.telefone, c.email].filter(Boolean).map(esc).join(' · '),
].filter(Boolean).join('<br>') : `<b style="font-size:12.5px">${esc(nome)}</b>`;

const blocoEmpresa = (e: DadosEmpresaFabriaco) => [
  `<b style="font-size:12.5px">${esc(e.razao_social)}</b>`,
  [e.cnpj && `CNPJ ${esc(e.cnpj)}`, e.ie && `IE ${esc(e.ie)}`].filter(Boolean).join(' · '),
  [e.endereco, e.bairro].filter(Boolean).map(esc).join(' · '),
  e.cep_cidade && `CEP ${esc(e.cep_cidade)}`,
  [e.telefone, e.email].filter(Boolean).map(esc).join(' · '),
].filter(Boolean).join('<br>');

const rodape = (e: DadosEmpresaFabriaco) => `<div class="rodape">${esc(e.razao_social)} · CNPJ ${esc(e.cnpj)} · ${esc(e.endereco)} · ${esc(e.cep_cidade)} · ${esc(e.telefone)} · ${esc(e.site)}</div>`;

// Tabela de carga desenhada como a placa do guindaste (pedido do Gabriel, 09/12): grade em metros, a lança levantada e um arco
// por extensão, que desce até o ponto de carga máxima naquela distância (distância e kg embaixo de cada ponto).
function graficoCarga(t: { alcance: number; carga: number }[]): string {
  const X0 = 1, Y0 = 4.4, XMAX = 19, YMIN = -1, YMAX = 21, ANG = 80 * Math.PI / 180;
  const E = 27, ML = 18, MT = 14, MR = 30, MB = 26; // px por metro e margens
  const W = ML + (XMAX + 0) * E + MR, H = MT + (YMAX - YMIN) * E + MB;
  const px = (x: number) => ML + x * E, py = (y: number) => MT + (YMAX - y) * E;
  const n = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const linhas: string[] = [];
  for (let x = 0; x <= XMAX; x++) linhas.push(`<line x1="${px(x)}" y1="${py(YMAX)}" x2="${px(x)}" y2="${py(YMIN)}" class="g"/><text x="${px(x)}" y="${py(YMIN) + 14}" class="ex">${x}</text>`);
  for (let y = YMIN; y <= YMAX; y++) linhas.push(`<line x1="${px(0)}" y1="${py(y)}" x2="${px(XMAX)}" y2="${py(y)}" class="g"/><text x="${px(XMAX) + 6}" y="${py(y) + 3.5}" class="ey">${y}</text>`);
  const rMax = Math.max(...t.map((l) => l.alcance - X0));
  const arcos = t.map((l, i) => {
    const r = l.alcance - X0;
    if (r <= 0) return '';
    const fim = Math.max(-Math.PI / 2, Math.asin(Math.max(-1, (YMIN + 0.2 - Y0) / r)));
    const pts: string[] = [];
    for (let k = 0; k <= 60; k++) { const a = ANG - (ANG - fim) * (k / 60); pts.push(`${px(X0 + r * Math.cos(a)).toFixed(1)},${py(Y0 + r * Math.sin(a)).toFixed(1)}`); }
    const lx = px(l.alcance), ly = py(Y0);
    const tx = Math.min(Math.max(lx, px(0) + 22), px(XMAX) - 22);
    return `<polyline points="${pts.join(' ')}" class="arco"/>
      <line x1="${lx}" y1="${ly - 5}" x2="${lx}" y2="${ly + 5}" class="marca"/>
      <text x="${tx}" y="${ly + 17}" class="m">${n(l.alcance)}</text><text x="${tx}" y="${ly + 29}" class="kg">${l.carga.toLocaleString('pt-BR')}</text>
      ${i === 0 ? `<text x="${px(0) + 3}" y="${ly + 17}" class="un">m</text><text x="${px(0) + 3}" y="${ly + 29}" class="un">kg</text>` : ''}`;
  }).join('');
  // Lança levantada (80°), coluna do giro e lança deitada até o último ponto.
  const topoX = px(X0 + rMax * Math.cos(ANG)), topoY = py(Y0 + rMax * Math.sin(ANG));
  const lanca = `<line x1="${px(X0)}" y1="${py(0)}" x2="${px(X0)}" y2="${py(Y0)}" class="coluna"/>
    <line x1="${px(X0)}" y1="${py(Y0)}" x2="${topoX}" y2="${topoY}" class="lanca"/>
    <line x1="${px(X0)}" y1="${py(Y0)}" x2="${px(X0 + rMax)}" y2="${py(Y0)}" class="lanca2"/>
    <circle cx="${px(X0)}" cy="${py(Y0)}" r="4" class="pino"/>
    <g transform="translate(${px(14.6)},${py(18.6)})"><circle r="${E * 1.3}" class="giro"/><text y="4" class="giro-t">360°</text></g>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="placa" xmlns="http://www.w3.org/2000/svg">
    <style>.g{stroke:#5d5030;stroke-width:.6;opacity:.55}.ex,.ey{font-size:9px;fill:#2b2410;font-weight:700}.ex{text-anchor:middle}
    .arco{fill:none;stroke:#1d1a12;stroke-width:1.4}.marca{stroke:#1d1a12;stroke-width:1.4}.m,.kg{font-size:9.5px;text-anchor:middle;fill:#1d1a12;paint-order:stroke;stroke:#ffd84d;stroke-width:4px;stroke-linejoin:round}.m{font-weight:700}.kg{font-weight:600}
    .un{font-size:9px;fill:#1d1a12;font-weight:700}.coluna{stroke:#1d1a12;stroke-width:6}.lanca{stroke:#1d1a12;stroke-width:5;stroke-linecap:round}
    .lanca2{stroke:#1d1a12;stroke-width:3;stroke-dasharray:6 3}.pino{fill:#ffd400;stroke:#1d1a12;stroke-width:1.5}
    .giro{fill:none;stroke:#1d1a12;stroke-width:1.4}.giro-t{font-size:11px;text-anchor:middle;font-style:italic;fill:#1d1a12}</style>
    <rect x="0" y="0" width="${W}" height="${H}" rx="10" fill="#ffd84d"/>
    ${linhas.join('')}${arcos}${lanca}
  </svg>`;
}

function tabelaCarga(m: ModeloOrcamento): string {
  const t = (m.tabela_carga ?? []).filter((l) => l.alcance > 0 && l.carga > 0).sort((a, b) => a.alcance - b.alcance);
  if (!t.length) return '';
  return `<div class="quebra"><h3>Tabela de carga${m.guindaste ? ` · ${esc(m.guindaste.split(',')[0])}` : ''}</h3>
  <div class="carga">${graficoCarga(t)}</div>
  <p class="nota">Carga máxima (kg) em cada distância (m), medida do centro do giro até o gancho; altura em metros na direita. Valores da placa do fabricante. O peso de cintas, manilhas e acessórios conta como carga. Para o içamento, o caminhão precisa de terreno firme e nivelado e das patolas abertas.</p></div>`;
}

export function imprimirOrcamento(w: Window | null, o: Orcamento, cliente: ClienteMunck | undefined, modelo: ModeloOrcamento, empresa: DadosEmpresaFabriaco, foto: string) {
  const specs = [
    ['Guindaste', modelo.guindaste], ['Capacidade', modelo.capacidade], ['Alcance máximo', modelo.alcance], ['Altura de içamento', modelo.altura],
    ['Operação', 'Operador habilitado da Fabriaço incluso'], ['Cobrança', 'Por hora trabalhada, apontada e assinada no local'],
  ].filter(([, v]) => v);
  const ajudante = o.ajudante_valor_hora != null
    ? `<div class="extra"><span class="rotulo">Ajudante (se precisar)</span><div class="v">${moeda(o.ajudante_valor_hora)} <small>/ hora</small></div><div class="d">Cobrado à parte, só quando o serviço pedir sinaleiro/amarrador.</div></div>`
    : `<div class="extra"><span class="rotulo">Ajudante (se precisar)</span><div class="v" style="font-size:15px">Cobrado à parte</div><div class="d">${esc(modelo.ajudante)}</div></div>`;
  const corpo = `
  <div class="topo"><img src="${logo()}" alt="Fabriaço">
    <div class="doc"><h1>Orçamento · Serviço de munck</h1><div class="n">Nº ${esc(o.numero)}</div>
    <div class="s">Emitido em ${dataBR(o.data)} · Válido até ${dataBR(somaDias(o.data, o.validade_dias))}</div></div></div>

  <div class="blocos">
    <div class="bloco"><span class="rotulo">Cliente</span>${blocoCliente(cliente, '')}</div>
    <div class="bloco"><span class="rotulo">Fabriaço</span>${blocoEmpresa(empresa)}</div>
  </div>

  <div class="faixa quebra">
    <div class="foto"><img src="${foto || `${location.origin}${import.meta.env.BASE_URL}munck/caminhao-munck.png`}" alt="Caminhão munck Fabriaço"></div>
    <div class="info"><span class="rot">Nosso equipamento</span><h2>${esc(modelo.equipamento)}</h2>
      <ul>${specs.map(([r, v]) => `<li><b>${esc(r)}:</b>${esc(v)}</li>`).join('')}</ul></div>
  </div>

  <h3>Nosso serviço</h3>
  ${texto(modelo.servico)}
  ${o.servico.trim() ? `<div class="bloco" style="margin-top:6px"><span class="rotulo">Serviço solicitado</span>${texto(o.servico)}${o.local ? `<p><b>Local:</b> ${esc(o.local)}</p>` : ''}${o.previsao ? `<p><b>Previsão:</b> ${esc(o.previsao)}</p>` : ''}</div>`
    : o.local || o.previsao ? `<div class="bloco" style="margin-top:6px">${o.local ? `<p><b>Local:</b> ${esc(o.local)}</p>` : ''}${o.previsao ? `<p><b>Previsão:</b> ${esc(o.previsao)}</p>` : ''}</div>` : ''}

  ${tabelaCarga(modelo)}

  <h3>Investimento</h3>
  <div class="preco quebra">
    <div class="principal"><span class="rotulo">Hora do caminhão munck com operador</span><div class="v">${moeda(o.valor_hora)} <small>/ hora</small></div><div class="d">Valor por hora trabalhada no local.</div></div>
    ${ajudante}
  </div>

  <h3>Como as horas são apontadas</h3>
  <div class="passos quebra">
    <div class="passo"><span class="num">1</span><b>No local</b><div>O caminhão chega com o operador habilitado e faz o serviço combinado com o responsável da obra.</div></div>
    <div class="passo"><span class="num">2</span><b>Assinatura no dia</b><div>O operador registra início, fim e intervalo no celular e o responsável do cliente confere e assina na tela.</div></div>
    <div class="passo"><span class="num">3</span><b>Fechamento</b><div>Enviamos o relatório com os dias e horas assinados para conferência, e então emitimos a nota.</div></div>
  </div>
  ${texto(modelo.apontamento)}

  <h3>Condições</h3>
  ${texto(modelo.condicoes)}
  ${o.observacoes.trim() ? texto(o.observacoes) : ''}
  <p>Validade deste orçamento: ${o.validade_dias} dias.</p>

  <div class="aceite quebra"><div>${esc(empresa.responsavel || empresa.razao_social)}<br>Fabriaço</div><div>De acordo (nome, data e assinatura)<br>${esc(cliente?.razao_social || cliente?.nome || '')}</div></div>
  ${rodape(empresa)}`;
  abrir(`Orçamento ${o.numero} - munck`, corpo, w);
}

export interface DadosFechamento {
  titulo: string; cliente: ClienteMunck | undefined; clienteNome: string; itens: Apontamento[]; operadores: Map<string, string>;
  valorHora: number | null; extras: number; extrasDescricao: string; bancarios: string; prazoDias: number | null; fotos?: string[];
}

export function imprimirFechamento(w: Window | null, d: DadosFechamento, empresa: DadosEmpresaFabriaco) {
  const horas = Math.round(d.itens.reduce((s, i) => s + i.horas, 0) * 100) / 100;
  const datas = d.itens.map((i) => i.data).sort();
  const periodo = datas.length ? (datas[0] === datas[datas.length - 1] ? dataBR(datas[0]) : `${dataBR(datas[0])} a ${dataBR(datas[datas.length - 1])}`) : '';
  const subtotal = d.valorHora != null ? Math.round(horas * d.valorHora * 100) / 100 : null;
  const total = subtotal != null ? Math.round((subtotal + d.extras) * 100) / 100 : null;
  const linhas = d.itens.map((i) => `<tr>
    <td style="white-space:nowrap">${dataBR(i.data)}</td>
    <td style="white-space:nowrap">${i.inicio ? `${i.inicio.slice(0, 5)} às ${i.fim?.slice(0, 5) ?? ''}` : '—'}${i.intervalo_min ? `<br><span style="color:#777;font-size:10px">intervalo ${i.intervalo_min} min</span>` : ''}</td>
    <td class="dir"><b>${fmtHoras(i.horas)}</b></td>
    <td>${esc(i.descricao || '—')}${i.local ? `<br><span style="color:#777;font-size:10px">${esc(i.local)}</span>` : ''}<br><span style="color:#777;font-size:10px">Operador: ${esc(d.operadores.get(i.operador_id) ?? '—')}</span></td>
    <td>${i.assinatura ? `<img class="ass-mini" src="${i.assinatura}" alt="">` : ''}<span style="font-size:10px">${esc(i.responsavel_nome)}</span></td>
  </tr>`).join('');
  const corpo = `
  <div class="topo"><img src="${logo()}" alt="Fabriaço">
    <div class="doc"><h1>Relatório de serviços de munck</h1><div class="n">${esc(d.titulo)}</div><div class="s">Período: ${periodo} · Emitido em ${dataBR(new Date().toISOString().slice(0, 10))}</div></div></div>

  <div class="blocos">
    <div class="bloco"><span class="rotulo">Cliente</span>${blocoCliente(d.cliente, d.clienteNome)}</div>
    <div class="bloco"><span class="rotulo">Fabriaço</span>${blocoEmpresa(empresa)}</div>
  </div>

  <p>Abaixo estão os dias e as horas do caminhão munck no seu serviço, cada um assinado no local pelo responsável. Por favor, confira e confirme para emitirmos a nota fiscal.</p>

  <h3>Dias e horas trabalhadas</h3>
  <table><thead><tr><th>Dia</th><th>Horário</th><th class="dir">Horas</th><th>Serviço</th><th>Assinado por</th></tr></thead><tbody>${linhas}</tbody></table>

  <table class="totais quebra">
    <tr><td>Total de horas</td><td class="dir"><b>${fmtHoras(horas)}</b></td></tr>
    ${d.valorHora != null ? `<tr><td>Valor da hora</td><td class="dir">${moeda(d.valorHora)}</td></tr><tr><td>Horas × valor</td><td class="dir">${moeda(subtotal!)}</td></tr>` : ''}
    ${d.extras > 0 ? `<tr><td>${esc(d.extrasDescricao || 'Extras')}</td><td class="dir">${moeda(d.extras)}</td></tr>` : ''}
    ${total != null ? `<tr class="total"><td>Total a pagar</td><td class="dir">${moeda(total)}</td></tr>` : ''}
  </table>

  ${d.fotos?.length ? `<h3>Fotos do serviço</h3><div class="fotos">${d.fotos.map((f) => `<img src="${f}" alt="">`).join('')}</div>` : ''}

  <h3>Dados para pagamento</h3>
  <div class="banco quebra"><b>${esc(empresa.razao_social)}</b> · CNPJ ${esc(empresa.cnpj)}
<b>PIX (CNPJ): ${esc(empresa.cnpj)}</b>
${esc(d.bancarios || 'Dados bancários: cadastrar no Financeiro.')}${d.prazoDias != null ? `\nPrazo: ${d.prazoDias} dias após a emissão da nota fiscal.` : ''}</div>

  <div class="aceite quebra"><div>${esc(empresa.responsavel || empresa.razao_social)}<br>Fabriaço</div><div>Confirmo os dias, horas e serviços acima<br>(nome, data e assinatura)</div></div>
  ${rodape(empresa)}`;
  abrir(`Relatório munck - ${d.clienteNome}`, corpo, w);
}
