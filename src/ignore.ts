// Hallazgos ignorados: lo que dice una regla de una capa, guardado en el archivo para que lo vea igual quien lo abra.

export const IGNORED_KEY = 'dodlint.ignored.v1';

/**
 * Lo que cabe en cada parte de la lista. Figma no guarda más de 100 kB por entrada, y con la lista entera en una
 * sola dejaba de poder ignorarse nada a partir de unos 1.500 hallazgos. Las claves son ASCII: un carácter, un byte.
 */
const PART_MAX = 90_000;

/**
 * Clave con la que se ignora un hallazgo: la regla, la capa y, si la regla puede dar varios en una capa, lo que dice este
 * (`what`, «padding=16»). Así, ignorar un padding no se lleva el gap de la misma capa, y si el valor cambia vuelve a
 * salir. Hasta el 31-12-2026 era solo la regla y la capa: esas claves siguen valiendo (ver `ignoredBy`).
 */
export function ignoreKeyOf(checkId: string, nodeId: string, what?: string): string {
  if (what === undefined) return `${checkId}|${nodeId}`;
  return `${checkId}|${nodeId}|${what.replace(/[^ -~]|[|%]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}`;
}

/** La misma clave en otra capa. */
export function keyAt(key: string, nodeId: string): string {
  const [checkId, , ...what] = key.split('|');
  return [checkId, nodeId, ...what].join('|');
}

/** Con qué clave se ignora un hallazgo, si está entre estas: con la suya o con la de su regla entera en la capa. */
export const ignoredBy = (keys: ReadonlySet<string>, key: string): string | undefined => [key, key.split('|', 2).join('|')].find((k) => keys.has(k));

/** La capa original del componente, si es de una instancia: el último tramo del id. */
export const sourceIdOf = (nodeId: string): string => nodeId.slice(nodeId.lastIndexOf(';') + 1);

/**
 * Clave de una capa de instancia revisada donde está colocada: la capa original del componente. Ignorarlo lo ignora en
 * todas las instancias, igual que sale una sola vez en la lista.
 */
export const placedKeyOf = (checkId: string, nodeId: string) => ignoreKeyOf(checkId, `src:${sourceIdOf(nodeId)}`);

/** ¿Es la clave de una capa de instancia, que se ignora en todas? */
export const isPlacedKey = (key: string) => key.includes('|src:');

type Ignored = Record<string, { at: string }>;

function readPart(entry: string): Ignored {
  try {
    const raw = figma.root.getPluginData(entry);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Ignored) : {};
  } catch {
    return {};
  }
}

/** Las partes guardadas: la primera, con la clave de siempre, y las que hicieran falta después («….1», «….2»). */
function partEntries(): string[] {
  const more = figma.root
    .getPluginDataKeys()
    .filter((k) => k.startsWith(`${IGNORED_KEY}.`))
    .sort((a, b) => partNumber(a) - partNumber(b));
  return [IGNORED_KEY, ...more];
}
const partNumber = (entry: string) => Number(entry.slice(IGNORED_KEY.length + 1)) || 0;

/** Claves ignoradas en este archivo, con cuándo se ignoró cada una. */
export function readIgnored(): Ignored {
  return Object.assign({}, ...partEntries().map(readPart)) as Ignored;
}

/**
 * Añade o quita claves. Escribe en el archivo, así que solo lo hace una acción de quien usa el plugin, y solo las
 * partes que cambian. Lo nuevo va a la primera en la que quepa.
 */
export function writeIgnored(keys: string[], ignore: boolean): void {
  const parts = partEntries().map((entry) => {
    const items = readPart(entry);
    return { entry, items, size: JSON.stringify(items).length, changed: false };
  });
  const at = new Date().toISOString();
  for (const key of keys) {
    const holders = parts.filter((p) => Object.prototype.hasOwnProperty.call(p.items, key));
    if (!ignore) {
      for (const p of holders) {
        delete p.items[key];
        p.changed = true;
      }
      continue;
    }
    if (holders.length) continue;
    const size = JSON.stringify({ [key]: { at } }).length;
    let part = parts.find((p) => p.size + size <= PART_MAX);
    if (!part) {
      part = { entry: `${IGNORED_KEY}.${partNumber(parts[parts.length - 1].entry) + 1}`, items: {}, size: 0, changed: false };
      parts.push(part);
    }
    part.items[key] = { at };
    part.size += size;
    part.changed = true;
  }
  for (const p of parts) if (p.changed) figma.root.setPluginData(p.entry, Object.keys(p.items).length ? JSON.stringify(p.items) : '');
}
