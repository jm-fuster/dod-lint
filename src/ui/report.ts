// Los hallazgos de una regla en el informe, en Markdown y agrupados como en la lista: el mismo valor en muchas capas es
// una línea, con unas cuantas de ellas debajo.
import type { Lang, Text } from '../i18n';
import type { Finding } from '../types';
import { rowsOf } from '../rows';
import type { Row } from '../rows';
import { SEVERITY_LABEL, splitMessage } from './messages';
import { isValue, linesOf, valuesOf } from './values';
import type { Value } from './values';

/** Sitios que se nombran de un valor: dan una idea de dónde está. Para verlos todos está el panel. */
const PLACES = 5;
/** Líneas de una regla, y de cada página si son varias. */
const LINES = 300;

export function reportLines(findings: Finding[], lang: Lang): string[] {
  const tx = (text: Text) => text[lang];
  const num = (n: number) => n.toLocaleString(lang === 'es' ? 'es-ES' : 'en-US');
  const layers = (rows: Row[]) => new Set(rows.flatMap((r) => r.nodeIds)).size;
  const layersText = (n: number) => `${num(n)} ${tx(n === 1 ? { es: 'capa', en: 'layer' } : { es: 'capas', en: 'layers' })}`;
  const severity = (f: Finding) => `[${tx(SEVERITY_LABEL[f.severity])}]`;

  /** Lo que pasa, con todas sus aclaraciones en un paréntesis. */
  const wording = (f: Finding) => {
    const { title, arrow, notes } = splitMessage(f.message);
    return `${title}${arrow ? ` → ${arrow}` : ''}${notes.length ? ` (${notes.join(' · ')})` : ''}`;
  };
  /** Las etiquetas de cada capa: «override», «en 3 instancias». */
  const flags = (f: Finding) => splitMessage(f.message).flags.map((flag) => ` · ${tx(flag.label)}`).join('');
  /** Dónde está una fila. Repetida en varias variantes de un set, en cuántas. */
  const place = ({ finding: f, variants, findings: all }: Row) => {
    const v = variants > 1 ? f.variantOf : undefined;
    const steps = (v ? [v.setName, ...v.layerPath.split(' / ')] : [f.path, f.nodeName]).filter(Boolean);
    const count = v ? tx({ es: `${variants} de ${v.variants} variantes · `, en: `${variants} of ${v.variants} variants · ` }) : '';
    return `${count}${[...steps.slice(0, -1), `**${steps[steps.length - 1]}**`].join(' / ')}${!v && all.length > 1 ? ` ×${all.length}` : ''}`;
  };
  const fixable = ({ fixes, findings: all }: Row) => {
    if (!fixes.length) return all.some((f) => f.choices) ? tx({ es: ' _(corrección a elegir)_', en: ' _(choose the fix)_' }) : '';
    return fixes.length === all.length ? tx({ es: ' _(corregible)_', en: ' _(fixable)_' }) : ` _(${num(fixes.length)} ${tx(fixes.length === 1 ? { es: 'corregible', en: 'fixable' } : { es: 'corregibles', en: 'fixable' })})_`;
  };
  const byPage = (rows: Row[]) => {
    const pages = new Map<string, Row[]>();
    for (const row of rows) {
      const own = pages.get(row.finding.pageId);
      if (own) own.push(row);
      else pages.set(row.finding.pageId, [row]);
    }
    return [...pages.values()];
  };

  const rowLine = (row: Row) => `- ${severity(row.finding)} ${place(row)}: ${wording(row.finding)}${flags(row.finding)}${fixable(row)}`;
  const valueLines = (value: Value) => {
    const pages = byPage(value.rows).sort((a, b) => layers(b) - layers(a));
    const head = `- ${severity(value.finding)} ${wording(value.finding)} · ${layersText(layers(value.rows))}`;
    const example = (row: Row) => `${place(row)}${flags(row.finding)}`;
    if (pages.length === 1) {
      const where = several ? tx({ es: ` en ${value.finding.pageName}`, en: ` on ${value.finding.pageName}` }) : '';
      const left = layers(value.rows.slice(PLACES));
      const more = tx({ es: `  - … y ${layersText(left)} más`, en: `  - … and ${num(left)} more ${left === 1 ? 'layer' : 'layers'}` });
      return [`${head}${where}${fixable(value)}`, ...value.rows.slice(0, PLACES).map((row) => `  - ${example(row)}`), ...(left ? [more] : [])];
    }
    // En varias páginas, cuántas hay en cada una: las primeras capas del valor suelen ser todas de la misma.
    const own = pages.slice(0, PLACES).map((rows) => {
      const n = layers(rows);
      return `  - ${rows[0].finding.pageName}: ${n > 1 ? `${layersText(n)}, ${tx({ es: 'p. ej.', en: 'e.g.' })} ` : ''}${example(rows[0])}`;
    });
    const others = pages.length - PLACES;
    if (others > 0) {
      const left = layers(pages.slice(PLACES).flat());
      own.push(tx({
        es: `  - … y ${layersText(left)} más en ${others === 1 ? 'otra página' : `otras ${num(others)} páginas`}`,
        en: `  - … and ${num(left)} more ${left === 1 ? 'layer' : 'layers'} on ${others === 1 ? 'another page' : `${num(others)} other pages`}`,
      }));
    }
    return [`${head}${tx({ es: ` en ${num(pages.length)} páginas`, en: ` on ${num(pages.length)} pages` })}${fixable(value)}`, ...own];
  };

  const several = new Set(findings.map((f) => f.pageId)).size > 1;
  const rows = rowsOf(findings);
  const list = linesOf(rows, valuesOf(rows), () => false, new Map());
  const out: string[] = [];
  /** Un bloque de líneas, con un tope: con miles, el informe no se podía pegar en ningún sitio. */
  const block = (title: string | null, items: string[][]) => {
    if (!items.length) return;
    if (title) out.push(`**${title}**`);
    out.push(...items.slice(0, LINES).flat());
    if (items.length > LINES) out.push(tx({ es: `- … y ${num(items.length - LINES)} más`, en: `- … and ${num(items.length - LINES)} more` }));
    out.push('');
  };
  const single = list.filter((line): line is Row => !isValue(line));
  const values = list.filter(isValue).map(valueLines);
  if (!several) block(null, [...values, ...single.map((row) => [rowLine(row)])]);
  else {
    block(null, values);
    for (const own of byPage(single)) block(own[0].finding.pageName, own.map((row) => [rowLine(row)]));
  }
  return out;
}
