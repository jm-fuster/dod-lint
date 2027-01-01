// Tipos compartidos entre el sandbox (code.ts) y la interfaz (ui/ui.ts).
import type { LanguageSetting, Text } from './i18n';

export type Severity = 'error' | 'warning' | 'info';
export type Scope = 'selection' | 'page' | 'file';

export type CheckId =
  | 'auto-layout'
  | 'spacing'
  | 'text'
  | 'color'
  | 'primitive'
  | 'effects'
  | 'states'
  | 'stacked'
  | 'touch'
  | 'placeholder'
  | 'props'
  | 'names'
  | 'slots'
  | 'description'
  | 'detached'
  | 'broken'
  | 'contrast'
  | 'graphics';

/** Tema con el que la interfaz y el informe agrupan las reglas. */
export type CategoryId = 'layout' | 'tokens' | 'text' | 'components' | 'slots' | 'references' | 'accessibility';

export interface CheckMeta {
  id: CheckId;
  category: CategoryId;
  title: Text;
  description: Text;
  severity: Severity;
  fixable: boolean;
}

/**
 * Pista de corrección que el sandbox sabe aplicar. Lleva también lo que había
 * al auditar (`from`, `variableId`, `styleId`): si la capa ha cambiado desde entonces, la corrección se omite.
 */
export type FixHint =
  /** `fields`: los lados de un padding o las esquinas de un radio con el mismo valor, que se enlazan a la vez; `field` es el primero. */
  | { kind: 'bind-float'; field: string; fields?: string[]; variableId: string; from: number; snapTo?: number }
  | {
      kind: 'bind-color';
      target: 'fills' | 'strokes';
      index: number;
      variableId: string;
      /** Color literal de la pintura, o la primitiva a la que estaba enlazada, con el color que daba si cambia. */
      from: { color: RGBA } | { variableId: string; color?: RGBA };
      /** El color de la variable, si no es el que había: la elige quien corrige, sabiendo que cambia. */
      to?: RGBA;
      /** El que da en otro modo, si se elige por cómo queda en él: el que falla el contraste. */
      inMode?: { modes: Record<string, string>; color: RGBA };
    }
  | { kind: 'unbind'; field: string; variableId: string }
  | { kind: 'unbind-paint'; target: 'fills' | 'strokes'; index: number; variableId: string }
  | { kind: 'clear-style'; field: 'fillStyleId' | 'strokeStyleId' | 'textStyleId' | 'effectStyleId' | 'gridStyleId'; styleId: string }
  /**
   * Un estilo con los mismos valores que la capa: al aplicarlo se comprueba que siguen siéndolo. Si es uno parecido,
   * `changes` dice qué cambia de la capa, sin idioma, y al aplicarlo tiene que cambiar justo eso.
   */
  | { kind: 'apply-style'; field: 'effectStyleId' | 'textStyleId'; styleId: string; changes?: string }
  | { kind: 'clear-mode'; collectionId: string; modeId: string };

/** Una de las correcciones posibles de un hallazgo que no tiene una sola: la elige quien corrige. */
export interface Choice {
  fix: FixHint;
  /** La variable que enlaza o el estilo que aplica. */
  to: string;
  /** Lo que cambiaría: «tamaño 16» e «interlineado 24» en un texto al aplicarle el estilo, o el color que quedaría. */
  changes?: string[];
  /** El color que hay y el que quedaría, si se enseñan en otro modo que el de la capa: en el que falla su contraste. */
  seen?: { was: RGBA; now: RGBA };
}

export interface Finding {
  checkId: CheckId;
  nodeId: string;
  nodeName: string;
  nodeType: string;
  /** Ruta de capas desde la página, separada por " / ". */
  path: string;
  pageId: string;
  pageName: string;
  message: string;
  /**
   * El problema, sin lo que cambia de una capa a otra («Faltan estados»), y lo propio de esta («State: Hover, Focus»). La
   * vista por impacto junta con él los casos de una misma causa. Sin él, el problema es el mensaje.
   */
  problem?: { title: string; detail?: string };
  severity: Severity;
  fix?: FixHint;
  /** Las correcciones entre las que elegir cuando no hay una sola respuesta, con la más cercana primero. Sin `fix`. */
  choices?: Choice[];
  /** Con qué se ignora (ver `ignoreKeyOf`). La capa es la original del componente si se revisó donde está colocada su instancia. */
  ignoreKey: string;
  /** Con qué clave está ignorado en este archivo: no cuenta ni se corrige, pero se puede ver y recuperar. */
  ignored?: string;
  /** Otras capas con el mismo resultado: la misma de un componente en otras instancias. */
  alsoAt?: string[];
  /** De esas, la primera de cada otro componente (o de fuera de ellos), para la vista por componente. */
  elsewhere?: Finding[];
  /** La capa en la que se pasó la regla, si no es la que se señala: cómo está definido un slot se mira en su componente. */
  checkedOn?: string;
  /**
   * Las capas de las que salen los colores de un contraste: la suya y las que le pueden hacer de fondo, por su id en el
   * componente. Si una cambia de color, hay que volver a medirlo.
   */
  uses?: string[];
  /** El componente en el que está la capa, o que es ella: el set entero, si es de uno. */
  componentId?: string;
  /** Se señala en su instancia porque Figma devolvió la capa suelta (ver `NodeScope.anchor`). */
  anchored?: boolean;
  /** Sale de lo que una instancia sobrescribe en esta capa de dentro: al revisarla de nuevo, solo cuenta eso. */
  overridden?: boolean;
  /** Variable a la que enlaza la corrección, o estilo que aplica, para nombrarlo en su botón. */
  fixTo?: string;
  /**
   * Si la capa está dentro de una variante de un set: el set, la variante y la ruta de nombres desde ella.
   * La lista une el mismo hallazgo de la misma capa en varias variantes.
   */
  variantOf?: { setId: string; setName: string; variantId: string; variants: number; layerPath: string };
}

/** Un componente auditado, suelto o set: lo que la Definición de hecho da por terminado o no. */
export interface ComponentInfo {
  id: string;
  name: string;
  /** Ruta de capas hasta él desde la página, sin incluirlo. */
  path: string;
  pageName: string;
  /** Variantes del set; 0 si es un componente suelto. */
  variants: number;
  /** Reglas que fallaron o se cortaron en su tope en alguna de sus capas: ahí no se sabe si las cumple. */
  unchecked?: CheckId[];
  /** No se miró entero: la auditoría se canceló a medias, o no se pudo leer alguna de sus capas. */
  partial?: boolean;
}

/** Una capa que volver a revisar después de editarla a mano. */
export interface RecheckTarget {
  nodeId: string;
  /** Texto, icono o borde de una instancia: solo con las reglas que dependen de dónde está (las de contraste). */
  placed?: boolean;
  /** Capa de dentro de una instancia: solo con lo que la instancia le sobrescribe, si aún le sobrescribe algo. */
  overridden?: boolean;
  /** Recorrer también lo que cuelga de ella, como en la auditoría (una instancia con capas sueltas). */
  deep?: boolean;
}

export interface Settings {
  enabled: Record<CheckId, boolean>;
  /** Idioma de la interfaz y de los hallazgos. Se guarda por usuario. */
  language: LanguageSetting;
  /** Detectar las colecciones primitivas automáticamente (ocultas o con nombre de primitiva, sin alias). */
  primitiveAuto: boolean;
  /** Colecciones tratadas como primitivas cuando primitiveAuto es false. Se guarda por archivo. */
  primitiveCollectionIds: string[];
  touchMin: number;
  includeHidden: boolean;
  /** Saltarse las capas bloqueadas en Figma, con lo que contienen. */
  skipLocked: boolean;
  includeInstanceInternals: boolean;
  includeTopLevelFrames: boolean;
  /** Revisar el espaciado y el radio solo dentro de componentes: para archivos de biblioteca. */
  spacingComponentsOnly: boolean;
  ignorePrefixes: string[];
  snapToScale: boolean;
  /** Estados de los botones y de cualquier control que no sea un campo ni un control de selección. */
  requiredStates: string[];
  /** Estados de los campos y de los controles de selección, que no se pulsan como un botón. */
  fieldStates: string[];
  interactivePattern: string;
  minDescriptionLength: number;
  /** Pedir a cada componente un enlace de documentación. */
  requireDocLinks: boolean;
}

export interface CollectionInfo {
  id: string;
  name: string;
  hidden: boolean;
  colorCount: number;
  floatCount: number;
  modeNames: string[];
  isPrimitive: boolean;
  /** La biblioteca de la que viene, si no es del archivo; vacío si es de un kit, que no lo dice. */
  library?: string;
}

export interface FixItem {
  nodeId: string;
  fix: FixHint;
}

export type UIToCode =
  | { type: 'init'; locale?: string }
  /** Con los ajustes que tenga el archivo al empezar: el sandbox los lee. */
  | { type: 'audit'; scope: Scope }
  | { type: 'cancel' }
  /** Respuesta a `pause`: la auditoría puede seguir. */
  | { type: 'resume'; id: number }
  | { type: 'select'; nodeIds: string[] }
  | { type: 'fix'; checkId: CheckId; items: FixItem[] }
  /** Deshace la tanda que el sandbox numeró al corregir, si sigue siendo lo último que ha cambiado. */
  | { type: 'undo'; id: number }
  /** Ctrl+Z con el foco en el plugin y nada que deshacer desde el aviso: el deshacer de siempre de Figma. */
  | { type: 'undo-last' }
  | { type: 'ignore'; keys: string[]; ignore: boolean }
  /** components: los de la lista, para saber cuáles siguen existiendo. after: las capas que acaba de cambiar una corrección. */
  | { type: 'recheck'; targets: RecheckTarget[]; components: string[]; after?: 'fix' }
  /** Solo lo que cambia el borrador, para no pisar lo que otra persona haya guardado en el archivo. */
  | { type: 'save-settings'; edits: Partial<Settings>; silent?: boolean }
  | { type: 'notify'; message: string }
  | { type: 'resize'; width: number; height: number };

export type CodeToUI =
  | {
      type: 'ready';
      fileName: string;
      collections: CollectionInfo[];
      settings: Settings;
      selectionCount: number;
      checks: CheckMeta[];
    }
  | { type: 'progress'; phase: string; scanned: number; findings: number }
  /** La auditoría ha cedido el hilo y espera `resume` con el mismo id, pasados `ms` (ver `uiPause`). */
  | { type: 'pause'; id: number; ms: number }
  | {
      type: 'results';
      findings: Finding[];
      scope: Scope;
      scanned: number;
      pages: number;
      durationMs: number;
      truncated: CheckId[];
      skippedContrast: number;
      skippedGraphics: number;
      /** La auditoría se canceló a medias: los hallazgos son parciales. */
      cancelled?: boolean;
      /** Capas de slots que Figma devolvió sueltas, sin sitio en la página. */
      looseNodes?: number;
      /** Tipos de token que no se usan, con cuántos valores escritos a mano no se avisan por eso capa a capa. */
      untokenized?: Partial<Record<'spacing' | 'radius', number>>;
      /** Reglas que fallaron en alguna capa, y en cuántas: ahí no se sabe si se cumplen. */
      failed?: Partial<Record<CheckId, number>>;
      /** Capas que no se pudieron leer, o de las que no se vio lo de dentro. */
      unread?: number;
      /** Ids de las capas bloqueadas que se han saltado, con lo que contienen (ver `Settings.skipLocked`). */
      locked?: string[];
      /** Bibliotecas cuyas variables no llegaron a tiempo, por su nombre (vacío si no se sabe): se auditó sin ellas. */
      missingLibraries?: string[];
      /** Los componentes auditados enteros, en el orden del recorrido. */
      components?: ComponentInfo[];
      /** Los ajustes con los que se auditó: si luego cambian, la lista y el informe son de otra Definición de hecho. */
      settings: Settings;
    }
  /** undoId: la tanda, mientras «Deshacer» pueda deshacerla; no llega si no se corrigió nada. */
  | { type: 'fixed'; checkId: CheckId; fixed: FixItem[]; skipped: number; undoId?: number }
  /**
   * undone: Figma ha quitado la tanda. expired: ya no era lo último (otro cambio, o las capas cambiaron
   * después). other: Figma ha deshecho otro cambio, posterior, y las correcciones siguen puestas.
   */
  | { type: 'undone'; id: number; result: 'undone' | 'expired' | 'other' }
  /** Ha cambiado algo más en el archivo: esa tanda ya no se puede deshacer desde el plugin. */
  | { type: 'undo-gone'; id: number }
  | { type: 'ignored'; keys: string[]; ignore: boolean }
  /** Los hallazgos nuevos de las capas revisadas otra vez, que sustituyen a los suyos. */
  | { type: 'rechecked'; after?: 'fix'; targets: RecheckTarget[]; findings: Finding[]; durationMs: number; cancelled: boolean; failed?: Partial<Record<CheckId, number>>; unread?: number; locked?: string[]; missingLibraries?: string[]; components?: ComponentInfo[]; alive?: Array<{ id: string; name: string }> }
  /** La página ha cambiado desde los últimos resultados. */
  | { type: 'stale' }
  /** Los ajustes que valen: tras guardar, o al auditar si alguien los ha cambiado en el archivo. */
  | { type: 'settings'; settings: Settings }
  | { type: 'collections'; collections: CollectionInfo[] }
  /** Cuántas variables de las bibliotecas y los kits se han importado de cuántas; done = total, que ya acabó. */
  | { type: 'libraries'; done: number; total: number }
  | { type: 'selection'; count: number }
  /** for: la petición que falló, para que la UI deje de esperar solo esa. Sin ella, un fallo de la auditoría. */
  | { type: 'error'; message: string; detail?: string; for?: UIToCode['type'] };
