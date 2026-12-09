import { dataBR, moeda } from '@/shared/lib/formato';
import type { DadosEmpresaFabriaco } from '@/modules/vendas/documentos/modelo';
import { abrir, blocoCliente, blocoEmpresa, esc, logo, rodape, somaDias, texto } from '@/modules/munck/documentos';
import type { ClienteLaser, ItemPacote, ModeloLaser, OrcamentoLaser, ServicoLaser } from './api';
import { fmtMin, rotuloCorte, TIPOS_CORTE, type Valores } from './regras';

// Documentos do laser para o cliente (decisão 160): orçamento (valor da hora por material e gás) e relatório do fechamento.
// Mesmo visual dos documentos do munck; o cliente salva em PDF pela janela de impressão.

const EXTRA = `<style>
  .tabh td, .tabh th { padding: 7px 8px; }
  .tabh td.v { font-size: 15px; font-weight: 800; color: #1b1f4b; text-align: right; white-space: nowrap; }
  .tabh td .g { color: #667; font-size: 10px; }
</style>`;

export function imprimirOrcamentoLaser(w: Window | null, o: OrcamentoLaser, cliente: ClienteLaser | undefined, m: ModeloLaser, empresa: DadosEmpresaFabriaco, foto: string) {
  const specs = [['Mesa de corte', m.mesa], ['Potência', m.potencia], ['Chapas', m.chapas], ['Tubos e perfis', m.tubos], ['Cabeçote', m.cabecote]].filter(([, v]) => v);
  const linhas = TIPOS_CORTE.filter((t) => o.valores[t.id] != null);
  const kgInox = o.valores.kg_inox, kgCarb = o.valores.kg_carbono;
  const material = kgInox != null || kgCarb != null ? `
  <h3>Material por nossa conta (opcional)</h3>
  ${texto(m.material)}
  <div class="preco quebra">
    ${kgInox != null ? `<div class="principal"><span class="rotulo">Inox</span><div class="v">${moeda(kgInox)} <small>/ kg</small></div><div class="d">Peso do material usado no corte.</div></div>` : ''}
    ${kgCarb != null ? `<div class="extra"><span class="rotulo">Carbono</span><div class="v">${moeda(kgCarb)} <small>/ kg</small></div><div class="d">Peso do material usado no corte.</div></div>` : ''}
  </div>` : '';
  const corpo = `${EXTRA}
  <div class="topo"><img src="${logo()}" alt="Fabriaço">
    <div class="doc"><h1>Orçamento · Corte a laser</h1><div class="n">Nº ${esc(o.numero)}</div>
    <div class="s">Emitido em ${dataBR(o.data)} · Válido até ${dataBR(somaDias(o.data, o.validade_dias))}</div></div></div>

  <div class="blocos">
    <div class="bloco"><span class="rotulo">Cliente</span>${blocoCliente(cliente, '')}</div>
    <div class="bloco"><span class="rotulo">Fabriaço</span>${blocoEmpresa(empresa)}</div>
  </div>

  <div class="faixa quebra">
    <div class="foto"><img src="${foto || `${location.origin}${import.meta.env.BASE_URL}laser/maquina-laser.png`}" alt="Máquina de corte a laser"></div>
    <div class="info"><span class="rot">Nosso equipamento</span><h2>${esc(m.equipamento)}</h2>
      <ul>${specs.map(([r, v]) => `<li><b>${esc(r)}:</b>${esc(v)}</li>`).join('')}</ul></div>
  </div>

  <h3>Nosso serviço</h3>
  ${texto(m.servico)}
  ${o.servico.trim() || o.previsao ? `<div class="bloco" style="margin-top:6px">${o.servico.trim() ? `<span class="rotulo">Serviço solicitado</span>${texto(o.servico)}` : ''}${o.previsao ? `<p><b>Previsão:</b> ${esc(o.previsao)}</p>` : ''}</div>` : ''}

  <h3>Valor da hora de máquina</h3>
  <table class="tabh quebra"><thead><tr><th>Material</th><th>Gás</th><th>Espessura</th><th class="dir">Hora de máquina</th></tr></thead><tbody>
    ${linhas.map((t) => `<tr><td><b>${t.material}</b></td><td>${esc(t.gas)}</td><td>${t.faixa}</td><td class="v">${moeda(o.valores[t.id]!)} <span class="g">/ h</span></td></tr>`).join('')}
  </tbody></table>
  <p class="nota">Tubos e perfis seguem o valor do material e do gás, com espessura de 0 a 16 mm.</p>

  <h3>Como cobramos</h3>
  <div class="passos quebra">
    <div class="passo"><span class="num">1</span><b>Arquivos</b><div>${esc(m.arquivos)}</div></div>
    <div class="passo"><span class="num">2</span><b>Corte</b><div>O tempo de máquina de cada pedido é registrado pelo operador.</div></div>
    <div class="passo"><span class="num">3</span><b>Fechamento</b><div>Enviamos o relatório com os pedidos e o tempo de corte, e emitimos a nota.</div></div>
  </div>
  ${texto(m.cobranca)}
  ${material}

  <h3>Condições</h3>
  ${texto(m.condicoes)}
  ${o.observacoes.trim() ? texto(o.observacoes) : ''}
  <p>Validade deste orçamento: ${o.validade_dias} dias.</p>
  ${rodape(empresa)}`;
  abrir(`Orçamento ${o.numero} - laser`, corpo, w);
}

export interface LinhaFechamento { servico: ServicoLaser; item: Pick<ItemPacote, 'minutos' | 'minutos_cobrados' | 'valor_hora' | 'kg' | 'valor_kg' | 'valor'> | null }
export interface DadosFechamentoLaser {
  titulo: string; cliente: ClienteLaser | undefined; clienteNome: string; linhas: LinhaFechamento[];
  extras: number; extrasDescricao: string; bancarios: string; prazoDias: number | null; valores?: Valores;
}

export function imprimirFechamentoLaser(w: Window | null, d: DadosFechamentoLaser, empresa: DadosEmpresaFabriaco) {
  const comValor = d.linhas.every((l) => l.item);
  const datas = d.linhas.map((l) => (l.servico.cortado_em ?? l.servico.criado_em).slice(0, 10)).sort();
  const periodo = datas.length ? (datas[0] === datas[datas.length - 1] ? dataBR(datas[0]) : `${dataBR(datas[0])} a ${dataBR(datas[datas.length - 1])}`) : '';
  const corte = d.linhas.reduce((s, l) => s + (l.item ? Math.round((l.item.minutos_cobrados / 60) * l.item.valor_hora * 100) / 100 : 0), 0);
  const material = d.linhas.reduce((s, l) => s + (l.item ? Math.round(l.item.kg * l.item.valor_kg * 100) / 100 : 0), 0);
  const total = Math.round((corte + material + d.extras) * 100) / 100;
  const minutos = d.linhas.reduce((s, l) => s + (l.item?.minutos_cobrados ?? l.servico.minutos), 0);
  const linhas = d.linhas.map(({ servico: s, item: i }) => `<tr>
    <td style="white-space:nowrap"><b>${esc(s.numero)}</b><br><span style="color:#777;font-size:10px">${dataBR((s.cortado_em ?? s.criado_em).slice(0, 10))}</span></td>
    <td>${esc(s.descricao || '—')}<br><span style="color:#777;font-size:10px">${s.forma === 'tubo' ? 'Tubo/perfil' : 'Chapa'} · ${esc(rotuloCorte(s.tipo_corte))}${s.espessura ? ` · ${esc(s.espessura)}` : ''}${s.material_nosso ? ' · material Fabriaço' : ' · material do cliente'}</span></td>
    <td class="dir">${fmtMin(s.minutos)}${i && i.minutos_cobrados !== i.minutos ? `<br><span style="color:#777;font-size:10px">cobra ${fmtMin(i.minutos_cobrados)} (mínimo 1 h)</span>` : ''}</td>
    ${comValor ? `<td class="dir">${moeda(i!.valor_hora)}</td><td class="dir">${i!.kg > 0 ? `${i!.kg.toLocaleString('pt-BR')} kg × ${moeda(i!.valor_kg)}` : '—'}</td><td class="dir"><b>${moeda(i!.valor)}</b></td>` : ''}
  </tr>`).join('');
  const corpo = `
  <div class="topo"><img src="${logo()}" alt="Fabriaço">
    <div class="doc"><h1>Relatório de corte a laser</h1><div class="n">${esc(d.titulo)}</div><div class="s">Período: ${periodo} · Emitido em ${dataBR(new Date().toISOString().slice(0, 10))}</div></div></div>

  <div class="blocos">
    <div class="bloco"><span class="rotulo">Cliente</span>${blocoCliente(d.cliente, d.clienteNome)}</div>
    <div class="bloco"><span class="rotulo">Fabriaço</span>${blocoEmpresa(empresa)}</div>
  </div>

  <p>Abaixo estão os pedidos de corte a laser feitos para você, com o tempo de máquina de cada um. Por favor, confira e confirme para emitirmos a nota fiscal.</p>

  <h3>Pedidos cortados</h3>
  <table><thead><tr><th>Pedido</th><th>Serviço</th><th class="dir">Tempo</th>${comValor ? '<th class="dir">Hora</th><th class="dir">Material</th><th class="dir">Valor</th>' : ''}</tr></thead><tbody>${linhas}</tbody></table>

  <table class="totais quebra">
    <tr><td>Tempo cobrado</td><td class="dir"><b>${fmtMin(minutos)}</b></td></tr>
    ${comValor ? `<tr><td>Corte</td><td class="dir">${moeda(corte)}</td></tr>
    ${material > 0 ? `<tr><td>Material</td><td class="dir">${moeda(material)}</td></tr>` : ''}
    ${d.extras > 0 ? `<tr><td>${esc(d.extrasDescricao || 'Extras')}</td><td class="dir">${moeda(d.extras)}</td></tr>` : ''}
    <tr class="total"><td>Total a pagar</td><td class="dir">${moeda(total)}</td></tr>` : ''}
  </table>

  <h3>Dados para pagamento</h3>
  <div class="banco quebra"><b>${esc(empresa.razao_social)}</b> · CNPJ ${esc(empresa.cnpj)}
<b>PIX (CNPJ): ${esc(empresa.cnpj)}</b>
${esc(d.bancarios || 'Dados bancários: cadastrar no Financeiro.')}${d.prazoDias != null ? `\nPrazo: ${d.prazoDias} dias após a emissão da nota fiscal.` : ''}</div>
  ${rodape(empresa)}`;
  abrir(`Relatório laser - ${d.clienteNome}`, corpo, w);
}
