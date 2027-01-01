// Contraste de lo que no es texto (WCAG 1.4.11): los iconos, y lo que delimita los campos y los controles de selección.
import type { Check } from './index';
import { colorEq, composite, contrastRatio, toHex } from '../context';
import type { AuditContext, RGBA } from '../context';
import { placedKeyOf } from '../ignore';
import type { Text } from '../i18n';
import { ARTWORK, ART_NAME, NOT_AN_ICON, SELECTION_NAME, STRUCTURAL_GLYPH, isBoxedControl, named } from '../names';
import { hasFills, hasStrokes, paintsOf } from './color';
import type { PaintTarget } from './color';
import { choicesFor, findBackground, flatten, measureModes, ownSolid, ratioText, situationKey, sourceName, worstOf } from './contrast';
import type { Background, InMode, Measure, ModeOverride } from './contrast';
import { VECTORISH } from './layout';

const MIN = 3;

/** Lo que mide un icono por su lado más largo, como mucho, y por el más corto, como poco: menos es una línea. */
const ICON_MAX = 64;
const ICON_MIN = 6;
/** Con más formas que estas, es una ilustración. */
const MAX_SHAPES = 24;

/** Lo que se dibuja o se importa de un SVG. Un rectángulo o un círculo sueltos son una caja, una línea o un punto. */
const DRAWN = new Set<string>(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON']);
const BOXES = new Set<string>(['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT']);
/** Lo que puede ser un icono o delimitar un control. */
const SHOWN = new Set<string>([...BOXES, ...VECTORISH]);

/** Lo que la regla guarda durante una auditoría. */
interface Memo {
  /** Las formas de cada capa que solo tiene formas; null si tiene algo más. */
  shapes: Map<string, readonly SceneNode[] | null>;
  /** Las capas que delimitan cada control. */
  edges: Map<string, readonly SceneNode[]>;
  /** Si es de un control cada nombre: se pregunta por cada capa, y en Buttons de Material 3 eran 16.000 veces. */
  names: Map<string, boolean>;
}
const memos = new WeakMap<AuditContext, Memo>();

function memoOf(ctx: AuditContext): Memo {
  let memo = memos.get(ctx);
  if (!memo) memos.set(ctx, (memo = { shapes: new Map(), edges: new Map(), names: new Map() }));
  return memo;
}

type Box = SceneNode & ChildrenMixin;
const isBox = (node: BaseNode): node is Box => BOXES.has(node.type);

/** Los hijos que se ven. Los ocultos de una instancia no los da Figma, salvo que se auditen las capas ocultas. */
function shownKids(box: Box, ctx: AuditContext): SceneNode[] {
  return ctx.childrenOf(box).filter((k) => (k.id.startsWith('I') && !ctx.settings.includeHidden) || ctx.prop<boolean>(k, 'visible'));
}

/** Las pinturas de una capa, si se ve alguna. Un trazo de grosor 0 no se ve. */
function shownPaints(node: SceneNode, target: PaintTarget, ctx: AuditContext): readonly Paint[] {
  if (target === 'fills' ? !hasFills(node) : !hasStrokes(node)) return [];
  const paints = paintsOf(node, target, ctx);
  if (!paints?.some((p) => p.visible !== false && (p.opacity ?? 1) > 0.01)) return [];
  return target === 'strokes' && ctx.prop<number | symbol>(node, 'strokeWeight') === 0 ? [] : paints;
}
const isPainted = (node: SceneNode, ctx: AuditContext) => shownPaints(node, 'fills', ctx).length > 0 || shownPaints(node, 'strokes', ctx).length > 0;

/** Todo lo que puede cambiar la medida de estas capas, para no repetirla (ver `situationKey`). */
const situationOf = (nodes: () => readonly SceneNode[], ctx: AuditContext) => () => nodes().map((n) => situationKey(n, shownPaints(n, 'fills', ctx), shownPaints(n, 'strokes', ctx), ctx)).join('&');

// ---------- Iconos ----------

/** Las formas que hay en una capa, si no hay otra cosa y no son demasiadas. Las máscaras no se ven. */
function shapesOf(node: SceneNode, ctx: AuditContext): readonly SceneNode[] | null {
  if (VECTORISH.has(node.type)) return [node];
  if (!isBox(node)) return null;
  const memo = memoOf(ctx).shapes;
  const known = memo.get(node.id);
  if (known !== undefined) return known;
  let out: SceneNode[] | null = null;
  // El tipo de cada hijo descarta casi todas las capas sin leer nada más.
  if (ctx.childrenOf(node).every((k) => SHOWN.has(k.type))) {
    const kids = shownKids(node, ctx);
    out = [];
    for (const kid of kids) {
      if (kids.length > 1 && 'isMask' in kid && ctx.prop<boolean>(kid, 'isMask')) continue;
      const inside = shapesOf(kid, ctx);
      if (!inside || out.length + inside.length > MAX_SHAPES) {
        out = null;
        break;
      }
      out.push(...inside);
    }
  }
  memo.set(node.id, out);
  return out;
}

function isIconSized(node: SceneNode, ctx: AuditContext): boolean {
  const box = ctx.prop<Rect | null>(node, 'absoluteBoundingBox');
  return !!box && Math.max(box.width, box.height) <= ICON_MAX && Math.min(box.width, box.height) >= ICON_MIN;
}

/**
 * El icono al que pertenece un trazado: la instancia o el componente más cercano que solo tiene formas o, si no hay,
 * el marco o el grupo más alto que solo tiene formas. Un trazado suelto solo cuenta si su nombre dice que es un icono:
 * si no, puede ser un adorno, el pico de un globo o un tramo de una gráfica.
 */
function iconOf(drawn: SceneNode, ctx: AuditContext): SceneNode | null {
  let icon: SceneNode | null = null;
  for (let cur = ctx.parentOf(drawn); cur && isBox(cur); cur = ctx.parentOf(cur)) {
    if (!shapesOf(cur, ctx) || !isIconSized(cur, ctx)) break;
    icon = cur;
    if (cur.type === 'INSTANCE' || cur.type === 'COMPONENT' || isPainted(cur, ctx)) break;
  }
  if (icon) return icon;
  const name = ctx.prop<string>(drawn, 'name');
  return (named(ART_NAME, name) || named(STRUCTURAL_GLYPH, name)) && isIconSized(drawn, ctx) ? drawn : null;
}

/** Las formas de una capa, si es un icono. */
function iconShapes(node: SceneNode, ctx: AuditContext): readonly SceneNode[] | null {
  // De una instancia no hace falta leer lo de dentro si es grande; de un marco, sus hijos ya se han leído.
  if ((node.type === 'INSTANCE' || node.type === 'COMPONENT') && !isIconSized(node, ctx)) return null;
  const shapes = shapesOf(node, ctx);
  const drawn = shapes?.find((s) => DRAWN.has(s.type));
  return drawn && iconOf(drawn, ctx)?.id === node.id ? shapes : null;
}

/** ¿Es un logo, un avatar o una ilustración, o está en uno? WCAG exime los logos, y lo que adorna no hay que entenderlo. */
function isArtwork(node: SceneNode, ctx: AuditContext): boolean {
  if (named(NOT_AN_ICON, ctx.prop<string>(node, 'name'))) return true;
  for (let cur = ctx.parentOf(node); cur && cur.type !== 'PAGE' && cur.type !== 'DOCUMENT'; cur = ctx.parentOf(cur)) {
    if (named(ARTWORK, ctx.prop<string>(cur, 'name'))) return true;
  }
  return false;
}

/**
 * La parte de un icono que más se ve: con que una se distinga, se reconoce. No sigue si una ya llega. Null si alguna de
 * las que mira no se puede medir.
 */
async function measureShapes(shapes: readonly SceneNode[], ctx: AuditContext, modes: ModeOverride, met?: Variable[]): Promise<Measure | null> {
  let best: Measure | null = null;
  for (const shape of shapes) {
    let bg: Background | null | undefined;
    for (const target of ['fills', 'strokes'] as const) {
      const paints = shownPaints(shape, target, ctx);
      const own = paints.length ? await ownSolid(paints, shape, ctx, target, modes, met) : null;
      if (!own) continue;
      if (own === 'non-solid') return null;
      if (bg === undefined) bg = await findBackground(shape, ctx, modes, met);
      if (!bg) return null;
      const fg = flatten(own, shape, bg, ctx);
      const ratio = contrastRatio(fg, bg.color);
      if (!best || ratio > best.ratio) best = { ratio, fg, bg };
      if (best.ratio >= MIN) return best;
    }
  }
  return best;
}

// ---------- Campos y controles de selección ----------

type Control = InstanceNode | ComponentNode;

/** El nombre de un control: el de la instancia o, en una variante, el de su set (el suyo dice sus propiedades). */
function controlName(node: Control, ctx: AuditContext): string {
  const parent = node.type === 'COMPONENT' ? ctx.parentOf(node) : null;
  return ctx.prop<string>(parent?.type === 'COMPONENT_SET' ? parent : node, 'name');
}
function isControl(node: BaseNode, ctx: AuditContext): node is Control {
  if (node.type !== 'INSTANCE' && node.type !== 'COMPONENT') return false;
  const name = controlName(node, ctx);
  const memo = memoOf(ctx).names;
  let out = memo.get(name);
  if (out === undefined) memo.set(name, (out = isBoxedControl(name)));
  return out;
}

/** ¿Hay algo que leer dentro? */
function hasText(node: SceneNode, ctx: AuditContext): boolean {
  return isBox(node) && shownKids(node, ctx).some((k) => k.type === 'TEXT' || hasText(k, ctx));
}

/**
 * Las capas que dibujan un control: las primeras con relleno o trazo, bajando desde él. Un campo con la etiqueta encima
 * no tiene recuadro propio; lo tiene la capa de dentro. En una casilla o un interruptor no cuenta lo que lleva texto: es
 * la fila de una lista, o una etiqueta que se pulsa y a la que ya identifica el texto, como a un botón. Ninguna si dentro hay otro control, que se revisa por su
 * cuenta, o si solo tiene un icono, que se mide como icono.
 */
function edgesOf(control: Control, ctx: AuditContext): readonly SceneNode[] {
  const memo = memoOf(ctx).edges;
  let out = memo.get(control.id);
  if (out) return out;
  out = [];
  const selection = named(SELECTION_NAME, controlName(control, ctx));
  for (let level: SceneNode[] = [control]; level.length; ) {
    if (level.some((n) => n !== control && isControl(n, ctx))) break;
    out = level.filter((n) => isPainted(n, ctx) && !(selection && hasText(n, ctx)));
    if (out.length) break;
    level = level.flatMap((n) => (isBox(n) ? shownKids(n, ctx) : [])).filter((n) => SHOWN.has(n.type) && !DRAWN.has(n.type) && !iconShapes(n, ctx));
  }
  memo.set(control.id, out);
  return out;
}

/** El control que dibuja esta capa. Si lo dibujan varias, solo con la primera, para que el aviso salga una vez. */
function controlOf(node: SceneNode, ctx: AuditContext): Control | null {
  let cur: BaseNode | null = node;
  while (cur && cur.type !== 'INSTANCE' && cur.type !== 'COMPONENT') cur = SHOWN.has(cur.type) ? ctx.parentOf(cur) : null;
  return cur && isControl(cur, ctx) && edgesOf(cur, ctx)[0]?.id === node.id ? cur : null;
}

/** Lo que ocupa de ancho, como poco, la línea o el marco de dentro que también delimita un campo. */
const FULL_WIDTH = 0.9;

/**
 * Lo que hay dentro del recuadro y también identifica el control. En una casilla, un radio o un interruptor, todo lo que
 * no es texto: la marca, el botón, o la propia casilla cuando el recuadro es el halo de Hover. En un campo, solo lo que
 * va de lado a lado: la línea de abajo de los campos rellenos de Material 3, o un marco interior con el borde.
 */
function insideOf(control: Control, edges: readonly SceneNode[], ctx: AuditContext): readonly SceneNode[] {
  const selection = named(SELECTION_NAME, controlName(control, ctx));
  const widthOf = (n: SceneNode) => ctx.prop<Rect | null>(n, 'absoluteBoundingBox')?.width ?? 0;
  const out: SceneNode[] = [];
  const visit = (box: SceneNode, minWidth: number) => {
    for (const kid of isBox(box) ? shownKids(box, ctx) : []) {
      if (!SHOWN.has(kid.type) || (!selection && widthOf(kid) < minWidth)) continue;
      if (isPainted(kid, ctx)) out.push(kid);
      visit(kid, minWidth);
    }
  };
  for (const edge of edges) visit(edge, selection ? 0 : widthOf(edge) * FULL_WIDTH);
  return out;
}

type Part = 'icon' | 'border' | 'fill';
interface EdgeMeasure extends Measure {
  part: Part;
}

/**
 * Lo que más separa un control de lo que tiene alrededor: su borde o su relleno contra lo de fuera, o el borde contra el
 * relleno. En un componente sin fondo propio no se sabe qué habrá fuera, y vale el borde contra el relleno: un campo
 * blanco casi siempre va sobre blanco. Si no llega, cuenta también lo de dentro (ver `insideOf`). Null si no se puede
 * medir. Con `strokes`, como si el borde de la primera fuera ese.
 */
async function measureEdge(edges: readonly SceneNode[], inside: () => readonly SceneNode[], ctx: AuditContext, modes: ModeOverride, met?: Variable[], strokes?: readonly Paint[]): Promise<EdgeMeasure | null> {
  let best: EdgeMeasure | null = null;
  const take = (fg: RGBA, bg: Background, part: Part) => {
    const ratio = contrastRatio(fg, bg.color);
    if (!best || ratio > best.ratio) best = { ratio, fg, bg, part };
  };
  for (const edge of edges) {
    const fill = await ownSolid(shownPaints(edge, 'fills', ctx), edge, ctx, 'fills', modes, met);
    const stroke = await ownSolid(strokes && edge === edges[0] ? strokes : shownPaints(edge, 'strokes', ctx), edge, ctx, 'strokes', modes, met);
    if (fill === 'non-solid' || stroke === 'non-solid') return null;
    const outside = await findBackground(edge, ctx, modes, met);
    let inner: RGBA | null = null;
    if (fill) inner = outside ? flatten(fill, edge, outside, ctx) : fill.a >= 0.99 ? fill : null;
    if (!outside && !(stroke && inner)) return null;
    if (stroke && outside) take(flatten(stroke, edge, outside, ctx), outside, 'border');
    if (stroke && inner) take(composite(stroke, inner), { color: inner, source: sourceName(edge, ctx), opacity: 1 }, 'border');
    if (inner && outside) take(inner, outside, 'fill');
  }
  if (best!.ratio < MIN) {
    const m = await measureShapes(inside(), ctx, modes, met);
    if (m) take(m.fg, m.bg, 'fill');
  }
  return best;
}

const PART: Record<Part, Text> = {
  icon: { es: 'Contraste del icono', en: 'Icon contrast' },
  border: { es: 'Contraste del borde', en: 'Border contrast' },
  fill: { es: 'Contraste del relleno', en: 'Fill contrast' },
};

/**
 * Lo que hay que ver para saber que algo está ahí llega a 3:1: los iconos, y lo que delimita los campos, las casillas,
 * los radios y los interruptores. A un botón con texto no se le pide borde: ya lo identifica el texto.
 */
export const graphicsCheck: Check = {
  meta: {
    id: 'graphics',
    category: 'accessibility',
    title: { es: 'Contraste de iconos y bordes', en: 'Icon and border contrast' },
    description: {
      es: 'Iconos y bordes de campos, casillas, radios e interruptores que no llegan a 3:1 con lo que tienen al lado (WCAG 1.4.11), en los mismos modos que el texto. Para el borde de un campo, eliges entre las variables que sí llegan. No cuentan los estados deshabilitados, los logos ni las ilustraciones. Si un icono solo adorna un texto, ignóralo.',
      en: 'Icons, and borders of fields, checkboxes, radios and switches, below 3:1 against what’s next to them (WCAG 1.4.11), in the same modes as text. For a field’s border, you choose from the variables that pass. Disabled states, logos and illustrations don’t count. If an icon only decorates some text, ignore it.',
    },
    severity: 'warning',
    fixable: false,
  },
  placed: {
    types: ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'INSTANCE'],
    layers(instance, found, ctx) {
      const out: SceneNode[] = [];
      for (const n of [instance, ...found]) {
        if (n.type === 'INSTANCE') {
          if (isControl(n, ctx)) out.push(...edgesOf(n, ctx).slice(0, 1));
        } else if (DRAWN.has(n.type) && ctx.parentOf(n)?.type !== 'BOOLEAN_OPERATION') {
          const icon = iconOf(n, ctx);
          if (icon) out.push(icon);
        }
      }
      return out.filter((n) => n.id !== instance.id);
    },
  },
  async run(node, ctx, page) {
    if (!SHOWN.has(node.type)) return null;
    const control = controlOf(node, ctx);
    const shapes = control ? null : iconShapes(node, ctx);
    if (!control && !shapes) return null;
    // Lo primero, que se vea: las opacidades hacen falta igual para medirlo, y en Buttons de Material 3 uno de cada tres
    // iconos es el que no toca.
    if ((shapes ?? [node]).every((n) => ctx.faded(n))) return null;
    const exempt = () => ctx.inDisabledState(node) || (!!shapes && isArtwork(node, ctx)) || ctx.unpainted(node);
    let results: InMode<EdgeMeasure>[] | null;
    /** El control con otro borde. */
    let withStrokes: ((strokes: readonly Paint[], modes: ModeOverride, met: Variable[]) => Promise<Measure | null>) | undefined;
    if (control) {
      const edges = edgesOf(control, ctx);
      let found: readonly SceneNode[] | undefined;
      const inside = () => (found ??= insideOf(control, edges, ctx));
      withStrokes = (strokes, modes, met) => measureEdge(edges, inside, ctx, modes, met, strokes);
      results = await measureModes(node, ctx, MIN, situationOf(() => [...edges, ...inside()], ctx), (modes, met) => measureEdge(edges, inside, ctx, modes, met), exempt);
    } else {
      const inMode = async (modes: ModeOverride, met?: Variable[]) => {
        const m = await measureShapes(shapes!, ctx, modes, met);
        return m && { ...m, part: 'icon' as const };
      };
      results = await measureModes(node, ctx, MIN, situationOf(() => shapes!, ctx), inMode, exempt);
    }
    if (!results) {
      // Un componente que es solo un icono no tiene fondo: se mide donde se usa.
      if (control || node.type !== 'COMPONENT') ctx.skippedGraphics++;
      return null;
    }
    const failing = results.filter((r) => r.ratio < MIN);
    if (!failing.length || exempt()) return null;
    const { worst, inMode, also } = worstOf(failing, ctx);
    const { fg, bg, part } = worst;
    const on = ctx.tx({ es: `sobre ${bg.source}`, en: `on ${bg.source}` });
    // Un icono que no se ve no es un matiz: suele ser un color escrito a mano que no cambia con el modo.
    if (part === 'icon' && colorEq(fg, bg.color)) {
      const message = ctx.tx({ es: `Icono del mismo color que el fondo${inMode} (sobre ${bg.source})`, en: `Icon is the same color as its background${inMode} (on ${bg.source})` });
      const problem = { es: `Icono del mismo color que el fondo${inMode}`, en: `Icon is the same color as its background${inMode}` };
      return [ctx.finding(node, page, this.meta, message + also, { severity: 'error', problem, detail: on + also })];
    }
    const what = ctx.tx(PART[part]);
    const ratio = ratioText(worst.ratio, MIN);
    const hex = toHex(bg.color);
    const says = (mode: string, layer: string): Text => ({ es: `${what} ${ratio}:1${mode}, mínimo ${MIN}:1 sobre ${layer}`, en: `${what} ${ratio}:1${mode}, minimum ${MIN}:1 on ${layer}` });
    const choices = withStrokes && part === 'border' ? await choicesFor(node, 'strokes', shownPaints(node, 'strokes', ctx), MIN, worst.modes, ctx, withStrokes) : [];
    const finding = ctx.finding(node, page, this.meta, ctx.tx(says(inMode, `${bg.source} (${hex})`)) + also, { choices, problem: says('', hex), detail: on + inMode + also });
    // Un campo cuyo recuadro es el propio componente sale una vez con todas sus instancias, como lo de dentro de ellas.
    const main = control && node.type === 'INSTANCE' ? await ctx.mainComponent(node) : null;
    if (main) finding.ignoreKey = placedKeyOf(this.meta.id, main.id);
    return [finding];
  },
};
