import { describe, expect, it } from 'vitest';
import { conferirNf, descricaoSugerida, emailNf, lerDanfse, montarMensagem, resumoPedido, situacaoNota, type Celula, type NotaBase } from './regras';

const n = (x: Partial<NotaBase>): NotaBase => ({ tipo: 'nfse', status: 'emitida', valor_servico: 100, valor_liquido: 95, recebido: 0, vencimento: '2026-12-20', ...x });
const hoje = '2026-12-07';

describe('situação da nota', () => {
  it('pela data e pelo recebido', () => {
    expect(situacaoNota(n({ status: 'solicitada' }), hoje)).toBe('solicitada');
    expect(situacaoNota(n({}), hoje)).toBe('a_receber');
    expect(situacaoNota(n({ vencimento: '2026-12-10' }), hoje)).toBe('em_breve');
    expect(situacaoNota(n({ vencimento: '2026-12-01' }), hoje)).toBe('vencida');
    expect(situacaoNota(n({ recebido: 40 }), hoje)).toBe('parcial');
    expect(situacaoNota(n({ recebido: 95 }), hoje)).toBe('recebida');
    expect(situacaoNota(n({ status: 'cancelada' }), hoje)).toBe('cancelada');
  });
});

describe('resumo do pedido', () => {
  it('faturado, solicitado, saldo e a receber (líquido)', () => {
    const r = resumoPedido({ valor_total: 1000, status: 'aberto' }, [
      n({ valor_servico: 300, valor_liquido: 285, recebido: 100 }), n({ status: 'solicitada', valor_servico: 200, valor_liquido: 190 }),
      n({ status: 'cancelada', valor_servico: 500, valor_liquido: 500 }),
    ]);
    expect(r).toMatchObject({ faturado: 300, solicitado: 200, saldoFaturar: 500, recebido: 100, aReceber: 185, pctFaturado: 30, retido: 15 });
  });
});

describe('mensagem ao escritório', () => {
  it('segue o modelo do Gabriel, sem ISS', () => {
    const m = montarMensagem({ cliente: 'CLIENTE TESTE LTDA', cnpj: '11222333000181',
      descricao: descricaoSugerida('123', 'Montagem', false), valor: 57952.27, vencimento: '2027-01-07', prazoDias: 30,
      dadosBancarios: 'BANCO X - AG 1' });
    expect(m).toBe([
      'Emitir NFS-e – Fabriaço',
      'Tomador: CLIENTE TESTE LTDA – CNPJ 11.222.333/0001-81',
      'Descrição: PEDIDO 123 SERVIÇO PRESTADO Montagem',
      'Valor: R$ 57.952,27',
      'Vencimento: 07/01/2027 (30 dias)',
      'Dados bancários: BANCO X - AG 1',
    ].join('\n'));
  });
});

// Células no mesmo arranjo da DANFSe v2.0 do Emissor Nacional (valores inventados).
const c = (x: number, y: number, s: string): Celula => ({ x, y, s });
const danfse: Celula[] = [
  c(12, 760, '11111111111111111111111111111111111111111111111111'),
  c(12, 740, 'NÚMERO DA NFS-e'), c(12, 732, '27'), c(156, 740, 'COMPETÊNCIA DA NFS-e'), c(156, 732, '05/12/2026'),
  c(301, 740, 'DATA E HORA DA EMISSÃO DA NFS-e'), c(301, 732, '05/12/2026 10:00:00'),
  c(12, 720, 'NÚMERO DA DPS'), c(12, 712, '27'), c(156, 720, 'SÉRIE DA DPS'), c(156, 712, '70000'),
  c(156, 700, 'CNPJ / CPF / NIF'), c(156, 692, '99.888.777/0001-66'),
  c(12, 633, 'TOMADOR / ADQUIRENTE'), c(156, 634, 'CNPJ / CPF / NIF'), c(156, 626, '11.222.333/0001-81'),
  c(12, 615, 'Nome / Nome Empresarial'), c(12, 607, 'CLIENTE TESTE LTDA'),
  c(12, 528, 'Descrição do Serviço'), c(12, 520, 'PEDIDO 4.500.123 SERVIÇO PRESTADO Parcial VENCIMENTO 02/01/27'),
  c(156, 489, 'Alíquota Aplicada'), c(156, 482, '5,00 %'), c(301, 489, 'Retenção do ISSQN'), c(301, 482, 'Retido pelo Tomador'),
  c(446, 489, 'ISSQN Apurado'), c(446, 482, 'R$ 50,00'),
  c(156, 470, 'IRRF'), c(156, 462, '-'), c(301, 470, 'Contribuição Previdenciária - Retida'), c(301, 462, '-'),
  c(446, 470, 'Contribuições Sociais - Retidas'), c(446, 462, '-'),
  c(156, 354, 'VALOR DA OPERAÇÃO / SERVIÇO'), c(156, 347, 'R$ 1.000,00'),
  c(156, 335, 'VALOR LÍQUIDO DA NFS-e'), c(156, 327, 'R$ 950,00'), c(446, 335, 'VALOR LÍQUIDO DA NFS-e + IBS/CBS'), c(446, 327, 'R$ 0,00'),
];

describe('leitura da DANFSe', () => {
  it('lê número, chave, datas, tomador, descrição e valores', () => {
    const l = lerDanfse(danfse);
    expect(l).toMatchObject({
      numero: '27', chave_acesso: '1'.repeat(50), competencia: '2026-12-05', emitida_em: '2026-12-05', dps_serie: '70000',
      tomador_cnpj: '11222333000181', tomador_nome: 'CLIENTE TESTE LTDA', pedido: '4.500.123', vencimento: '2027-01-02',
      valor_servico: 1000, iss_aliquota: 5, iss_retido: true, iss_valor: 50, retencoes_federais: 0, valor_liquido: 950,
    });
    expect(conferirNf(l, { valor: 1000, cnpj: '11222333000181' })).toEqual([]);
    expect(conferirNf(l, { valor: 900, cnpj: '00000000000000' })).toHaveLength(2);
  });
});

describe('valor por extenso', () => {
  it('reais e centavos', async () => {
    const { porExtenso } = await import('./regras');
    expect(porExtenso(1)).toBe('um real');
    expect(porExtenso(100)).toBe('cem reais');
    expect(porExtenso(1234.56)).toBe('mil duzentos e trinta e quatro reais e cinquenta e seis centavos');
    expect(porExtenso(2000)).toBe('dois mil reais');
    expect(porExtenso(1100)).toBe('mil e cem reais');
    expect(porExtenso(201516.53)).toBe('duzentos e um mil quinhentos e dezesseis reais e cinquenta e três centavos');
    expect(porExtenso(1000000)).toBe('um milhão de reais');
    expect(porExtenso(0.5)).toBe('cinquenta centavos');
  });
});

describe('material do cliente e envio da NF (decisão 154)', () => {
  it('abate o material do valor a faturar', () => {
    const r = resumoPedido({ valor_total: 300000, material_cliente: 100000, status: 'aberto' }, []);
    expect(r).toMatchObject({ aprovado: 300000, material: 100000, total: 200000, saldoFaturar: 200000 });
  });
  it('monta o e-mail da NF', () => {
    const e = emailNf({ numero: '14', pedidoCliente: '123', cliente: 'CLIENTE', valor: 1000, vencimento: '2027-01-07', descricao: 'PEDIDO 123 SERVIÇO PRESTADO' });
    expect(e.assunto).toBe('NFS-e 14 – Fabriaço – Pedido 123');
    expect(e.corpo).toContain('Segue em anexo a NFS-e nº 14, referente ao pedido 123.');
    expect(e.corpo).toContain('Vencimento: 07/01/2027');
  });
});
