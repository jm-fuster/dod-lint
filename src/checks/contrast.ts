import type { Check } from './index';
import type { Choice, FixHint } from '../types';
import { AuditContext, colorEq, composite, contrastRatio, isTooFar, over, toHex } from '../context';
import type { ModeAxis, NearColor, RGBA } from '../context';
import { colorUse } from './color';
import { hasFills, paintAlias, solidRGBA, styleIdOf } from './paints';
import type { PaintTarget } from './paints';
import { sourceIdOf } from '../ignore';
import { listOf } from '../i18n';
import type { Text } from '../i18n';

/** Modos con los que resolver las variables, por colección. Null: los que tiene cada capa. */
export type ModeOverride = Readonly<Record<string, string>> | null;

/**
 * Color efectivo de las pinturas de un nodo, compuestas de arriba abajo.
 * Devuelve el color (puede ser translúcido), 'non-solid' si aparece una imagen o degradado antes de
 * alcanzar opacidad, o null si no hay pinturas visibles. Con `modes`, las variables se resuelven en esos
 * modos; en `met` se apuntan las variables por las que pasa.
 */
export async function ownSolid(
  paints: readonly Paint[],
  node: SceneNode,
  ctx: AuditContext,
  target: PaintTarget,
  modes: ModeOverride = null,
  met?: Variable[],
): Promise<RGBA | 'non-solid' | null> {
  let acc: RGBA | null = null;
  for (let i = paints.length - 1; i >= 0; i--) {
    const p = paints[i];
    if (p.visible === false) continue;
    if (p.type !== 'SOLID') return acc && acc.a >= 0.99 ? acc : 'non-solid';
    let c: RGBA | null;
    const alias = paintAlias(p, node, target, i, paints.length, ctx);
    if (alias) {
      const v = await ctx.getVariable(alias.id);
      if (v) met?.push(v);
      // Figma refleja el alfa de la variable en paint.opacity al leer la pintura (verificado), no se multiplica.
      const resolved = v ? ctx.resolveColor(v, node) : null;
      if (!modes) c = resolved ? { ...resolved, a: p.opacity ?? resolved.a } : null;
      else {
        // En otro modo, el alfa es el de la variable en ese modo, con lo que la pintura tenga de más.
        const other = v ? ctx.resolveColorIn(v, node, modes) : null;
        const extra = resolved && resolved.a > 0.01 && p.opacity !== undefined ? p.opacity / resolved.a : 1;
        c = other ? { ...other, a: Math.min(1, other.a * extra) } : null;
      }
    } else {
      c = solidRGBA(p);
    }
    if (!c) return 'non-solid';
    acc = acc ? over(acc, c) : c;
    if (acc.a >= 0.99) break;
  }
  return acc;
}

/** El componente principal más cercano por encima de la capa, si está dentro de uno. */
function componentRoot(node: SceneNode, ctx: AuditContext): BaseNode | null {
  for (let cur = ctx.parentOf(node); cur && cur.type !== 'PAGE' && cur.type !== 'DOCUMENT'; cur = ctx.parentOf(cur)) {
    if (cur.type === 'COMPONENT') return cur;
  }
  return null;
}

/** ¿Es de un componente, o es el propio componente, como el recuadro de un campo? Tiene que verse bien en todos sus modos. */
const inComponent = (node: SceneNode, ctx: AuditContext) => node.type === 'COMPONENT' || ctx.insideComponent(node);

export interface Background {
  color: RGBA;
  source: string;
  /** Producto de opacidades de los ancestros de la capa hasta el nodo de fondo (la afecta a ella). */
  opacity: number;
}

type Point = { x: number; y: number };

function centerOf(box: Rect | null): Point | null {
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
}

function covers(box: Rect | null, p: Point): boolean {
  return !!box && p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;
}

/** Lo que puede hacer de fondo de una capa, en el orden en que se busca (ver `backgroundLayers`). */
type BackgroundLayer =
  /** Una hermana por debajo que cubre la capa, o el propio contenedor, con sus rellenos. */
  | { kind: 'fill'; node: SceneNode; fills: readonly Paint[] }
  /** Se sube al padre: su opacidad también es la de la capa. */
  | { kind: 'up'; node: SceneNode }
  /** El fondo de la página. */
  | { kind: 'page'; paint: Paint | undefined }
  /** El componente principal más cercano, del que no se pasa. */
  | { kind: 'limit' };

/**
 * Las capas que pueden hacer de fondo de otra, de la más cercana a la más lejana: las hermanas por debajo en z que
 * la cubren, el padre, las hermanas del padre, y así hasta la página o el componente. Se recorren a medida que
 * se piden: `findBackground` para en la primera opaca y `situationKey` las quiere todas.
 */
function* backgroundLayers(node: SceneNode, ctx: AuditContext): Generator<BackgroundLayer> {
  // Lo que rodea a un componente principal ya no es suyo, por la misma razón que `limit`, más abajo.
  if (node.type === 'COMPONENT') {
    yield { kind: 'limit' };
    return;
  }
  let child: SceneNode = node;
  let cur: BaseNode | null = ctx.parentOf(node);
  // Dentro de un componente principal, el fondo tiene que ser suyo. Lo que hay detrás (el marco del set, la
  // sección de la documentación) es el lienzo: en Simple Design System, el gris claro literal de las secciones
  // daba 197 errores en componentes transparentes. Un componente así se mide donde se colocan sus instancias.
  const limit = componentRoot(node, ctx);
  // Cada propiedad se lee una vez: en las capas de una instancia cada lectura cuesta, y esto se repite por capa.
  // La caja, solo si hay una hermana con relleno por debajo.
  let center: Point | null | undefined;
  const centerNow = () => (center === undefined ? (center = centerOf(ctx.prop<Rect | null>(node, 'absoluteBoundingBox'))) : center);

  while (cur && cur.type !== 'DOCUMENT') {
    if (cur.type === 'PAGE') {
      yield { kind: 'page', paint: cur.backgrounds.find((p) => p.visible !== false) };
      return;
    }
    const container = cur as SceneNode & ChildrenMixin;
    // Hermanas por debajo en z que cubren la capa.
    if ('children' in container) {
      const kids = ctx.childrenOf(container);
      for (let i = kids.indexOf(child) - 1; i >= 0; i--) {
        const sib = kids[i];
        // El relleno de un texto es el color de sus letras, no un fondo: en los Input de FlySplit, el sufijo
        // se medía contra el texto del valor que tiene debajo.
        if (sib.type === 'TEXT' || !hasFills(sib)) continue;
        // Primero si queda debajo, que descarta casi todas: un icono al lado no tapa nada, y sus
        // rellenos, la lectura más cara, ya no hacen falta.
        const at = centerNow();
        if (!at || !covers(ctx.prop<Rect | null>(sib, 'absoluteBoundingBox'), at) || !ctx.prop<boolean>(sib, 'visible')) continue;
        const fills = ctx.prop<readonly Paint[] | symbol>(sib, 'fills');
        // Una máscara recorta lo que tiene encima, pero ella no se ve.
        if (typeof fills === 'symbol' || !fills.length || ('isMask' in sib && ctx.prop<boolean>(sib, 'isMask'))) continue;
        yield { kind: 'fill', node: sib, fills };
      }
    }
    // El propio contenedor.
    const own = hasFills(cur) ? ctx.prop<readonly Paint[] | symbol>(cur, 'fills') : null;
    if (own && typeof own !== 'symbol' && own.length) yield { kind: 'fill', node: cur as SceneNode, fills: own };
    if (cur === limit) {
      yield { kind: 'limit' };
      return;
    }
    yield { kind: 'up', node: cur as SceneNode };
    child = cur as SceneNode;
    cur = ctx.parentOf(cur);
  }
}

/**
 * De qué capas salen los colores que se comparan (ver `Finding.uses`): estas y todas las que les pueden hacer de fondo, que
 * en otro modo la primera opaca puede no serlo. Una instancia toma el suyo de su componente.
 */
export async function usesOf(nodes: readonly SceneNode[], ctx: AuditContext): Promise<string[]> {
  const out = new Set<string>();
  const add = async (node: SceneNode) => {
    out.add(sourceIdOf(node.id));
    const main = node.type === 'INSTANCE' ? await ctx.mainComponent(node) : null;
    if (main) out.add(main.id);
  };
  for (const node of nodes) {
    await add(node);
    for (const layer of backgroundLayers(node, ctx)) if (layer.kind === 'fill') await add(layer.node);
  }
  return [...out];
}

/** Cómo se llama en un aviso la capa que hace de fondo. En Simple Design System, varias se llaman « ». */
export function sourceName(node: SceneNode, ctx: AuditContext): string {
  return ctx.prop<string>(node, 'name').trim() || ctx.tx({ es: 'la capa de detrás', en: 'the layer behind it' });
}

/**
 * Busca el fondo efectivo de una capa entre las capas de `backgroundLayers`. Las translúcidas se acumulan y se
 * componen sobre la primera opaca. Devuelve null si hay una imagen o degradado por el camino. `modes` y `met`,
 * como en `ownSolid`: en otro modo una capa puede ser translúcida y el fondo, otro.
 */
export async function findBackground(node: SceneNode, ctx: AuditContext, modes: ModeOverride = null, met?: Variable[]): Promise<Background | null> {
  const pending: RGBA[] = [];
  let opacity = 1;
  const finalize = (base: RGBA, source: string): Background => {
    let color = { ...base, a: 1 };
    for (let i = pending.length - 1; i >= 0; i--) color = composite(pending[i], color);
    return { color, source, opacity };
  };

  for (const layer of backgroundLayers(node, ctx)) {
    if (layer.kind === 'page') {
      if (layer.paint && layer.paint.type === 'SOLID') return finalize(solidRGBA(layer.paint), ctx.tx({ es: 'fondo de la página', en: 'the page background' }));
      return null;
    }
    if (layer.kind === 'limit') return null;
    if (layer.kind === 'up') {
      if ('opacity' in layer.node) opacity *= ctx.prop<number>(layer.node, 'opacity');
      continue;
    }
    const r = await ownSolid(layer.fills, layer.node, ctx, 'fills', modes, met);
    if (r === 'non-solid') return null;
    if (!r) continue;
    const c = { ...r, a: r.a * ('opacity' in layer.node ? ctx.prop<number>(layer.node, 'opacity') : 1) };
    if (c.a >= 0.99) return finalize(c, sourceName(layer.node, ctx));
    pending.push(c);
  }
  return null;
}

export interface Measure {
  ratio: number;
  fg: RGBA;
  bg: Background;
}

/** Una medida en unos modos, con su nombre si hay más de uno que revisar. */
export type InMode<T> = T & { modes: ModeOverride; label: string };

/** El color con el que se ve una capa sobre su fondo, con su opacidad y la de sus ancestros. */
export function flatten(fg: RGBA, node: SceneNode, bg: Background, ctx: AuditContext): RGBA {
  const a = fg.a * ('opacity' in node ? ctx.prop<number>(node, 'opacity') : 1) * bg.opacity;
  return a < 1 ? composite({ ...fg, a }, bg.color) : { ...fg, a: 1 };
}

/** El contraste de una pintura contra su fondo, en los modos de cada capa o en `modes`. Null si no se puede medir. */
export async function measure(node: SceneNode, paints: readonly Paint[], target: PaintTarget, ctx: AuditContext, modes: ModeOverride, met?: Variable[], behind = findBackground): Promise<Measure | null> {
  const own = await ownSolid(paints, node, ctx, target, modes, met);
  if (!own || own === 'non-solid' || own.a <= 0.01) return null;
  const bg = await behind(node, ctx, modes, met);
  if (!bg) return null;
  const fg = flatten(own, node, bg, ctx);
  return { ratio: contrastRatio(fg, bg.color), fg, bg };
}

/** Con más combinaciones que estas, se cambia un eje cada vez en vez de probarlas todas. */
const MAX_COMBOS = 16;

/**
 * Con al menos tantos modos más por revisar, compensa reconocer la situación de cada capa (`situationKey`):
 * cuesta como medir dos o tres, y con solo claro y oscuro se pierde (medido en Material 3 el 02-10-2026).
 */
const SHARE_FROM = 4;

type Combos = ReturnType<typeof modeCombos> & { key: string };

/** Lo que las reglas de contraste guardan durante una auditoría. */
interface ContrastMemo {
  /** Las combinaciones de modos, por ejes y modo de partida. */
  combos: Map<string, Combos>;
  /** Las situaciones que ya pasaron en todos los modos. */
  passing: Set<string>;
  /** Lo que se lee de cada capa para la clave de su situación. */
  layers: Map<string, string>;
}
const memos = new WeakMap<AuditContext, ContrastMemo>();

function memoOf(ctx: AuditContext): ContrastMemo {
  let memo = memos.get(ctx);
  if (!memo) {
    memo = { combos: new Map(), passing: new Set(), layers: new Map() };
    memos.set(ctx, memo);
  }
  return memo;
}

/** `modeCombos`, una vez por ejes y modo de partida: todas las capas que los comparten tienen las mismas. */
function combosFor(node: SceneNode, axes: ModeAxis[], ctx: AuditContext): Combos {
  const start = axes.map((a) => ctx.modeIdFor(node, a.collectionId) ?? a.modes[0].modeId);
  const key = `${axes.map((a) => a.collectionId).join(',')}=${start.join(',')}`;
  const memo = memoOf(ctx).combos;
  let combos = memo.get(key);
  if (!combos) {
    combos = { ...modeCombos(node, axes, ctx), key };
    memo.set(key, combos);
  }
  return combos;
}

/** Lo que lee `ownSolid` de unas pinturas, igual en cualquier modo. */
function paintsKey(paints: readonly Paint[], node: SceneNode, target: PaintTarget, ctx: AuditContext): string {
  let out = '';
  for (let i = 0; i < paints.length; i++) {
    const p = paints[i];
    if (p.visible === false) out += '-;';
    else if (p.type !== 'SOLID') out += `${p.type};`;
    else {
      const alias = paintAlias(p, node, target, i, paints.length, ctx);
      out += alias ? `@${alias.id}:${p.opacity ?? ''};` : `#${p.color.r},${p.color.g},${p.color.b}:${p.opacity ?? ''};`;
    }
  }
  return out;
}

/** Una capa en la clave: su opacidad, sus modos y sus rellenos. */
function layerKey(node: SceneNode, fills: readonly Paint[], ctx: AuditContext, memo: ContrastMemo): string {
  let key = memo.layers.get(node.id);
  if (key === undefined) {
    key = `${'opacity' in node ? ctx.prop<number>(node, 'opacity') : 1}|${ctx.modeKey(node)}|${paintsKey(fills, node, 'fills', ctx)}`;
    memo.layers.set(node.id, key);
  }
  return key;
}

/**
 * Todo lo que `measure` puede leer de una capa en cualquier modo, salvo los nombres: ella y cada capa de
 * `backgroundLayers`, sin pararse en la primera opaca, que en otro modo puede no serlo. Dos capas con la misma
 * clave dan el mismo contraste en cada modo. Los nombres solo salen en el aviso, y una que no pasa se mide entera.
 */
export function situationKey(node: SceneNode, fills: readonly Paint[], strokes: readonly Paint[], ctx: AuditContext): string {
  const memo = memoOf(ctx);
  let key = layerKey(node, fills, ctx, memo);
  if (strokes.length) key += `|${paintsKey(strokes, node, 'strokes', ctx)}`;
  for (const layer of backgroundLayers(node, ctx)) {
    if (layer.kind === 'fill') key += `>${layerKey(layer.node, layer.fills, ctx, memo)}`;
    else if (layer.kind === 'up') key += `>^${'opacity' in layer.node ? ctx.prop<number>(layer.node, 'opacity') : 1}`;
    else if (layer.kind === 'limit') key += '>|';
    else {
      const p = layer.paint;
      key += `>P${!p ? '' : p.type === 'SOLID' ? `${p.color.r},${p.color.g},${p.color.b}:${p.opacity ?? ''}` : p.type}`;
    }
  }
  return key;
}

/**
 * Las combinaciones de modos que revisar además de la de la capa, con su nombre («Pasajero · Oscuro»): todas,
 * o un eje cada vez si son demasiadas.
 */
function modeCombos(node: SceneNode, axes: ModeAxis[], ctx: AuditContext): { current: string; others: { modes: Record<string, string>; label: string }[] } {
  const current = axes.map((a) => ctx.modeIdFor(node, a.collectionId) ?? a.modes[0].modeId);
  const label = (ids: string[]) => axes.map((a, i) => a.modes.find((m) => m.modeId === ids[i])?.name ?? ids[i]).join(' · ');
  const total = axes.reduce((n, a) => n * a.modes.length, 1);
  let combos: string[][];
  if (total <= MAX_COMBOS) {
    combos = axes.reduce<string[][]>((acc, axis) => acc.flatMap((prefix) => axis.modes.map((m) => [...prefix, m.modeId])), [[]]);
  } else {
    combos = axes.flatMap((axis, i) => axis.modes.map((m) => current.map((id, j) => (j === i ? m.modeId : id))));
  }
  const seen = new Set([current.join('|')]);
  const others: { modes: Record<string, string>; label: string }[] = [];
  for (const ids of combos) {
    if (seen.has(ids.join('|'))) continue;
    seen.add(ids.join('|'));
    others.push({ modes: Object.fromEntries(axes.map((a, i) => [a.collectionId, ids[i]])), label: label(ids) });
  }
  return { current: label(current), others };
}

/**
 * Mide una capa en los modos en los que se puede ver: el suyo y, dentro de un componente, los demás de las
 * colecciones de las que dependen sus colores, salvo las que fija un ancestro. Un componente tiene que verse bien en
 * todos; una pantalla o una página de documentación, en el suyo (en FlySplit, las insignias PASS/FAIL de Foundations ·
 * Color daban 18 errores en un oscuro que no se usa). Null si no se puede medir en el suyo, y vacío si no llega pero no
 * cuenta (`exempt`): así no se mide en los 32 modos de Material 3 lo que se va a descartar.
 */
export async function measureModes<T extends { ratio: number }>(
  node: SceneNode,
  ctx: AuditContext,
  /** Con esta razón en todos los modos, la capa pasa seguro. */
  enough: number,
  situation: () => string,
  measureIn: (modes: ModeOverride, met?: Variable[]) => Promise<T | null>,
  exempt: () => boolean,
): Promise<InMode<T>[] | null> {
  const met: Variable[] = [];
  const current = await measureIn(null, met);
  if (!current) return null;
  if (current.ratio < enough && exempt()) return [];
  const results: InMode<T>[] = [{ ...current, modes: null, label: '' }];
  const axes = inComponent(node, ctx) ? await ctx.modeAxes(node, met) : [];
  if (!axes.length) return results;
  const combos = combosFor(node, axes, ctx);
  results[0].label = combos.current;
  // Con muchos modos, casi todas las capas repiten la situación de otra: en Lists de Material 3, con 32 modos,
  // 869 textos en 27 situaciones, y medirlos todos en cada modo era 4,7 s de 6,8. Si otra con la misma ya pasó
  // en todos, esta también pasa.
  const key = combos.others.length >= SHARE_FROM ? `${enough}|${situation()}#${combos.key}` : null;
  const passing = memoOf(ctx).passing;
  if (key && current.ratio >= enough && passing.has(key)) return results;
  for (const combo of combos.others) {
    const m = await measureIn(combo.modes);
    if (m) results.push({ ...m, ...combo });
  }
  if (key && results.every((r) => r.ratio >= enough)) passing.add(key);
  return results;
}

/** La peor medida, con el modo en el que sale y los demás en los que tampoco llega. */
export function worstOf<T extends { ratio: number; label: string }>(failing: T[], ctx: AuditContext): { worst: T; inMode: string; also: string } {
  const worst = failing.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  const inMode = worst.label ? ctx.tx({ es: ` en ${worst.label}`, en: ` in ${worst.label}` }) : '';
  const others = failing.filter((r) => r !== worst).map((r) => r.label);
  const list = listOf(others);
  const also = others.length ? ctx.tx({ es: ` (también en ${list.es})`, en: ` (also in ${list.en})` }) : '';
  return { worst, inMode, also };
}

/** Una razón con dos decimales. Una que no llega nunca sale redondeada al mínimo: 2,998 es 2.99, no 3.00. */
export function ratioText(ratio: number, min: number): string {
  const text = ratio.toFixed(2);
  return ratio < min && Number(text) >= min ? (Math.floor(ratio * 100) / 100).toFixed(2) : text;
}

/** `findBackground` para una capa, una vez en cada modo: al probarle colores, lo de detrás no cambia. */
function sameBackground(): typeof findBackground {
  const known = new Map<string, { bg: Background | null; met: Variable[] }>();
  return async (node, ctx, modes = null, met) => {
    const key = JSON.stringify(modes);
    let entry = known.get(key);
    if (!entry) {
      const own: Variable[] = [];
      entry = { bg: await findBackground(node, ctx, modes, own), met: own };
      known.set(key, entry);
    }
    met?.push(...entry.met);
    return entry.bg;
  };
}

/** Una variable con la que una capa sí llega, y a cuánto en el modo en el que no llegaba. */
type Passing = NearColor & { ratio: number };

/** Lo que se ve de una capa con otras pinturas. */
type MeasureWith = (paints: readonly Paint[], modes: ModeOverride, met: Variable[]) => ReturnType<TryColor>;
/** Y con una variable. */
type TryColor = (v: Variable, modes: ModeOverride, met: Variable[]) => Promise<{ ratio: number } | null>;

/**
 * Hasta dónde es del mismo tono un color. El contraste se arregla con la claridad: al borde gris de los campos de FlySplit le
 * salían también un verde (a 26) y un marrón (a 28), y a un texto gris, un azul (a 15). Las del mismo tono no pasan de 5.
 */
const SAME_TINT = 10;

/**
 * De unas variables, ya en orden, con cuáles llegaría al mínimo una capa que no llega: tienen que pasar en todos los modos en
 * los que se mide, también en los que solo dependan de ellas. La primera medida es en el modo en el que falla, que descarta
 * casi todas las que no sirven. Un modo en el que tampoco se puede medir el color que tiene (`measurable`) no cuenta, como
 * en `measureModes`.
 */
async function passingColors(
  colors: readonly NearColor[],
  node: SceneNode,
  min: number,
  failsIn: ModeOverride,
  ctx: AuditContext,
  tryColor: TryColor,
  measurable: (modes: ModeOverride) => Promise<boolean>,
): Promise<Passing[]> {
  const out: Passing[] = [];
  for (const near of colors) {
    if (isTooFar(near, out)) break;
    const met: Variable[] = [];
    const passesIn = async (modes: ModeOverride) => {
      const m = await tryColor(near.variable, modes, met);
      return m ? m.ratio >= min : !(await measurable(modes));
    };
    const ratio = (await tryColor(near.variable, failsIn, met))?.ratio ?? 0;
    let passes = ratio >= min && (!failsIn || (await passesIn(null)));
    const axes = passes && inComponent(node, ctx) ? await ctx.modeAxes(node, met) : [];
    for (const { modes } of axes.length ? combosFor(node, axes, ctx).others : []) if (!(passes = await passesIn(modes))) break;
    if (passes) out.push({ ...near, ratio });
  }
  return out;
}

/**
 * Entre qué se elige para que un texto o un borde lleguen: las variables que valen para ese uso, de más a menos parecidas al
 * color que tiene. Son de su mismo tono, y si ninguna de esas llega, de otro. Solo si el color es suyo, uno y opaco: el de
 * un estilo se cambia en el estilo, y el de una instancia, en su componente. Cada una dice el color y la razón que daría en
 * el modo que falla, el del aviso: en el de la capa, a un texto sobre #1E1E1E le salía #1C1C1C, 14.63:1.
 */
export async function choicesFor(node: SceneNode, target: PaintTarget, paints: readonly Paint[], min: number, failsIn: ModeOverride, ctx: AuditContext, measureWith: MeasureWith): Promise<Array<Omit<Choice, 'to'>>> {
  if (node.type === 'INSTANCE' || ctx.fromComponent(node) || styleIdOf(node, target, ctx)) return [];
  const shown = paints.filter((p) => p.visible !== false);
  const [paint] = shown;
  if (shown.length !== 1 || paint.type !== 'SOLID') return [];
  const index = paints.indexOf(paint);
  const alias = paintAlias(paint, node, target, index, paints.length, ctx);
  const bound = alias ? await ctx.getVariable(alias.id) : null;
  const color = alias ? bound && ctx.resolveColor(bound, node) : solidRGBA(paint);
  if (!color || Math.min(color.a, paint.opacity ?? 1) < 0.99) return [];
  const paintsWith = (v: Variable) => paints.map((p) => (p === paint ? { ...paint, opacity: undefined, boundVariables: { color: { type: 'VARIABLE_ALIAS', id: v.id } } } : p) as Paint);
  const like = ctx.colorsLike(node, color, colorUse(node, target, ctx)).filter((c) => c.color.a >= 0.99);
  const known = new Map<string, Promise<boolean>>();
  const measurable = (modes: ModeOverride) => {
    const key = JSON.stringify(modes);
    let out = known.get(key);
    if (!out) known.set(key, (out = measureWith(paints, modes, []).then((m) => !!m)));
    return out;
  };
  const passingOf = (colors: NearColor[]) => passingColors(colors, node, min, failsIn, ctx, (v, modes, met) => measureWith(paintsWith(v), modes, met), measurable);
  let passing = await passingOf(like.filter((c) => c.tint < SAME_TINT));
  if (!passing.length) passing = await passingOf(like.filter((c) => c.tint >= SAME_TINT));
  const from = alias ? { variableId: alias.id, color } : { color };
  const inFailing = (v: Variable | null, own: RGBA) => (v && failsIn && ctx.resolveColorIn(v, node, failsIn)) || own;
  const was = inFailing(bound, color);
  return passing.map(({ variable, color: to, ratio }) => {
    const now = inFailing(variable, to);
    const fix: FixHint = { kind: 'bind-color', target, index, variableId: variable.id, from, to, ...(failsIn ? { inMode: { modes: { ...failsIn }, color: now } } : {}) };
    return { fix, changes: [toHex(now), `${ratioText(ratio, min)}:1`], ...(failsIn ? { seen: { was, now } } : {}) };
  });
}

/** El texto conserva al menos 4,5:1 (3:1 si es grande) en cada modo en el que se puede ver. */
export const contrastCheck: Check = {
  meta: {
    id: 'contrast',
    category: 'accessibility',
    title: { es: 'Contraste de texto', en: 'Text contrast' },
    description: {
      es: 'Contraste WCAG del texto contra su fondo. Dentro de los componentes se mira en cada modo del que dependen sus colores (claro, oscuro, roles, marcas), y el aviso dice en cuál falla. Las pantallas y sus instancias, en el modo que tienen. Si el color es del propio texto, eliges entre las variables que sí llegan.',
      en: 'WCAG contrast of text against its background. Inside components it’s checked in every mode its colors depend on (light, dark, roles, brands), and the finding says which one fails. Screens and their instances, in the mode they have. If the color is the text’s own, you choose from the variables that pass.',
    },
    severity: 'error',
    fixable: false,
  },
  placed: { types: ['TEXT'], layers: (_, found) => found.filter((n) => n.type === 'TEXT') },
  async run(node, ctx, page) {
    if (node.type !== 'TEXT' || ctx.isCanvasLabel(node)) return null;
    // Un texto vacío no se mide. Su contenido, como el tamaño y el peso, se lee solo si hace falta para decidir:
    // casi todos los textos pasan, y en los de las instancias cada lectura es solo de esta regla.
    const empty = () => !ctx.prop<string>(node, 'characters').trim();
    const fills = ctx.prop<readonly Paint[] | symbol>(node, 'fills');
    if (typeof fills === 'symbol') {
      if (!empty()) ctx.skippedContrast++;
      return null;
    }
    const exempt = () => ctx.unpainted(node) || ctx.faded(node);
    const results = await measureModes(node, ctx, 4.5, () => situationKey(node, fills, [], ctx), (modes, met) => measure(node, fills, 'fills', ctx, modes, met), exempt);
    if (!results) {
      if (!empty()) ctx.skippedContrast++;
      return null;
    }

    // Con 4,5:1 en todos los modos pasa sea cual sea su tamaño.
    if (results.every((r) => r.ratio >= 4.5) || empty()) return null;
    const fontSize = ctx.prop<number | symbol>(node, 'fontSize');
    const size = typeof fontSize === 'symbol' ? node.getRangeFontSize(0, 1) : fontSize;
    const px = typeof size === 'number' ? size : 16;
    // El peso solo decide entre 18,66 y 24 px (14 y 18 puntos); fuera de ahí, solo hace falta para el aviso.
    let weightMemo: number | undefined;
    const weight = () => {
      if (weightMemo === undefined) {
        const fontWeight = ctx.prop<number | symbol>(node, 'fontWeight');
        const value = typeof fontWeight === 'symbol' ? node.getRangeFontWeight(0, 1) : fontWeight;
        weightMemo = typeof value === 'number' ? value : 400;
      }
      return weightMemo;
    };
    const large = px >= 24 || (px >= 18.66 && weight() >= 700);
    const min = large ? 3 : 4.5;
    const failing = results.filter((r) => r.ratio < min);
    if (!failing.length || exempt()) return null;
    const { worst, inMode, also } = worstOf(failing, ctx);
    const { bg, ratio } = worst;
    const disabled = ctx.inDisabledState(node);
    const behind = sameBackground();
    const choices = disabled ? [] : await choicesFor(node, 'fills', fills, min, worst.modes, ctx, (paints, modes, met) => measure(node, paints, 'fills', ctx, modes, met, behind));
    const uses = await usesOf([node], ctx);
    if (colorEq(worst.fg, bg.color)) {
      return [
        ctx.finding(node, page, this.meta, ctx.tx({ es: `Texto del mismo color que el fondo${inMode} (sobre ${bg.source})`, en: `Text is the same color as its background${inMode} (on ${bg.source})` }) + also, {
          choices,
          uses,
          problem: { es: `Texto del mismo color que el fondo${inMode}`, en: `Text is the same color as its background${inMode}` },
          detail: ctx.tx({ es: `sobre ${bg.source}`, en: `on ${bg.source}` }) + also,
        }),
      ];
    }
    // WCAG 1.4.3 exime al texto de componentes inactivos; se informa sin penalizar.
    const r = ratioText(ratio, min);
    const hex = toHex(bg.color);
    const bold = weight() >= 700;
    const detail = ctx.tx({
      es: `Contraste ${r}:1${inMode}, mínimo ${min}:1 para ${px} px${bold ? ' negrita' : ''} sobre ${bg.source} (${hex})`,
      en: `Contrast ${r}:1${inMode}, minimum ${min}:1 for ${px} px${bold ? ' bold' : ''} text on ${bg.source} (${hex})`,
    });
    const waived: Text = disabled ? { es: '. Estado deshabilitado: WCAG lo exime', en: '. Disabled state: exempt under WCAG' } : { es: '', en: '' };
    return [
      ctx.finding(node, page, this.meta, detail + ctx.tx(waived) + also, {
        severity: disabled ? 'info' : ratio < min * 0.75 ? 'error' : 'warning',
        choices,
        uses,
        // Los mismos dos colores son un solo problema, sea cual sea el modo, el tamaño del texto y la capa del fondo.
        problem: { es: `Contraste ${r}:1, mínimo ${min}:1 sobre ${hex}${waived.es}`, en: `Contrast ${r}:1, minimum ${min}:1 on ${hex}${waived.en}` },
        detail: ctx.tx({ es: `${px} px${bold ? ' negrita' : ''} sobre ${bg.source}`, en: `${px} px${bold ? ' bold' : ''} on ${bg.source}` }) + inMode + also,
      }),
    ];
  },
};
