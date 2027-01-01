// Sandbox del plugin: recibe órdenes de la UI, audita y corrige.
import type { CodeToUI, FixItem, Settings, UIToCode } from './types';
import { CHECK_METAS } from './checks';
import { AuditContext } from './context';
import type { FloatKind } from './context';
import { runAudit } from './audit';
import { onLibraryProgress } from './library';
import type { Patience } from './library';
import { applyFix, loadFonts } from './fixes';
import { LastFix } from './undo';
import type { FixedLayer, UndoResult } from './undo';
import { OwnChanges, SelectedComponents } from './changes';
import { findNodes } from './nodes';
import { writeIgnored } from './ignore';
import { uiPause } from './pause';
import { PANEL_SIZE, fitPanel } from './panel';
import { DEFAULT_SETTINGS, loadSettings, mergeSettings, saveSettings } from './settings';
import { resolveLang } from './i18n';
import type { Lang, Text } from './i18n';

const post = (msg: CodeToUI) => figma.ui.postMessage(msg);

figma.showUI(__html__, { ...PANEL_SIZE, themeColors: true });

/** La auditoría cede el hilo esperando a la UI: así sigue también con Figma tapado. */
const pauser = uiPause((id, ms) => post({ type: 'pause', id, ms }));

// La primera vez en un archivo, importar las variables de un kit grande tarda: las 196 de Material 3, 9,9 s. El
// panel lo dice, para que la auditoría que espera no parezca colgada.
onLibraryProgress((done, total) => post({ type: 'libraries', done, total }));

let settings: Settings = DEFAULT_SETTINGS;
let busy = false;
/** Lo pone la UI con "Cancelar"; el recorrido lo mira cada vez que cede el hilo. */
let cancelRequested = false;
const shouldStop = () => cancelRequested;
/**
 * Con la pestaña del archivo en segundo plano, Figma no contesta al importar variables hasta volver a ella (visto el
 * 30-12-2026 en Material 3): sin un límite, la auditoría se quedaba en «Preparando…» y no se podía ni cancelar.
 */
const patience: Patience = { pause: pauser.pause };
/** Idioma del sistema, que llega de la UI al arrancar: el sandbox no tiene navigator. */
let locale: string | null = null;

const lang = (): Lang => resolveLang(settings.language, locale);
const say = (text: Text) => text[lang()];

/** Página cuyos cambios se vigilan desde los últimos resultados, para avisar a la UI de que han envejecido. */
let watched: PageNode | null = null;
let staleSent = false;
/**
 * Hasta cuándo no cuentan los cambios: los que hace el propio plugin (corregir, ignorar, guardar ajustes) no
 * dejan viejos los resultados, porque la UI ya los refleja. Figma avisa de ellos un poco después, y si tarda más se
 * reconocen por sus capas (`own`).
 */
let quietUntil = 0;
const quiet = (ms = 1500) => {
  quietUntil = Date.now() + ms;
};
const own = new OwnChanges();
const components = new SelectedComponents();
/** El plugin ha terminado de cambiar capas: los componentes seleccionados son los de ahora. */
function settled(): void {
  components.take(figma.currentPage.selection);
  quiet();
}
/** Última tanda corregida, mientras «Deshacer» pueda quitarla, y sus capas. */
const lastFix = new LastFix();
let lastFixed: string[] = [];
/**
 * Los tipos de token que la última auditoría dio por no usados. «Actualizar la lista» decide igual: con solo las
 * capas que tienen hallazgos, haría aparecer o desaparecer lo escrito a mano.
 */
let lastWithoutTokens: FloatKind[] = [];
/** Lo que se seleccionó para la última auditoría, si fue de una selección: tampoco entonces contaba lo que lo contiene. */
let lastSelection: string[] = [];
/** El idioma de la última auditoría: lo que se vuelve a mirar va a la misma lista. */
let lastLang: Lang | undefined;
/** Otro cambio en el archivo: la UI deja de ofrecer «Deshacer». */
function forgetFix(): void {
  const id = lastFix.forget();
  if (id !== undefined) post({ type: 'undo-gone', id });
}
/** Ha cambiado algo: lo tuyo retira «Deshacer», y lo de cualquiera deja viejos los resultados. */
function onChange(local: boolean): void {
  if (Date.now() < quietUntil) return;
  // Lo que cambia otra persona no entra en tu historial de deshacer.
  if (local) forgetFix();
  if (!watched || staleSent) return;
  staleSent = true;
  post({ type: 'stale' });
}
const onPageChange = (event: NodeChangeEvent) => {
  const others = own.others(event.nodeChanges);
  if (others.length) onChange(others.some((c) => c.origin === 'LOCAL'));
};
/** Lo que cambias en un componente no llega como cambio de la página: se mira si los seleccionados siguen igual. */
function lookAtComponents(): void {
  if (Date.now() < quietUntil || !components.changed()) return;
  components.take(figma.currentPage.selection);
  onChange(true);
}
/** La vigilancia sigue a la página actual. */
function followPage(): void {
  const page = figma.currentPage;
  if (watched === page) return;
  watched?.off('nodechange', onPageChange);
  page.on('nodechange', onPageChange);
  watched = page;
  own.forget();
}
/** Con unos resultados recién enviados, cualquier cambio posterior los deja viejos. */
function watchChanges(): void {
  staleSent = false;
  followPage();
  components.take(figma.currentPage.selection);
}

/**
 * Vuelve a leer los ajustes del archivo, que otra persona puede haber cambiado con el plugin abierto. Si han
 * cambiado, la UI recibe los nuevos.
 */
async function refreshSettings(): Promise<void> {
  const fresh = await loadSettings();
  const changed = JSON.stringify(fresh) !== JSON.stringify(settings);
  settings = fresh;
  if (changed) post({ type: 'settings', settings });
}

async function sendReady(): Promise<void> {
  settings = await loadSettings();
  // El panel no espera a las bibliotecas: sus variables se importan después y la lista de colecciones se completa.
  const ctx = new AuditContext(settings);
  await ctx.init({ libraries: false });
  post({
    type: 'ready',
    fileName: figma.root.name,
    collections: ctx.collectionsInfo(),
    settings,
    selectionCount: figma.currentPage.selection.length,
    checks: CHECK_METAS,
  });
  void withLibraries();
}

/** Importa las variables de las bibliotecas (se guardan para la sesión) y manda la lista completa de colecciones. */
async function withLibraries(): Promise<void> {
  try {
    const ctx = new AuditContext(settings);
    // Los kits que usa la página actual también: la primera auditoría ya no tendrá que esperar a importarlos.
    await ctx.init({ scan: figma.currentPage.children });
    if (ctx.libraryCollections.length) post({ type: 'collections', collections: ctx.collectionsInfo() });
  } catch (e) {
    if (__DEV__) console.warn('[dod-lint] no se pudieron leer las bibliotecas', e);
  }
}

async function audit(scope: 'selection' | 'page' | 'file'): Promise<void> {
  if (busy) {
    post({ type: 'error', message: say({ es: 'Ya hay una auditoría en curso. Espera a que termine.', en: 'An audit is already running. Wait for it to finish.' }) });
    return;
  }
  // Se audita con la Definición de hecho que tiene ahora el archivo.
  await refreshSettings();
  if (!Object.values(settings.enabled).some(Boolean)) {
    post({ type: 'error', message: say({ es: 'Activa al menos una comprobación antes de auditar.', en: 'Turn on at least one check before auditing.' }) });
    return;
  }
  busy = true;
  try {
    const phase = say({ es: 'Analizando', en: 'Scanning' });
    const selection = scope === 'selection' ? figma.currentPage.selection.map((n) => n.id) : [];
    const language = lang();
    const result = await runAudit(scope, settings, {
      lang: language,
      onProgress: (scanned, findings) => post({ type: 'progress', phase, scanned, findings }),
      shouldStop,
      pause: pauser.pause,
      patience: { ...patience, stop: shouldStop },
    });
    lastWithoutTokens = Object.keys(result.untokenized) as FloatKind[];
    lastSelection = selection;
    lastLang = language;
    post({ type: 'results', scope, settings, ...result });
    watchChanges();
  } finally {
    busy = false;
  }
}

/** Vuelve a revisar solo unas capas, sin bajar a sus hijos, y devuelve lo que sale para sustituir lo suyo. */
async function recheck(msg: Extract<UIToCode, { type: 'recheck' }>): Promise<void> {
  if (busy) {
    post({ type: 'error', message: say({ es: 'Ya hay una auditoría en curso. Espera a que termine.', en: 'An audit is already running. Wait for it to finish.' }) });
    return;
  }
  busy = true;
  try {
    // Sin volver a leer el archivo: la lista se actualiza con los ajustes que ya enseña la UI.
    const result = await runAudit('page', settings, {
      lang: lastLang ?? lang(),
      recheck: msg.targets,
      components: msg.components,
      within: lastSelection,
      withoutTokens: lastWithoutTokens,
      shouldStop,
      pause: pauser.pause,
      patience: { ...patience, stop: shouldStop },
    });
    post({ type: 'rechecked', after: msg.after, targets: msg.targets, ...result });
    // La que sigue a una corrección solo mira esas capas: lo que haya cambiado mientras tanto en otras sigue contando.
    if (!msg.after) watchChanges();
  } finally {
    busy = false;
  }
}

function pageOf(node: BaseNode): PageNode | null {
  let cur: BaseNode | null = node;
  while (cur && cur.type !== 'PAGE') cur = cur.parent;
  return (cur as PageNode | null) ?? null;
}

/** La última selección pedida: con las flechas llegan varias seguidas, y una anterior más lenta no debe quedar encima. */
let selecting = 0;

/** Selecciona las capas de una fila: una, la misma en varias variantes de un set o todas las que repiten un valor. */
async function select(nodeIds: string[]): Promise<void> {
  const turn = ++selecting;
  const found: BaseNode[] = [];
  const nodes = await findNodes(nodeIds);
  if (turn !== selecting) return;
  for (const id of nodeIds) {
    const node = nodes.get(id);
    if (node && node.type !== 'DOCUMENT') found.push(node);
  }
  // Un valor puede estar en varias páginas y solo se puede seleccionar en una: la que se ve, si tiene alguna.
  const layers = found.filter((n): n is SceneNode => n.type !== 'PAGE');
  const first = layers.find((n) => pageOf(n) === figma.currentPage) ?? [...layers, ...found][0];
  if (!first) {
    figma.notify(say({ es: 'Esa capa ya no existe', en: 'That layer no longer exists' }));
    return;
  }
  // Un hallazgo de la propia página (sus modos): se va a ella sin seleccionar nada.
  if (first.type === 'PAGE') {
    if (first !== figma.currentPage) await figma.setCurrentPageAsync(first);
    if (turn !== selecting) return;
    figma.currentPage.selection = [];
    figma.notify(say({ es: `Está en la propia página «${first.name}»`, en: `It’s on the page "${first.name}" itself` }));
    return;
  }
  const page = pageOf(first);
  if (page && page !== figma.currentPage) await figma.setCurrentPageAsync(page);
  if (turn !== selecting) return;
  const scene = layers.filter((n) => pageOf(n) === figma.currentPage);
  figma.currentPage.selection = scene;
  figma.viewport.scrollAndZoomIntoView(scene);
  const rest = layers.length - scene.length;
  if (rest) figma.notify(say({ es: `Seleccionadas ${scene.length} en esta página; hay ${rest} en otras`, en: `${scene.length} selected on this page; ${rest} on other pages` }));
  else if (scene.length > 1) figma.notify(say({ es: `${scene.length} capas seleccionadas`, en: `${scene.length} layers selected` }));
}

async function fix(msg: Extract<UIToCode, { type: 'fix' }>): Promise<void> {
  // Cierra cualquier acción previa del plugin para que el lote sea un paso de deshacer limpio.
  figma.commitUndo();
  quiet(60_000);
  lastFix.forget();
  const fixed: FixItem[] = [];
  const done: FixedLayer[] = [];
  let skipped = 0;
  try {
    const ctx = new AuditContext(settings);
    await ctx.init({ patience });
    const nodes = await findNodes(msg.items.map((i) => i.nodeId));
    await loadFonts(msg.items.map((i) => ({ node: nodes.get(i.nodeId), fix: i.fix })), ctx);
    for (const item of msg.items) {
      try {
        const node = nodes.get(item.nodeId) ?? null;
        if (!node || node.type === 'DOCUMENT') {
          skipped++;
          continue;
        }
        const ok = await applyFix(node as SceneNode | PageNode, item.fix, ctx);
        if (ok) {
          own.expect(item.nodeId);
          fixed.push(item);
          done.push({ node: node as SceneNode | PageNode, fix: item.fix });
        } else skipped++;
      } catch (e) {
        if (__DEV__) console.warn('[dod-lint] corrección fallida', item, e);
        skipped++;
      }
    }
  } finally {
    // Aunque falle a medias, lo aplicado queda en un solo paso de deshacer y los cambios vuelven a contar.
    figma.commitUndo();
    lastFixed = fixed.map((i) => i.nodeId);
    settled();
  }
  // Sin aviso de Figma: la UI lo da, con su «Deshacer».
  post({ type: 'fixed', checkId: msg.checkId, fixed, skipped, undoId: lastFix.remember(done) });
}

/** Mensajes para personas; el detalle técnico solo viaja en desarrollo. */
function friendly(type: UIToCode['type'] | undefined): string {
  switch (type) {
    case 'audit':
      return say({ es: 'No se pudo completar la auditoría. Vuelve a intentarlo.', en: 'The audit couldn’t finish. Try again.' });
    case 'recheck':
      return say({ es: 'No se pudo revisar de nuevo. Vuelve a intentarlo.', en: 'Couldn’t check again. Try again.' });
    case 'select':
      return say({ es: 'No se pudo seleccionar la capa; puede que ya no exista.', en: 'Couldn’t select the layer; it may no longer exist.' });
    case 'fix':
      return say({ es: 'No se pudieron aplicar las correcciones.', en: 'Couldn’t apply the fixes.' });
    case 'undo':
      return say({ es: 'No se pudo deshacer. Ctrl+Z (Cmd+Z en Mac) lo deshace a mano.', en: 'Couldn’t undo. Ctrl+Z (Cmd+Z on Mac) undoes it by hand.' });
    case 'save-settings':
      return say({ es: 'No se pudieron guardar los ajustes. ¿Tienes permiso de edición en este archivo?', en: 'Couldn’t save the settings. Do you have edit access to this file?' });
    case 'ignore':
      return say({ es: 'No se pudo guardar. ¿Tienes permiso de edición en este archivo?', en: 'Couldn’t save it. Do you have edit access to this file?' });
    default:
      return say({ es: 'Algo falló. Cierra y vuelve a abrir el plugin.', en: 'Something went wrong. Close and reopen the plugin.' });
  }
}

/**
 * Lo que escribe en el archivo, o lo recorre entero, va de uno en uno. El manejador de mensajes es asíncrono: sin
 * esto, ignorar en mitad de una tanda entraba en su paso de deshacer, y una auditoría leía capas a medio corregir.
 * Cancelar, seleccionar y lo demás no esperan.
 */
let queue: Promise<unknown> = Promise.resolve();
function exclusive(job: () => Promise<void> | void): Promise<void> {
  const run = queue.then(job);
  queue = run.catch(() => undefined);
  return run;
}

figma.ui.onmessage = async (msg: UIToCode) => {
  try {
    switch (msg.type) {
      case 'init':
        locale = msg.locale ?? null;
        await sendReady();
        break;
      case 'audit':
        // Al pedirla, y no al empezar: «Cancelar» también vale mientras espera a que acabe lo anterior.
        cancelRequested = false;
        await exclusive(() => audit(msg.scope));
        break;
      case 'cancel':
        cancelRequested = true;
        break;
      case 'resume':
        pauser.resume(msg.id);
        break;
      case 'select':
        await select(msg.nodeIds);
        break;
      case 'fix':
        await exclusive(() => fix(msg));
        break;
      case 'undo':
        // Lo que se esté volviendo a mirar tras esa corrección ya no hace falta.
        cancelRequested = true;
        await exclusive(async () => {
          // El deshacer también llega como cambio de la página, y no deja viejos los resultados.
          quiet(60_000);
          let result: UndoResult;
          try {
            result = await lastFix.undo(msg.id, () => figma.triggerUndo());
            if (result === 'undone') own.expect(...lastFixed);
          } finally {
            settled();
          }
          post({ type: 'undone', id: msg.id, result });
        });
        break;
      case 'undo-last':
        await exclusive(() => {
          // Con el foco en el plugin, Figma no recibe Ctrl+Z. Lo que se deshaga sí cuenta como cambio: se acaba
          // cualquier silencio que quedara de lo último del plugin.
          quietUntil = 0;
          own.forget();
          figma.triggerUndo();
        });
        break;
      case 'ignore':
        await exclusive(() => {
          quiet();
          forgetFix();
          writeIgnored(msg.keys, msg.ignore);
          post({ type: 'ignored', keys: msg.keys, ignore: msg.ignore });
        });
        break;
      case 'recheck':
        cancelRequested = false;
        await exclusive(() => recheck(msg));
        break;
      case 'save-settings':
        await exclusive(async () => {
          quiet();
          forgetFix();
          try {
            // Lo que has cambiado, encima de lo que tenga ahora el archivo.
            await saveSettings(mergeSettings(await loadSettings(), msg.edits));
          } finally {
            // La UI se queda con lo guardado de verdad, también si no se pudo escribir en el archivo.
            settings = await loadSettings();
            post({ type: 'settings', settings });
          }
          if (!msg.silent) figma.notify(say({ es: 'Ajustes guardados', en: 'Settings saved' }));
          const ctx = new AuditContext(settings);
          await ctx.init({ patience });
          post({ type: 'collections', collections: ctx.collectionsInfo() });
        });
        break;
      case 'notify':
        figma.notify(msg.message);
        break;
      case 'resize': {
        const { width, height } = fitPanel(msg);
        figma.ui.resize(width, height);
        break;
      }
    }
  } catch (e) {
    // busy lo sueltan audit y recheck en su finally: aquí lo soltaría el fallo de cualquier otra petición.
    const detail = e instanceof Error ? e.message : String(e);
    console.error('[dod-lint]', e);
    // La que sigue a una corrección no la ha pedido nadie: si falla, la lista se da por vieja, y se puede actualizar.
    if (msg?.type === 'recheck' && msg.after) {
      post({ type: 'rechecked', after: msg.after, targets: msg.targets, findings: [], durationMs: 0, cancelled: true });
      post({ type: 'stale' });
    } else post({ type: 'error', message: friendly(msg?.type), detail: __DEV__ ? detail : undefined, for: msg?.type });
  }
};

figma.on('selectionchange', () => {
  lookAtComponents();
  if (watched) components.take(figma.currentPage.selection);
  post({ type: 'selection', count: figma.currentPage.selection.length });
});
// Y cada segundo, para que la franja salga con el cambio y no al volver al panel.
setInterval(lookAtComponents, 1000);
// Editar un estilo cambia las capas que lo usan sin llegar como cambio de capas, y también entra en el historial.
figma.on('stylechange', (event) => onChange(event.styleChanges.some((c) => c.origin === 'LOCAL')));
figma.on('currentpagechange', () => {
  post({ type: 'selection', count: figma.currentPage.selection.length });
  if (watched) followPage();
});
