import { describe, expect, it } from 'vitest';
import { abertosPorCliente, calcularHoras, diasDoMes, ehErroDeRede, lerHoras, totalPacote } from './regras';

describe('munck', () => {
  it('calcula horas com intervalo e virada da noite', () => {
    expect(calcularHoras('08:00', '17:00', 60)).toBe(8);
    expect(calcularHoras('07:30', '12:00')).toBe(4.5);
    expect(calcularHoras('22:00', '02:00')).toBe(4);
    expect(calcularHoras('08:00', '08:30', 60)).toBeNull();
    expect(calcularHoras('', '10:00')).toBeNull();
  });
  it('lê horas digitadas', () => {
    expect(lerHoras('8,5')).toBe(8.5);
    expect(lerHoras('8h30')).toBe(8.5);
    expect(lerHoras('0')).toBeNull();
  });
  it('agrupa apontamentos abertos por cliente', () => {
    const g = abertosPorCliente([
      { id: '1', munck_cliente_id: 'g', cliente_nome: 'Gelita', horas: 8, data: '2026-12-10', status: 'aberto' },
      { id: '2', munck_cliente_id: 'g', cliente_nome: 'Gelita', horas: 4, data: '2026-12-09', status: 'aberto' },
      { id: '3', munck_cliente_id: 'g', cliente_nome: 'Gelita', horas: 6, data: '2026-12-12', status: 'fechado' },
      { id: '4', munck_cliente_id: null, cliente_nome: 'Avulso ', horas: 2, data: '2026-12-12', status: 'aberto' },
    ]);
    expect(g).toHaveLength(2);
    const gel = g.find((x) => x.cliente_id === 'g')!;
    expect(gel.horas).toBe(12);
    expect(gel.itens.map((i) => i.id)).toEqual(['2', '1']);
  });
  it('total do pacote: 18h a 300 = 5.400', () => {
    expect(totalPacote(18, 300)).toBe(5400);
    expect(totalPacote(18.5, 300, 150)).toBe(5700);
  });
  it('reconhece erro de rede', () => {
    expect(ehErroDeRede(new TypeError('Failed to fetch'))).toBe(true);
    expect(ehErroDeRede({ message: 'Informe o cliente.' })).toBe(false);
  });
  it('monta o calendário do mês', () => {
    const d = diasDoMes(2026, 11); // dezembro/2026 começa numa terça
    expect(d.slice(0, 3)).toEqual([null, null, '2026-12-01']);
    expect(d.length % 7).toBe(0);
  });
});
