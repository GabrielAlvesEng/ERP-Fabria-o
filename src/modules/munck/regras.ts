// Regras puras do Munck (decisão 150).

// Horas trabalhadas entre início e fim (HH:MM), menos o intervalo em minutos. Passou da meia-noite: soma 24h.
export function calcularHoras(inicio: string, fim: string, intervaloMin = 0): number | null {
  const m = (t: string) => { const r = /^(\d{1,2}):(\d{2})/.exec(t); return r ? Number(r[1]) * 60 + Number(r[2]) : null; };
  const a = m(inicio); const b = m(fim);
  if (a == null || b == null) return null;
  let min = b - a;
  if (min <= 0) min += 24 * 60;
  min -= Math.max(0, intervaloMin || 0);
  if (min <= 0) return null;
  return Math.round((min / 60) * 100) / 100;
}

// "8,5" → 8.5; aceita ponto ou vírgula e "8h30".
export function lerHoras(t: string): number | null {
  const s = t.trim().toLowerCase().replace(/\s/g, '');
  const hm = /^(\d{1,2})h(\d{1,2})?$/.exec(s);
  if (hm) return Number(hm[1]) + Number(hm[2] ?? 0) / 60;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

export const fmtHoras = (n: number) => `${Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}h`;

export interface ApontamentoBase { id: string; munck_cliente_id: string | null; cliente_nome: string; horas: number; data: string; status: string }

// Fechamento: apontamentos abertos agrupados por cliente do munck (ou pelo nome digitado, quando fora do cadastro).
export function abertosPorCliente<A extends ApontamentoBase>(lista: A[]): { chave: string; cliente_id: string | null; cliente: string; horas: number; itens: A[] }[] {
  const g = new Map<string, { chave: string; cliente_id: string | null; cliente: string; horas: number; itens: A[] }>();
  for (const a of lista) {
    if (a.status !== 'aberto') continue;
    const k = a.munck_cliente_id ?? `nome:${a.cliente_nome.trim().toLowerCase()}`;
    if (!g.has(k)) g.set(k, { chave: k, cliente_id: a.munck_cliente_id, cliente: a.cliente_nome, horas: 0, itens: [] });
    const x = g.get(k)!;
    x.itens.push(a); x.horas = Math.round((x.horas + Number(a.horas)) * 100) / 100;
  }
  for (const x of g.values()) x.itens.sort((a, b) => a.data.localeCompare(b.data));
  return [...g.values()].sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR'));
}

export const totalPacote = (horas: number, valorHora: number, extras = 0) => Math.round((horas * valorHora + extras) * 100) / 100;

// Erro de rede (sem sinal): o apontamento fica guardado no celular e tenta de novo depois.
export function ehErroDeRede(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(msg);
}

// Dias do mês para o calendário (semana começa no domingo); null = casa vazia.
export function diasDoMes(ano: number, mes: number): (string | null)[] {
  const primeiro = new Date(Date.UTC(ano, mes, 1)).getUTCDay();
  const total = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  const r: (string | null)[] = Array(primeiro).fill(null);
  for (let d = 1; d <= total; d++) r.push(`${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  while (r.length % 7) r.push(null);
  return r;
}
