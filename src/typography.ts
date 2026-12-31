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
/** Dos medidas iguales: con la misma unidad o, si no, con los mismos px a su tamaño (el 150% de 16 son 24). */
function sameMeasure(a: Measure, sizeA: number, b: Measure, sizeB: number): boolean {
  if (a.unit === 'AUTO' || b.unit === 'AUTO') return a.unit === b.unit;
  if (a.unit === b.unit) return close(a.value, b.value);
  const px = (m: LetterSpacing, size: number) => (m.unit === 'PERCENT' ? (m.value * size) / 100 : m.value);
  return close(px(a, sizeA), px(b, sizeB));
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

/** En qué campos no coinciden un texto y un estilo. Los detalles, solo si coincide lo principal: deciden si es el mismo. */
function differences(text: Read, style: Read): Field[] {
  const main = MAIN.filter((field) => differs(field, text, style));
  if (main.length) return main;
  const plain = text('textDecoration') === 'NONE';
  return DETAILS.filter((field) => !(plain && (LINE as readonly Field[]).includes(field)) && differs(field, text, style));
}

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
const memos = new WeakMap<AuditContext, Promise<Known[]>>();
/** Los estilos de texto del archivo, leídos una vez por auditoría. */
function knownStyles(ctx: AuditContext): Promise<Known[]> {
  let known = memos.get(ctx);
  if (!known) memos.set(ctx, (known = ctx.textStyles().then((styles) => styles.map(read))));
  return known;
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

/** Los campos de un texto que admiten variable. */
const BINDABLE: readonly VariableBindableTextField[] = ['fontFamily', 'fontStyle', 'fontWeight', 'fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing', 'paragraphIndent'];

/** ¿Tiene una sola fuente y un solo tamaño, y ninguna variable que un estilo le quitaría? */
const isPlain = (text: Read, bound: TextNode['boundVariables']) =>
  typeof text('fontName') !== 'symbol' && typeof text('fontSize') !== 'symbol' && !BINDABLE.some((field) => bound?.[field]);

/**
 * ¿Se vería igual el texto con el estilo? Lee los dos como están ahora: es para la corrección, que llega después de la
 * auditoría.
 */
export async function matchesTextStyle(node: TextNode, style: TextStyle, ctx: AuditContext): Promise<boolean> {
  const text = ((field) => node[field]) as Read;
  if (!isPlain(text, node.boundVariables)) return false;
  const values = await valuesIn(read(style), node, ctx);
  return !!values && !differences(text, (field) => values[field]).length;
}

/** Hasta dónde se parecen dos tamaños: un 15%. De 13 llega a 12 y a 14; de 12 no llega a 14. */
const NEAR = 0.15;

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

/** Lo que tiene un estilo donde no coincide con el texto: «tamaño 16, interlineado 24». */
function describe(fields: Field[], style: Values, ctx: AuditContext): string {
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
  return [...new Set(fields.map((field) => ctx.tx(say(field))))].join(', ');
}

/** El primero de los dos que gana, campo a campo. */
const compare = (a: number[], b: number[]) => a.map((n, i) => n - b[i]).find((d) => d !== 0) ?? 0;

/**
 * Los estilos del archivo que valen lo mismo que un texto o, si no hay ninguno, el que más se le parece y qué
 * cambiaría. Tiene que ser de la misma familia y de un tamaño cercano; entre esos, gana el de tamaño más parecido,
 * después el de peso más parecido, el que menos cambie y el mayor, que se lee mejor. Si dos empatan, no se dice ninguno.
 */
export async function textStylesFor(node: TextNode, ctx: AuditContext): Promise<{ same: TextStyle[]; near?: { name: string; changes: string } }> {
  const text = ((field) => ctx.prop(node, field)) as Read;
  if (!isPlain(text, ctx.prop(node, 'boundVariables'))) return { same: [] };
  const [font, size] = [text('fontName'), text('fontSize')];
  const candidates: Array<{ style: TextStyle; values: Values; fields: Field[]; rank: number[] }> = [];
  for (const known of await knownStyles(ctx)) {
    const values = await valuesIn(known, node, ctx);
    if (!values || values.fontName.family !== font.family) continue;
    const distance = Math.abs(values.fontSize - size);
    if (distance > size * NEAR) continue;
    const fields = differences(text, (field) => values[field]);
    const heavier = Math.abs((weightOf(values.fontName) ?? 400) - (weightOf(font) ?? 400));
    // El que solo cambia en un detalle está más cerca que cualquiera que cambie en lo principal.
    const changes = fields.filter((field) => (MAIN as readonly Field[]).includes(field)).length;
    candidates.push({ style: known.style, values, fields, rank: [round2(distance), heavier, changes, -values.fontSize] });
  }
  const same = candidates.filter((c) => !c.fields.length).map((c) => c.style);
  if (same.length) return { same };
  const [best, next] = candidates.sort((a, b) => compare(a.rank, b.rank));
  if (!best || (next && !compare(best.rank, next.rank))) return { same };
  return { same, near: { name: best.style.name, changes: describe(best.fields, best.values, ctx) } };
}
