// El mismo valor en muchas capas («Radio 6 fuera de escala» en 392) va en una sola línea de la lista, que se
// despliega en sus capas. En FlySplit, las 1.776 filas de espaciado eran 72 valores distintos (30-12-2026).
import type { CheckId, Finding } from '../types';
import type { Row } from '../rows';
import { splitMessage } from './messages';

/** Una fila que reúne las de varias capas con el mismo resultado: se corrige, se ignora y se selecciona como una. */
export interface Value extends Row {
  rows: Row[];
}

/** Con menos, sus filas ocupan casi lo mismo y dicen además dónde está cada una. */
export const MIN_ROWS = 3;

/**
 * Las reglas en las que el mismo mensaje pide el mismo arreglo. En las demás («Sin descripción», «Frame con 2 hijos
 * sin auto layout») cada capa se resuelve por su lado, y lo que hace falta ver es cuáles son.
 */
const BY_VALUE: ReadonlySet<CheckId> = new Set<CheckId>(['color', 'primitive', 'spacing', 'effects', 'text', 'placeholder', 'contrast', 'graphics', 'broken', 'detached']);

/** Lo que dice el mensaje, sin las etiquetas de cada capa («override», «en 3 instancias»). */
export function saidBy(f: Finding): string {
  const { title, notes, arrow } = splitMessage(f.message);
  return [title, ...notes, ...(arrow ? [`→ ${arrow}`] : [])].join('|');
}
const valueKeyOf = ({ finding: f }: Row) => `value|${f.checkId}|${f.severity}|${saidBy(f)}`;

/** Los valores de una regla, con sus filas en el orden de la lista. `prefix` distingue el mismo valor en dos listas. */
export function valuesOf(rows: Row[], prefix = ''): Value[] {
  const byKey = new Map<string, Row[]>();
  for (const row of rows) {
    if (!BY_VALUE.has(row.finding.checkId)) continue;
    const key = prefix + valueKeyOf(row);
    const list = byKey.get(key);
    if (list) list.push(row);
    else byKey.set(key, [row]);
  }
  return [...byKey].map(([key, own]) => ({
    key,
    finding: own[0].finding,
    findings: own.flatMap((r) => r.findings),
    nodeIds: [...new Set(own.flatMap((r) => r.nodeIds))],
    fixes: own.flatMap((r) => r.fixes),
    variants: 1,
    rows: own,
  }));
}

/**
 * Lo que se pinta de una regla: primero los valores que se repiten, de más a menos, y después las filas sueltas.
 * Un valor abierto sigue siéndolo aunque le queden menos filas, y conserva su sitio (`sizes`: lo más que ha llegado
 * a tener cada uno desde la auditoría), para que corregirlas de una en una no mueva la lista.
 */
export function linesOf(rows: Row[], values: Value[], isOpen: (key: string) => boolean, sizes: Map<string, number>): Array<Value | Row> {
  const repeated = values.filter((v) => v.rows.length >= MIN_ROWS || isOpen(v.key));
  if (!repeated.length) return rows;
  for (const v of repeated) sizes.set(v.key, Math.max(sizes.get(v.key) ?? 0, v.rows.length));
  repeated.sort((a, b) => sizes.get(b.key)! - sizes.get(a.key)!);
  const inside = new Set(repeated.flatMap((v) => v.rows));
  return [...repeated, ...rows.filter((r) => !inside.has(r))];
}

export const isValue = (line: Value | Row): line is Value => 'rows' in line;
