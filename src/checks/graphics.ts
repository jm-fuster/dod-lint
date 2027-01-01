// Contraste de lo que no es texto (WCAG 1.4.11): los iconos, y lo que delimita los campos y los controles de selección.
import type { Check } from './index';
import { colorEq, composite, contrastRatio, toHex } from '../context';
import type { AuditContext, RGBA } from '../context';
import { placedKeyOf } from '../ignore';
import type { Text } from '../i18n';
import { ARTWORK, NOT_AN_ICON, SELECTION_NAME, isBoxedControl, named } from '../names';
import { choicesFor, findBackground, flatten, measureModes, ownSolid, ratioText, situationKey, sourceName, usesOf, worstOf } from './contrast';
import type { Background, InMode, Measure, ModeOverride } from './contrast';
import { DRAWN, SHOWN, controlName, iconOf, iconShapes, isBox, ownerOf, shownKids } from './icons';
import type { Control } from './icons';
import { isPainted, shownPaints } from './paints';

const MIN = 3;

/** Lo que la regla guarda durante una auditoría. */
interface Memo {
  /** Las capas que delimitan cada control. */
  edges: Map<string, readonly SceneNode[]>;
  /** Si es de un control cada nombre: se pregunta por cada capa, y en Buttons de Material 3 eran 16.000 veces. */
  names: Map<string, boolean>;
}
const memos = new WeakMap<AuditContext, Memo>();

function memoOf(ctx: AuditContext): Memo {
  let memo = memos.get(ctx);
  if (!memo) memos.set(ctx, (memo = { edges: new Map(), names: new Map() }));
  return memo;
}

/** Todo lo que puede cambiar la medida de estas capas, para no repetirla (ver `situationKey`). */
const situationOf = (nodes: () => readonly SceneNode[], ctx: AuditContext) => () => nodes().map((n) => situationKey(n, shownPaints(n, 'fills', ctx), shownPaints(n, 'strokes', ctx), ctx)).join('&');

// ---------- Iconos ----------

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
  const owner = ownerOf(node, ctx);
  return owner && isControl(owner, ctx) && edgesOf(owner, ctx)[0]?.id === node.id ? owner : null;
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
    /** Las capas que se miden. */
    let drawn = () => shapes!;
    if (control) {
      const edges = edgesOf(control, ctx);
      let found: readonly SceneNode[] | undefined;
      const inside = () => (found ??= insideOf(control, edges, ctx));
      drawn = () => [...edges, ...inside()];
      withStrokes = (strokes, modes, met) => measureEdge(edges, inside, ctx, modes, met, strokes);
      results = await measureModes(node, ctx, MIN, situationOf(drawn, ctx), (modes, met) => measureEdge(edges, inside, ctx, modes, met), exempt);
    } else {
      const inMode = async (modes: ModeOverride, met?: Variable[]) => {
        const m = await measureShapes(shapes!, ctx, modes, met);
        return m && { ...m, part: 'icon' as const };
      };
      results = await measureModes(node, ctx, MIN, situationOf(drawn, ctx), inMode, exempt);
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
    const uses = await usesOf(drawn(), ctx);
    // Un icono que no se ve no es un matiz: suele ser un color escrito a mano que no cambia con el modo.
    if (part === 'icon' && colorEq(fg, bg.color)) {
      const message = ctx.tx({ es: `Icono del mismo color que el fondo${inMode} (sobre ${bg.source})`, en: `Icon is the same color as its background${inMode} (on ${bg.source})` });
      const problem = { es: `Icono del mismo color que el fondo${inMode}`, en: `Icon is the same color as its background${inMode}` };
      return [ctx.finding(node, page, this.meta, message + also, { severity: 'error', problem, detail: on + also, uses })];
    }
    const what = ctx.tx(PART[part]);
    const ratio = ratioText(worst.ratio, MIN);
    const hex = toHex(bg.color);
    const says = (mode: string, layer: string): Text => ({ es: `${what} ${ratio}:1${mode}, mínimo ${MIN}:1 sobre ${layer}`, en: `${what} ${ratio}:1${mode}, minimum ${MIN}:1 on ${layer}` });
    const choices = withStrokes && part === 'border' ? await choicesFor(node, 'strokes', shownPaints(node, 'strokes', ctx), MIN, worst.modes, ctx, withStrokes) : [];
    const finding = ctx.finding(node, page, this.meta, ctx.tx(says(inMode, `${bg.source} (${hex})`)) + also, { choices, problem: says('', hex), detail: on + inMode + also, uses });
    // Un campo cuyo recuadro es el propio componente sale una vez con todas sus instancias, como lo de dentro de ellas.
    const main = control && node.type === 'INSTANCE' ? await ctx.mainComponent(node) : null;
    if (main) finding.ignoreKey = placedKeyOf(this.meta.id, main.id);
    return [finding];
  },
};
