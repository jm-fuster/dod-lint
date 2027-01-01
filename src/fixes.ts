import type { FixHint } from './types';
import type { AuditContext } from './context';
import { colorEq } from './context';
import { matchesStyle } from './checks/effects';
import { styleIdOf } from './checks/paints';
import { fontIn, textStyleChanges } from './typography';

type PaintTarget = 'fills' | 'strokes';

const RADIUS_FIELDS = ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'];

function getPaints(node: SceneNode, target: PaintTarget): readonly Paint[] | null {
  if (!(target in node)) return null;
  const value = (node as unknown as Record<PaintTarget, readonly Paint[] | symbol>)[target];
  return typeof value === 'symbol' ? null : value;
}

function setPaints(node: SceneNode, target: PaintTarget, paints: Paint[]): void {
  (node as unknown as Record<PaintTarget, Paint[]>)[target] = paints;
}

const sameNumber = (value: unknown, expected: number) => typeof value === 'number' && Math.abs(value - expected) < 0.01;

/** ¿Tiene ya el campo una variable? El radio uniforme cuenta como enlazado si lo está cualquier esquina. */
function isBound(node: SceneNode, field: string): boolean {
  const bound = (node.boundVariables ?? {}) as Record<string, unknown>;
  if (field === 'cornerRadius') return !!bound.cornerRadius || RADIUS_FIELDS.some((f) => bound[f]);
  return !!bound[field];
}

const aliasId = (value: unknown) => (value as VariableAlias | undefined)?.id;

/**
 * ¿Sigue puesta la corrección tal como la dejó applyFix? true si del todo, false si nada, null a medias
 * (unas esquinas del radio sí y otras no). Deshacer la mira antes y después del deshacer de Figma.
 */
export function fixApplied(node: SceneNode | PageNode, fix: FixHint): boolean | null {
  if (fix.kind === 'clear-mode') return node.explicitVariableModes[fix.collectionId] !== fix.modeId;
  if (node.type === 'PAGE') return false;
  const bound = (node.boundVariables ?? {}) as Record<string, unknown>;
  const paint = (target: PaintTarget, index: number) => {
    const p = getPaints(node, target)?.[index];
    return p?.type === 'SOLID' ? p.boundVariables?.color?.id : undefined;
  };
  switch (fix.kind) {
    case 'bind-float': {
      // El radio uniforme se enlaza en las cuatro esquinas, y los lados iguales de un padding, todos a la vez.
      const fields = fix.field === 'cornerRadius' && aliasId(bound.cornerRadius) !== fix.variableId ? RADIUS_FIELDS : fix.fields;
      if (fields) {
        const on = fields.filter((f) => aliasId(bound[f]) === fix.variableId).length;
        return on === fields.length ? true : on === 0 ? false : null;
      }
      return aliasId(bound[fix.field]) === fix.variableId;
    }
    case 'bind-color':
      return paint(fix.target, fix.index) === fix.variableId;
    case 'unbind':
      return aliasId(bound[fix.field]) !== fix.variableId;
    case 'unbind-paint':
      return paint(fix.target, fix.index) !== fix.variableId;
    case 'clear-style':
      return (node as unknown as Record<string, unknown>)[fix.field] !== fix.styleId;
    case 'apply-style':
      return (node as unknown as Record<string, unknown>)[fix.field] === fix.styleId;
  }
}

/**
 * Las fuentes que Figma pide cargadas para una corrección. Solo hacen falta para la tipografía de un texto: sus
 * rellenos, sus trazos y los estilos de los dos se cambian sin ellas.
 */
async function fontsFor(node: BaseNode, fix: FixHint, ctx: AuditContext): Promise<FontName[]> {
  const typographic = fix.kind === 'unbind' || ((fix.kind === 'apply-style' || fix.kind === 'clear-style') && fix.field === 'textStyleId');
  if (node.type !== 'TEXT' || !typographic) return [];
  if (node.hasMissingFont) throw new Error('Fuente no disponible');
  const fonts = node.characters.length
    ? node.getRangeAllFontNames(0, node.characters.length)
    : node.fontName !== figma.mixed
      ? [node.fontName]
      : [];
  const style = fix.kind === 'apply-style' ? await ctx.getStyle(fix.styleId) : null;
  if (style?.type !== 'TEXT') return fonts;
  // Con la fuente en una variable, la que tiene el estilo puede ser la de otro modo: se cargan las dos.
  const inMode = await fontIn(style as TextStyle, node, ctx);
  return [...fonts, (style as TextStyle).fontName, ...(inMode ? [inMode] : [])];
}

async function ensureFonts(node: BaseNode, fix: FixHint, ctx: AuditContext): Promise<void> {
  await Promise.all((await fontsFor(node, fix, ctx)).map((font) => ctx.loadFont(font)));
}

/**
 * Carga las fuentes de toda una tanda antes de empezarla, cada una una vez y todas a la vez. Con Figma tapado, la
 * séptima carga que espera a la anterior no volvía en más de un minuto, y al corregir cinco textos el plugin se
 * quedaba a medias (medido el 31-12-2026).
 */
export async function loadFonts(items: ReadonlyArray<{ node?: BaseNode | null; fix: FixHint }>, ctx: AuditContext): Promise<void> {
  // La que falle no para a las demás: su capa lo vuelve a ver en `applyFix` y cuenta como omitida.
  await Promise.all(items.map(({ node, fix }) => (node ? ensureFonts(node, fix, ctx).catch(() => undefined) : undefined)));
}

/**
 * Quita el modo de una colección que ya no existe, si sigue puesto igual y la colección sigue sin existir.
 * La API pide el objeto de la colección, así que solo se puede si Figma todavía la devuelve por id.
 */
async function clearMode(node: SceneNode | PageNode, fix: Extract<FixHint, { kind: 'clear-mode' }>, ctx: AuditContext): Promise<boolean> {
  if (node.explicitVariableModes[fix.collectionId] !== fix.modeId || ctx.isLocalCollection(fix.collectionId)) return false;
  const collection = await ctx.getCollection(fix.collectionId);
  if (!collection || collection.remote) return false;
  node.clearExplicitVariableModeForCollection(collection);
  return true;
}

/**
 * Aplica una corrección, la única posible o la que se ha elegido. Devuelve true solo si cambió algo.
 * Nunca inventa valores: enlaza variables existentes, aplica un estilo del archivo, ajusta a un paso de la escala
 * declarado en la pista, o quita referencias que ya no resuelven. Antes comprueba que la capa y la variable (o el
 * estilo) siguen como en la auditoría: si algo ha cambiado desde entonces, no toca nada y la corrección cuenta como
 * omitida.
 */
export async function applyFix(node: SceneNode | PageNode, fix: FixHint, ctx: AuditContext): Promise<boolean> {
  if (fix.kind === 'clear-mode') return clearMode(node, fix, ctx);
  // Lo demás solo existe en capas; una página solo lleva modos.
  if (node.type === 'PAGE') return false;
  switch (fix.kind) {
    case 'bind-float': {
      const v = await ctx.getVariable(fix.variableId);
      const fields = fix.fields ?? [fix.field];
      if (!v || fields.some((f) => !(f in node))) return false;
      const target = node as unknown as Record<string, unknown> & { setBoundVariable(field: string, v: Variable | null): void };
      // El mismo número que se auditó, todavía sin variable, y una variable que sigue valiendo lo prometido. Con
      // varios lados, todos: si uno ha cambiado, no se toca ninguno.
      if (fields.some((f) => !sameNumber(target[f], fix.from) || isBound(node, f))) return false;
      const value = ctx.resolveFloat(v, node);
      if (value === null || !sameNumber(value, fix.snapTo ?? fix.from)) return false;
      for (const f of fields) {
        if (fix.snapTo !== undefined) target[f] = fix.snapTo;
        target.setBoundVariable(f, v);
      }
      return true;
    }
    case 'bind-color': {
      const v = await ctx.getVariable(fix.variableId);
      const paints = getPaints(node, fix.target);
      // Un estilo aplicado después manda sobre las pinturas: enlazar la variable lo soltaría.
      if (!v || !paints || styleIdOf(node, fix.target)) return false;
      const p = paints[fix.index];
      if (!p || p.type !== 'SOLID') return false;
      const now = ctx.resolveColor(v, node);
      if (!now) return false;
      if (fix.inMode) {
        // Para seguir sus alias a mano tienen que estar cargados.
        await ctx.modeAxes(node, [v]);
        if (!colorEq(ctx.resolveColorIn(v, node, fix.inMode.modes) ?? now, fix.inMode.color)) return false;
      }
      if ('variableId' in fix.from) {
        // Otra variable en lugar de la que tenía: la pintura sigue en ella, con el color que daba, y la nueva da el mismo o,
        // si se eligió una parecida, el que se dijo.
        if (p.boundVariables?.color?.id !== fix.from.variableId) return false;
        const bound = await ctx.getVariable(fix.from.variableId);
        const was = bound && ctx.resolveColor(bound, node);
        if (!was || (fix.from.color && !colorEq(was, fix.from.color)) || !colorEq(now, fix.to ?? was)) return false;
      } else {
        // Color literal: sigue sin variable y con el mismo color, que es también el de la variable o, si se eligió una
        // parecida, el que se dijo.
        const current = { r: p.color.r, g: p.color.g, b: p.color.b, a: p.opacity ?? 1 };
        if (p.boundVariables?.color || !colorEq(current, fix.from.color) || !colorEq(now, fix.to ?? fix.from.color)) return false;
      }
      const next = [...paints];
      next[fix.index] = figma.variables.setBoundVariableForPaint(p, 'color', v);
      setPaints(node, fix.target, next);
      return true;
    }
    case 'unbind': {
      if (!(fix.field in node)) return false;
      const alias = ((node.boundVariables ?? {}) as Record<string, unknown>)[fix.field] as VariableAlias | undefined;
      // Solo si sigue enlazado a la misma variable y esta sigue sin resolver.
      if (alias?.id !== fix.variableId || !(await ctx.brokenVariable(fix.variableId))) return false;
      await ensureFonts(node, fix, ctx);
      (node as unknown as { setBoundVariable(field: string, v: Variable | null): void }).setBoundVariable(fix.field, null);
      return true;
    }
    case 'unbind-paint': {
      const paints = getPaints(node, fix.target);
      if (!paints) return false;
      const p = paints[fix.index];
      // Solo se toca la pintura que sigue enlazada a la variable rota, y si sigue rota.
      if (!p || p.type !== 'SOLID' || p.boundVariables?.color?.id !== fix.variableId) return false;
      if (!(await ctx.brokenVariable(fix.variableId))) return false;
      const next = [...paints];
      next[fix.index] = figma.variables.setBoundVariableForPaint(p, 'color', null);
      setPaints(node, fix.target, next);
      return true;
    }
    case 'apply-style': {
      const s = await ctx.getStyle(fix.styleId);
      // Ni la capa ni el estilo han cambiado, o siguen valiendo lo mismo: aplicarlo no cambia lo que se ve. Si el estilo es
      // uno parecido, cambia lo que se dijo y nada más.
      if (fix.field === 'textStyleId') {
        if (node.type !== 'TEXT' || node.textStyleId || s?.type !== 'TEXT' || (await textStyleChanges(node, s as TextStyle, ctx)) !== (fix.changes ?? '')) return false;
        await ensureFonts(node, fix, ctx);
        await node.setTextStyleIdAsync(s.id);
        return true;
      }
      if (!('effects' in node) || node.effectStyleId || s?.type !== 'EFFECT') return false;
      if (!(await matchesStyle(node.effects, (s as EffectStyle).effects, node, ctx))) return false;
      await node.setEffectStyleIdAsync(s.id);
      return true;
    }
    case 'clear-style': {
      const n = node as unknown as Record<string, unknown>;
      // Solo si la capa sigue con el mismo estilo y este sigue sin resolver.
      if (n[fix.field] !== fix.styleId || (await ctx.getStyle(fix.styleId))) return false;
      const call = async (name: string) => {
        if (typeof n[name] !== 'function') return false;
        await (n[name] as (id: string) => Promise<void>)('');
        return true;
      };
      switch (fix.field) {
        case 'fillStyleId':
          return call('setFillStyleIdAsync');
        case 'strokeStyleId':
          return call('setStrokeStyleIdAsync');
        case 'textStyleId':
          await ensureFonts(node, fix, ctx);
          return call('setTextStyleIdAsync');
        case 'effectStyleId':
          return call('setEffectStyleIdAsync');
        case 'gridStyleId':
          return call('setGridStyleIdAsync');
      }
      return false;
    }
  }
  return false;
}
