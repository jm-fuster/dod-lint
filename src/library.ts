/**
 * Variables de las bibliotecas activadas en el archivo (permiso `teamlibrary`). Un archivo de producto casi no tiene
 * variables propias: usa las de su biblioteca. Sin ellas, el plugin no proponía ninguna corrección ni conocía la
 * escala (medido en octubre de 2026 con FlySplit publicada como biblioteca: «Relleno #F8FAFC sin token», y era
 * color/bg/canvas). Hay que importarlas por su clave. Importar no cambia el archivo (Figma no avisa de ningún
 * cambio). Las 122 de FlySplit, por tandas en paralelo: 4,3 s la primera vez en el archivo y 1,4 s la siguiente.
 * Con la pestaña del archivo en segundo plano, Figma no contesta hasta volver a ella; por eso empieza al abrir el
 * panel, y una auditoría no espera más de lo que diga su `Patience`.
 *
 * Los kits de Figma (Material 3, Simple Design System…) no salen entre las bibliotecas activadas, pero sus
 * colecciones se listan e importan igual por su clave. Se descubren por las colecciones que usan las capas (ver
 * `used`). Las 196 de «M3»: 9,9 s la primera vez en el archivo y 1,9 s otro día (medido el 02-10-2026).
 */

export interface LibraryVariables {
  variables: Variable[];
  collections: VariableCollection[];
  /** Nombre de la biblioteca de cada colección, por id; vacío si viene de un kit, que no lo dice. */
  libraryOf: Map<string, string>;
  /** Ids de las colecciones que vienen de un kit, y no de una biblioteca activada. */
  kits: Set<string>;
  /** Bibliotecas que no han contestado a tiempo, por su nombre; vacío si ni siquiera se sabe cuáles hay. */
  missing: string[];
}

/** Cuánto se espera a Figma. Sin ella, lo que haga falta. */
export interface Patience {
  /** Deja pasar unos milisegundos, también con Figma tapado (ver `uiPause`). */
  pause(ms: number): Promise<void>;
  /** Se consulta mientras se espera: con true, se deja de esperar. */
  stop?(): boolean;
}

interface Loaded {
  variables: Variable[];
  collection: VariableCollection | null;
  library: string;
}

/** Lo que se importa de una colección: `loaded`, cuando ha acabado. */
interface Entry {
  library: string;
  loaded: Loaded | null;
  done: Promise<void>;
}

/** Solo sirven las de color y las numéricas: las demás no se proponen ni hacen escala. */
const TYPES = new Set<string>(['COLOR', 'FLOAT']);
/** Cuántas se importan a la vez. */
const BATCH = 24;
/** Sin ningún avance en este tiempo, se deja de esperar. Una tanda tarda poco más de un segundo. */
const IDLE_MS = 15_000;
/** Lo que se espera al menos: a lo que ya estaba parado de antes se le da una oportunidad, y no otros 15 s. */
const GRACE_MS = 3_000;
/** Cada cuánto se mira. */
const LOOK_MS = 250;

/**
 * Lo importado de cada colección, por su clave, para toda la sesión: la segunda auditoría ya no importa nada. Lo que
 * no llegó a tiempo sigue aquí, y sirve en cuanto llega.
 */
const byCollection = new Map<string, Entry>();
/** La lista de bibliotecas pedida a Figma y cuándo, mientras no contesta, y la última que dio. */
let asking: { at: number; done: Promise<void> } | null = null;
let known: LibraryVariableCollection[] | null = null;
/** Cuándo avanzó por última vez alguna importación. */
let movedAt = 0;
/** Colecciones de fuera del archivo que usan sus capas y no son de una biblioteca activada, por clave, para la sesión. */
const kits = new Map<string, LibraryVariableCollection>();
/** Las colecciones usadas ya miradas, por id: su clave, o null si no es de fuera del archivo. */
const checked = new Map<string, string | null>();

/** Cuántas variables se han importado de cuántas, mientras se importa alguna (ver `onLibraryProgress`). */
const progress = { done: 0, total: 0 };
let listener: ((done: number, total: number) => void) | null = null;

/** Avisa de lo que lleva la importación: al empezar cada colección, tras cada tanda y al acabar (done = total). */
export function onLibraryProgress(fn: ((done: number, total: number) => void) | null): void {
  listener = fn;
}

function report(): void {
  listener?.(progress.done, progress.total);
  if (progress.done >= progress.total) progress.done = progress.total = 0;
}

/** Para las pruebas: otra biblioteca con las mismas claves. */
export function clearLibraryCache(): void {
  byCollection.clear();
  kits.clear();
  checked.clear();
  asking = null;
  known = null;
  movedAt = 0;
  progress.done = progress.total = 0;
}

/** Sin el permiso, leer `figma.teamLibrary` da error. */
function teamLibrary(): TeamLibraryAPI | null {
  try {
    return figma.teamLibrary ?? null;
  } catch {
    return null;
  }
}

async function load(api: TeamLibraryAPI, c: LibraryVariableCollection, types: ReadonlySet<string>): Promise<Loaded> {
  let listed: LibraryVariable[] = [];
  try {
    listed = await api.getVariablesInLibraryCollectionAsync(c.key);
  } catch {
    // Una colección oculta de una biblioteca (sus primitivas) no se publica: se llega a ella por los alias.
    listed = [];
  }
  movedAt = Date.now();
  const keys = listed.filter((v) => types.has(v.resolvedType)).map((v) => v.key);
  if (keys.length) {
    progress.total += keys.length;
    report();
  }
  const variables: Variable[] = [];
  for (let i = 0; i < keys.length; i += BATCH) {
    const slice = keys.slice(i, i + BATCH);
    const batch = await Promise.all(slice.map((key) => figma.variables.importVariableByKeyAsync(key).catch(() => null)));
    for (const v of batch) if (v) variables.push(v);
    progress.done += slice.length;
    movedAt = Date.now();
    report();
  }
  let collection: VariableCollection | null = null;
  if (variables.length) {
    try {
      collection = await figma.variables.getVariableCollectionByIdAsync(variables[0].variableCollectionId);
    } catch {
      collection = null;
    }
  }
  return { variables, collection, library: c.libraryName };
}

/** La clave de una colección usada si viene de fuera del archivo, mirada una vez por sesión. */
async function remoteKey(id: string): Promise<string | null> {
  if (checked.has(id)) return checked.get(id)!;
  let key: string | null = null;
  try {
    const c = await figma.variables.getVariableCollectionByIdAsync(id);
    if (c && c.remote && c.key) {
      key = c.key;
      if (!kits.has(key)) kits.set(key, { key, name: c.name, libraryName: '' });
    }
  } catch {
    key = null;
  }
  checked.set(id, key);
  return key;
}

/** Lo importado de una colección con esos tipos, una vez por sesión. */
function cached(api: TeamLibraryAPI, c: LibraryVariableCollection, types: ReadonlySet<string>): Entry {
  const key = `${c.key}|${[...types].sort().join(',')}`;
  const seen = byCollection.get(key);
  if (seen) return seen;
  movedAt = Date.now();
  const entry: Entry = { library: c.libraryName || c.name, loaded: null, done: Promise.resolve() };
  entry.done = load(api, c, types).then((l) => {
    entry.loaded = l;
  });
  byCollection.set(key, entry);
  return entry;
}

/**
 * Espera a `work` mientras haya paciencia: hasta que lleve `IDLE_MS` sin avanzar (`moved` dice cuándo avanzó por
 * última vez), o hasta que se pida parar. Lo que no acabe sigue su curso.
 */
async function waitFor(work: Promise<unknown>, moved: () => number, patience: Patience | undefined): Promise<void> {
  if (!patience) {
    await work;
    return;
  }
  const since = Date.now();
  let done = false;
  const end = work.then(() => {
    done = true;
  });
  for (;;) {
    await Promise.race([end, patience.pause(LOOK_MS)]);
    if (done || patience.stop?.()) return;
    const now = Date.now();
    if (now - moved() >= IDLE_MS && now - since >= GRACE_MS) return;
  }
}

/** Las colecciones de las bibliotecas activadas; null si Figma no contesta y no se sabe de antes. */
async function available(api: TeamLibraryAPI, patience: Patience | undefined): Promise<LibraryVariableCollection[] | null> {
  let request = asking;
  if (!request) {
    const ask = async () => {
      try {
        known = await api.getAvailableLibraryVariableCollectionsAsync();
      } catch {
        known = [];
      }
      asking = null;
    };
    request = asking = { at: Date.now(), done: Promise.resolve() };
    request.done = ask();
  }
  const { at, done } = request;
  await waitFor(done, () => at, patience);
  return known;
}

/**
 * Las variables de color y numéricas de las bibliotecas activadas y de los kits que usa el archivo, ya importadas.
 * Sin permiso, ninguna. `own` son las claves de las colecciones del archivo: si Figma le devuelve al archivo que
 * publica una biblioteca sus propias colecciones (no está documentado ni medido), no se importan, porque ya cuentan
 * como suyas. `used` son ids de colecciones que usan sus capas, para descubrir los kits; los descubiertos se
 * recuerdan para la sesión. De un kit solo se importan los tipos que da `kitTypes` con lo de las bibliotecas: los
 * que el archivo no tiene. Si FlySplit tiene sus colores, los 196 de Material 3 no hacen falta.
 *
 * Con `patience`, lo que no contesta a tiempo se queda fuera y va en `missing`. Entonces los kits tampoco cuentan: se
 * propondría un color de Material 3 donde va el de la biblioteca que falta.
 */
export async function libraryVariables(
  own: ReadonlySet<string> = new Set(),
  used: Iterable<string> = [],
  kitTypes: (fromLibraries: readonly Variable[]) => ReadonlySet<string> = () => TYPES,
  patience?: Patience,
): Promise<LibraryVariables> {
  const out: LibraryVariables = { variables: [], collections: [], libraryOf: new Map(), kits: new Set(), missing: [] };
  const api = teamLibrary();
  if (!api) return out;
  /** Espera a esas colecciones y se queda con las que han llegado. */
  const take = async (entries: Entry[], kit: boolean) => {
    if (entries.some((e) => !e.loaded)) await waitFor(Promise.all(entries.map((e) => e.done)), () => movedAt, patience);
    for (const { loaded: l, library } of entries) {
      if (!l) {
        if (!out.missing.includes(library)) out.missing.push(library);
        continue;
      }
      out.variables.push(...l.variables);
      if (!l.collection) continue;
      out.collections.push(l.collection);
      out.libraryOf.set(l.collection.id, l.library);
      if (kit) out.kits.add(l.collection.id);
    }
  };
  const listed = await available(api, patience);
  if (!listed) {
    out.missing.push('');
    return out;
  }
  await take(listed.filter((c) => !own.has(c.key)).map((c) => cached(api, c, TYPES)), false);
  if (out.missing.length) return out;
  for (const id of used) await remoteKey(id);
  const enabled = new Set(listed.map((c) => c.key));
  const wanted = [...kits.values()].filter((k) => !enabled.has(k.key) && !own.has(k.key));
  const types = wanted.length ? kitTypes(out.variables) : new Set<string>();
  if (types.size) await take(wanted.map((c) => cached(api, c, types)), true);
  return out;
}
