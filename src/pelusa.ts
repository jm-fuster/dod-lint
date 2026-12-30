// La pelusa, la marca de DoD Lint (docs/brand.md): lint, en inglés, es la pelusa de la ropa. Se dibuja aquí para todo: el
// panel, el icono, las imágenes y la página de ayuda. Los scripts importan este archivo tal cual con Node, que solo
// quita los tipos: nada de enum ni de imports sin extensión.

/** Expresiones: curiosa (la de siempre), buscando, pillada (erizada) y feliz. */
export type Mood = 'curious' | 'searching' | 'caught' | 'happy';
/** Cuatro tonos, del más oscuro al más claro. Valen también variables CSS. */
export type Tones = readonly [string, string, string, string];

export const PINK = '#FFA3CF';
export const WINE = '#7A0B2E';
export const TONES: Tones = ['#4A0418', WINE, '#9E1D48', '#CB4674'];
/** Para fondos oscuros, donde el burdeos se pierde. */
export const TONES_DARK: Tones = ['#C4508B', '#FF8AC2', '#FFA9D3', '#FFD3E8'];
const EYE = '#FFF7FA';
const PUPIL = '#26030E';

const { sin, cos, PI, round, sqrt, imul } = Math;
const n = (v: number) => String(round(v * 10) / 10);
/** Azar con semilla: la misma pelusa sale siempre igual. */
const random = (seed: number) => {
  let s = seed;
  return () => {
    s = (imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) | 0;
    return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
  };
};

/** Una hebra: una curva de extremos redondos. */
function strand(x: number, y: number, dir: number, len: number, bend: number): string {
  const mx = x + cos(dir) * len * 0.55;
  const my = y + sin(dir) * len * 0.55;
  return `M${n(x)} ${n(y)}Q${n(mx)} ${n(my)} ${n(mx + cos(dir + bend) * len * 0.5)} ${n(my + sin(dir + bend) * len * 0.5)}`;
}
/** Un trazo por tono, no por hebra: el dibujo pesa menos y se pinta antes. */
const paint = (tones: Tones, width: number, layers: string[]) =>
  tones.map((tone, i) => (layers[i] ? `<path stroke="${tone}" stroke-width="${n(width)}" d="${layers[i]}"/>` : '')).join('');

/** La bola: anillos de hebras que se rizan por mechones, con luz arriba a la izquierda. Pillada, se estiran hacia fuera. */
function fluff(R: () => number, cx: number, cy: number, tones: Tones, detail: number, caught: boolean): string {
  const RX = 122;
  const RY = 112;
  let out = `<ellipse cx="${cx}" cy="${cy}" rx="${RX}" ry="${RY}" fill="${tones[1]}"/><g fill="none" stroke-linecap="round">`;
  [1, 0.9, 0.79, 0.67, 0.55, 0.42, 0.3].forEach((k, ring) => {
    const count = round(86 * (0.3 + 0.7 * k) * detail);
    const layers = ['', '', '', ''];
    for (let i = 0; i < count; i++) {
      const a = ((i + R() * 0.9) / count) * 2 * PI;
      const lock = sin(a * 5 + ring * 2.6 + 0.8) * 0.6 + sin(a * 8 + ring) * 0.4;
      let dir = a + lock * 0.45 + (R() - 0.5) * 0.6;
      let len = (34 + R() * 20) * (0.8 + 0.2 * k);
      let bend = (lock > 0 ? 1 : -1) * (0.9 + R() * 0.8);
      if (R() < 0.1) bend = -bend * 1.3; // Alguna va a su aire: es pelusa, no pelo.
      if (caught) {
        dir = a + (R() - 0.5) * 0.3;
        len = (R() < 0.3 ? 58 : 38) * (0.8 + R() * 0.3);
        bend = (R() - 0.5) * 0.7;
      }
      const light = -cos(a) * k * 0.45 - sin(a) * k * 0.95 + (R() - 0.5) * 0.75 + lock * 0.18;
      const tone = ring === 0 ? (R() < 0.22 ? 2 : 1) : light > 0.72 ? 3 : light > 0.18 ? 2 : light > -0.5 ? 1 : 0;
      layers[tone] += strand(cx + cos(a) * RX * k, cy + sin(a) * RY * k, dir, len, bend);
    }
    out += paint(tones, 7.4 / sqrt(detail), layers);
  });
  return `${out}</g>`;
}

/** La cara. Los ojos llevan clase para poder moverlos con CSS: `.ojo` parpadea y `.pupila` mira a los lados. */
function face(mood: Mood, cx: number, y: number, tones: Tones, R: () => number, look?: readonly [number, number]): string {
  const caught = mood === 'caught';
  const happy = mood === 'happy';
  const eyes = [{ x: cx - 37, y, r: 41 }, { x: cx + 40, y: y + 5, r: 28 }];
  const [lx, ly] = look ?? { curious: [0.42, 0.18], searching: [0.62, 0.42], caught: [0, 0], happy: [0.2, -0.3] }[mood];
  const id = `p${mood}${round(R() * 1e6)}`;
  let out = '';
  eyes.forEach((e, i) => {
    const r = e.r * (caught ? 1.06 : 1);
    const p = r * (caught ? 0.24 : happy ? 0.58 : 0.52);
    const px = e.x + lx * (r - p - 2);
    const py = e.y + ly * (r - p - 2);
    const circle = (x: number, cy: number, radius: number, fill: string, clip = '') => `<circle${clip} cx="${n(x)}" cy="${n(cy)}" r="${n(radius)}" fill="${fill}"/>`;
    const clip = ` clip-path="url(#${id}${i})"`;
    const clipDef = `<clipPath id="${id}${i}"><circle cx="${e.x}" cy="${e.y}" r="${n(r + 5)}"/></clipPath>`;
    out += `<g class="ojo">${circle(e.x, e.y, r + 4, tones[0])}${circle(e.x, e.y, r, EYE)}<g class="pupila">${circle(px, py, p, PUPIL)}${caught ? '' : circle(px - p * 0.34, py - p * 0.38, p * 0.26, EYE)}</g>`;
    // Buscando, entorna el ojo grande. Feliz, las mejillas suben y tapan un poco los dos por abajo.
    if (mood === 'searching' && i === 0) out += `${clipDef}<path${clip} d="M${e.x - r - 8} ${e.y - r - 8}H${e.x + r + 8}V${n(e.y - r * 0.18)}L${e.x - r - 8} ${n(e.y - r * 0.42)}Z" fill="${tones[1]}"/>`;
    if (happy) out += clipDef + circle(e.x, e.y + r * 1.72, r * 1.25, tones[1], clip);
    out += '</g>';
  });
  // Unas hebras sobre el borde de los ojos, para que estén metidos en la bola y no pegados encima.
  const brow = ['', '', '', ''];
  for (const e of eyes) {
    for (let i = 0; i < 6; i++) {
      const a = -PI * (0.2 + 0.6 * ((i + R() * 0.6) / 6));
      const r = e.r * (caught ? 1.2 : 1.1) + 3;
      const side = i % 2 ? 1 : -1;
      brow[1 + (i % 2)] += strand(e.x + cos(a) * r, e.y + sin(a) * r, a + side * 1.3, 18, side * 0.6);
    }
  }
  out += `<g fill="none" stroke-linecap="round">${paint(tones, 7, brow)}</g>`;
  if (caught) out += `<ellipse cx="${cx + 4}" cy="${y + 64}" rx="9" ry="11" fill="${PUPIL}"/>`;
  if (mood === 'searching') out += `<path d="M${cx + 2} ${y + 57}Q${cx + 14} ${y + 51} ${cx + 26} ${y + 56}" fill="none" stroke="${PUPIL}" stroke-width="7" stroke-linecap="round"/>`;
  if (happy) {
    const mouth = `M${cx - 30} ${y + 45}Q${cx + 6} ${y + 56} ${cx + 42} ${y + 45}Q${cx + 38} ${y + 88} ${cx + 6} ${y + 88}Q${cx - 26} ${y + 88} ${cx - 30} ${y + 45}Z`;
    out += `<clipPath id="${id}m"><path d="${mouth}"/></clipPath><path d="${mouth}" fill="${PUPIL}" stroke="${PUPIL}" stroke-width="6" stroke-linejoin="round"/><ellipse clip-path="url(#${id}m)" cx="${cx + 8}" cy="${y + 90}" rx="25" ry="19" fill="#FF7DB8"/>`;
  }
  return out;
}

export interface PelusaOptions {
  mood?: Mood;
  /** Otra semilla, otra pelusa. */
  seed?: number;
  tones?: Tones;
  /** 1 en las imágenes; alrededor de 0,45 en el panel, donde sale pequeña. */
  detail?: number;
  /** Hacia dónde mira, de -1 a 1 en cada eje. */
  look?: readonly [number, number];
}

/** El dibujo, sin la etiqueta svg, en un cuadro de 400 × 400. Desde 64 px; por debajo, `pelusaSmall`. */
export function pelusa({ mood = 'curious', seed = 11, tones = TONES, detail = 1, look }: PelusaOptions = {}): string {
  const R = random(seed);
  // El hilo suelto, su rasgo. Pillada, se le pone de punta.
  const thread = mood === 'caught' ? 'M208 104C216 84 198 74 208 56C216 42 200 34 208 14' : 'M214 112C208 64 246 34 266 56C280 76 250 92 244 70C238 46 266 20 298 30';
  return `${fluff(R, 200, 214, tones, detail, mood === 'caught')}<path d="${thread}" fill="none" stroke="${tones[1]}" stroke-width="9" stroke-linecap="round"/>${face(mood, 200, 202, tones, R, look)}`;
}

/** Por debajo de 64 px: la silueta con pocos mechones gordos y los ojos más grandes. En el mismo cuadro de 400 × 400. */
export function pelusaSmall(tones: Tones = TONES): string {
  const tips = [[-96, 1.28], [-68, 1.12], [-40, 1.3], [-12, 1.14], [16, 1.32], [42, 1.14], [70, 1.26], [98, 1.12], [126, 1.28], [154, 1.13], [184, 1.32], [212, 1.12], [238, 1.27]];
  const at = (deg: number, r: number) => `${n(200 + cos((deg * PI) / 180) * r * 120)} ${n(210 + sin((deg * PI) / 180) * r * 116)}`;
  const d = tips
    .map(([a, r], i) => {
      const next = i + 1 < tips.length ? tips[i + 1][0] : tips[0][0] + 360;
      return `${i ? `Q${at(a - 13, 1.02)} ` : 'M'}${at(a, r)}Q${at(a + 6, 1)} ${at((a + next) / 2 + 4, 0.96)}`;
    })
    .join('');
  return `<path d="${d}Z" fill="${tones[1]}" stroke="${tones[1]}" stroke-width="26" stroke-linejoin="round"/><circle cx="154" cy="200" r="66" fill="${EYE}"/><circle cx="262" cy="208" r="44" fill="${EYE}"/><circle cx="172" cy="208" r="36" fill="${PUPIL}"/><circle cx="273" cy="213" r="24" fill="${PUPIL}"/>`;
}

/** Las letras del logotipo: un trazo gordo y redondo de 62, con 200 de alto de caja. */
const LETTERS: Record<string, { w: number; d: string; dot?: true }> = {
  D: { w: 190, d: 'M31 31H76Q159 31 159 100T76 169H31Z' },
  L: { w: 164, d: 'M31 31V169H133' },
  i: { w: 62, d: 'M31 97V169', dot: true },
  n: { w: 172, d: 'M31 95V169M31 146Q31 93 86 93T141 146V169' },
  t: { w: 142, d: 'M61 42V136Q61 169 92 169H111M31 92H111' },
};
function word(text: string, x: number, y: number, color: string): string {
  let at = x;
  const letters = [...text].map((ch) => {
    const l = LETTERS[ch];
    const g = `<g transform="translate(${at} ${y})"><path d="${l.d}"/>${l.dot ? `<circle cx="31" cy="22" r="35" fill="${color}" stroke="none"/>` : ''}</g>`;
    at += l.w + 14;
    return g;
  });
  return `<g fill="none" stroke="${color}" stroke-width="62" stroke-linecap="round" stroke-linejoin="round">${letters.join('')}</g>`;
}

/** «DoD Lint», con la pelusa en la o. En una línea mide 1182 × 262; en dos, 582 × 514. */
export function logo({ color = WINE, stacked = false, ...options }: PelusaOptions & { color?: string; stacked?: boolean } = {}): string {
  const lint = stacked ? word('Lint', 0, 314, color) : word('Lint', 600, 62, color);
  return `${word('D', 0, 62, color)}${word('D', 366, 62, color)}${lint}<g transform="translate(145 5) scale(.683)">${pelusa(options)}</g>`;
}
