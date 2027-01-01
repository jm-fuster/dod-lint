// Qué capas son un icono. Lo miran la regla de su contraste y las de color, que a un icono no le ponen la variable de un borde.
import type { AuditContext } from '../context';
import { ART_NAME, SELECTION_NAME, STRUCTURAL_GLYPH, named } from '../names';
import { VECTORISH } from './layout';
import { isPainted, shownPaints } from './paints';
import type { PaintTarget } from './paints';

/** Lo que se dibuja o se importa de un SVG. Un rectángulo o un círculo sueltos son una caja, una línea o un punto. */
export const DRAWN = new Set<string>(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON']);
/** Lo que mide un icono por su lado más largo, como mucho. */
const ICON_MAX = 64;
/** Y por el más corto, como poco: menos es una línea. */
const ICON_MIN = 6;
/** Con más formas que estas, es una ilustración. */
const MAX_SHAPES = 24;

const BOXES = new Set<string>(['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT']);
/** Lo que puede ser un icono o delimitar un control. */
export const SHOWN = new Set<string>([...BOXES, ...VECTORISH]);

type Box = SceneNode & ChildrenMixin;
export const isBox = (node: BaseNode): node is Box => BOXES.has(node.type);

/** Las formas de cada capa que solo tiene formas, una vez por auditoría; null si tiene algo más. */
const memos = new WeakMap<AuditContext, Map<string, readonly SceneNode[] | null>>();

/** Los hijos que se ven. Los ocultos de una instancia no los da Figma, salvo que se auditen las capas ocultas. */
export function shownKids(box: Box, ctx: AuditContext): SceneNode[] {
  return ctx.childrenOf(box).filter((k) => (k.id.startsWith('I') && !ctx.settings.includeHidden) || ctx.prop<boolean>(k, 'visible'));
}

/** Las formas que hay en una capa, si no hay otra cosa y no son demasiadas. Las máscaras no se ven. */
function shapesOf(node: SceneNode, ctx: AuditContext): readonly SceneNode[] | null {
  if (VECTORISH.has(node.type)) return [node];
  if (!isBox(node)) return null;
  let memo = memos.get(ctx);
  if (!memo) memos.set(ctx, (memo = new Map()));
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

const boxOf = (node: SceneNode, ctx: AuditContext) => ctx.prop<Rect | null>(node, 'absoluteBoundingBox');

function isIconSized(node: SceneNode, ctx: AuditContext): boolean {
  const box = boxOf(node, ctx);
  return !!box && Math.max(box.width, box.height) <= ICON_MAX && Math.min(box.width, box.height) >= ICON_MIN;
}

/**
 * El icono al que pertenece una forma: la instancia o el componente más cercano que solo tiene formas o, si no hay,
 * el marco o el grupo más alto que solo tiene formas. Una suelta solo cuenta si su nombre dice que es un icono:
 * si no, puede ser un adorno, el pico de un globo o un tramo de una gráfica.
 */
export function iconOf(shape: SceneNode, ctx: AuditContext): SceneNode | null {
  let icon: SceneNode | null = null;
  for (let cur = ctx.parentOf(shape); cur && isBox(cur); cur = ctx.parentOf(cur)) {
    if (!shapesOf(cur, ctx) || !isIconSized(cur, ctx)) break;
    icon = cur;
    if (cur.type === 'INSTANCE' || cur.type === 'COMPONENT' || isPainted(cur, ctx)) break;
  }
  if (icon) return icon;
  const name = ctx.prop<string>(shape, 'name');
  return (named(ART_NAME, name) || named(STRUCTURAL_GLYPH, name)) && isIconSized(shape, ctx) ? shape : null;
}

/** Las formas de una capa, si es un icono. */
export function iconShapes(node: SceneNode, ctx: AuditContext): readonly SceneNode[] | null {
  // De una instancia no hace falta leer lo de dentro si es grande; de un marco, sus hijos ya se han leído.
  if ((node.type === 'INSTANCE' || node.type === 'COMPONENT') && !isIconSized(node, ctx)) return null;
  const shapes = shapesOf(node, ctx);
  const drawn = shapes?.find((s) => DRAWN.has(s.type));
  return drawn && iconOf(drawn, ctx)?.id === node.id ? shapes : null;
}

export type Control = InstanceNode | ComponentNode;

/** La instancia o el componente más cercano al que pertenece una capa, ella incluida. */
export function ownerOf(node: SceneNode, ctx: AuditContext): Control | null {
  let cur: BaseNode | null = node;
  while (cur && cur.type !== 'INSTANCE' && cur.type !== 'COMPONENT') cur = SHOWN.has(cur.type) ? ctx.parentOf(cur) : null;
  return cur;
}

/** El nombre de un control: el de la instancia o, en una variante, el de su set (el suyo dice sus propiedades). */
export function controlName(node: Control, ctx: AuditContext): string {
  const parent = node.type === 'COMPONENT' ? ctx.parentOf(node) : null;
  return ctx.prop<string>(parent?.type === 'COMPONENT_SET' ? parent : node, 'name');
}

/**
 * ¿Es de un icono esta pintura de una forma? La de un trazado pequeño, sí, aunque esté suelto. La de otra forma, si está en un
 * icono: el trazo de la lente de una lupa es del icono, no de un borde. El relleno de un círculo es el fondo sobre el que va
 * el icono, y el trazo de un cuadrado en una casilla, su recuadro.
 */
export function paintsIcon(shape: SceneNode, target: PaintTarget, ctx: AuditContext): boolean {
  if (shape.type === 'VECTOR' || shape.type === 'BOOLEAN_OPERATION') {
    const box = boxOf(shape, ctx);
    return !!box && Math.max(box.width, box.height) <= ICON_MAX;
  }
  const icon = iconOf(shape, ctx);
  if (!icon || DRAWN.has(shape.type)) return !!icon;
  if (target === 'fills' || shownPaints(shape, 'fills', ctx).length) return false;
  const owner = ownerOf(shape, ctx);
  if (owner && named(SELECTION_NAME, controlName(owner, ctx))) return false;
  return shapesOf(icon, ctx)!.some((s) => DRAWN.has(s.type)) || named(ART_NAME, ctx.prop<string>(icon, 'name'));
}
