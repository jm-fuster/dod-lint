// Las correcciones entre las que elegir en una línea de la lista. La línea puede reunir muchas capas, y no todas admiten las
// mismas: un relleno blanco es de un frame en unas y de un texto en otras, y un radio de 8 haría una píldora de las más bajas.
import type { Finding, FixHint, FixItem } from '../types';

/** Una opción de una línea: lo que pone, y las capas en las que se puede poner. */
export interface Option {
  key: string;
  /** La de la primera capa, para describirla. */
  fix: FixHint;
  to: string;
  /** Lo que cambiaría en alguna de esas capas. */
  changes: string[];
  items: FixItem[];
  layers: number;
}

/** Qué pone una corrección, sin contar la capa ni lo que tenía: la variable, con el paso o el color al que cambia, o el estilo. */
const putBy = (fix: FixHint) => ['variableId' in fix ? fix.variableId : 'styleId' in fix ? fix.styleId : '', 'snapTo' in fix ? fix.snapTo : 'to' in fix ? JSON.stringify(fix.to) : ''].join('|');

/** ¿Se puede corregir desde la lista, sola o eligiendo cómo? */
export const canFix = (f: Finding): boolean => !!f.fix || !!f.choices;

/** ¿Deja la capa distinta? Enlazar una variable o un estilo que vale lo mismo, no. */
export const changesLayer = (fix: FixHint): boolean => ('snapTo' in fix && fix.snapTo !== undefined) || ('to' in fix && !!fix.to) || ('changes' in fix && !!fix.changes);

/** Las opciones de unos hallazgos, juntas las que ponen lo mismo: primero la que sirve en más capas y, si empatan, la más cercana. */
export function optionsOf(findings: readonly Finding[]): Option[] {
  const options = new Map<string, Option>();
  for (const { nodeId, choices = [] } of findings) {
    for (const { fix, to, changes = [] } of choices) {
      const key = putBy(fix);
      let option = options.get(key);
      if (!option) options.set(key, (option = { key, fix, to, changes: [], items: [], layers: 0 }));
      option.items.push({ nodeId, fix });
      option.changes = [...new Set([...option.changes, ...changes])];
    }
  }
  for (const option of options.values()) option.layers = new Set(option.items.map((item) => item.nodeId)).size;
  return [...options.values()].sort((a, b) => b.layers - a.layers);
}

const sameAs = ({ nodeId, fix }: FixItem) => `${nodeId}|${JSON.stringify(fix)}`;

/** Con las correcciones que ha aplicado el sandbox, si un hallazgo está ya corregido, con la suya o con una de las que daba a elegir. */
export function fixedBy(items: readonly FixItem[]): (f: Finding) => boolean {
  const done = new Set(items.map(sameAs));
  const layers = new Set(items.map((item) => item.nodeId));
  return ({ nodeId, fix, choices = [] }) => layers.has(nodeId) && [...(fix ? [fix] : []), ...choices.map((c) => c.fix)].some((own) => done.has(sameAs({ nodeId, fix: own })));
}
