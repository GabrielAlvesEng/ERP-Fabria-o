// ZIP simples (sem compressão) para baixar vários arquivos de uma vez, sem biblioteca externa.
const TABELA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(dados: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < dados.length; i++) c = TABELA[(c ^ dados[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function montarZip(arquivos: { nome: string; dados: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let pos = 0;
  const usados = new Set<string>();
  for (const a of arquivos) {
    // Nomes repetidos ganham (2), (3)...
    let nome = a.nome; let i = 2;
    while (usados.has(nome)) { const p = a.nome.lastIndexOf('.'); nome = p > 0 ? `${a.nome.slice(0, p)} (${i})${a.nome.slice(p)}` : `${a.nome} (${i})`; i++; }
    usados.add(nome);
    const n = enc.encode(nome);
    const crc = crc32(a.dados);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // UTF-8
    local.setUint32(14, crc, true); local.setUint32(18, a.dados.length, true); local.setUint32(22, a.dados.length, true);
    local.setUint16(26, n.length, true);
    partes.push(new Uint8Array(local.buffer), n, a.dados);
    const cab = new DataView(new ArrayBuffer(46));
    cab.setUint32(0, 0x02014b50, true); cab.setUint16(4, 20, true); cab.setUint16(6, 20, true); cab.setUint16(8, 0x0800, true);
    cab.setUint32(16, crc, true); cab.setUint32(20, a.dados.length, true); cab.setUint32(24, a.dados.length, true);
    cab.setUint16(28, n.length, true); cab.setUint32(42, pos, true);
    central.push(new Uint8Array(cab.buffer), n);
    pos += 30 + n.length + a.dados.length;
  }
  const tamCentral = central.reduce((s, c) => s + c.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamCentral, true); fim.setUint32(16, pos, true);
  return new Blob([...partes, ...central, new Uint8Array(fim.buffer)], { type: 'application/zip' });
}
