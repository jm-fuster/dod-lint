// La tipografía de un texto escrito a mano, comparada con los estilos de texto del archivo: cuál vale lo mismo y, si
// ninguno, cuál se parece más y qué cambiaría.
import type { AuditContext } from './context';
import { round2 } from './context';
import type { Text } from './i18n';

/** Lo que distingue a un estilo de otro, en el orden en que se cuenta. */
const MAIN = ['fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration'] as const;
/** Los detalles del subrayado. Figma los da también en un estilo, aunque no salgan en sus tipos (medido el 31-12-2026). */
const LINE = ['textDecorationStyle', 'textDecorationOffset', 'textDecorationThickness', 'textDecorationColor', 'textDecorationSkipInk'] as const;
/** Lo demás que un estilo cambia al aplicarlo. */
const DETAILS = [...LINE, 'paragraphSpacing', 'paragraphIndent', 'listSpacing', 'leadingTrim', 'textWrapStyle', 'hangingPunctuation', 'hangingList', 'openTypeFeatures'] as const;
type Field = (typeof MAIN)[number] | (typeof DETAILS)[number];

/** Una fuente, con el peso en número si lo pone una variable. */
interface Font extends FontName {
  weight?: number;
}
/** Lo que vale cada campo en un texto con una sola tipografía, o en un estilo. */
type Values = { [F in Exclude<Field, 'fontName'>]: Exclude<TextNode[F], symbol> } & { fontName: Font };
/** Cada lectura cruza al hilo de Figma (unos 50 µs, el 31-12-2026): se lee campo a campo y solo lo que hace falta. */
type Read = <F extends Field>(field: F) => Values[F];

/**
 * Lee los campos de un texto, cada uno una vez. Con fuentes variables, Figma da a veces por mezclada (`figma.mixed`) una
 * que es la misma en todo el texto, y también sus funciones OpenType: en Material 3 pasaba en 322 de los 742 textos sin
 * estilo de fuera de las instancias (31-12-2026). Por partes se ve que es una sola, aunque a veces salga partida en dos iguales.
 */
function reader(node: TextNode, valueOf: (field: Field) => unknown): Read {
  const seen = new Map<Field, unknown>();
  const get = (field: Field) => {
    if (seen.has(field)) return seen.get(field);
    let value = valueOf(field);
    if (typeof value === 'symbol') {
      const parts: ReadonlyArray<Partial<Record<Field, unknown>>> = node.getStyledTextSegments([field as 'fontName']);
      const values = new Set(parts.map((part) => JSON.stringify(part[field])));
      if (values.size === 1) value = parts[0][field];
    }
    seen.set(field, value);
    return value;
  };
  return get as Read;
}

const close = (a: number, b: number) => Math.abs(a - b) < 0.01;

const WEIGHT_NAMES: ReadonlyArray<[RegExp, number]> = [
  [/thin|hairline/, 100], [/(extra|ultra) ?light/, 200], [/light/, 300], [/regular|normal|book|roman/, 400], [/medium/, 500],
  [/semi ?bold|demi/, 600], [/(extra|ultra) ?bold/, 800], [/bold/, 700], [/black|heavy/, 900],
];
/** El peso de una fuente: el de su variable, el de su eje o el que dice su nombre («Semi Bold»). Un estilo no lo da en número. */
const weightOf = (font: Font) => font.weight ?? font.variationSettings?.wght ?? WEIGHT_NAMES.find(([name]) => name.test(font.style.toLowerCase()))?.[1];
const isItalic = (font: Font) => /italic|oblique/i.test(font.style);

function sameFont(a: Font, b: Font): boolean {
  if (a.family !== b.family) return false;
  // Con el peso en una variable, el nombre que da el estilo puede ser el de otro peso.
  if (b.weight !== undefined) return close(weightOf(a) ?? NaN, b.weight) && isItalic(a) === isItalic(b);
  const [x, y] = [a.variationSettings, b.variationSettings];
  return a.style === b.style && (!x || !y || Object.keys({ ...x, ...y }).every((axis) => close(x[axis] ?? 0, y[axis] ?? 0)));
}

type Measure = LineHeight | LetterSpacing;
/** Una medida en px a su tamaño. El interlineado automático depende de la fuente: suele ser unas 1,2 veces el tamaño. */
const px = (m: Measure, size: number) => (m.unit === 'AUTO' ? size * 1.2 : m.unit === 'PERCENT' ? (m.value * size) / 100 : m.value);
/** Dos medidas iguales: con la misma unidad o, si no, con los mismos px a su tamaño (el 150% de 16 son 24). */
function sameMeasure(a: Measure, sizeA: number, b: Measure, sizeB: number): boolean {
  if (a.unit === 'AUTO' || b.unit === 'AUTO') return a.unit === b.unit;
  return a.unit === b.unit ? close(a.value, b.value) : close(px(a, sizeA), px(b, sizeB));
}
/** Cuántos px cambian entre los dos el interlineado y el espaciado entre letras. */
function shift(text: Read, style: Values): number {
  const fields = (['lineHeight', 'letterSpacing'] as const).filter((field) => typeof text(field) !== 'symbol');
  return fields.reduce((sum, field) => sum + Math.abs(px(text(field), text('fontSize')) - px(style[field], style.fontSize)), 0);
}

function differs(field: Field, text: Read, style: Read): boolean {
  // Una parte del texto con otro valor: aplicar el estilo la igualaría.
  if (typeof text(field) === 'symbol') return true;
  switch (field) {
    case 'fontName':
      return !sameFont(text(field), style(field));
    case 'lineHeight':
    case 'letterSpacing':
      return !sameMeasure(text(field), text('fontSize'), style(field), style('fontSize'));
    case 'openTypeFeatures':
      // Un estilo no dice las suyas: con alguna puesta en el texto, no se sabe si aplicarlo la quitaría.
      return Object.keys(text(field) ?? {}).length > 0;
    default: {
      const [a, b] = [text(field), style(field)];
      return typeof a === 'number' && typeof b === 'number' ? !close(a, b) : JSON.stringify(a) !== JSON.stringify(b);
    }
  }
}

/** En qué no coinciden un texto y un estilo, sin los detalles: solo deciden si es el mismo cuando coincide todo esto. */
const mainDifferences = (text: Read, style: Read): Field[] => MAIN.filter((field) => differs(field, text, style));
/** En qué detalles no coinciden. Los del subrayado, si lo llevan los dos: si no, ya se dice que se pone o se quita. */
function detailDifferences(text: Read, style: Read): Field[] {
  const underlined = text('textDecoration') !== 'NONE' && style('textDecoration') !== 'NONE';
  return DETAILS.filter((field) => (underlined || !(LINE as readonly Field[]).includes(field)) && differs(field, text, style));
}

/** Lo que cambiaría de un texto, sin idioma, para comprobarlo al aplicar el estilo: «fontSize:15>16». */
const signature = (fields: Field[], text: Read, style: Read) => fields.map((field) => `${field}:${JSON.stringify(text(field))}>${JSON.stringify(style(field))}`).join('|');

/** Un estilo de texto, con lo que fija y sus variables ya leídos. */
interface Known {
  style: TextStyle;
  values: Values;
  bound: Array<[VariableBindableTextField, VariableAlias]>;
}
function read(style: TextStyle): Known {
  const values = Object.fromEntries([...MAIN, ...DETAILS].map((field) => [field, (style as unknown as Values)[field]])) as Values;
  const bound = Object.entries(style.boundVariables ?? {}).filter((entry): entry is [VariableBindableTextField, VariableAlias] => !!entry[1]);
  return { style, values, bound };
}

/** Lo que vale un estilo en una capa, con sus variables en el modo de ella. Null si alguna no se puede resolver. */
async function valuesIn({ values, bound }: Known, node: SceneNode, ctx: AuditContext): Promise<Values | null> {
  if (!bound.length) return values;
  const out: Values = { ...values };
  for (const [field, alias] of bound) {
    const v = await ctx.getVariable(alias.id);
    const value = v && ctx.resolveValue(v, node);
    if (field === 'fontFamily' || field === 'fontStyle') {
      if (typeof value !== 'string') return null;
      // Los ejes que da el estilo son los de la fuente que tenía al enlazarla.
      out.fontName = { ...out.fontName, [field === 'fontFamily' ? 'family' : 'style']: value, variationSettings: undefined };
    } else {
      if (typeof value !== 'number') return null;
      if (field === 'fontWeight') out.fontName = { ...out.fontName, weight: value };
      else if (field === 'lineHeight' || field === 'letterSpacing') out[field] = { unit: values[field].unit === 'PERCENT' ? 'PERCENT' : 'PIXELS', value };
      else out[field] = value;
    }
  }
  return out;
}

type Resolved = Pick<Known, 'style' | 'values'>;
async function resolveAll(known: Known[], node: SceneNode, ctx: AuditContext): Promise<Resolved[]> {
  const out: Resolved[] = [];
  for (const k of known) {
    const values = await valuesIn(k, node, ctx);
    if (values) out.push({ style: k.style, values });
  }
  return out;
}

const memos = new WeakMap<AuditContext, Promise<{ known: Known[]; inModes: Map<string, Promise<Resolved[]>> }>>();
/**
 * Los estilos de texto del archivo con lo que valen en una capa. Se leen una vez por auditoría y se resuelven una vez
 * por combinación de modos: resolver en cada texto los 30 de Material 3 costaba 2,7 ms (31-12-2026).
 */
async function stylesIn(node: SceneNode, ctx: AuditContext): Promise<Resolved[]> {
  let memo = memos.get(ctx);
  if (!memo) memos.set(ctx, (memo = ctx.textStyles().then((styles) => ({ known: styles.map(read), inModes: new Map() }))));
  const { known, inModes } = await memo;
  const modes = known.some((k) => k.bound.length) ? ctx.modeSignature(node) : '';
  let styles = inModes.get(modes);
  if (!styles) inModes.set(modes, (styles = resolveAll(known, node, ctx)));
  return styles;
}

/** Los campos de un texto que admiten variable. */
const BINDABLE: readonly VariableBindableTextField[] = ['fontFamily', 'fontStyle', 'fontWeight', 'fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing', 'paragraphIndent'];

/** ¿Tiene una sola fuente y un solo tamaño, y ninguna variable que un estilo le quitaría? */
const isPlain = (text: Read, bound: TextNode['boundVariables']) =>
  typeof text('fontName') !== 'symbol' && typeof text('fontSize') !== 'symbol' && !BINDABLE.some((field) => bound?.[field]);

/**
 * Lo que cambiaría en un texto al aplicarle un estilo, como en `NearStyle.check`: vacío si se vería igual, y null si no se
 * puede comparar. Lee los dos como están ahora: es para la corrección, que llega después de la auditoría.
 */
export async function textStyleChanges(node: TextNode, style: TextStyle, ctx: AuditContext): Promise<string | null> {
  const text = reader(node, (field) => node[field]);
  if (!isPlain(text, node.boundVariables)) return null;
  const values = await valuesIn(read(style), node, ctx);
  if (!values) return null;
  const wanted: Read = (field) => values[field];
  return signature([...mainDifferences(text, wanted), ...detailDifferences(text, wanted)], text, wanted);
}

/** La fuente con la que un estilo deja un texto, en el modo de este. Null si la decide un peso en número, que no dice su nombre. */
export async function fontIn(style: TextStyle, node: SceneNode, ctx: AuditContext): Promise<FontName | null> {
  const font = (await valuesIn(read(style), node, ctx))?.fontName;
  return font && font.weight === undefined ? { family: font.family, style: font.style } : null;
}

/** Hasta dónde se parecen dos tamaños: un 15%. De 13 llega a 12 y a 14; de 12 no llega a 14. */
const NEAR = 0.15;
/** Entre cuántos estilos parecidos se puede elegir. Si empatan más, entre todos ellos. */
const CHOICES = 4;

const CASE: Record<TextCase, Text> = {
  ORIGINAL: { es: 'mayúsculas como se escriben', en: 'case as typed' },
  UPPER: { es: 'en mayúsculas', en: 'uppercase' },
  LOWER: { es: 'en minúsculas', en: 'lowercase' },
  TITLE: { es: 'con iniciales en mayúscula', en: 'title case' },
  SMALL_CAPS: { es: 'en versalitas', en: 'small caps' },
  SMALL_CAPS_FORCED: { es: 'en versalitas', en: 'small caps' },
};
const DECORATION: Record<TextDecoration, Text> = {
  NONE: { es: 'sin subrayar ni tachar', en: 'no underline or strikethrough' },
  UNDERLINE: { es: 'subrayado', en: 'underlined' },
  STRIKETHROUGH: { es: 'tachado', en: 'struck through' },
};
const DETAIL: Record<(typeof DETAILS)[number], Text> = {
  ...(Object.fromEntries(LINE.map((field) => [field, { es: 'otro estilo de subrayado', en: 'different underline style' }])) as Record<(typeof LINE)[number], Text>),
  paragraphSpacing: { es: 'otro espaciado entre párrafos', en: 'different paragraph spacing' },
  paragraphIndent: { es: 'otra sangría', en: 'different paragraph indent' },
  listSpacing: { es: 'otro espaciado en las listas', en: 'different list spacing' },
  leadingTrim: { es: 'otro recorte vertical', en: 'different vertical trim' },
  textWrapStyle: { es: 'otra forma de partir las líneas', en: 'different text wrap' },
  hangingPunctuation: { es: 'otra puntuación colgante', en: 'different hanging punctuation' },
  hangingList: { es: 'otras listas colgantes', en: 'different hanging lists' },
  openTypeFeatures: { es: 'puede cambiar las funciones OpenType', en: 'may change the OpenType features' },
};

/** Lo que tiene un estilo donde no coincide con el texto: «tamaño 16» e «interlineado 24». */
function describe(fields: Field[], style: Values, ctx: AuditContext): string[] {
  const amount = (m: LetterSpacing, unit = '') => `${round2(m.value)}${m.unit === 'PERCENT' ? '%' : unit}`;
  const say = (field: Field): Text => {
    switch (field) {
      case 'fontName': {
        const { weight, style: name } = style.fontName;
        return weight === undefined ? { es: name, en: name } : { es: `peso ${weight}`, en: `weight ${weight}` };
      }
      case 'fontSize':
        return { es: `tamaño ${round2(style.fontSize)}`, en: `size ${round2(style.fontSize)}` };
      case 'lineHeight': {
        const m = style.lineHeight;
        return m.unit === 'AUTO' ? { es: 'interlineado automático', en: 'auto line height' } : { es: `interlineado ${amount(m)}`, en: `line height ${amount(m)}` };
      }
      case 'letterSpacing':
        return { es: `espaciado entre letras ${amount(style.letterSpacing, ' px')}`, en: `letter spacing ${amount(style.letterSpacing, ' px')}` };
      case 'textCase':
        return CASE[style.textCase];
      case 'textDecoration':
        return DECORATION[style.textDecoration];
      default:
        return DETAIL[field];
    }
  };
  return [...new Set(fields.map((field) => ctx.tx(say(field))))];
}

/** El primero de los dos que gana, campo a campo. */
const compare = (a: number[], b: number[]) => a.map((n, i) => n - b[i]).find((d) => d !== 0) ?? 0;

/** Un estilo parecido a un texto, con todo lo que cambiaría al aplicarlo: para leerlo y, sin idioma, para comprobarlo. */
export interface NearStyle {
  style: TextStyle;
  changes: string[];
  check: string;
}

/**
 * Los estilos del archivo que valen lo mismo que un texto o, si no hay ninguno, los que más se le parecen, del más cercano
 * al menos. Tienen que ser de la misma familia y de un tamaño cercano; entre esos, gana el de tamaño más parecido,
 * después el de peso más parecido, el que menos cosas cambie, el mayor, que se lee mejor, y el que menos px cambie.
 * `closest` es el primero y qué cambiaría en lo principal. Los repetidos empatan y se dicen todos (en Material 3,
 * title/small y label/large).
 */
export async function textStylesFor(node: TextNode, ctx: AuditContext): Promise<{ same: TextStyle[]; near: NearStyle[]; closest?: { names: string[]; changes: string } }> {
  const text = reader(node, (field) => ctx.prop(node, field));
  if (!isPlain(text, ctx.prop(node, 'boundVariables'))) return { same: [], near: [] };
  const [font, size] = [text('fontName'), text('fontSize')];
  const candidates: Array<{ style: TextStyle; values: Values; main: Field[]; details?: Field[]; rank: number[] }> = [];
  for (const { style, values } of await stylesIn(node, ctx)) {
    if (values.fontName.family !== font.family) continue;
    const distance = Math.abs(values.fontSize - size);
    if (distance > size * NEAR) continue;
    const main = mainDifferences(text, (field) => values[field]);
    const heavier = Math.abs((weightOf(values.fontName) ?? 400) - (weightOf(font) ?? 400));
    // El que solo cambia en un detalle está más cerca que cualquiera que cambie en lo principal.
    candidates.push({ style, values, main, rank: [round2(distance), heavier, main.length, -values.fontSize, round2(shift(text, values))] });
  }
  /** Los detalles se leen cuando hacen falta: si lo principal coincide, para saber si es el mismo, y en los que se ofrecen. */
  const detailsOf = (c: (typeof candidates)[number]) => (c.details ??= detailDifferences(text, (field) => c.values[field]));
  const same = candidates.filter((c) => !c.main.length && !detailsOf(c).length).map((c) => c.style);
  if (same.length || !candidates.length) return { same, near: [] };
  candidates.sort((a, b) => compare(a.rank, b.rank));
  const tied = candidates.filter((c) => !compare(candidates[0].rank, c.rank));
  const [changes, ...rest] = new Set(tied.map((c) => describe(c.main.length ? c.main : detailsOf(c), c.values, ctx).join(', ')));
  const near = candidates.slice(0, Math.max(CHOICES, tied.length)).map((c): NearStyle => {
    const fields = [...c.main, ...detailsOf(c)];
    return { style: c.style, changes: describe(fields, c.values, ctx), check: signature(fields, text, (field) => c.values[field]) };
  });
  // Si empatan y cada uno cambiaría una cosa, no se dice cuál es el más cercano.
  return { same, near, ...(rest.length ? {} : { closest: { names: tied.map((c) => c.style.name), changes } }) };
}
