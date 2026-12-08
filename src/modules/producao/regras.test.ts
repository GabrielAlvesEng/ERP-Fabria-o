import { describe, expect, it } from 'vitest';
import { espessuraMm, gruposMaterialEspessura, agrupar, arquivoAceito, casarArquivos, codigoDoArquivo, lerNomePeca, moduloDoSetor, podeEnviarLote, pecaFeita, progresso, situacao } from './regras';
import { crc32 } from '@/shared/lib/zip';

const base = { status: 'liberada' as const, destino: 'interno' as const, quantidade: 10, feito: 0, compras_status: null };

describe('peças de produção', () => {
  it('aceita só o arquivo de cada setor', () => {
    expect(arquivoAceito('laser', 'P-01.DXF')).toBe(true);
    expect(arquivoAceito('laser', 'P-01.iges')).toBe(false);
    expect(arquivoAceito('laser_tubo', 'T-01.IGS')).toBe(true);
    expect(arquivoAceito('laser_tubo', 'T-01.dxf')).toBe(false);
    expect(arquivoAceito('laser', 'P-01.pdf')).toBe(false);
    expect(arquivoAceito('dobra', 'P-01.pdf')).toBe(true);
    expect(arquivoAceito('usinagem', 'eixo.dxf')).toBe(false);
  });
  it('ordena por material e espessura', () => {
    expect(espessuraMm('1/2"')).toBeCloseTo(12.7);
    expect(espessuraMm('3/16')).toBeCloseTo(4.7625);
    expect(espessuraMm('1 1/4"')).toBeCloseTo(31.75);
    expect(espessuraMm('1"')).toBeCloseTo(25.4);
    expect(espessuraMm('3,00 mm')).toBe(3);
    expect(espessuraMm('Tubo redondo 1.1/2" x 2,00')).toBeNaN();
    const t = gruposMaterialEspessura([{ material: 'Aço carbono', espessura: 'Viga "U" 4"', codigo: 'X' }, { material: 'Aço carbono', espessura: 'Cantoneira 2" x 1/4"', codigo: 'Y' }]);
    expect(t.map((x) => x.pecas[0].codigo)).toEqual(['Y', 'X']);
    const g = gruposMaterialEspessura([
      { material: 'Inox 304', espessura: '3 mm', codigo: 'B' }, { material: 'Aço carbono', espessura: '1/2"', codigo: 'A2' },
      { material: 'Aço carbono', espessura: '3/16"', codigo: 'A1' }, { material: 'Aço carbono', espessura: '1/2"', codigo: 'A0' }]);
    expect(g.map((x) => x.titulo)).toEqual(['Aço carbono · 3/16"', 'Aço carbono · 1/2"', 'Inox 304 · 3 mm']);
    expect(g[1].pecas.map((p) => p.codigo)).toEqual(['A0', 'A2']);
  });
  it('lote só sai com todas as peças internas com arquivo', () => {
    expect(podeEnviarLote([]).ok).toBe(false);
    expect(podeEnviarLote([{ destino: 'interno', arquivo_caminho: null }]).motivo).toBe('1 peça(s) sem arquivo.');
    expect(podeEnviarLote([{ destino: 'interno', arquivo_caminho: 'a' }, { destino: 'terceiro', arquivo_caminho: null }]).ok).toBe(true);
    expect(arquivoAceito('laser_tubo', 'T-01.step')).toBe(false);
    expect(arquivoAceito('laser', 'T-01.step')).toBe(false);
    expect(moduloDoSetor('laser_tubo')).toBe('laser');
  });
  it('lê pedido, código e quantidade do nome do arquivo', () => {
    expect(lerNomePeca('26-04-022-0A-07-007-01-01.dxf')).toEqual({ codigo: '26-04-022-0A-07-007-01-01', base: '26-04-022-0A-07-007-01', pedido: '26-04-022', quantidade: 1 });
    expect(lerNomePeca('26-04-022-0A-07-007-01-12.DXF').quantidade).toBe(12);
    expect(lerNomePeca('26-061-EPP-0A-01-001-03-01-R0-3.dxf')).toEqual({ codigo: '26-061-EPP-0A-01-001-03-01-R0-3', base: '26-061-EPP-0A-01-001-03-01-R0', pedido: null, quantidade: 3 });
    expect(lerNomePeca('flange.dxf')).toEqual({ codigo: 'flange', base: 'flange', pedido: null, quantidade: null });
    expect(lerNomePeca('26-04-022.dxf').quantidade).toBe(22);
    const r = casarArquivos(['26-04-022-0A-07-007-01-04.dxf'], [{ id: 'a', codigo: '26-04-022-0A-07-007-01-01' }]);
    expect(r[0].peca?.id).toBe('a'); expect(r[0].quantidade).toBe(4);
  });
  it('casa arquivo com peça pelo nome', () => {
    expect(codigoDoArquivo('26-01-001 P-01.dxf')).toBe('26-01-001 P-01');
    const r = casarArquivos(['P1-01.dxf', 'p_2-01.dxf', 'P3-01.dxf'], [{ id: 'a', codigo: 'P1-02' }, { id: 'b', codigo: 'P 2-01' }]);
    expect(r.map((x) => x.peca?.id ?? null)).toEqual(['a', 'b', null]);
    expect(r[2].codigo).toBe('P3-01');
  });
  it('situação e andamento', () => {
    expect(situacao({ ...base, feito: 4 }, 'laser').rotulo).toBe('Parcial 4/10');
    expect(situacao({ ...base, status: 'concluida' }, 'dobra').rotulo).toBe('Dobrado');
    expect(situacao({ ...base, destino: 'terceiro', compras_status: 'a_comprar' }, 'laser').rotulo).toBe('Compras orçando');
    expect(pecaFeita({ ...base, destino: 'terceiro', compras_status: 'recebido' })).toBe(true);
    expect(progresso([{ ...base, status: 'concluida' }, base, { ...base, status: 'rascunho' }])).toEqual({ feitas: 1, total: 2 });
  });
  it('agrupa por material e espessura', () => {
    const p = (material: string, espessura: string) => ({ material, espessura, forma: 'chapa', projeto_codigo: '26-01-001', projeto_titulo: 'X' });
    const g = agrupar([p('Aço carbono', '3 mm'), p('Inox 304', '2 mm'), p('Aço carbono', '3 mm'), p('', '')], 'material');
    expect(g.map((x) => x.pecas.length)).toEqual([2, 1, 1]);
    expect(g[2].titulo.startsWith('Sem material')).toBe(true);
  });
  it('crc32 do zip', () => {
    expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926');
  });
});
