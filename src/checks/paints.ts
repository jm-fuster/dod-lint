// Las pinturas de una capa: cuáles tiene, de qué color son y a qué variable o estilo van enlazadas.
import type { AuditContext, RGBA } from '../context';

export type PaintTarget = 'fills' | 'strokes';

export function hasFills(node: BaseNode): node is SceneNode & MinimalFillsMixin {
  return 'fills' in node;
}
export function hasStrokes(node: BaseNode): node is SceneNode & MinimalStrokesMixin {
  return 'strokes' in node;
}

/** Pinturas de un objetivo, o null si son mixtas o el nodo no las tiene. Con `ctx`, se leen una vez por auditoría. */
export function paintsOf(node: SceneNode, target: PaintTarget, ctx?: AuditContext): readonly Paint[] | null {
  if (target === 'fills' ? !hasFills(node) : !hasStrokes(node)) return null;
  const paints = ctx ? ctx.prop<readonly Paint[] | symbol>(node, target) : (node as unknown as Record<PaintTarget, readonly Paint[] | symbol>)[target];
  return typeof paints === 'symbol' ? null : paints;
}

/**
 * Alias de variable de una pintura sólida. Vive en la propia pintura; el array node.boundVariables.fills
 * es una lista compacta que NO va alineada con fills[], así que solo se usa cuando las longitudes coinciden.
 */
export function paintAlias(paint: Paint, node: SceneNode, target: PaintTarget, index: number, total: number, ctx?: AuditContext): VariableAlias | undefined {
  if (paint.type !== 'SOLID') return undefined;
  if (paint.boundVariables?.color) return paint.boundVariables.color;
  const bound = (ctx ? ctx.prop(node, 'boundVariables') : node.boundVariables) as Record<string, unknown> | undefined;
  const nodeBound = bound?.[target] as VariableAlias[] | undefined;
  return nodeBound && nodeBound.length === total ? nodeBound[index] : undefined;
}

export function solidRGBA(paint: SolidPaint): RGBA {
  return { r: paint.color.r, g: paint.color.g, b: paint.color.b, a: paint.opacity ?? 1 };
}

export function styleIdOf(node: SceneNode, target: PaintTarget, ctx?: AuditContext): string {
  if (target === 'fills' ? !hasFills(node) : !hasStrokes(node)) return '';
  const field = target === 'fills' ? 'fillStyleId' : 'strokeStyleId';
  const id = ctx ? ctx.prop<string | symbol>(node, field) : (node as unknown as Record<string, string | symbol>)[field];
  return typeof id === 'symbol' ? 'mixed' : id;
}

/** Las pinturas de una capa, si se ve alguna. Un trazo de grosor 0 no se ve. */
export function shownPaints(node: SceneNode, target: PaintTarget, ctx: AuditContext): readonly Paint[] {
  const paints = paintsOf(node, target, ctx);
  if (!paints?.some((p) => p.visible !== false && (p.opacity ?? 1) > 0.01)) return [];
  return target === 'strokes' && ctx.prop<number | symbol>(node, 'strokeWeight') === 0 ? [] : paints;
}
export const isPainted = (node: SceneNode, ctx: AuditContext) => shownPaints(node, 'fills', ctx).length > 0 || shownPaints(node, 'strokes', ctx).length > 0;
