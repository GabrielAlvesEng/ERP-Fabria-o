import { describe, expect, it } from 'vitest';
import { fmtMin, lerTempo, minutosCobrados, valorServico } from './regras';

describe('laser: cobrança', () => {
  it('mínimo de 1 h; acima cobra o tempo real', () => {
    expect(minutosCobrados(30)).toBe(60);
    expect(minutosCobrados(60)).toBe(60);
    expect(minutosCobrados(80)).toBe(80);
  });
  it('valor com material nosso', () => {
    expect(valorServico(90, 360, 50, 10)).toEqual({ corte: 540, material: 500, total: 1040 });
    expect(valorServico(20, 410)).toEqual({ corte: 410, material: 0, total: 410 });
  });
  it('lê e mostra o tempo', () => {
    expect(lerTempo('1:20')).toBe(80);
    expect(lerTempo('1h20')).toBe(80);
    expect(lerTempo('45')).toBe(45);
    expect(lerTempo('1,5')).toBe(90);
    expect(lerTempo('x')).toBeNull();
    expect(fmtMin(80)).toBe('1h20');
    expect(fmtMin(60)).toBe('1h');
    expect(fmtMin(25)).toBe('25 min');
  });
});
