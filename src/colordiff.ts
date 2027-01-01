// Cuánto se distinguen dos colores a la vista: CIEDE2000, la fórmula de la CIE. Por debajo de 1 no se nota, y a partir de 10 se
// ven distintos sin tener que compararlos. En OKLab, el negro queda más lejos de #151515 (19,6) que un rojo de un ámbar
// (#E83E3E y #C98D25, 17,2), y en los sistemas de diseño abundan los casi negros.
import type { RGBA } from './context';

export type Lab = readonly [l: number, a: number, b: number];

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const cube = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);

/** Un color sRGB en CIELAB, con blanco D65. La transparencia no cuenta. */
export function toLab({ r, g, b }: Pick<RGBA, 'r' | 'g' | 'b'>): Lab {
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
  const x = cube((0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047);
  const y = cube(0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb);
  const z = cube((0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const RAD = Math.PI / 180;
const chromaWeight = (c: number) => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));
/** El tono de un color, en grados. Un gris no tiene, y cuenta como 0. */
const hue = (a: number, b: number) => (a || b ? (Math.atan2(b, a) / RAD + 360) % 360 : 0);

/** Lo que se distinguen dos colores sin contar su claridad: a partir de 10, son de otro tono. */
export const tintDiff = (a: Lab, b: Lab): number => deltaE(a, [a[0], b[1], b[2]]);

/** La diferencia CIEDE2000 entre dos colores, con los pesos de referencia. */
export function deltaE([l1, a1, b1]: Lab, [l2, a2, b2]: Lab): number {
  const stretch = 1 + 0.5 * (1 - chromaWeight((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2));
  const [c1, c2] = [Math.hypot(a1 * stretch, b1), Math.hypot(a2 * stretch, b2)];
  const [h1, h2] = [hue(a1 * stretch, b1), hue(a2 * stretch, b2)];
  const grey = c1 * c2 === 0;
  // La vuelta corta del círculo.
  const turn = grey ? 0 : h2 - h1 > 180 ? h2 - h1 - 360 : h2 - h1 < -180 ? h2 - h1 + 360 : h2 - h1;
  const [dl, dc, dh] = [l2 - l1, c2 - c1, 2 * Math.sqrt(c1 * c2) * Math.sin((turn * RAD) / 2)];
  const [l, c] = [(l1 + l2) / 2, (c1 + c2) / 2];
  const h = grey ? h1 + h2 : (h1 + turn / 2 + 360) % 360;
  const cos = (times: number, offset: number) => Math.cos((times * h + offset) * RAD);
  const t = 1 - 0.17 * cos(1, -30) + 0.24 * cos(2, 0) + 0.32 * cos(3, 6) - 0.2 * cos(4, -63);
  const light = dl / (1 + (0.015 * (l - 50) ** 2) / Math.sqrt(20 + (l - 50) ** 2));
  const chroma = dc / (1 + 0.045 * c);
  const tone = dh / (1 + 0.015 * c * t);
  const twist = -Math.sin(60 * RAD * Math.exp(-(((h - 275) / 25) ** 2))) * 2 * chromaWeight(c);
  return Math.sqrt(light ** 2 + chroma ** 2 + tone ** 2 + twist * chroma * tone);
}
