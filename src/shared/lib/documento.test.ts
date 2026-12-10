import { describe, expect, it } from 'vitest';
import { cpfValido, documentoValido, formatarDocumento } from './documento';

describe('CPF ou CNPJ', () => {
  it('valida e formata', () => {
    expect(cpfValido('529.982.247-25')).toBe(true);
    expect(cpfValido('111.111.111-11')).toBe(false);
    expect(formatarDocumento('52998224725')).toBe('529.982.247-25');
    expect(formatarDocumento('39433848000140')).toBe('39.433.848/0001-40');
    expect(documentoValido('39.433.848/0001-40')).toBe(true);
    expect(documentoValido('123')).toBe(false);
    expect(documentoValido('')).toBe(true);
  });
});
