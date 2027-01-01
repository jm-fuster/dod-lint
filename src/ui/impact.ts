// La vista por impacto: los problemas de todas las reglas en una sola lista, de los que están en más capas a los que están
// en menos. Un problema reúne los casos de una misma causa: el mismo valor, la misma variable borrada, lo que no tiene
// descripción. En FlySplit, los 3.258 errores y avisos eran 177, y los 10 primeros reunían el 44 % (31-12-2026).
import type { Finding } from '../types';
import { rowsOf } from '../rows';
import { WORST, splitMessage } from './messages';
import { saidBy } from './values';
import type { Value } from './values';

/**
 * Un problema. Sus filas son capas: con las cuatro esquinas de una enlazadas a la misma variable borrada, sale una vez. Sus
 * `nodeIds` son todas las capas en las que está, también las de otras instancias con el mismo resultado.
 */
export interface Problem extends Value {
  said: { title: string; notes: string[]; arrow?: string };
  /** Sus hallazgos no dicen todos lo mismo: el título es lo que tienen en común, y cada fila lleva lo suyo (`detailOf`). */
  differ: boolean;
}

/**
 * Los problemas de unos hallazgos, en orden. Con las mismas capas, primero lo más grave y, después, lo que se corrige solo.
 * `sizes` guarda lo más que ha tenido cada uno, que es lo que da su sitio: corregir sus capas de una en una no mueve la lista.
 */
export function problemsOf(findings: Finding[], sizes: Map<string, number>): Problem[] {
  // Con miles de hallazgos, los mensajes distintos son unos cientos.
  const sayings = new Map<string, string>();
  const said = (f: Finding) => {
    let text = sayings.get(f.message);
    if (text === undefined) sayings.set(f.message, (text = saidBy(f)));
    return text;
  };
  const byKey = new Map<string, Finding[]>();
  for (const f of findings) {
    const key = `impact|${f.checkId}|${f.severity}|${f.problem?.title ?? said(f)}`;
    const own = byKey.get(key);
    if (own) own.push(f);
    else byKey.set(key, [f]);
  }
  const problems = [...byKey].map(([key, own]): Problem => {
    const [finding] = own;
    const nodeIds = [...new Set(own.flatMap((f) => [f.nodeId, ...(f.alsoAt ?? [])]))];
    sizes.set(key, Math.max(sizes.get(key) ?? 0, nodeIds.length));
    const common = own.find((f) => f.problem)?.problem;
    const differ = !!common && own.some((f) => said(f) !== said(finding));
    return {
      key,
      finding,
      findings: own,
      nodeIds,
      fixes: own.flatMap((f) => (f.fix ? [{ nodeId: f.nodeId, fix: f.fix }] : [])),
      variants: 1,
      rows: rowsOf(own, ({ nodeId, variantOf: v }) => `${key}|${v ? `set:${v.setId}|${v.layerPath}` : nodeId}`),
      said: differ ? { title: common.title, notes: [] } : splitMessage(finding.message),
      differ,
    };
  });
  const fixable = (p: Problem) => (p.fixes.length ? 2 : Number(p.findings.some((f) => f.choices)));
  return problems.sort((a, b) => sizes.get(b.key)! - sizes.get(a.key)! || WORST[a.finding.severity] - WORST[b.finding.severity] || fixable(b) - fixable(a));
}

/** Lo propio de una fila en un problema cuyas capas no dicen todas lo mismo: «State: Hover», «16 px sobre Card». */
export const detailOf = (findings: Finding[]): string => [...new Set(findings.flatMap((f) => f.problem?.detail || []))].join(' · ');

/** Qué parte de los hallazgos reúnen los `n` primeros problemas, en tanto por ciento. */
export function shareOf(problems: Problem[], n: number): number {
  const count = (list: Problem[]) => list.reduce((sum, p) => sum + p.findings.length, 0);
  return Math.round((100 * count(problems.slice(0, n))) / count(problems));
}
