import type { Check } from './index';
import type { Finding, FixHint } from '../types';
import { AuditContext, OVERRIDE_NOTE, RGBA, colorEq, toHex } from '../context';
import type { ColorScope, ColorUse, NearColor } from '../context';
import { listOf } from '../i18n';
import type { Text } from '../i18n';
import type { ColorPart } from '../names';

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

const FRAMES = new Set<string>(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SLOT']);
/** Lo que se dibuja o se importa de un SVG. Un rectángulo o un círculo sueltos son una caja, una línea o un punto. */
export const DRAWN = new Set<string>(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON']);
/** Lo que mide un icono por su lado más largo, como mucho. */
export const ICON_MAX = 64;
/** Con una de estas fuentes, un texto es un icono. */
const ICON_FONT = /icon|symbol|glyph|awesome/i;

/** Qué se pinta, si se sabe. Un rectángulo relleno puede ser un fondo, una línea o parte de un icono. */
function partOf(node: SceneNode, target: PaintTarget, ctx: AuditContext): ColorPart | undefined {
  if (node.type === 'TEXT') {
    const font = ctx.prop<FontName | symbol>(node, 'fontName');
    return target === 'strokes' ? undefined : typeof font === 'object' && ICON_FONT.test(font.family) ? 'icon' : 'text';
  }
  if (DRAWN.has(node.type)) {
    const box = ctx.prop<Rect | null>(node, 'absoluteBoundingBox');
    return box && Math.max(box.width, box.height) <= ICON_MAX ? 'icon' : undefined;
  }
  if (target === 'strokes') return 'border';
  return FRAMES.has(node.type) ? 'surface' : undefined;
}

/** Para qué es una pintura: el relleno de un frame, de una forma o de un texto, o un trazo, y qué pinta. */
export function colorUse(node: SceneNode, target: PaintTarget, ctx: AuditContext): ColorUse {
  const fill = node.type === 'TEXT' ? 'TEXT_FILL' : FRAMES.has(node.type) ? 'FRAME_FILL' : 'SHAPE_FILL';
  return { scope: target === 'strokes' ? 'STROKE_COLOR' : fill, part: partOf(node, target, ctx) };
}

const SCOPE: Record<ColorScope, Text> = {
  FRAME_FILL: { es: 'los rellenos de frame', en: 'frame fills' },
  SHAPE_FILL: { es: 'los rellenos de forma', en: 'shape fills' },
  TEXT_FILL: { es: 'los rellenos de texto', en: 'text fills' },
  STROKE_COLOR: { es: 'los trazos', en: 'strokes' },
};
const PART: Record<ColorPart, Text> = {
  text: { es: 'textos', en: 'text' },
  icon: { es: 'iconos', en: 'icons' },
  border: { es: 'bordes', en: 'borders' },
  surface: { es: 'fondos', en: 'backgrounds' },
};

/** De las que coinciden y no se eligen solas, las que cubren el uso por tener todos los ámbitos. */
const generic = (vars: Variable[], use: ColorUse, ctx: AuditContext) => vars.filter((v) => ctx.colorRank(v, use) === 1);
/** Y las que lo cubren, pero por su nombre son de otra cosa. */
const misnamed = (vars: Variable[], use: ColorUse, ctx: AuditContext) => vars.filter((v) => ctx.colorRank(v, use) === 2);

/** Una de las que coinciden cuando ninguna sirve, y por qué no: por su nombre o por su ámbito. */
function unfit(vars: Variable[], use: ColorUse, ctx: AuditContext): { name: string; why: Text } {
  const [other] = misnamed(vars, use, ctx);
  if (!other) return { name: ctx.varName(vars[0]), why: { es: `su ámbito no cubre ${SCOPE[use.scope].es}`, en: `its scope doesn’t cover ${SCOPE[use.scope].en}` } };
  return { name: ctx.varName(other), why: { es: `por su nombre no es para ${PART[use.part!].es}`, en: `its name says it’s not for ${PART[use.part!].en}` } };
}

/**
 * Entre qué elegir: las que dan ese color y sirven. Sin ninguna, las más parecidas, con el que quedaría, y al final las que
 * lo dan y por su nombre son de otra cosa.
 */
function choicesOf(same: Variable[], near: readonly NearColor[], others: Variable[], bindTo: (v: Variable, to?: RGBA) => FixHint, ctx: AuditContext) {
  if (same.length) return same.map((v) => ({ fix: bindTo(v) }));
  const kept = near.length ? [ctx.tx({ es: 'mismo color', en: 'same color' })] : [];
  return [...near.map(({ variable, color }) => ({ fix: bindTo(variable, color), changes: [toHex(color)] })), ...others.map((v) => ({ fix: bindTo(v), changes: kept }))];
}

const STYLE_FIELD: Record<PaintTarget, string> = { fills: 'fillStyleId', strokes: 'strokeStyleId' };
/** Campos sobrescritos que miran las reglas de color en las capas de una instancia. */
const PAINT_FIELDS = ['fills', 'strokes', 'fillStyleId', 'strokeStyleId'];

/**
 * Objetivos que hay que mirar en un nodo: todos, o solo los sobrescritos si hereda del componente (una
 * instancia o una capa suya). Soltar el estilo también sobrescribe la pintura.
 */
function targetsFor(node: SceneNode, ctx: AuditContext): { targets: PaintTarget[]; suffix: string } | null {
  // Un set es el marco que agrupa sus variantes en el lienzo: ninguna instancia hereda su relleno ni su trazo
  // (el borde morado discontinuo, #9747FF, lo pone Figma; 141 avisos en un sistema de pruebas).
  if (node.type === 'SECTION' || node.type === 'SLICE' || node.type === 'COMPONENT_SET' || ctx.isCanvasLabel(node)) return null;
  const own = ctx.overridesOf(node);
  if (!own) return { targets: ['fills', 'strokes'], suffix: '' };
  const targets = (['fills', 'strokes'] as PaintTarget[]).filter((t) => own.has(t) || own.has(STYLE_FIELD[t]));
  return targets.length ? { targets, suffix: ctx.tx(OVERRIDE_NOTE) } : null;
}

const LABEL: Record<PaintTarget, Text> = { fills: { es: 'Relleno', en: 'Fill' }, strokes: { es: 'Trazo', en: 'Stroke' } };

/** Ningún color escrito a mano; todo relleno o trazo va a variable o estilo. */
export const colorCheck: Check = {
  meta: {
    id: 'color',
    category: 'tokens',
    title: { es: 'Colores con token', en: 'Colors use tokens' },
    description: {
      es: 'Rellenos y trazos con un color escrito a mano, sin variable ni estilo. Si una sola variable semántica vale lo mismo y sirve para eso, por su ámbito y por su nombre, se ofrece enlazarla; si no, eliges entre las que valen lo mismo o las más parecidas. En las instancias, solo lo que sobrescriben.',
      en: 'Fills and strokes with a hand-typed color and no variable or style. If exactly one semantic variable has that color, and its scope and name fit that use, binding it is offered; otherwise you choose from those with the same color or the closest ones. On instances, only what they override.',
    },
    severity: 'error',
    fixable: true,
  },
  overrides: PAINT_FIELDS,
  run(node, ctx, page) {
    const scope = targetsFor(node, ctx);
    if (!scope) return null;
    const out: Finding[] = [];

    if (node.type === 'TEXT' && ctx.prop(node, 'fills') === figma.mixed && scope.targets.includes('fills')) {
      const segments = node.getStyledTextSegments(['fills', 'fillStyleId']);
      let literal = 0;
      for (const seg of segments) {
        if (seg.fillStyleId) continue;
        for (const p of seg.fills) {
          if (p.type !== 'SOLID' || p.visible === false) continue;
          if (!p.boundVariables?.color) literal++;
        }
      }
      if (literal) {
        const one = literal === 1;
        const message = ctx.tx({
          es: `Texto con ${literal} ${one ? 'segmento' : 'segmentos'} de color literal${scope.suffix}`,
          en: `Text with ${literal} hard-coded color ${one ? 'segment' : 'segments'}${scope.suffix}`,
        });
        out.push(ctx.finding(node, page, this.meta, message, { what: 'fills=segments', problem: { es: 'Texto con segmentos de color literal', en: 'Text with hard-coded color segments' } }));
      }
      scope.targets = scope.targets.filter((t) => t !== 'fills');
    }

    for (const target of scope.targets) {
      const paints = paintsOf(node, target, ctx);
      if (!paints || !paints.length) continue;
      if (styleIdOf(node, target, ctx)) continue;
      paints.forEach((paint, index) => {
        if (paint.visible === false) return;
        if (paint.type === 'SOLID') {
          if (paintAlias(paint, node, target, index, paints.length, ctx)) return;
          const rgba = solidRGBA(paint);
          const use = colorUse(node, target, ctx);
          const { preferred, others } = ctx.semanticColorMatches(node, rgba, use);
          const n = preferred.length;
          const bindTo = (v: Variable, to?: RGBA): FixHint => ({ kind: 'bind-color', target, index, variableId: v.id, from: { color: rgba }, ...(to ? { to } : {}) });
          const fix = n === 1 ? bindTo(preferred[0]) : undefined;
          // Empate: varias valen, o la única que vale es genérica y otras coincidencias son de otra cosa.
          const tied = n ? preferred : generic(others, use, ctx);
          const tie = n !== 1 && tied.length > 0;
          const near = tied.length ? [] : ctx.nearestColors(node, rgba, use);
          const choices = choicesOf(tied, near, misnamed(others, use, ctx), bindTo, ctx);
          let hint = '';
          if (n === 1) {
            const name = ctx.varName(preferred[0]);
            hint = ctx.tx({ es: ` (coincide con ${name})`, en: ` (matches ${name})` });
          }
          else if (tie) {
            const count = n || others.length;
            hint = ctx.tx({ es: ` (${count} variables coinciden)`, en: ` (${count} variables match)` });
          } else if (others.length) {
            const { name, why } = unfit(others, use, ctx);
            hint = ctx.tx({ es: ` (${name} coincide, pero ${why.es})`, en: ` (${name} matches, but ${why.en})` });
          } else if (near.length) {
            const [{ color }] = near;
            const closest = near.filter((c) => colorEq(c.color, color)).map((c) => ctx.varName(c.variable));
            const names = listOf(closest);
            const one = closest.length === 1;
            hint = ctx.tx({ es: ` (${one ? 'el más cercano es' : 'los más cercanos son'} ${names.es}: ${toHex(color)})`, en: ` (closest ${one ? 'is' : 'are'} ${names.en}: ${toHex(color)})` });
          }
          const label = ctx.tx(LABEL[target]);
          const hex = toHex(rgba);
          out.push(ctx.finding(node, page, this.meta, ctx.tx({ es: `${label} ${hex} sin token${hint}${scope.suffix}`, en: `${label} ${hex} is hard-coded${hint}${scope.suffix}` }), { fix, choices, what: `${target}=${hex}` }));
        } else if (paint.type.startsWith('GRADIENT')) {
          const g = paint as GradientPaint;
          const unbound = g.gradientStops.filter((s) => !s.boundVariables?.color).length;
          if (!unbound) return;
          const message = ctx.tx({
            es: `${LABEL[target].es} degradado con ${unbound} ${unbound === 1 ? 'parada' : 'paradas'} sin token${scope.suffix}`,
            en: `Gradient ${LABEL[target].en.toLowerCase()} with ${unbound} hard-coded ${unbound === 1 ? 'stop' : 'stops'}${scope.suffix}`,
          });
          const problem = { es: `${LABEL[target].es} degradado con paradas sin token`, en: `Gradient ${LABEL[target].en.toLowerCase()} with hard-coded stops` };
          out.push(ctx.finding(node, page, this.meta, message, { severity: 'info', what: `${target}=gradient`, problem }));
        }
      });
    }
    return out.length && !ctx.unpainted(node) ? out : null;
  },
};

/** Los consumidores usan la capa semántica, nunca una primitiva directamente. */
export const primitiveCheck: Check = {
  meta: {
    id: 'primitive',
    category: 'tokens',
    title: { es: 'Semántica, no primitivas', en: 'Semantic tokens, not primitives' },
    description: {
      es: 'Rellenos y trazos enlazados directamente a una primitiva. Si una sola variable semántica apunta a ella y sirve para eso, por su ámbito y por su nombre, se ofrece cambiarla; si no, eliges entre las que apuntan a ella o las de color más parecido. En las instancias, solo lo que sobrescriben. Las muestras de una paleta no cuentan.',
      en: 'Fills and strokes bound straight to a primitive. If exactly one semantic variable points to it, and its scope and name fit that use, rebinding is offered; otherwise you choose from those that point to it or the closest in color. On instances, only what they override. Palette swatches don’t count.',
    },
    severity: 'warning',
    fixable: true,
  },
  overrides: PAINT_FIELDS,
  async run(node, ctx, page) {
    if (!ctx.primitiveIds.size) return null;
    const scope = targetsFor(node, ctx);
    if (!scope) return null;
    const out: Finding[] = [];

    if (node.type === 'TEXT' && ctx.prop(node, 'fills') === figma.mixed && scope.targets.includes('fills')) {
      const segments = node.getStyledTextSegments(['fills']);
      const seen = new Set<string>();
      for (const seg of segments) {
        for (const p of seg.fills) {
          const alias = p.type === 'SOLID' ? p.boundVariables?.color : undefined;
          if (!alias || seen.has(alias.id)) continue;
          seen.add(alias.id);
          const v = await ctx.getVariable(alias.id);
          if (v && ctx.isPrimitiveVar(v) && !ctx.documents(node, v)) {
            const name = ctx.varName(v);
            const message = ctx.tx({ es: `Segmento de texto enlazado a la primitiva ${name}${scope.suffix}`, en: `Text segment bound to the primitive ${name}${scope.suffix}` });
            out.push(ctx.finding(node, page, this.meta, message, { what: `segment=${v.id}` }));
          }
        }
      }
      scope.targets = scope.targets.filter((t) => t !== 'fills');
    }

    for (const target of scope.targets) {
      const paints = paintsOf(node, target, ctx);
      if (!paints) continue;
      for (let index = 0; index < paints.length; index++) {
        const p = paints[index];
        if (p.visible === false) continue;
        const alias = paintAlias(p, node, target, index, paints.length, ctx);
        if (!alias) continue;
        const v = await ctx.getVariable(alias.id);
        if (!v || !ctx.isPrimitiveVar(v)) continue;
        // La muestra de una paleta enseña la primitiva que nombra.
        if (ctx.documents(node, v)) continue;
        const use = colorUse(node, target, ctx);
        const { direct, preferred, others } = ctx.rebindTargets(v.id, node, use);
        const n = preferred.length;
        // Con un estilo, la pintura es la del estilo: enlazar una variable en la capa lo soltaría.
        const styled = !!styleIdOf(node, target, ctx);
        const was = ctx.resolveColor(v, node);
        const bindTo = (sem: Variable, to?: RGBA): FixHint => ({ kind: 'bind-color', target, index, variableId: sem.id, from: { variableId: v.id, ...(to && was ? { color: was } : {}) }, ...(to ? { to } : {}) });
        const fix = n === 1 && !styled ? bindTo(preferred[0]) : undefined;
        const tied = n ? preferred : generic(others, use, ctx);
        const tie = n !== 1 && tied.length > 0;
        const near = styled || tied.length || !was ? [] : ctx.nearestColors(node, was, use);
        const choices = styled ? [] : choicesOf(tied, near, misnamed(others, use, ctx), bindTo, ctx);
        let hint: string;
        if (n === 1) hint = ` → ${ctx.varName(preferred[0])}`;
        else if (tie) {
          const count = n || others.length;
          hint = ctx.tx({ es: ` (${count} semánticas la usan)`, en: ` (${count} semantic variables use it)` });
        } else if (others.length) {
          const { name, why } = unfit(others, use, ctx);
          hint = ctx.tx({ es: ` (${name} la usa, pero ${why.es})`, en: ` (${name} uses it, but ${why.en})` });
        } else if (direct.length) hint = ctx.tx({ es: ' (ninguna semántica la usa en este modo)', en: ' (no semantic variable uses it in this mode)' });
        else hint = ctx.tx({ es: ' (ninguna semántica la usa)', en: ' (no semantic variable uses it)' });
        if (styled) hint += ctx.tx({ es: ' (del estilo)', en: ' (from its style)' });
        const label = ctx.tx(LABEL[target]);
        const name = ctx.varName(v);
        out.push(ctx.finding(node, page, this.meta, ctx.tx({ es: `${label} enlazado a la primitiva ${name}${hint}${scope.suffix}`, en: `${label} bound to the primitive ${name}${hint}${scope.suffix}` }), { fix, choices, what: `${target}=${v.id}` }));
      }
    }
    return out.length && !ctx.unpainted(node) ? out : null;
  },
};
