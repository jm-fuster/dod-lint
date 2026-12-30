// La Definición de hecho es de cada componente: aquí, sus hallazgos y qué reglas le faltan por cumplir.
import type { CheckId, ComponentInfo, Finding } from './types';

export interface ComponentStatus {
  /** Reglas con algún error o aviso vigente. La información no incumple, como en el veredicto de toda la lista. */
  missing: CheckId[];
  /** Reglas que no se pudieron comprobar en él y que, por lo demás, no tienen nada: no se sabe si se cumplen. */
  unknown: CheckId[];
  /** Reglas que cumple, de las que se pasaron. */
  met: number;
  /** Las cumple todas, y se ha mirado entero. */
  meets: boolean;
}

/**
 * Los hallazgos de cada componente, por su id. Un texto que se repite en instancias de varios componentes es un solo
 * hallazgo en la lista por reglas, pero le falta a cada uno de ellos. Con la clave vacía, lo que no es de ninguno
 * de los auditados: las pantallas, o las capas de un componente que se seleccionaron sueltas.
 */
export function findingsByComponent(findings: Finding[], components: ComponentInfo[]): Map<string, Finding[]> {
  const known = new Set(components.map((c) => c.id));
  const out = new Map<string, Finding[]>();
  const add = (f: Finding) => {
    const id = f.componentId && known.has(f.componentId) ? f.componentId : '';
    const list = out.get(id);
    if (list) list.push(f);
    else out.set(id, [f]);
  };
  for (const f of findings) {
    add(f);
    // Ignorar una capa de instancia la ignora en todas, y el aviso solo se marca en el primero.
    for (const other of f.elsewhere ?? []) add({ ...other, ignored: f.ignored });
  }
  return out;
}

/** Qué le falta a un componente, con todos sus hallazgos (también los ignorados, que no cuentan) y las reglas que se pasaron. */
export function statusOf(component: ComponentInfo, findings: Finding[], rules: CheckId[]): ComponentStatus {
  const failing = new Set(findings.filter((f) => !f.ignored && f.severity !== 'info').map((f) => f.checkId));
  const unchecked = new Set(component.unchecked);
  const missing = rules.filter((id) => failing.has(id));
  const unknown = rules.filter((id) => !failing.has(id) && unchecked.has(id));
  return { missing, unknown, met: rules.length - missing.length - unknown.length, meets: !missing.length && !unknown.length && !component.partial };
}

/**
 * Los componentes tras actualizar la lista: sin los que ya no existen, con el nombre de ahora y con lo que esta vez no
 * se haya podido comprobar. Lo que no se comprobó en la auditoría sigue así: solo se revisan las capas con hallazgos.
 */
export function mergeComponents(old: ComponentInfo[], alive: Array<{ id: string; name: string }>, fresh: ComponentInfo[]): ComponentInfo[] {
  const names = new Map(alive.map((c) => [c.id, c.name]));
  const again = new Map(fresh.map((c) => [c.id, c]));
  return old
    .filter((c) => names.has(c.id))
    .map((c) => {
      const now = again.get(c.id);
      const unchecked = [...new Set([...(c.unchecked ?? []), ...(now?.unchecked ?? [])])];
      return { ...c, name: names.get(c.id)!, ...(unchecked.length ? { unchecked } : {}), ...(c.partial || now?.partial ? { partial: true } : {}) };
    });
}
