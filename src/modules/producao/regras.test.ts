import { describe, expect, it } from 'vitest';
import { agrupar, arquivoAceito, casarArquivos, codigoDoArquivo, pecaFeita, progresso, situacao } from './regras';
import { crc32 } from '@/shared/lib/zip';

const base = { status: 'liberada' as const, destino: 'interno' as const, quantidade: 10, feito: 0, compras_status: null };

describe('peças de produção', () => {
  it('aceita só o arquivo de cada setor', () => {
    expect(arquivoAceito('laser', 'P-01.DXF')).toBe(true);
    expect(arquivoAceito('laser', 'P-01.iges')).toBe(true);
    expect(arquivoAceito('laser', 'P-01.pdf')).toBe(false);
    expect(arquivoAceito('dobra', 'P-01.pdf')).toBe(true);
    expect(arquivoAceito('usinagem', 'eixo.dxf')).toBe(false);
  });
  it('casa arquivo com peça pelo nome', () => {
    expect(codigoDoArquivo('26-01-001 P-01.dxf')).toBe('26-01-001 P-01');
    const r = casarArquivos(['P-01.dxf', 'p_02.dxf', 'P-03.dxf'], [{ id: 'a', codigo: 'P-01' }, { id: 'b', codigo: 'P 02' }]);
    expect(r.map((x) => x.peca?.id ?? null)).toEqual(['a', 'b', null]);
    expect(r[2].codigo).toBe('P-03');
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
