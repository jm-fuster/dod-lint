// Revisar de nuevo: qué capas mirar otra vez, tras editarlas a mano o tras corregir algo, y cómo encajar lo nuevo en la lista.
import type { Finding, FixHint, FixItem, RecheckTarget } from './types';
import { isPlacedKey, sourceIdOf } from './ignore';

/** La capa que hay que volver a mirar para saber si un hallazgo sigue: la suya, o aquella en la que se pasó la regla. */
export const homeOf = (f: Finding): string => f.checkedOn ?? f.nodeId;
/** Y las demás que daban su mismo resultado. */
const homesOf = (f: Finding): string[] => [homeOf(f), ...(f.alsoAt ?? [])];

/**
 * Cada capa con hallazgos, una vez. Un texto, un icono o un borde de una instancia se revisa como en la auditoría,
 * solo por contraste, y con las demás instancias que daban su mismo resultado; una capa sobrescrita en una
 * instancia, solo por lo sobrescrito; una instancia con capas sueltas, entera, porque sus hallazgos
 * venían de dentro.
 */
export function recheckTargets(findings: readonly Finding[]): RecheckTarget[] {
  const out = new Map<string, RecheckTarget>();
  /** Capas con algún hallazgo de los que salen al revisarlas enteras. */
  const whole = new Set<string>();
  for (const f of findings) {
    const placed = isPlacedKey(f.ignoreKey);
    for (const nodeId of homesOf(f)) {
      const target = out.get(nodeId) ?? { nodeId };
      if (placed) target.placed = true;
      else if (!f.overridden) whole.add(nodeId);
      if (f.overridden) target.overridden = true;
      if (f.anchored) target.deep = true;
      out.set(nodeId, target);
    }
  }
  for (const id of whole) delete out.get(id)!.placed;
  return [...out.values()];
}

/**
 * ¿Deja la corrección igual todo lo que miran las demás reglas, en cualquier modo? Un color del mismo valor en claro puede
 * ser otro en oscuro. De un radio no depende ninguna: en Material 3, repasar 1.759 corregidos a la vez eran 5 s.
 */
const settled = (fix: FixHint): boolean => (fix.kind === 'bind-float' && (fix.snapTo === undefined || fix.field.endsWith('Radius'))) || (fix.kind === 'apply-style' && !fix.changes);
/** ¿Puede cambiar lo que mide la capa? */
const resizes = (fix: FixHint): boolean => fix.kind === 'bind-float' || (fix.kind === 'apply-style' && fix.field === 'textStyleId');

/**
 * Lo que hay que volver a mirar después de corregir: las capas corregidas, los contrastes en los que entra su color y, si
 * han cambiado de medida, el objetivo táctil de su componente. `findings`: la lista de antes; `components`, los suyos. Lo
 * que no estaba en la lista no se busca: un texto que deje de llegar porque ha cambiado su fondo sale al volver a auditar.
 */
export function targetsAfterFix(findings: readonly Finding[], fixed: readonly FixItem[], components: ReadonlySet<string>): RecheckTarget[] {
  const changed = fixed.filter(({ fix }) => !settled(fix));
  const layers = new Set(changed.map(({ nodeId }) => nodeId));
  // Por su id en el componente: las instancias toman de él el color.
  const colored = new Set(changed.filter(({ fix }) => fix.kind !== 'bind-float').map(({ nodeId }) => sourceIdOf(nodeId)));
  const resized = new Set(changed.filter(({ fix }) => resizes(fix)).map(({ nodeId }) => nodeId));
  const again = new Set(layers);
  for (const f of findings) if (f.componentId && resized.has(homeOf(f)) && components.has(f.componentId)) again.add(f.componentId);

  let found = findings.filter((f) => again.has(homeOf(f)) || f.uses?.some((id) => colored.has(id)));
  // Lo nuevo de una capa sustituye a todo lo suyo, y lo que se repite en varias instancias se vuelve a contar entero.
  for (let n = -1; n !== found.length; ) {
    n = found.length;
    const homes = new Set(found.flatMap(homesOf));
    const keys = new Set(found.map((f) => f.ignoreKey).filter(isPlacedKey));
    found = findings.filter((f) => keys.has(f.ignoreKey) || homesOf(f).some((id) => homes.has(id)));
  }

  const targets = new Map<string, RecheckTarget>([...again].map((nodeId) => [nodeId, { nodeId }]));
  for (const { deep: _deep, ...target } of recheckTargets(found)) {
    // El color que sobrescribe una instancia también cambia su contraste, que solo está en la lista si no llegaba.
    if (target.overridden && layers.has(target.nodeId)) target.placed = true;
    targets.set(target.nodeId, target);
  }
  return [...targets.values()];
}

/**
 * Sustituye los hallazgos de las capas revisadas por los nuevos, en el sitio donde estaban los viejos, para
 * que la lista no se reordene. Lo nuevo de capas que no tenían hallazgo propio (otra instancia que pasa a
 * representar un resultado repetido) va al final. Lo de dentro de una instancia solo se sustituye si se ha entrado en ella.
 */
export function mergeRechecked(old: readonly Finding[], targets: readonly RecheckTarget[], fresh: readonly Finding[]): Finding[] {
  const asked = new Map(targets.map((t) => [t.nodeId, t]));
  const byHome = new Map<string, Finding[]>();
  for (const f of fresh) byHome.set(homeOf(f), [...(byHome.get(homeOf(f)) ?? []), f]);
  const out: Finding[] = [];
  for (const f of old) {
    const target = asked.get(homeOf(f));
    if (!target || (f.anchored && !target.deep)) {
      out.push(f);
      continue;
    }
    out.push(...(byHome.get(target.nodeId) ?? []));
    byHome.delete(target.nodeId);
  }
  for (const rest of byHome.values()) out.push(...rest);
  return out;
}
