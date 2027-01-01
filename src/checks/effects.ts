import type { Check } from './index';
import type { FixHint } from '../types';
import { OVERRIDE_NOTE, colorEq, round2, toHex } from '../context';
import type { AuditContext, RGBA } from '../context';
import { paintsOf, solidRGBA } from './paints';
import { listOf } from '../i18n';
import type { Text } from '../i18n';

/** Lo que se mira: sombras y desenfoques. El ruido, la textura y el cristal no admiten variables. */
const LABEL: Partial<Record<Effect['type'], Text>> = {
  DROP_SHADOW: { es: 'Sombra', en: 'Shadow' },
  INNER_SHADOW: { es: 'Sombra interior', en: 'Inner shadow' },
  LAYER_BLUR: { es: 'Desenfoque', en: 'Blur' },
  BACKGROUND_BLUR: { es: 'Desenfoque de fondo', en: 'Background blur' },
};

type Shadow = DropShadowEffect | InnerShadowEffect;
const isShadow = (e: Effect): e is Shadow => e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW';

/** ¿Se ve? Una sombra transparente o un desenfoque a 0 no cambian nada. */
function shows(e: Effect): boolean {
  if (e.visible === false) return false;
  if (isShadow(e)) return e.color.a > 0.005;
  return Math.max((e as BlurEffect).radius, (e as BlurEffectProgressive).startRadius ?? 0) > 0;
}

/** Los campos con variable. Vienen en el propio efecto, como los de una pintura. */
const aliases = (e: Effect) => Object.entries(('boundVariables' in e && e.boundVariables) || {}).filter((entry): entry is [string, VariableAlias] => !!entry[1]);

/** «Sombra 0 4 12 #000000 25%»: desplazamiento, desenfoque, extensión si la hay y color, como en CSS. */
function describe(e: Effect, label: string): string {
  if (!isShadow(e)) {
    const { startRadius, radius } = e as BlurEffectProgressive;
    return `${label} ${startRadius === undefined ? '' : `${round2(startRadius)}–`}${round2(radius)}`;
  }
  const sizes = [e.offset.x, e.offset.y, e.radius, ...(e.spread ? [e.spread] : [])].map(round2);
  return `${label} ${sizes.join(' ')} ${toHex(e.color)}`;
}

/** Un efecto con sus variables ya resueltas en el modo de la capa; null si alguna no se puede resolver. */
async function valuesOf(effect: Effect, node: SceneNode, ctx: AuditContext): Promise<Record<string, unknown> | null> {
  const out: Record<string, unknown> = { ...effect };
  delete out.boundVariables;
  for (const [field, alias] of aliases(effect)) {
    const v = await ctx.getVariable(alias.id);
    const value = v && (field === 'color' ? ctx.resolveColor(v, node) : ctx.resolveFloat(v, node));
    if (value === null) return null;
    if (field === 'offsetX' || field === 'offsetY') out.offset = { ...(out.offset as Vector), [field === 'offsetX' ? 'x' : 'y']: value };
    else out[field] = value;
  }
  return out;
}

function same(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.01;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
  if ('r' in a && 'r' in b) return colorEq(a as RGBA, b as RGBA);
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]));
}

/**
 * ¿Tapa la capa lo que su sombra pinta detrás de ella? Entonces da igual que la pinte o no: Figma no lo hace en las
 * sombras dibujadas a mano y sí en las que crea un plugin (FlySplit, diciembre de 2026: 16 y 485).
 */
function hidesItsShadow(node: SceneNode): boolean {
  const opaque = (p: Paint) => p.type === 'SOLID' && solidRGBA(p).a > 0.995 && (p.blendMode ?? 'NORMAL') === 'NORMAL';
  const visible = (target: 'fills' | 'strokes') => (paintsOf(node, target) ?? []).filter((p) => p.visible !== false);
  return visible('fills').some(opaque) && visible('strokes').every(opaque);
}

/**
 * ¿Se vería la capa igual con el estilo? Sus efectos tienen que estar escritos a mano del todo y ser los del estilo,
 * en el mismo orden y también los ocultos: aplicarlo los sustituye todos.
 */
export async function matchesStyle(effects: readonly Effect[], style: readonly Effect[], node: SceneNode, ctx: AuditContext): Promise<boolean> {
  if (!effects.length || effects.length !== style.length || effects.some((e) => aliases(e).length)) return false;
  for (let i = 0; i < effects.length; i++) {
    const [own, wanted] = [await valuesOf(effects[i], node, ctx), await valuesOf(style[i], node, ctx)];
    if (!own || !wanted) return false;
    if (own.showShadowBehindNode !== wanted.showShadowBehindNode && hidesItsShadow(node)) own.showShadowBehindNode = wanted.showShadowBehindNode;
    if (!same(own, wanted)) return false;
  }
  return true;
}

/** Ninguna sombra ni desenfoque escrito a mano: la elevación sale de un estilo o de variables. */
export const effectsCheck: Check = {
  meta: {
    id: 'effects',
    category: 'tokens',
    title: { es: 'Sombras y desenfoques con estilo', en: 'Shadows and blurs use styles' },
    description: {
      es: 'Sombras y desenfoques escritos a mano, sin estilo de efecto ni variables. Si un estilo del archivo tiene los mismos valores, se ofrece aplicarlo; si son varios, eliges uno. En las instancias, solo lo que sobrescriben.',
      en: 'Shadows and blurs typed by hand, with no effect style or variables. If a style in the file has the same values, applying it is offered; if several do, you choose one. On instances, only what they override.',
    },
    severity: 'warning',
    fixable: true,
  },
  overrides: ['effects', 'effectStyleId'],
  async run(node, ctx, page) {
    // Un set es el marco que agrupa sus variantes en el lienzo: ninguna instancia hereda su sombra.
    if (!('effects' in node) || node.type === 'COMPONENT_SET' || ctx.isCanvasLabel(node)) return null;
    const own = ctx.overridesOf(node);
    if (own && !own.has('effects') && !own.has('effectStyleId')) return null;
    const effects = ctx.prop<readonly Effect[]>(node, 'effects');
    // Con una variable en algún campo ya sale del sistema, igual que un texto con variables tipográficas.
    const literal = effects.filter((e) => LABEL[e.type] && shows(e) && !aliases(e).length);
    if (!literal.length || ctx.prop<string>(node, 'effectStyleId') || ctx.unpainted(node)) return null;

    const styles: EffectStyle[] = [];
    for (const s of await ctx.effectStyles()) if (await matchesStyle(effects, s.effects, node, ctx)) styles.push(s.style);
    const fixes = styles.map(({ id }): FixHint => ({ kind: 'apply-style', field: 'effectStyleId', styleId: id }));
    const fix = fixes.length === 1 ? fixes[0] : undefined;
    let hint = '';
    if (styles.length === 1) hint = ctx.tx({ es: ` (coincide con ${styles[0].name})`, en: ` (matches ${styles[0].name})` });
    else if (styles.length) {
      const names = listOf(styles.map((s) => s.name));
      hint = ctx.tx({ es: ` (${styles.length} estilos coinciden: ${names.es})`, en: ` (${styles.length} styles match: ${names.en})` });
    }

    const list = literal.map((e) => describe(e, ctx.tx(LABEL[e.type]!)));
    const key = literal.map((e) => describe(e, e.type)).join(', ');
    const what =
      list.length === 1
        ? ctx.tx({ es: `${list[0]} sin estilo`, en: `${list[0]} is hard-coded` })
        : ctx.tx({ es: `${list.length} efectos sin estilo (${list.join(', ')})`, en: `${list.length} effects are hard-coded (${list.join(', ')})` });
    return [ctx.finding(node, page, this.meta, `${what}${hint}${own ? ctx.tx(OVERRIDE_NOTE) : ''}`, { fix, choices: fixes.map((choice) => ({ fix: choice })), what: key })];
  },
};
