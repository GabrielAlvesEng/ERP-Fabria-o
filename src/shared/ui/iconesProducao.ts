import { createLucideIcon } from 'lucide-react';

// Ícones próprios do menu de produção (escolhidos pelo Gabriel em 08/12/2026), no mesmo traço dos ícones lucide.
// Laser: bico com feixe cortando a chapa. Dobra: punção descendo e chapa dobrada. Usinagem: torno (placa, peça e ferramenta).
export const IconeLaser = createLucideIcon('IconeLaser', [
  ['path', { d: 'M9 3h6l-1.5 5h-3z', key: 'l1' }], ['path', { d: 'M12 8v9', key: 'l2' }], ['path', { d: 'M3 19h6.5', key: 'l3' }],
  ['path', { d: 'M14.5 19H21', key: 'l4' }], ['path', { d: 'm8 15-2-1.5', key: 'l5' }], ['path', { d: 'm16 15 2-1.5', key: 'l6' }],
]);
export const IconeDobra = createLucideIcon('IconeDobra', [
  ['path', { d: 'M12 3v5', key: 'd1' }], ['path', { d: 'm9 6 3 3 3-3', key: 'd2' }], ['path', { d: 'M3 12l9 7 9-7', key: 'd3' }],
]);
export const IconeUsinagem = createLucideIcon('IconeUsinagem', [
  ['path', { d: 'M4 9h7v6H4z', key: 'u1' }], ['path', { d: 'M11 10.5h6v3h-6', key: 'u2' }], ['path', { d: 'M17 12h3', key: 'u3' }],
  ['path', { d: 'm14 4 3 6', key: 'u4' }], ['path', { d: 'M12 4h5', key: 'u5' }],
]);
