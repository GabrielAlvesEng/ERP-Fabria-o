// Laser para clientes de fora (decisão 160): regras de cobrança, sem acesso a dados.

export type TipoCorte = 'inox_sem' | 'inox_n2' | 'carbono_sem' | 'carbono_o2';
export type ChaveValor = TipoCorte | 'kg_inox' | 'kg_carbono';
export type Valores = Partial<Record<ChaveValor, number | null>>;

// Valor da hora muda com o material e o gás (respostas do Gabriel, 09/12/2026).
export const TIPOS_CORTE: { id: TipoCorte; material: 'Inox' | 'Carbono'; gas: string; faixa: string; rotulo: string }[] = [
  { id: 'inox_sem', material: 'Inox', gas: 'Sem nitrogênio', faixa: '0 a 16 mm', rotulo: 'Inox sem nitrogênio' },
  { id: 'inox_n2', material: 'Inox', gas: 'Com nitrogênio (melhor acabamento)', faixa: '0 a 16 mm', rotulo: 'Inox com nitrogênio' },
  { id: 'carbono_sem', material: 'Carbono', gas: 'Sem oxigênio', faixa: '0 a 5 mm', rotulo: 'Carbono sem oxigênio' },
  { id: 'carbono_o2', material: 'Carbono', gas: 'Com oxigênio', faixa: '5 a 25 mm', rotulo: 'Carbono com oxigênio' },
];
export const rotuloCorte = (t: string) => TIPOS_CORTE.find((x) => x.id === t)?.rotulo ?? t;
export const chaveKg = (t: string): 'kg_inox' | 'kg_carbono' => (t.startsWith('inox') ? 'kg_inox' : 'kg_carbono');

// Mínimo de 1 h por pedido: até 60 min cobra 60; acima, o tempo real (1h20 cobra 1h20).
export const minutosCobrados = (minutos: number) => Math.max(60, Math.round(minutos));

export function valorServico(minutos: number, valorHora: number, kg = 0, valorKg = 0) {
  const corte = Math.round((minutosCobrados(minutos) / 60) * valorHora * 100) / 100;
  const material = Math.round(kg * valorKg * 100) / 100;
  return { corte, material, total: Math.round((corte + material) * 100) / 100 };
}

export function fmtMin(m: number): string {
  const t = Math.max(0, Math.round(m));
  const h = Math.floor(t / 60), r = t % 60;
  return h ? `${h}h${r ? String(r).padStart(2, '0') : ''}` : `${r} min`;
}

// "1:20", "1h20", "80" (minutos), "1,5" (horas) → minutos.
export function lerTempo(txt: string): number | null {
  const s = txt.trim().toLowerCase().replace(/\s/g, '');
  if (!s) return null;
  let m = /^(\d+)[:h](\d{1,2})?(min)?$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2] ?? 0);
  m = /^(\d+)(min)?$/.exec(s);
  if (m) return Number(m[1]);
  m = /^(\d+)[,.](\d+)h?$/.exec(s);
  if (m) return Math.round(Number(`${m[1]}.${m[2]}`) * 60);
  return null;
}

// Minutos já corridos de um serviço (acumulado + cronômetro rodando).
export const minutosCorridos = (acumulado: number, inicio: string | null, agora = Date.now()) =>
  acumulado + (inicio ? Math.max(0, (agora - new Date(inicio).getTime()) / 60_000) : 0);
