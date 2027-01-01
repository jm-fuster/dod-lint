import type { Check } from './index';
import type { Finding, FixHint } from '../types';
import { OVERRIDE_NOTE, propertyName, round2 } from '../context';
import { listOf } from '../i18n';
import { isPlaceholder } from '../names';
import { textStylesFor } from '../typography';

/** Campos que definen la tipografía: si una instancia sobrescribe alguno en un texto, su estilo se decide ahí. */
const TYPE_FIELDS = ['textStyleId', 'fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing', 'paragraphIndent', 'textCase', 'textDecoration', 'leadingTrim'];
/** Campos que deciden si la caja de texto crece con el contenido. */
const BOX_FIELDS = ['textAutoResize', 'textTruncation'];

/** Las tipografías de unas partes de un texto, sin repetir: «Inter Bold 14, Inter Regular 14». Con más de tres, las primeras. */
function fontsOf(parts: ReadonlyArray<{ fontName: FontName; fontSize: number }>): { names: string; several: boolean } {
  const all = [...new Set(parts.map(({ fontName, fontSize }) => `${fontName.family} ${fontName.style} ${round2(fontSize)}`))];
  return { names: all.slice(0, 3).join(', ') + (all.length > 3 ? '…' : ''), several: all.length > 1 };
}

/** El texto usa estilos o variables tipográficas y no vive en cajas fijas sin truncado. */
export const textCheck: Check = {
  meta: {
    id: 'text',
    category: 'text',
    title: { es: 'Texto con estilo y tamaño correcto', en: 'Text styles and resizing' },
    description: {
      es: 'Textos sin estilo de texto ni variables tipográficas. Si un solo estilo del archivo vale lo mismo, se ofrece aplicarlo; si no, eliges entre los más parecidos. También cajas de tamaño fijo sin truncado, que desbordan si cambia el contenido. En las instancias, solo lo que cambian.',
      en: 'Text without a text style or typography variables. If exactly one style in the file has the same values, applying it is offered; otherwise you choose from the closest ones. Also fixed-size text boxes without truncation, which overflow when the content changes. On instances, only what they change.',
    },
    severity: 'warning',
    fixable: true,
  },
  overrides: [...TYPE_FIELDS, ...BOX_FIELDS],
  async run(node, ctx, page) {
    if (node.type !== 'TEXT' || ctx.isCanvasLabel(node)) return null;
    const out: Finding[] = [];
    // Un texto de instancia hereda del componente: cada parte cuenta si la instancia sobrescribe lo suyo.
    const own = ctx.overridesOf(node);
    const suffix = own ? ctx.tx(OVERRIDE_NOTE) : '';
    const bound = ctx.prop<Record<string, unknown> | undefined>(node, 'boundVariables') ?? {};
    const typographyBound = ['fontSize', 'fontFamily', 'fontStyle', 'fontWeight', 'lineHeight'].some((f) => bound[f]);

    if (!own || TYPE_FIELDS.some((f) => own.has(f))) {
      const textStyleId = ctx.prop<string | symbol>(node, 'textStyleId');
      if (typeof textStyleId === 'symbol') {
        const unstyled = typographyBound ? [] : node.getStyledTextSegments(['textStyleId', 'fontName', 'fontSize']).filter((s) => !s.textStyleId);
        if (unstyled.length) {
          const { names } = fontsOf(unstyled);
          out.push(ctx.finding(node, page, this.meta, ctx.tx({ es: `Parte del texto sin estilo (${names})${suffix}`, en: `Part of the text has no style (${names})${suffix}` }), { what: `part=${names}` }));
        }
      } else if (!textStyleId && !typographyBound) {
        const [fontName, fontSize] = [ctx.prop<TextNode['fontName']>(node, 'fontName'), ctx.prop<TextNode['fontSize']>(node, 'fontSize')];
        const mixed = typeof fontName === 'symbol' || typeof fontSize === 'symbol';
        const { names, several } = fontsOf(mixed ? node.getStyledTextSegments(['fontName', 'fontSize']) : [{ fontName, fontSize }]);
        const { same, near, closest } = await textStylesFor(node, ctx);
        const applying = (style: TextStyle, changes?: string): FixHint => ({ kind: 'apply-style', field: 'textStyleId', styleId: style.id, ...(changes ? { changes } : {}) });
        let choices = same.length ? same.map((style) => ({ fix: applying(style) })) : near.map(({ style, changes, check }) => ({ fix: applying(style, check), changes }));
        // Sin la fuente instalada, Figma no deja aplicar un estilo de texto.
        const missing = choices.length > 0 && ctx.prop<boolean>(node, 'hasMissingFont');
        if (missing) choices = [];
        const fix = same.length === 1 ? choices[0]?.fix : undefined;
        let hint = '';
        if (same.length === 1) {
          const [{ name }] = same;
          if (missing) hint = ctx.tx({ es: ` (coincide con ${name}, pero falta la fuente)`, en: ` (matches ${name}, but the font is missing)` });
          else hint = ctx.tx({ es: ` (coincide con ${name})`, en: ` (matches ${name})` });
        } else if (same.length) {
          const names = listOf(same.map((s) => s.name));
          hint = ctx.tx({ es: ` (${same.length} estilos coinciden: ${names.es})`, en: ` (${same.length} styles match: ${names.en})` });
        } else if (closest) {
          const names = listOf(closest.names);
          const one = closest.names.length === 1;
          hint = ctx.tx({ es: ` (${one ? 'el más cercano es' : 'los más cercanos son'} ${names.es}: ${closest.changes})`, en: ` (closest ${one ? 'is' : 'are'} ${names.en}: ${closest.changes})` });
        }
        const title = several ? ctx.tx({ es: `Varias tipografías sin estilo (${names})`, en: `Several fonts have no style (${names})` }) : ctx.tx({ es: `${names} sin estilo`, en: `${names} has no style` });
        out.push(ctx.finding(node, page, this.meta, `${title}${hint}${suffix}`, { fix, choices, what: `style=${names}` }));
      }
    }

    if ((!own || BOX_FIELDS.some((f) => own.has(f))) && node.textAutoResize === 'NONE' && node.textTruncation === 'DISABLED') {
      const message = ctx.tx({ es: `Caja de texto de tamaño fijo sin truncado: el contenido puede desbordar${suffix}`, en: `Fixed-size text box without truncation: the content can overflow${suffix}` });
      out.push(ctx.finding(node, page, this.meta, message, { severity: 'info', what: 'box' }));
    }
    return out.length ? out : null;
  },
};

/** Texto real de la app como contenido por defecto. */
export const placeholderCheck: Check = {
  meta: {
    id: 'placeholder',
    category: 'text',
    title: { es: 'Contenido real, no de relleno', en: 'Real content, not placeholders' },
    description: {
      es: 'Textos de componentes con un contenido genérico (Text, Label, Button…) o vacíos, y lorem ipsum en cualquier sitio. Si es el valor por defecto de una propiedad de texto, sale como información.',
      en: 'Component text with generic content (Text, Label, Button…) or none, and lorem ipsum anywhere. If it’s the default value of a text property, it’s listed as info.',
    },
    severity: 'warning',
    fixable: false,
  },
  overrides: ['characters'],
  run(node, ctx, page) {
    if (node.type !== 'TEXT' || ctx.isCanvasLabel(node)) return null;
    // El contenido de un texto de instancia es el del componente, salvo que la instancia lo cambie.
    const own = ctx.overridesOf(node);
    if (own && !own.has('characters')) return null;
    const suffix = own ? ctx.tx(OVERRIDE_NOTE) : '';
    const raw = ctx.prop<string>(node, 'characters');
    const t = raw.trim().toLowerCase();
    const shown = raw.trim().length > 40 ? raw.trim().slice(0, 40) + '…' : raw.trim();
    // El valor por defecto de una propiedad de texto lo cambia cada instancia: en Simple Design System eran 197
    // de 199 («Label», «Button», «Value»). Se informa; sin propiedad, el relleno se queda en cada instancia.
    const inside = ctx.insideComponent(node);
    const refs = !own && inside ? ctx.prop<{ characters?: string } | null | undefined>(node, 'componentPropertyReferences') : undefined;
    const prop = refs?.characters ? propertyName(refs.characters) : '';
    const filler = () =>
      prop
        ? ctx.finding(node, page, this.meta, ctx.tx({ es: `Contenido de relleno: "${shown}" (valor por defecto de la propiedad ${prop})`, en: `Placeholder content: "${shown}" (default value of the ${prop} property)` }), {
            severity: 'info',
            problem: { es: 'Contenido de relleno como valor por defecto de una propiedad', en: 'Placeholder content as the default value of a property' },
            detail: `"${shown}"`,
          })
        : ctx.finding(node, page, this.meta, ctx.tx({ es: `Contenido de relleno: "${shown}"${suffix}`, en: `Placeholder content: "${shown}"${suffix}` }), {
            problem: { es: 'Contenido de relleno', en: 'Placeholder content' },
            detail: `"${shown}"`,
          });
    if (t.startsWith('lorem ipsum')) return [filler()];
    // El punto 7 habla del contenido por defecto de los componentes; fuera de ellos un "Button" puede ser un título legítimo.
    if (!inside) return null;
    if (!t) return [ctx.finding(node, page, this.meta, ctx.tx({ es: `Texto vacío${suffix}`, en: `Empty text${suffix}` }), { severity: 'info' })];
    if (isPlaceholder(raw)) return [filler()];
    return null;
  },
};
