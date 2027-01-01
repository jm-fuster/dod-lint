// Figma simulado para las pruebas: lo justo de la API de plugins que usan las reglas, las correcciones y el
// recorrido. Las variables resuelven por modo siguiendo los alias, como `resolveForConsumer`; las capas
// se construyen con `node()` y se buscan por id, como en `getNodeByIdAsync`.
import { AuditContext } from '../src/context';
import { mergeSettings } from '../src/settings';
import { runAudit } from '../src/audit';
import type { AuditOptions } from '../src/audit';
import { clearLibraryCache } from '../src/library';
import type { Choice, FixHint, Settings } from '../src/types';

export type Color = { r: number; g: number; b: number; a: number };
export const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };
export const GREY: Color = { r: 0.9, g: 0.9, b: 0.9, a: 1 };
export const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 };

export const alias = (id: string) => ({ type: 'VARIABLE_ALIAS' as const, id });

const state = {
  collections: [] as any[],
  /** Variables locales: las que devuelve `getLocalVariablesAsync`. */
  variables: [] as any[],
  /** Variables que resuelven por id sin ser locales, como las de una biblioteca. */
  remote: new Map<string, any>(),
  styles: new Map<string, any>(),
  nodes: new Map<string, any>(),
  /** Datos del plugin guardados en la raíz del archivo. */
  pluginData: new Map<string, string>(),
  /** Lo que el plugin guarda para quien lo usa (`clientStorage`). */
  client: new Map<string, unknown>(),
  /** Colecciones que resuelven por id sin ser locales: borradas (`remote: false`) o de una biblioteca. */
  other: new Map<string, any>(),
  /** Bibliotecas activadas: cada colección publicada con sus variables, que se importan por su clave. */
  libraries: [] as Array<{ library: string; collection: any; variables: any[]; kit?: boolean }>,
  /** Cuántas variables se han importado, para ver que la caché de la sesión funciona. */
  imports: 0,
  /** Figma no contesta a esa parte hasta que se resuelva (ver `freezeLibraries`). */
  frozen: null as { what: 'import' | 'list'; until: Promise<void> } | null,
  /** Las fuentes que el plugin ha cargado. */
  fonts: new Set<string>(),
};

/**
 * Activa una biblioteca: su colección y sus variables se ven por `figma.teamLibrary` y se importan por su clave
 * (la de cada variable es su id). Lo importado resuelve por id, como en Figma. `hidden` son las variables a las que
 * apuntan, que no se publican pero resuelven igual (las primitivas ocultas de FlySplit, medido en octubre de 2026).
 */
export function addLibrary(library: string, collection: any, variables: any[], hidden: any[] = []) {
  state.libraries.push({ library, collection: { ...collection, remote: true }, variables });
  state.other.set(collection.id, { ...collection, remote: true });
  for (const v of hidden) state.remote.set(v.id, { ...v, remote: true });
}
export const importCount = () => state.imports;

/**
 * Con la pestaña en segundo plano, Figma no contesta hasta volver a ella. `what`: lo que se queda esperando.
 * Devuelve cómo volver: lo que estaba esperando contesta.
 */
export function freezeLibraries(what: 'import' | 'list' = 'import'): () => void {
  let thaw!: () => void;
  state.frozen = { what, until: new Promise<void>((r) => (thaw = r)) };
  return () => {
    state.frozen = null;
    thaw();
  };
}

/**
 * Un kit de Figma, como el de Material 3: su colección se lista y se importa por su clave como la de una biblioteca,
 * pero no sale entre las activadas (medido el 02-10-2026 con la colección «M3»).
 */
export function addKit(collection: any, variables: any[], hidden: any[] = []) {
  addLibrary('', collection, variables, hidden);
  state.libraries[state.libraries.length - 1].kit = true;
}

/** Una colección que Figma devuelve por id pero ya no está entre las locales, o una de biblioteca. */
export const addCollection = (c: any) => state.other.set(c.id, c);

/** Modos explícitos, como en las capas y las páginas de Figma. */
function withModes(target: any, modes: Record<string, string> = {}) {
  target.explicitVariableModes = { ...modes };
  target.clearExplicitVariableModeForCollection = (c: any) => {
    delete target.explicitVariableModes[c.id];
  };
  return target;
}

export const variableById = (id: string) => state.variables.find((v) => v.id === id) ?? state.remote.get(id) ?? null;

const isAliasValue = (value: any) => value && typeof value === 'object' && value.type === 'VARIABLE_ALIAS';

/** Lo que el simulado lee por su cuenta: en Figma lo hace Figma, y no cuenta como una lectura del plugin (ver `countReads`). */
let inside = 0;
function byFigma<T>(job: () => T): T {
  inside++;
  try {
    return job();
  } finally {
    inside--;
  }
}

/** Cuenta las lecturas que hace el plugin de unas propiedades de una capa o de una variable. */
export function countReads(target: any, keys: string[]): Record<string, number> {
  const reads: Record<string, number> = {};
  for (const key of keys) {
    let value = target[key];
    Object.defineProperty(target, key, {
      get: () => {
        if (!inside) reads[key] = (reads[key] ?? 0) + 1;
        return value;
      },
      set: (v) => {
        value = v;
      },
      configurable: true,
    });
  }
  return reads;
}

/** El modo que fija para una colección la capa o su ancestro más cercano, la página incluida. */
function pinnedMode(node: any, collectionId: string): string | undefined {
  for (let n = bareOf(node); n; n = bareOf(n.parent)) if (n.explicitVariableModes?.[collectionId]) return n.explicitVariableModes[collectionId];
  return undefined;
}
/** El modo en que una capa resuelve una variable: el fijado o, si no, el de por defecto de su colección. */
const modeFor = (v: any, node: any): string =>
  pinnedMode(node, v.variableCollectionId) ?? state.collections.find((c) => c.id === v.variableCollectionId)?.defaultModeId ?? Object.keys(v.valuesByMode)[0];

/**
 * Lo que da Figma en `resolvedVariableModes`: el modo de las colecciones a las que llegan las variables de una capa y de lo
 * que lleva dentro, y de ninguna más. Una capa sin variables no dice ninguno, aunque su pantalla esté en oscuro (medido el
 * 01-01-2027).
 */
function usedModes(node: any): Record<string, string> {
  const modes: Record<string, string> = {};
  const visit = (value: any, layer: any) => {
    if (!value || typeof value !== 'object') return;
    if (!isAliasValue(value)) return Object.values(value).forEach((inner) => visit(inner, layer));
    const v = variableById(value.id);
    if (!v) return;
    modes[v.variableCollectionId] = modeFor(v, node);
    visit(v.valuesByMode[modeFor(v, layer)], layer);
  };
  for (const n of [node, ...descendants(node)]) for (const key of ['boundVariables', 'fills', 'strokes', 'effects']) visit(bareOf(n)[key], n);
  return modes;
}

/**
 * Valor de una variable para una capa, en los modos que fijan ella y sus ancestros. Un color compuesto sale ya aplanado,
 * con la opacidad (de 0 a 100) en el alfa, como en Figma (medido en Burger King el 30-09-2026).
 */
export function resolve(v: any, node: any): { value: unknown; resolvedType: string } {
  let cur = v;
  for (let i = 0; i < 20 && cur; i++) {
    const value = cur.valuesByMode[modeFor(cur, node)];
    if (isAliasValue(value)) {
      cur = variableById(value.id);
      continue;
    }
    if (value && typeof value === 'object' && 'color' in value && 'opacity' in value) {
      const inner = (alias: any) => {
        const target = variableById(alias.id);
        if (!target) throw new Error(`No se pudo resolver ${v.name}`);
        return resolve(target, node).value as any;
      };
      const base = isAliasValue(value.color) ? inner(value.color) : { a: 1, ...value.color };
      const opacity = isAliasValue(value.opacity) ? inner(value.opacity) : value.opacity;
      return { value: { r: base.r, g: base.g, b: base.b, a: (base.a ?? 1) * (opacity / 100) }, resolvedType: 'COLOR' };
    }
    return { value, resolvedType: cur.resolvedType };
  }
  throw new Error(`No se pudo resolver ${v.name}`);
}

/**
 * Colección con sus modos; el id de cada modo es su nombre, y el primero es el de por defecto. Su clave, la que se
 * usa para publicarla como biblioteca, es su id.
 */
export function collection(id: string, name: string, modes: string[] = ['value'], hidden = false) {
  return { id, key: id, name, hiddenFromPublishing: hidden, defaultModeId: modes[0], modes: modes.map((m) => ({ modeId: m, name: m })) };
}

function makeVariable(id: string, name: string, collectionId: string, type: 'COLOR' | 'FLOAT' | 'STRING', valuesByMode: Record<string, unknown>, scopes: string[]) {
  return {
    id, name, variableCollectionId: collectionId, resolvedType: type, valuesByMode, scopes,
    resolveForConsumer(node: any) {
      return byFigma(() => resolve(this, node));
    },
  };
}
export const color = (id: string, name: string, collectionId: string, valuesByMode: Record<string, unknown>, scopes = ['ALL_SCOPES']) =>
  makeVariable(id, name, collectionId, 'COLOR', valuesByMode, scopes);
export const float = (id: string, name: string, collectionId: string, valuesByMode: Record<string, unknown>, scopes = ['ALL_SCOPES']) =>
  makeVariable(id, name, collectionId, 'FLOAT', valuesByMode, scopes);
export const string = (id: string, name: string, collectionId: string, valuesByMode: Record<string, unknown>, scopes = ['ALL_SCOPES']) =>
  makeVariable(id, name, collectionId, 'STRING', valuesByMode, scopes);

/** Sustituye las colecciones y variables locales. */
export function useVariables(collections: any[], variables: any[]) {
  state.collections = collections;
  state.variables = variables;
}
/** Una variable que resuelve por id pero no es local (o que vuelve a estar disponible). */
export const addRemote = (v: any) => state.remote.set(v.id, v);
/** Una variable borrada del archivo: Figma la sigue devolviendo por id, pero ya no es local (medido el 30-12-2026). */
export const addDeleted = (v: any) => state.remote.set(v.id, { ...v, remote: false });
export const addStyle = (id: string) => state.styles.set(id, { id, name: id });
/** Un estilo de efecto del archivo; con `remote`, uno de una biblioteca, que resuelve por id pero no se lista. */
export const addEffectStyle = (id: string, name: string, effects: any[], remote = false) => state.styles.set(id, { id, name, type: 'EFFECT', effects, remote });
/** La tipografía de un texto recién creado, como la devuelve Figma (medido el 31-12-2026). */
const typography = () => ({
  fontSize: 14, fontName: { family: 'Inter', style: 'Regular' }, lineHeight: { unit: 'AUTO' } as any, letterSpacing: { unit: 'PERCENT', value: 0 }, textCase: 'ORIGINAL',
  textDecoration: 'NONE', textDecorationStyle: null, textDecorationOffset: null, textDecorationThickness: null, textDecorationColor: null, textDecorationSkipInk: null,
  paragraphSpacing: 0, paragraphIndent: 0, listSpacing: 0, leadingTrim: 'NONE', textWrapStyle: 'AUTO', hangingPunctuation: false, hangingList: false,
});
/** Un estilo de texto del archivo; con `remote`, uno de una biblioteca. */
export const addTextStyle = (id: string, name: string, values: Record<string, unknown> = {}, remote = false) =>
  state.styles.set(id, { id, name, type: 'TEXT', boundVariables: {}, ...typography(), ...values, remote });
/** Una sombra como las devuelve Figma. */
export const shadow = (x: number, y: number, radius: number, color: Color, extra: Record<string, unknown> = {}) => ({
  type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', offset: { x, y }, radius, spread: 0, color, showShadowBehindNode: false, boundVariables: {}, ...extra,
});

export const page: any = { type: 'PAGE', id: '0:1', name: 'Pruebas', children: [], selection: [], loadAsync: async () => {} };
/** Otra página, fuera de la auditoría: aquí viven los componentes principales de las instancias. */
export const library: any = { type: 'PAGE', id: '0:2', name: 'Biblioteca', children: [], selection: [], loadAsync: async () => {} };

export const solid = (c: Color, extra: Record<string, unknown> = {}) => ({ type: 'SOLID', visible: true, color: { r: c.r, g: c.g, b: c.b }, opacity: c.a, ...extra });
page.backgrounds = [solid(WHITE)];
library.backgrounds = [solid(WHITE)];
withModes(page);
withModes(library);
/** Cada capa tal cual, por la que recibe el plugin, que pasa por `skipped`. */
const bare = new WeakMap<object, any>();
const bareOf = (n: any) => bare.get(n) ?? n;
/**
 * Con `skipInvisibleInstanceChildren`, Figma da por borrado lo que una instancia tiene oculto por dentro, aunque lo
 * pueda mostrar una propiedad: leer algo suyo da error, menos su id, su tipo y `removed` (medido el 31-12-2026).
 */
function skipped(n: any): boolean {
  if (!figma.skipInvisibleInstanceChildren) return false;
  for (let p = bareOf(n); p?.id.startsWith('I'); p = bareOf(p.parent)) if (!p.visible) return true;
  return false;
}
/** Instancias cuyas capas ya están montadas: las que se han buscado por dentro, y las que no se ven y se han leído. */
const mounted = new Set<any>();
/** ¿Se ve en el lienzo, ella y todo lo que la contiene? */
const onCanvas = (n: any): boolean => !n || n.type === 'PAGE' || (bareOf(n).visible && onCanvas(bareOf(n).parent));
/**
 * Los hijos que da Figma. Con `skipInvisibleInstanceChildren` se salta lo oculto de dentro de las instancias, y una
 * instancia que no se ve, por ella o por lo que la contiene, no da nada hasta que algo lee en ella sin ese ajuste;
 * desde entonces lo da siempre (medido el 31-12-2026). Los ids de lo de dentro empiezan por «I».
 */
function givenKids(n: any, kids: any[]): any[] {
  const skip = figma.skipInvisibleInstanceChildren;
  if (n.type === 'INSTANCE' && !onCanvas(n) && !mounted.has(n)) {
    if (skip) return [];
    mounted.add(n);
  }
  return skip && (n.type === 'INSTANCE' || n.id.startsWith('I')) ? kids.filter((k) => bareOf(k).visible) : kids;
}
/**
 * Las páginas buscan en lo que cuelga de ellas, pero en una que no se ha abierto Figma aún no ha montado lo de dentro
 * de las instancias y se lo deja, hasta que algo busca en ellas (medido el 30-12-2026).
 */
for (const p of [page, library]) p.findAllWithCriteria = ({ types }: { types: string[] }) => descendants(p, (n) => n.type !== 'INSTANCE' || mounted.has(bareOf(n))).filter((d) => types.includes(d.type));
/** Las páginas también se encuentran por id, como en `getNodeByIdAsync`. */
const registerPages = () => [page, library].forEach((p) => state.nodes.set(p.id, p));
registerPages();

const CONTAINERS = new Set(['FRAME', 'GROUP', 'SECTION', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SLOT']);
const FRAMES = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SLOT']);
const CORNERS = ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'];
let counter = 0;

function descendants(n: any, enter: (n: any) => boolean = () => true): any[] {
  const out: any[] = [];
  for (const kid of n.children ?? []) out.push(kid, ...(enter(kid) ? descendants(kid, enter) : []));
  return out;
}

/**
 * Una capa con valores por defecto razonables para su tipo. Solo los contenedores tienen `children`, porque
 * el recorrido y varias reglas miran si la propiedad existe. Los hijos reciben la capa como `parent`.
 */
export function node(type: string, props: Record<string, any> = {}, children: any[] = []): any {
  const n: any = {
    type, id: `n:${++counter}`, name: type, visible: true, locked: false, parent: null, opacity: 1,
    boundVariables: {}, fills: [], strokes: [], fillStyleId: '', strokeStyleId: '', effects: [], effectStyleId: '',
    absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 48 }, width: 100, height: 48,
  };
  if (FRAMES.has(type)) {
    Object.assign(n, {
      layoutMode: 'NONE', layoutWrap: 'NO_WRAP', primaryAxisAlignItems: 'MIN', itemSpacing: 0,
      paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0,
      cornerRadius: 0, topLeftRadius: 0, topRightRadius: 0, bottomLeftRadius: 0, bottomRightRadius: 0,
    });
  }
  if (type === 'TEXT') {
    Object.assign(n, {
      characters: 'Hola', ...typography(), fontWeight: 400, openTypeFeatures: {}, textStyleId: '',
      textAutoResize: 'WIDTH_AND_HEIGHT', textTruncation: 'DISABLED', hasMissingFont: false,
    });
  }
  if (type === 'INSTANCE') Object.assign(n, { overrides: [], componentProperties: {} });
  withModes(n);
  // Una prueba puede decir a mano qué colecciones se usan dentro, sin montarlas.
  Object.defineProperty(n, 'resolvedVariableModes', { enumerable: true, configurable: true, writable: true, value: undefined });
  Object.assign(n, props);
  if (!props.resolvedVariableModes) Object.defineProperty(n, 'resolvedVariableModes', { enumerable: true, configurable: true, get: () => byFigma(() => usedModes(n)) });
  const given = new Proxy(n, {
    get(target, key) {
      if (typeof key === 'string' && key !== 'id' && key !== 'type' && skipped(target)) {
        if (key === 'removed') return true;
        throw new Error(`in get_${key}: The node (instance sublayer or table cell) with id "${target.id}" does not exist`);
      }
      return Reflect.get(target, key);
    },
  });
  bare.set(given, n);
  if (CONTAINERS.has(type)) {
    let kids = children;
    Object.defineProperty(n, 'children', { enumerable: true, configurable: true, get: () => givenKids(n, kids), set: (list) => (kids = list) });
    for (const kid of children) kid.parent = given;
  }
  n.setBoundVariable = (given: string, v: any) => {
    // El radio se enlaza en las cuatro esquinas, y vale lo que ellas si son iguales.
    for (const field of given === 'cornerRadius' ? CORNERS : [given]) {
      if (!v) {
        delete n.boundVariables[field];
        continue;
      }
      n.boundVariables[field] = alias(v.id);
      n[field] = resolve(v, n).value;
      if (CORNERS.includes(field)) n.cornerRadius = CORNERS.every((corner) => n[corner] === n[field]) ? n[field] : figma.mixed;
    }
  };
  n.findAllWithCriteria = ({ types }: { types: string[] }) => {
    const all = descendants(n);
    for (const d of [n, ...all]) if (d.type === 'INSTANCE' && (!figma.skipInvisibleInstanceChildren || onCanvas(d))) mounted.add(bareOf(d));
    return all.filter((d) => types.includes(d.type));
  };
  n.findAll = (test: (d: any) => boolean = () => true) => descendants(n).filter(test);
  n.findOne = (test: (d: any) => boolean) => descendants(n).find(test) ?? null;
  n.getMainComponentAsync = async () => props.main ?? null;
  n.setFillStyleIdAsync = async (id: string) => {
    n.fillStyleId = id;
  };
  if (type === 'TEXT') {
    /** Las fuentes de sus partes, si tiene varias. */
    const fonts = (): any[] => (typeof n.fontName === 'symbol' ? props.fonts : [n.fontName]);
    n.getRangeFontName = () => fonts()[0];
    n.getRangeFontSize = () => (typeof n.fontSize === 'symbol' ? props.sizes[0] : n.fontSize);
    n.getRangeAllFontNames = fonts;
    /** Sus partes, con lo que se pida de cada una: `segments`, o las que dan las fuentes y los tamaños si son varios. */
    n.getStyledTextSegments = (fields: string[]) => {
      const parts: any[] = props.segments ?? fonts().flatMap((fontName) => (typeof n.fontSize === 'symbol' ? props.sizes : [n.fontSize]).map((fontSize: number) => ({ fontName, fontSize })));
      return parts.map((part) => Object.fromEntries(fields.map((field) => [field, part[field] ?? n[field]])));
    };
    // Aplicar un estilo de texto cambia la tipografía del texto por la suya, y pide tener cargadas las fuentes.
    n.setTextStyleIdAsync = async (id: string) => {
      for (const { family, style } of fonts()) if (!state.fonts.has(`${family} ${style}`)) throw new Error(`unloaded font "${family} ${style}"`);
      n.textStyleId = id;
      const style = state.styles.get(id);
      if (style) for (const key of Object.keys(typography())) n[key] = style[key];
    };
  }
  // Aplicar un estilo de efecto cambia los efectos de la capa por los suyos.
  n.setEffectStyleIdAsync = async (id: string) => {
    n.effectStyleId = id;
    if (id) n.effects = state.styles.get(id).effects;
  };
  state.nodes.set(n.id, given);
  return given;
}

/** Coloca capas en una página (por defecto, la que se audita). */
export function place(nodes: any[], target: any = page) {
  target.children = nodes;
  for (const n of nodes) n.parent = target;
}

/** Deja el simulado como recién abierto: sin variables, estilos ni capas. */
export function reset() {
  useVariables([], []);
  state.remote.clear();
  state.styles.clear();
  state.nodes.clear();
  registerPages();
  state.pluginData.clear();
  state.client.clear();
  state.other.clear();
  state.libraries = [];
  state.imports = 0;
  state.frozen = null;
  state.fonts.clear();
  clearLibraryCache();
  withModes(page);
  withModes(library);
  page.selection = [];
  place([], page);
  place([], library);
  mounted.clear();
  counter = 0;
}

(globalThis as any).figma = {
  mixed: Symbol('mixed'),
  skipInvisibleInstanceChildren: false,
  currentPage: page,
  root: {
    name: 'Pruebas',
    children: [page, library],
    getPluginData: (key: string) => state.pluginData.get(key) ?? '',
    getPluginDataKeys: () => [...state.pluginData.keys()],
    setPluginData: (key: string, value: string) => {
      // El límite de Figma por entrada, con la clave y el valor.
      if (key.length + value.length > 100_000) throw new Error('Plugin data entry size limit exceeded');
      if (value) state.pluginData.set(key, value);
      else state.pluginData.delete(key);
    },
  },
  clientStorage: {
    // Como en Figma, se guarda una copia: cambiar lo leído no cambia lo guardado.
    getAsync: async (key: string) => (state.client.has(key) ? structuredClone(state.client.get(key)) : undefined),
    setAsync: async (key: string, value: unknown) => {
      state.client.set(key, structuredClone(value));
    },
  },
  loadAllPagesAsync: async () => {},
  getNodeByIdAsync: async (id: string) => state.nodes.get(id) ?? null,
  getStyleByIdAsync: async (id: string) => state.styles.get(id) ?? null,
  getLocalEffectStylesAsync: async () => [...state.styles.values()].filter((s) => s.type === 'EFFECT' && !s.remote),
  getLocalTextStylesAsync: async () => [...state.styles.values()].filter((s) => s.type === 'TEXT' && !s.remote),
  loadFontAsync: async ({ family, style }: { family: string; style: string }) => {
    state.fonts.add(`${family} ${style}`);
  },
  variables: {
    getLocalVariableCollectionsAsync: async () => state.collections,
    getLocalVariablesAsync: async () => state.variables,
    getVariableByIdAsync: async (id: string) => variableById(id),
    getVariableCollectionByIdAsync: async (id: string) => state.collections.find((c) => c.id === id) ?? state.other.get(id) ?? null,
    setBoundVariableForPaint: (paint: any, _field: string, v: any) => ({ ...paint, boundVariables: v ? { color: alias(v.id) } : {} }),
    importVariableByKeyAsync: async (key: string) => {
      if (state.frozen?.what === 'import') await state.frozen.until;
      const found = state.libraries.flatMap((l) => l.variables).find((v) => v.id === key);
      if (!found) throw new Error(`No hay ninguna variable publicada con la clave ${key}`);
      state.imports++;
      const v = { ...found, remote: true };
      state.remote.set(v.id, v);
      return v;
    },
  },
  teamLibrary: {
    getAvailableLibraryVariableCollectionsAsync: async () => {
      if (state.frozen?.what === 'list') await state.frozen.until;
      return state.libraries.filter((l) => !l.kit).map((l) => ({ key: l.collection.key, name: l.collection.name, libraryName: l.library }));
    },
    getVariablesInLibraryCollectionAsync: async (key: string) => {
      const found = state.libraries.find((l) => l.collection.key === key);
      // Como en Figma: una colección que no se publica (las primitivas ocultas de una biblioteca) no se puede listar.
      if (!found) throw new Error(`No hay ninguna colección publicada con la clave ${key}`);
      return found.variables.map((v) => ({ key: v.id, name: v.name, resolvedType: v.resolvedType }));
    },
  },
};

export const settings = (overrides: Partial<Settings> = {}) => mergeSettings({ language: 'es', ...overrides });

/** Contexto de auditoría ya inicializado con las variables del simulado. */
export async function context(overrides: Partial<Settings> = {}) {
  const ctx = new AuditContext(settings(overrides), 'es');
  await ctx.init();
  return ctx;
}

/** Audita la página de pruebas. */
export const audit = (overrides: Partial<Settings> = {}, opts: AuditOptions = {}) => runAudit('page', settings(overrides), { pages: [page], lang: 'es', ...opts });

/**
 * Como en un archivo que usa tokens de espaciado y de radio, de una biblioteca por ejemplo: lo escrito a mano se
 * avisa capa a capa aunque el simulado no tenga variables de ese tipo.
 */
export const withTokens: AuditOptions = { withoutTokens: [] };

/** Entre qué se puede elegir en un hallazgo: a qué se enlaza, y el paso al que se ajusta o lo que cambia si cambia algo. */
export const choicesOf = (f: { choices?: Choice[] }) =>
  f.choices?.map(({ fix, to, changes = [] }) => [to, ...('snapTo' in fix ? [fix.snapTo] : []), ...changes].join(' · '));

/** Nombre de la variable a la que enlaza una corrección, para comparar sin ids. */
export function fixTarget(f: { fix?: FixHint }): string | undefined {
  const id = f.fix && 'variableId' in f.fix ? f.fix.variableId : undefined;
  return id ? variableById(id)?.name : undefined;
}
