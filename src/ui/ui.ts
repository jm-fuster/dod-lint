// Interfaz del plugin. Se renderiza entera a partir de `state` en cada cambio,
// conservando scroll y foco para que el re-render sea invisible.
import type { CategoryId, CheckId, CheckMeta, CodeToUI, CollectionInfo, ComponentInfo, Finding, FixHint, FixItem, Scope, Settings, Severity, UIToCode } from '../types';
import type { RGBA } from '../context';
import { DEFAULT_SETTINGS, changesAudit, countEdits, mergeSettings, settingsEdits, settingsFromText, settingsToText } from '../settings';
import { resolveLang } from '../i18n';
import type { Lang, LanguageSetting, Text } from '../i18n';
import { ignoredBy, isPlacedKey } from '../ignore';
import { homeOf, mergeRechecked, recheckTargets, targetsAfterFix } from '../recheck';
import { findingsByComponent, mergeComponents, statusOf } from '../components';
import type { ComponentStatus } from '../components';
import { rowsOf } from '../rows';
import type { Row } from '../rows';
import { canFix, fixedBy, optionsOf } from './choices';
import type { Option } from './choices';
import { neighbours, selectorOf } from './focus';
import { detailOf, problemsOf, shareOf } from './impact';
import type { Problem } from './impact';
import { ANCHORED, SEVERITY_LABEL, WORST, splitMessage } from './messages';
import { reportLines } from './report';
import { isValue, linesOf, valuesOf } from './values';
import type { Value } from './values';
import { mergeFailed, verdictOf } from './verdict';
import { fitPanel, resizeByKey, toggledPanel } from '../panel';
import { pelusa, type Mood } from '../pelusa';

/** Lo último que se puede deshacer desde el aviso de abajo: una tanda de correcciones o lo último ignorado. */
type Undo =
  | { kind: 'fix'; id: number; count: number; before: Finding[] }
  | { kind: 'ignore'; keys: string[]; ignore: boolean };
interface Toast {
  text: string;
  undo?: Undo;
  /** «Corrigiendo…»: se queda hasta que vuelva la tanda. */
  busy?: boolean;
}

interface State {
  ready: boolean;
  fileName: string;
  collections: CollectionInfo[];
  settings: Settings | null;
  selectionCount: number;
  checks: CheckMeta[];
  scope: Scope;
  running: boolean;
  cancelling: boolean;
  progress: { scanned: number; findings: number } | null;
  /** Variables de las bibliotecas y los kits que se están importando: cuántas van de cuántas. */
  libraryLoad: { done: number; total: number } | null;
  results: Extract<CodeToUI, { type: 'results' }> | null;
  findings: Finding[];
  /** Cómo se ve la lista: por regla, por impacto o por componente. Se queda como esté de una auditoría a otra (ver `viewNow`). */
  groupBy: 'rule' | 'impact' | 'component';
  /** Grupos abiertos: reglas, valores que se repiten, problemas, componentes por su id, `OUTSIDE` y `MEETING`. */
  open: Set<string>;
  shown: Map<string, number>;
  view: 'main' | 'settings' | 'report';
  notice: string | null;
  /** Aviso de abajo que se va solo; con «Deshacer» si lo último se puede deshacer desde aquí. */
  toast: Toast | null;
  /** Tanda que el sandbox está deshaciendo. */
  undoing: Extract<Undo, { kind: 'fix' }> | null;
  /** El próximo «ignorado» viene de «Deshacer»: no se ofrece deshacerlo otra vez. */
  undoingIgnore: boolean;
  /** Hay una tanda de correcciones en el sandbox: no se manda otra hasta que vuelva. */
  fixing: boolean;
  /** Ya ha vuelto, y el sandbox mira otra vez lo que ha cambiado con ella. */
  rechecking: boolean;
  /**
   * Lo último que se ha pulsado para corregir mientras tanto. Espera a que acabe, y se aplica con lo que diga entonces la
   * lista: con lo de antes, el sandbox lo daría por cambiado.
   */
  nextFix: (() => void) | null;
  /** Lo quitado al corregir desde la auditoría: «Actualizar la lista» revisa también sus capas, por si se deshizo. */
  fixedSince: Finding[];
  error: { message: string; detail?: string } | null;
  draft: Settings | null;
  /** Patrón de nombres a medio escribir que no compila: se conserva para corregirlo y no deja guardar. */
  badPattern: string | null;
  /** Qué ha pasado con los ajustes pegados de otro archivo. */
  pasted: { ok: boolean; text: string } | null;
  /** Los ajustes, como texto a la vista para copiarlo a mano: Figma no ha dejado copiarlos. */
  copyByHand: string | null;
  /** Tras una auditoría, llevar la vista al principio de los resultados. */
  scrollToResults: boolean;
  /** Reglas con la descripción abierta en ajustes. */
  rulesInfo: Set<CheckId>;
  /**
   * Las severidades que se ven. La información empieza oculta: en la página Buttons de Material 3 eran 2.013 de
   * 3.185 hallazgos, y tapaba los 144 errores y los 1.028 avisos (octubre de 2026).
   */
  severities: ReadonlySet<Severity>;
  fixableOnly: boolean;
  /** Ver solo los hallazgos ignorados, para recuperarlos. */
  showIgnored: boolean;
  /** La página ha cambiado desde los resultados: «Revisar de nuevo» se destaca. */
  stale: boolean;
  query: string;
  /** Fila del último hallazgo seleccionado en el lienzo. */
  active: string | null;
  /** La línea, por su clave, que tiene abiertas debajo las correcciones entre las que elegir. */
  choosing: string | null;
}

const state: State = {
  ready: false,
  fileName: '',
  collections: [],
  settings: null,
  selectionCount: 0,
  checks: [],
  scope: 'page',
  running: false,
  cancelling: false,
  progress: null,
  libraryLoad: null,
  results: null,
  findings: [],
  groupBy: 'rule',
  open: new Set(),
  shown: new Map(),
  view: 'main',
  notice: null,
  toast: null,
  undoing: null,
  undoingIgnore: false,
  fixing: false,
  rechecking: false,
  nextFix: null,
  fixedSince: [],
  error: null,
  draft: null,
  badPattern: null,
  pasted: null,
  copyByHand: null,
  scrollToResults: false,
  rulesInfo: new Set(),
  severities: new Set<Severity>(['error', 'warning']),
  fixableOnly: false,
  showIgnored: false,
  stale: false,
  query: '',
  active: null,
  choosing: null,
};

const PAGE_SIZE = 150;
/** En la vista por componente, lo que no es de ninguno y los que ya cumplen: dos grupos más. */
const OUTSIDE = 'outside';
const MEETING = 'meeting';
const app = document.getElementById('app')!;
const status = document.getElementById('status')!;
const post = (msg: UIToCode) => parent.postMessage({ pluginMessage: msg }, '*');

/** Idioma de la interfaz: el de los ajustes o, en automático, el del sistema. */
const lang = (): Lang => resolveLang(state.settings?.language, navigator.language);
const tx = (text: Text) => text[lang()];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Nombre de cada categoría, en el orden en que salen en la interfaz y en el informe. */
const CATEGORIES: Record<CategoryId, Text> = {
  layout: { es: 'Layout', en: 'Layout' },
  tokens: { es: 'Tokens', en: 'Tokens' },
  text: { es: 'Texto', en: 'Text' },
  components: { es: 'Componentes', en: 'Components' },
  slots: { es: 'Slots', en: 'Slots' },
  references: { es: 'Referencias', en: 'References' },
  accessibility: { es: 'Accesibilidad', en: 'Accessibility' },
};
const CATEGORY_ORDER = Object.keys(CATEGORIES) as CategoryId[];
/** Reglas agrupadas por categoría; dentro de cada una, en el orden en que las registra el sandbox. */
const orderedChecks = () => [...state.checks].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category));

const iconRules: string[] = [];
/**
 * Icono de trazo de 16 × 16, pintado con una máscara del color del texto. Un solo elemento por icono: con cientos de
 * filas, los SVG en línea eran un tercio de la página y casi la mitad de lo que costaba pintarla. El CSP de un plugin
 * sin red es `default-src data:`, así que las máscaras en data: cargan.
 */
const maskOf = (paint: string, body: string) => {
  const name = `i${iconRules.length}`;
  const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" ${paint}>${body}</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(src)}")`;
  iconRules.push(`.${name}{-webkit-mask-image:${url};mask-image:${url}}`);
  return `mask ${name}`;
};
const svg = (body: string, cls = 'ico') =>
  `<span class="${cls} ${maskOf('fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"', body)}" aria-hidden="true"></span>`;
/**
 * La gravedad, por su forma además de por su color: disco, triángulo y aro, y una marca para lo que cumple. Rojo y
 * ámbar se confunden con daltonismo y en blanco y negro (visto el 30-12-2026).
 */
const FILLED = 'fill="#000" stroke="#000" stroke-width="2" stroke-linejoin="round"';
const MARK_SHAPE = {
  error: maskOf(FILLED, '<circle cx="8" cy="8" r="6"/>'),
  warning: maskOf(FILLED, '<path d="M8 2.5L14.5 13.5h-13z"/>'),
  info: maskOf('fill="none" stroke="#000" stroke-width="3"', '<circle cx="8" cy="8" r="5.5"/>'),
  met: maskOf('fill="none" stroke="#000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"', '<path d="M2.5 8.5l3.75 4 7.25-8.5"/>'),
};
/** Una marca de gravedad. Con `label`, el lector la dice; sin él, es que el texto de al lado ya lo dice. */
const mark = (kind: keyof typeof MARK_SHAPE, label?: string) =>
  `<span class="sev-mark ${kind} ${MARK_SHAPE[kind]}" ${label ? `role="img" aria-label="${label}" title="${label}"` : 'aria-hidden="true"'}></span>`;
/** La marca (docs/brand.md), solo donde no hay lista. Los tonos son variables: cambian con el tema claro y oscuro de Figma. */
const mascot = (mood: Mood) =>
  `<svg class="pelusa ${mood}" viewBox="0 0 400 400" aria-hidden="true">${pelusa({ mood, detail: 0.45, tones: ['var(--pelusa-0)', 'var(--pelusa-1)', 'var(--pelusa-2)', 'var(--pelusa-3)'] })}</svg>`;
const MASCOT = { empty: mascot('curious'), running: mascot('searching'), meets: mascot('happy') };
const ICON = {
  settings: svg('<path d="M3 5h4M11 5h2M3 11h2M9 11h4"/><circle cx="9" cy="5" r="1.75"/><circle cx="7" cy="11" r="1.75"/>'),
  search: svg('<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25L13 13"/>', 'ico sm'),
  close: svg('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>', 'ico sm'),
  chevron: svg('<path d="M4.5 6.5L8 10l3.5-3.5"/>'),
  down: svg('<path d="M4 6l4 4 4-4"/>', 'ico sm'),
  // Llave inglesa: corregir es reparar, no magia.
  fix: svg('<path d="M10.2 2.6a3.3 3.3 0 0 0-3.9 4.35L2.7 10.55a1.45 1.45 0 0 0 2.05 2.05l3.6-3.6a3.3 3.3 0 0 0 4.35-3.9l-2.05 2.05-1.75-.35-.35-1.75z"/>', 'ico sm'),
  info: svg('<circle cx="8" cy="8" r="5.75"/><path d="M8 7.5v3.5M8 5.25v.01"/>', 'ico sm'),
  back: svg('<path d="M9.5 4L5.5 8l4 4"/>'),
  grip: svg('<path d="M13 7l-6 6M13 11l-2 2"/>', 'ico sm'),
  refresh: svg('<path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71"/><path d="M13.25 2.5v2.75H10.5"/>', 'ico sm'),
  eye: svg('<path d="M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8z"/><circle cx="8" cy="8" r="1.75"/>', 'ico sm'),
  unchecked: svg('<rect x="3" y="3" width="10" height="10" rx="2.5"/>', 'ico sm'),
  checked: svg('<rect x="3" y="3" width="10" height="10" rx="2.5"/><path d="M5.5 8.25l1.75 1.75 3.25-3.5"/>', 'ico sm'),
  locate: svg('<circle cx="8" cy="8" r="3.25"/><path d="M8 1.75v2.5M8 11.75v2.5M1.75 8h2.5M11.75 8h2.5"/>', 'ico sm'),
  eyeOff: svg('<path d="M2.5 2.5l11 11"/><path d="M6.5 4A6 6 0 0 1 8 3.75C12 3.75 14.25 8 14.25 8a11.5 11.5 0 0 1-1.85 2.45M9.6 12a6 6 0 0 1-1.6.25C4 12.25 1.75 8 1.75 8A11.6 11.6 0 0 1 4 5.2"/>', 'ico sm'),
};
document.head.insertAdjacentHTML('beforeend', `<style>${iconRules.join('')}</style>`);

/** Lo dice el lector de pantalla, sin mover el foco. Dos anuncios iguales seguidos no se repetirían: el segundo lleva un espacio más. */
const announce = (text: string) => {
  status.textContent = text === status.textContent ? `${text}\u00a0` : text;
};
/** El progreso cambia unas diez veces por segundo: en pantalla se ve cada cambio, y el lector lo dice de vez en cuando. */
const PROGRESS_EVERY = 10_000;
let progressSaid = 0;
function announceProgress(text: string) {
  if (Date.now() - progressSaid < PROGRESS_EVERY) return;
  progressSaid = Date.now();
  announce(text);
}

let toastTimer = 0;
/** Aviso de abajo que se va solo: confirma algo que ya se ve en la lista y, si se puede, ofrece deshacerlo. */
function flash(text: string, undo?: Undo) {
  const toast: Toast = { text, undo };
  state.toast = toast;
  clearTimeout(toastTimer);
  const hide = () => {
    if (state.toast !== toast) return;
    // Con el ratón o el foco encima, espera: puede estar a punto de pulsar «Deshacer».
    if (document.querySelector('.toast:hover, .toast:focus-within')) {
      toastTimer = window.setTimeout(hide, 1500);
      return;
    }
    state.toast = null;
    render();
  };
  toastTimer = window.setTimeout(hide, undo ? 8000 : 5000);
}

/** Recuentos con el separador de miles de cada idioma: «8800» en español, donde cuatro cifras van juntas, y «8,800» en inglés. */
const num = (n: number) => n.toLocaleString(lang() === 'es' ? 'es-ES' : 'en-US');

/** Capas, como las llama Figma en su panel; decía «nodos». */
const layersText = (n: number) => (n === 1 ? tx({ es: '1 capa', en: '1 layer' }) : tx({ es: `${num(n)} capas`, en: `${num(n)} layers` }));
const scannedText = (n: number) =>
  n === 1 ? tx({ es: '1 capa analizada', en: '1 layer scanned' }) : tx({ es: `${num(n)} capas analizadas`, en: `${num(n)} layers scanned` });
const findingsText = (n: number) => (n === 1 ? tx({ es: '1 hallazgo', en: '1 finding' }) : tx({ es: `${num(n)} hallazgos`, en: `${num(n)} findings` }));

const progressText = (scanned: number, findings: number) => `${scannedText(scanned)} · ${findingsText(findings)}`;
const libraryLoadText = ({ done, total }: { done: number; total: number }) =>
  tx({ es: `Cargando las variables de las bibliotecas: ${num(done)} de ${num(total)}…`, en: `Loading library variables: ${num(done)} of ${num(total)}…` });
/** Mientras se audita: lo recorrido o, si aún se espera a las bibliotecas, lo que llevan. */
const runningText = () =>
  state.progress && state.progress.scanned
    ? progressText(state.progress.scanned, state.progress.findings)
    : state.libraryLoad
      ? libraryLoadText(state.libraryLoad)
      : tx({ es: 'Preparando…', en: 'Preparing…' });

/** Segundos con la coma o el punto que toque ("0,5 s" en español). */
const seconds = (ms: number) => `${(ms / 1000).toLocaleString(lang() === 'es' ? 'es-ES' : 'en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`;

// ---------- Mensajes del sandbox ----------

window.onmessage = (event: MessageEvent) => {
  const msg = event.data?.pluginMessage as CodeToUI | undefined;
  if (!msg) return;
  switch (msg.type) {
    case 'pause':
      // La auditoría ha cedido el hilo y espera la vuelta: se contesta enseguida o cuando diga, sin redibujar.
      if (msg.ms) setTimeout(() => post({ type: 'resume', id: msg.id }), msg.ms);
      else post({ type: 'resume', id: msg.id });
      return;
    case 'ready':
      state.ready = true;
      state.fileName = msg.fileName;
      state.collections = msg.collections;
      state.settings = msg.settings;
      state.selectionCount = msg.selectionCount;
      state.checks = msg.checks;
      if (state.scope === 'selection' && msg.selectionCount === 0) state.scope = 'page';
      break;
    case 'progress': {
      state.progress = { scanned: msg.scanned, findings: msg.findings };
      const text = progressText(msg.scanned, msg.findings);
      announceProgress(text);
      // Actualización en sitio: no hay que reconstruir la vista en cada tick.
      const el = document.getElementById('progress-text');
      if (el) {
        el.textContent = text;
        return;
      }
      if (state.view !== 'main') return;
      break;
    }
    case 'results':
      state.running = false;
      state.cancelling = false;
      state.progress = null;
      state.results = msg;
      state.scrollToResults = true;
      state.findings = msg.findings;
      state.open = new Set();
      state.shown = new Map();
      valueSizes.clear();
      problemSizes.clear();
      state.active = null;
      state.choosing = null;
      state.showIgnored = false;
      state.stale = false;
      state.fixedSince = [];
      state.nextFix = null;
      // Una tanda que acabase con la auditoría ya en marcha dejaría un «Deshacer» con la lista de antes.
      if (state.toast?.undo?.kind === 'fix') state.toast.undo = undefined;
      {
        const first = orderedChecks().find((c) => msg.findings.some((f) => f.checkId === c.id && f.severity === 'error' && !f.ignored));
        if (first) state.open.add(first.id);
      }
      {
        const [n, s] = [msg.findings.filter((f) => !f.ignored).length, msg.scanned];
        const notes: string[] = [];
        if (msg.cancelled) notes.push(tx({ es: `Auditoría cancelada: resultados parciales de ${layersText(s)}.`, en: `Audit cancelled: partial results from ${layersText(s)}.` }));
        // Arriba, y no solo al final de la lista. Sin hallazgos, ya lo dice el resultado.
        else if (msg.missingLibraries?.length && msg.findings.length) {
          const from = librariesText(msg.missingLibraries);
          notes.push(tx({
            es: `Figma no ha cargado a tiempo las variables ${from}: faltan las correcciones que las usan. Vuelve a auditar con este archivo a la vista.`,
            en: `Figma didn’t load the variables ${from} in time, so the fixes that use them are missing. Audit again with this file in view.`,
          }));
        }
        if (notes.length) state.notice = notes.join(' ');
        announce([tx({ es: `Auditoría terminada: ${findingsText(n)} en ${layersText(s)}`, en: `Audit finished: ${findingsText(n)} in ${layersText(s)}` }), ...notes].join('. '));
      }
      break;
    case 'fixed': {
      state.fixing = false;
      clearTimeout(fixingTimer);
      const before = state.findings;
      const applied = fixedBy(msg.fixed);
      const isDone = (f: Finding) => f.checkId === msg.checkId && applied(f);
      state.fixedSince = [...state.fixedSince, ...state.findings.filter(isDone)];
      state.findings = state.findings.filter((f) => !isDone(f));
      const [n, s] = [msg.fixed.length, msg.skipped];
      if (s) {
        // Esas capas ya no están como en la auditoría: la franja de «Actualizar la lista» las revisa de nuevo.
        state.stale = true;
        state.notice = tx({
          es: `${num(s)} sin corregir: la capa, la variable o el estilo cambiaron desde la auditoría. Actualiza la lista para ver cómo están ahora.`,
          en: `${num(s)} not fixed: the layer, the variable or the style changed after the audit. Update the list to see where they stand now.`,
        });
      }
      // La tanda anterior ya no se puede deshacer desde aquí: el sandbox solo guarda la última.
      state.toast = null;
      if (n) flash(tx({ es: `${num(n)} ${n === 1 ? 'corregido' : 'corregidos'}`, en: `${num(n)} fixed` }), msg.undoId ? { kind: 'fix', id: msg.undoId, count: n, before } : undefined);
      {
        const applied = n === 1 ? tx({ es: '1 corrección aplicada', en: '1 fix applied' }) : tx({ es: `${num(n)} correcciones aplicadas`, en: `${num(n)} fixes applied` });
        announce(s && state.notice ? `${applied}. ${state.notice}` : applied);
      }
      // Con otro color, otra medida u otro estilo puede haber cambiado más de lo que dice la lista: el contraste de un texto,
      // por ejemplo. Si se está auditando, ya vendrá en el resultado.
      const again = state.running || outdatedSettings() ? [] : targetsAfterFix(before, msg.fixed, new Set(state.results?.components?.map((c) => c.id)));
      if (again.length) {
        state.rechecking = true;
        post({ type: 'recheck', targets: again, components: [], after: 'fix' });
      }
      break;
    }
    case 'undone': {
      const u = state.undoing;
      if (!u || u.id !== msg.id) return;
      state.undoing = null;
      if (msg.result === 'undone') {
        // Figma ha quitado la tanda entera: la lista vuelve a como estaba justo antes de corregir.
        state.findings = u.before;
        focusNext = actedOn;
        flash(u.count === 1 ? tx({ es: 'Corrección deshecha', en: 'Fix undone' }) : tx({ es: `${num(u.count)} correcciones deshechas`, en: `${num(u.count)} fixes undone` }));
      } else {
        // No se sabe qué ha cambiado: la franja de arriba ofrece actualizar la lista.
        state.stale = true;
        state.notice =
          msg.result === 'other'
            ? tx({
                // Rehacer no llega desde el plugin: la API no tiene triggerRedo y Figma no recibe el atajo con el foco aquí.
                es: 'Figma ha deshecho un cambio posterior en lugar de las correcciones. Para rehacerlo, pulsa en el lienzo y luego Ctrl+Mayús+Z (Cmd+Mayús+Z en Mac).',
                en: 'Figma undid a later change instead of the fixes. To redo it, click the canvas, then press Ctrl+Shift+Z (Cmd+Shift+Z on Mac).',
              })
            : tx({
                es: 'Ya no se puede deshacer desde aquí: ha habido otro cambio después. Usa Ctrl+Z (Cmd+Z en Mac).',
                en: 'Can’t undo from here anymore: something else changed afterwards. Use Ctrl+Z (Cmd+Z on Mac).',
              });
      }
      announce(state.toast?.text ?? state.notice ?? '');
      break;
    }
    case 'undo-gone':
      if (state.toast?.undo?.kind !== 'fix' || state.toast.undo.id !== msg.id) return;
      // Ha cambiado algo más: el aviso se queda, sin «Deshacer».
      state.toast.undo = undefined;
      if (state.view !== 'main') return;
      break;
    case 'rechecked': {
      if (msg.after === 'fix') {
        // Se pone al día sola, sin mover nada de sitio ni quitar el aviso con «Deshacer».
        state.rechecking = false;
        if (msg.cancelled || !state.results) break;
        const merged = mergeRechecked(state.findings, msg.targets, msg.findings);
        const kept = new Set(merged);
        // Si la corrección se deshace en Figma, «Actualizar la lista» tiene que volver a mirar también esas capas.
        state.fixedSince = [...state.fixedSince, ...state.findings.filter((f) => !kept.has(f))];
        state.findings = merged;
        state.results.failed = mergeFailed(state.results.failed, msg.failed);
        break;
      }
      state.running = false;
      state.cancelling = false;
      state.progress = null;
      if (msg.cancelled) {
        state.notice = tx({ es: 'Revisión cancelada: la lista sigue como estaba.', en: 'Check cancelled: the list is unchanged.' });
        announce(state.notice);
        break;
      }
      const ids = new Set(msg.targets.map((t) => t.nodeId));
      const before = state.findings.filter((f) => ids.has(homeOf(f)) && !f.ignored).length;
      const after = msg.findings.filter((f) => !f.ignored).length;
      state.findings = mergeRechecked(state.findings, msg.targets, msg.findings);
      problemSizes.clear();
      if (state.results) {
        state.results.failed = mergeFailed(state.results.failed, msg.failed);
        state.results.unread = Math.max(state.results.unread ?? 0, msg.unread ?? 0);
        // Las que se han desbloqueado siguen contando: nadie las ha mirado todavía.
        state.results.locked = [...new Set([...(state.results.locked ?? []), ...(msg.locked ?? [])])];
        // Lo que faltó en la auditoría sigue faltando en las capas que no se han vuelto a mirar.
        state.results.missingLibraries = [...new Set([...(state.results.missingLibraries ?? []), ...(msg.missingLibraries ?? [])])];
        if (msg.alive) state.results.components = mergeComponents(state.results.components ?? [], msg.alive, msg.components ?? []);
      }
      state.stale = false;
      const n = ids.size;
      const time = seconds(msg.durationMs);
      flash(
        tx({
          es: `Lista actualizada: ${num(n)} ${n === 1 ? 'capa revisada' : 'capas revisadas'} en ${time}, ${num(before)} ${before === 1 ? 'hallazgo' : 'hallazgos'} antes y ${num(after)} ahora.`,
          en: `List updated: ${num(n)} ${n === 1 ? 'layer' : 'layers'} checked in ${time}, ${num(before)} ${before === 1 ? 'finding' : 'findings'} before and ${num(after)} now.`,
        }),
      );
      announce(state.toast?.text ?? '');
      break;
    }
    case 'stale':
      if (!state.results) return;
      state.stale = true;
      announce(PAGE_CHANGED());
      if (state.view !== 'main') return;
      break;
    case 'ignored': {
      const keys = new Set(msg.keys);
      let n = 0;
      for (const f of state.findings) {
        const by = msg.ignore ? ignoredBy(keys, f.ignoreKey) : f.ignored;
        if (!by || !keys.has(by) || (msg.ignore && f.ignored)) continue;
        f.ignored = msg.ignore ? by : undefined;
        n++;
      }
      ignoredVersion++;
      if (state.undoingIgnore) focusNext = actedOn;
      const text = msg.ignore
        ? n > 1
          ? tx({ es: `${num(n)} hallazgos ignorados en este archivo, también para quien lo abra con DoD Lint. Los tienes en «Ignorados».`, en: `${num(n)} findings ignored in this file, also for anyone who opens it with DoD Lint. They’re under “Ignored”.` })
          : tx({ es: 'Ignorado en este archivo, también para quien lo abra con DoD Lint. Lo tienes en «Ignorados».', en: 'Ignored in this file, also for anyone who opens it with DoD Lint. It’s under “Ignored”.' })
        : n > 1
          ? tx({ es: `${num(n)} hallazgos ya no se ignoran.`, en: `${num(n)} findings no longer ignored.` })
          : tx({ es: 'Ya no se ignora.', en: 'No longer ignored.' });
      // Lo que viene de «Deshacer» no se ofrece deshacerlo otra vez.
      flash(text, state.undoingIgnore ? undefined : { kind: 'ignore', keys: msg.keys, ignore: msg.ignore });
      state.undoingIgnore = false;
      announce(text);
      break;
    }
    case 'settings':
      // Un borrador a medias conserva lo que has cambiado tú, encima de los que llegan.
      if (state.draft && state.settings) state.draft = mergeSettings(msg.settings, settingsEdits(state.settings, state.draft));
      state.settings = msg.settings;
      if (state.view === 'settings') return;
      break;
    case 'collections':
      state.collections = msg.collections;
      if (state.view === 'settings') return;
      break;
    case 'libraries': {
      state.libraryLoad = msg.done < msg.total ? { done: msg.done, total: msg.total } : null;
      // En sitio, como el progreso: en la vista de una auditoría que espera, y en ajustes, junto a las colecciones.
      const running = document.getElementById('progress-text');
      if (running) running.textContent = runningText();
      const inSettings = document.getElementById('library-load');
      if (inSettings) {
        inSettings.textContent = state.libraryLoad ? libraryLoadText(state.libraryLoad) : '';
        inSettings.hidden = !state.libraryLoad;
      }
      return;
    }
    case 'selection': {
      const scope = state.scope;
      state.selectionCount = msg.count;
      if (state.scope === 'selection' && msg.count === 0 && !state.running) state.scope = 'page';
      if (state.view !== 'main') return;
      // Cada clic en el lienzo cambia la selección: con miles de hallazgos, redibujar la lista entera se notaba.
      if (state.scope === scope && swapSelectionButton()) return;
      break;
    }
    case 'error':
      // Cada fallo suelta solo lo que esperaba su petición: uno al seleccionar no da por acabada una tanda.
      if (!msg.for || msg.for === 'audit' || msg.for === 'recheck') {
        state.running = false;
        state.cancelling = false;
        state.progress = null;
      }
      if (msg.for === 'fix' && state.fixing) {
        state.fixing = false;
        state.toast = null; // «Corrigiendo…»
      }
      if (msg.for === 'undo') state.undoing = null;
      state.error = { message: msg.message, detail: msg.detail };
      announce(msg.message);
      break;
  }
  render();
  if (state.nextFix && !state.rechecking) {
    const fix = state.nextFix;
    state.nextFix = null;
    fix();
    if (state.toast?.busy && !state.fixing) {
      // Al volver a mirar la capa ya no había nada que corregir.
      state.toast = null;
      render();
    }
  }
};

// ---------- Filas y filtros ----------

/** Ignorar marca los hallazgos en su sitio, sin cambiar de lista: esto cuenta cada vez. */
let ignoredVersion = 0;

/** Cuántos hallazgos hay de cada gravedad. */
type Counts = Record<Severity, number>;
const SEVERITIES: Severity[] = ['error', 'warning', 'info'];
function countBySeverity(findings: Finding[]): Counts {
  const counts: Counts = { error: 0, warning: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  return counts;
}

/** Una regla en la lista: sus hallazgos visibles, en filas. */
interface Group {
  findings: Finding[];
  rows: Row[];
  /** Las mismas filas, juntas las que dan el mismo valor. */
  values: Value[];
  fixable: number;
  counts: Counts;
  /** Alguna fila se puede corregir: todas guardan el hueco del botón. */
  hasFixes: boolean;
}
let groupsMemo: { key: unknown[]; groups: Map<CheckId, Group> } | null = null;
/** Lo más que ha llegado a tener cada valor y cada problema, que da su sitio en la lista (ver `linesOf` y `problemsOf`). */
const valueSizes = new Map<string, number>();
const problemSizes = new Map<string, number>();
let sizedWith: unknown[] = [];
/** Con otros filtros, el orden es otro. */
function forgetSizes() {
  const filters = [state.severities, state.query, state.fixableOnly, state.showIgnored];
  if (filters.every((f, i) => f === sizedWith[i])) return;
  sizedWith = filters;
  valueSizes.clear();
  problemSizes.clear();
}

/**
 * Los hallazgos visibles, por regla y en filas. Con miles, agruparlos costaba más que pintar la lista, así que solo
 * se rehace cuando cambian ellos o los filtros, no en cada redibujado.
 */
function visibleGroups(): Map<CheckId, Group> {
  const key = [state.findings, state.severities, state.query, state.fixableOnly, state.showIgnored, ignoredVersion];
  if (groupsMemo && key.every((k, i) => k === groupsMemo!.key[i])) return groupsMemo.groups;
  const byCheck = new Map<CheckId, Finding[]>();
  for (const f of state.findings) {
    if (!matches(f)) continue;
    const list = byCheck.get(f.checkId);
    if (list) list.push(f);
    else byCheck.set(f.checkId, [f]);
  }
  const groups = new Map<CheckId, Group>();
  for (const [id, findings] of byCheck) {
    const rows = rowsOf(findings);
    groups.set(id, {
      findings,
      rows,
      values: valuesOf(rows),
      fixable: findings.filter((f) => f.fix).length,
      counts: countBySeverity(findings),
      hasFixes: findings.some(canFix),
    });
  }
  groupsMemo = { key, groups };
  return groups;
}

let problemsMemo: { groups: Map<CheckId, Group>; problems: Problem[] } | null = null;
/** Los problemas visibles, de los que están en más capas a los que están en menos. */
function visibleProblems(): Problem[] {
  const groups = visibleGroups();
  if (problemsMemo?.groups === groups) return problemsMemo.problems;
  const problems = problemsOf(orderedChecks().flatMap((c) => groups.get(c.id)?.findings ?? []), problemSizes);
  problemsMemo = { groups, problems };
  return problems;
}

/** Un componente en la lista: qué le falta y sus hallazgos visibles, en filas y por regla. */
interface ComponentGroup {
  component: ComponentInfo;
  status: ComponentStatus;
  worst: Severity;
  /** Lo más grave de cada regla, también con los filtros puestos. */
  worstOf: Map<CheckId, Severity>;
  /** Sus hallazgos visibles, por regla y en filas. */
  rules: Array<{ check: CheckMeta; rows: Row[]; findings: Finding[]; values: Value[] }>;
}
interface ComponentView {
  /** Los que tienen algo que ver con estos filtros: primero lo que falta, y lo más grave arriba. */
  listed: ComponentGroup[];
  /** Los que cumplen y no tienen nada que ver con estos filtros. */
  meeting: ComponentInfo[];
  /** Hallazgos de fuera de los componentes. */
  outside: ComponentGroup['rules'];
  met: number;
  total: number;
}
let componentsMemo: { key: unknown[]; view: ComponentView } | null = null;

function componentView(): ComponentView {
  const r = state.results!;
  const components = r.components ?? [];
  const key = [state.findings, components, state.severities, state.query, state.fixableOnly, ignoredVersion, r.settings];
  if (componentsMemo && key.every((k, i) => k === componentsMemo!.key[i])) return componentsMemo.view;
  const checks = orderedChecks();
  const rules = checks.filter((c) => r.settings.enabled[c.id]).map((c) => c.id);
  const byComponent = findingsByComponent(state.findings, components);
  // Los valores que se repiten solo se juntan fuera de los componentes: dentro de uno interesa qué capas son.
  const visibleRules = (findings: Finding[], byValue = false) => {
    const visible = findings.filter(matches);
    if (!visible.length) return [];
    return checks.flatMap((check) => {
      const own = visible.filter((f) => f.checkId === check.id);
      if (!own.length) return [];
      const rows = rowsOf(own);
      return [{ check, findings: own, rows, values: byValue ? valuesOf(rows, `${OUTSIDE}|`) : [] }];
    });
  };
  const q = state.query.trim().toLowerCase();
  const view: ComponentView = { listed: [], meeting: [], outside: visibleRules(byComponent.get('') ?? [], true), met: 0, total: components.length };
  for (const component of components) {
    const all = byComponent.get(component.id) ?? [];
    const status = statusOf(component, all, rules);
    if (status.meets) view.met++;
    const visible = visibleRules(all);
    const named = !q || component.name.toLowerCase().includes(q);
    if (visible.length || (!status.meets && !status.missing.length && named && !state.fixableOnly)) {
      const worstOf = new Map<CheckId, Severity>();
      for (const f of all) if (!f.ignored && WORST[f.severity] < WORST[worstOf.get(f.checkId) ?? 'info']) worstOf.set(f.checkId, f.severity);
      const worst = SEVERITIES.find((s) => [...worstOf.values()].includes(s)) ?? 'info';
      // Sus reglas, en el orden en que las dice su línea «Falta».
      const rank = (rule: ComponentGroup['rules'][number]) => WORST[worstOf.get(rule.check.id) ?? 'info'];
      view.listed.push({ component, status, worst, worstOf, rules: visible.sort((a, b) => rank(a) - rank(b)) });
    } else if (status.meets && named && !state.fixableOnly) view.meeting.push(component);
  }
  const rank = (g: ComponentGroup) => (g.status.meets ? 1 : 0);
  view.listed.sort((a, b) => rank(a) - rank(b) || WORST[a.worst] - WORST[b.worst] || b.status.missing.length - a.status.missing.length || a.component.name.localeCompare(b.component.name));
  view.meeting.sort((a, b) => a.name.localeCompare(b.name));
  componentsMemo = { key, view };
  return view;
}

/** Cómo se está viendo la lista: lo ignorado, siempre por regla, y sin componentes auditados no hay vista por componente. */
const viewNow = (): State['groupBy'] => (state.showIgnored || (state.groupBy === 'component' && !state.results?.components?.length) ? 'rule' : state.groupBy);

function matches(f: Finding): boolean {
  // Los ignorados solo se ven con su filtro, y entonces solo ellos.
  if (!!f.ignored !== state.showIgnored) return false;
  if (!state.severities.has(f.severity)) return false;
  if (state.fixableOnly && !state.showIgnored && !canFix(f)) return false;
  const q = state.query.trim().toLowerCase();
  return !q || `${f.message} ${f.problem?.title ?? ''} ${f.nodeName} ${f.path}`.toLowerCase().includes(q);
}

/** Lo que hace una corrección, corto para su botón y entero para su descripción. */
function fixLabel(fix: FixItem['fix'], target?: string): { label: string; title: string } {
  // Los dos últimos tramos del nombre: con uno solo, «space/3» se quedaba en «3».
  const short = target ? target.split('/').slice(-2).join('/') : '';
  switch (fix.kind) {
    case 'bind-float': {
      // Los lados iguales de un padding, o las esquinas de un radio, se enlazan a la vez: se dice cuántos.
      const sides = fix.fields && fix.fields.length > 1 ? fix.fields.length : 0;
      const corners = fix.field.endsWith('Radius');
      const where = sides ? tx({ es: ` en ${sides} ${corners ? 'esquinas' : 'lados'}`, en: ` on ${sides} ${corners ? 'corners' : 'sides'}` }) : '';
      if (fix.snapTo !== undefined && target) {
        return { label: `${fix.snapTo} · ${short}`, title: tx({ es: `Ajustar a ${fix.snapTo} y enlazar ${target}`, en: `Snap to ${fix.snapTo} and bind ${target}` }) + where };
      }
      return target ? { label: short, title: tx({ es: `Enlazar ${target}`, en: `Bind ${target}` }) + where } : { label: tx({ es: 'Corregir', en: 'Fix' }), title: tx({ es: 'Enlazar la variable', en: 'Bind the variable' }) + where };
    }
    case 'bind-color':
      if (fix.to && target) return { label: short, title: tx({ es: `Cambiar el color y enlazar ${target}`, en: `Change the color and bind ${target}` }) };
      return target ? { label: short, title: tx({ es: `Enlazar ${target}`, en: `Bind ${target}` }) } : { label: tx({ es: 'Corregir', en: 'Fix' }), title: tx({ es: 'Enlazar la variable', en: 'Bind the variable' }) };
    case 'apply-style':
      return target ? { label: short, title: tx({ es: `Aplicar el estilo ${target}`, en: `Apply the ${target} style` }) } : { label: tx({ es: 'Corregir', en: 'Fix' }), title: tx({ es: 'Aplicar el estilo', en: 'Apply the style' }) };
    case 'unbind':
    case 'unbind-paint':
      return { label: tx({ es: 'Desenlazar', en: 'Unbind' }), title: tx({ es: 'Quitar el enlace a la variable que ya no existe', en: 'Remove the link to the variable that no longer exists' }) };
    case 'clear-style':
      return { label: tx({ es: 'Quitar estilo', en: 'Remove style' }), title: tx({ es: 'Quitar el estilo que ya no existe', en: 'Remove the style that no longer exists' }) };
    case 'clear-mode':
      return { label: tx({ es: 'Quitar modo', en: 'Remove mode' }), title: tx({ es: 'Quitar el modo de una colección que ya no existe', en: 'Remove the mode of a collection that no longer exists' }) };
  }
}

/** Filas pintadas en la última vista, por clave: las acciones de cada fila las buscan aquí. */
let rowIndex = new Map<string, Row>();

// ---------- Acciones ----------

function startAudit() {
  // Durante una tanda o un deshacer, la lista nueva no casaría con lo que ellos devuelven.
  if (!state.settings || state.running || state.fixing || state.undoing) return;
  if (!state.checks.some((c) => state.settings!.enabled[c.id])) {
    state.error = { message: tx({ es: 'Activa al menos una comprobación antes de auditar.', en: 'Turn on at least one check before auditing.' }) };
    announce(state.error.message);
    render();
    return;
  }
  state.error = null;
  state.notice = null;
  state.toast = null;
  state.running = true;
  state.cancelling = false;
  state.progress = { scanned: 0, findings: 0 };
  // Se vacía la lista anterior para que los ticks de progreso no reconstruyan cientos de filas.
  state.results = null;
  state.findings = [];
  progressSaid = Date.now();
  post({ type: 'audit', scope: state.scope });
  announce(tx({ es: 'Auditoría en curso', en: 'Audit in progress' }));
  render();
}

function setAllChecks(value: boolean) {
  if (!state.draft) return;
  for (const c of state.checks) state.draft.enabled[c.id] = value;
  render();
}

/** Corrige lo que se ve de una regla: si hay un filtro activo, solo las filas visibles; con `group`, solo las de ese componente. */
function fixGroup(checkId: CheckId, group?: string) {
  const pool = group === undefined ? state.findings : (findingsByComponent(state.findings, state.results?.components ?? []).get(group === OUTSIDE ? '' : group) ?? []);
  const items: FixItem[] = pool.filter((f) => f.checkId === checkId && f.fix && !f.ignored && matches(f)).map((f) => ({ nodeId: f.nodeId, fix: f.fix! }));
  if (!items.length) return;
  if (state.rechecking) wait(items.length, () => fixGroup(checkId, group));
  else sendFix(checkId, items);
}

/** Corrige una línea, con lo que `fixesOf` saque de sus hallazgos. */
function fixLine(key: string, fixesOf: (own: Finding[]) => FixItem[]) {
  const row = rowIndex.get(key);
  const items = row ? fixesOf(row.findings) : [];
  if (!row || !items.length) return;
  const { checkId } = row.finding;
  if (!state.rechecking) {
    sendFix(checkId, items);
    return;
  }
  // Por su clave, y no por su fila: el mensaje, que es parte de la de una fila, puede haber cambiado.
  const keys = new Set(row.findings.map((f) => f.ignoreKey));
  wait(items.length, () => sendFix(checkId, fixesOf(state.findings.filter((f) => keys.has(f.ignoreKey) && !f.ignored))));
}

/** Con la corrección de cada hallazgo: varios, si la fila une repetidos. Para probar antes de corregir en bloque. */
const fixRow = (key: string) => fixLine(key, (own) => own.flatMap((f) => (f.fix ? [{ nodeId: f.nodeId, fix: f.fix }] : [])));

/** Con la opción elegida, en las capas que la admiten. */
const applyChoice = (key: string, option: string) => fixLine(key, (own) => optionsOf(own).find((o) => o.key === option)?.items ?? []);

let fixingTimer = 0;
/** Una tanda grande tarda, y la que espera al repaso de la anterior, también: pasado un momento, lo dice el aviso de abajo. */
function sayFixing(n: number) {
  clearTimeout(fixingTimer);
  fixingTimer = window.setTimeout(() => {
    if (!state.fixing && !state.nextFix) return;
    state.toast = { text: tx({ es: `Corrigiendo ${num(n)}…`, en: `Fixing ${num(n)}…` }), busy: true };
    render();
  }, 300);
}

/** Deja una corrección para cuando se haya vuelto a mirar lo que cambió la anterior. */
function wait(n: number, fix: () => void) {
  state.nextFix = fix;
  sayFixing(n);
}

/**
 * Una tanda cada vez: la segunda, mandada antes de que vuelva la primera, daría todo por omitido. Tampoco
 * mientras se actualiza la lista, que podría traer de vuelta lo recién corregido.
 */
function sendFix(checkId: CheckId, items: FixItem[]) {
  if (!items.length || state.fixing || state.undoing || state.running) return;
  state.fixing = true;
  state.choosing = null;
  // La tanda anterior deja de poder deshacerse desde aquí: su «Deshacer», si aún se ve, ya no hace nada.
  if (state.toast?.undo) state.toast.undo = undefined;
  post({ type: 'fix', checkId, items });
  sayFixing(items.length);
}

function buildReport(): string {
  const r = state.results;
  if (!r || !state.settings) return '';
  const scopeLabel = {
    selection: tx({ es: 'Selección', en: 'Selection' }),
    page: tx({ es: 'Página actual', en: 'Current page' }),
    file: tx({ es: 'Archivo completo', en: 'Whole file' }),
  }[r.scope];
  const date = new Date().toLocaleString(lang() === 'es' ? 'es-ES' : 'en-US');
  const pages = r.pages === 1 ? tx({ es: '1 página', en: '1 page' }) : tx({ es: `${r.pages} páginas`, en: `${r.pages} pages` });
  // Los ignorados no cuentan: van al final, en su propia sección.
  const active = state.findings.filter((f) => !f.ignored);
  const ignored = state.findings.filter((f) => f.ignored);
  const lines: string[] = [];
  lines.push(tx({ es: `# Informe DoD Lint · ${state.fileName}`, en: `# DoD Lint report · ${state.fileName}` }));
  lines.push('');
  lines.push(tx({ es: `- Fecha: ${date}`, en: `- Date: ${date}` }));
  lines.push(tx({ es: `- Alcance: ${scopeLabel} (${pages})`, en: `- Scope: ${scopeLabel} (${pages})` }));
  lines.push(tx({ es: `- Capas analizadas: ${num(r.scanned)}`, en: `- Layers scanned: ${num(r.scanned)}` }));
  lines.push(tx({ es: `- Hallazgos: ${num(active.length)}`, en: `- Findings: ${num(active.length)}` }));
  if (ignored.length) lines.push(tx({ es: `- Ignorados: ${num(ignored.length)}`, en: `- Ignored: ${num(ignored.length)}` }));
  lines.push(tx({ es: `- Duración: ${seconds(r.durationMs)}`, en: `- Duration: ${seconds(r.durationMs)}` }));
  if (outdatedSettings()) lines.push(tx({ es: '- Los ajustes han cambiado después de auditar: este informe es con los anteriores', en: '- The settings changed after the audit: this report uses the previous ones' }));
  if (r.cancelled) lines.push(tx({ es: '- Auditoría cancelada: resultados parciales', en: '- Audit cancelled: partial results' }));
  if (r.looseNodes) lines.push(tx({ es: `- Capas de slots sin su sitio en la página: ${r.looseNodes} (señaladas en su instancia, sin correcciones)`, en: `- Slot layers detached from the page: ${r.looseNodes} (shown on their instance, no fixes)` }));
  lines.push('');
  lines.push(tx({ es: '## Resumen', en: '## Summary' }));
  lines.push('');
  lines.push(tx({ es: '| Categoría | Comprobación | Errores | Avisos | Info | Total |', en: '| Category | Check | Errors | Warnings | Info | Total |' }));
  lines.push('|---|---|---:|---:|---:|---:|');
  for (const c of orderedChecks()) {
    // Las reglas con las que se auditó, aunque los ajustes hayan cambiado después.
    if (!r.settings.enabled[c.id]) continue;
    const fs = active.filter((f) => f.checkId === c.id);
    const n = (s: string) => fs.filter((f) => f.severity === s).length;
    const trunc = r.truncated.includes(c.id) ? tx({ es: ' (truncado)', en: ' (truncated)' }) : '';
    lines.push(`| ${tx(CATEGORIES[c.category])} | ${tx(c.title)} | ${n('error')} | ${n('warning')} | ${n('info')} | ${fs.length}${trunc} |`);
  }
  lines.push('');
  const components = r.components ?? [];
  if (components.length) {
    const rules = orderedChecks().filter((c) => r.settings.enabled[c.id]).map((c) => c.id);
    const own = findingsByComponent(state.findings, components);
    const rated = components.map((c) => ({ c, status: statusOf(c, own.get(c.id) ?? [], rules) }));
    const pending = rated.filter((x) => !x.status.meets).sort((a, b) => a.status.met - b.status.met || a.c.name.localeCompare(b.c.name));
    const met = rated.length - pending.length;
    lines.push(tx({ es: '## Componentes', en: '## Components' }));
    lines.push('');
    lines.push(tx({ es: `${num(met)} de ${componentsText(rated.length)} ${met === 1 ? 'cumple' : 'cumplen'} la Definición de hecho.`, en: `${num(met)} of ${componentsText(rated.length)} ${met === 1 ? 'meets' : 'meet'} the Definition of Done.` }));
    lines.push('');
    if (pending.length) {
      const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
      lines.push(tx({ es: '| Componente | Reglas que cumple | Pendiente |', en: '| Component | Rules met | Pending |' }));
      lines.push('|---|---:|---|');
      for (const { c, status } of pending) lines.push(`| ${cell(c.name)} | ${c.partial ? '—' : `${status.met}/${rules.length}`} | ${cell(pendingTexts(c, status).join('. '))} |`);
      lines.push('');
    }
  }
  lines.push(tx({ es: '## Detalle', en: '## Details' }));
  for (const c of orderedChecks()) {
    const fs = active.filter((f) => f.checkId === c.id);
    if (!fs.length) continue;
    lines.push('');
    lines.push(`### ${tx(c.title)} (${num(fs.length)})`);
    lines.push('');
    lines.push(`_${tx(c.description)}_`);
    lines.push('');
    lines.push(...reportLines(fs, lang()));
  }
  if (ignored.length) {
    lines.push(tx({ es: `## Ignorados (${num(ignored.length)})`, en: `## Ignored (${num(ignored.length)})` }));
    lines.push('');
    for (const c of orderedChecks()) {
      // Sin su corrección: lo ignorado no se corrige.
      const fs = ignored.filter((f) => f.checkId === c.id).map((f) => ({ ...f, fix: undefined, choices: undefined }));
      if (fs.length) lines.push(`### ${tx(c.title)} (${num(fs.length)})`, '', ...reportLines(fs, lang()));
    }
  }
  const untokenized = untokenizedTexts(r);
  const failures = [...missingLibraryTexts(r), ...failureTexts(r)];
  const unmeasured = skippedLayers(r);
  const locked = lockedText(r);
  if (unmeasured || locked || untokenized.length || failures.length) {
    lines.push(tx({ es: '## No evaluado', en: '## Not evaluated' }));
    lines.push('');
    if (unmeasured) {
      lines.push(tx({
        es: `- Contraste: ${unmeasured} sin un fondo sólido determinable (imagen, degradado, color mixto o sin relleno).`,
        en: `- Contrast: ${unmeasured} without a solid background to measure against (image, gradient, mixed color or no fill).`,
      }));
    }
    for (const t of [locked, ...failures, ...untokenized]) if (t) lines.push(`- ${t}.`);
    lines.push('');
  }
  lines.push('---');
  lines.push(tx({
    es: 'Generado con DoD Lint. Las reglas siguen la Definición de hecho de un componente: auto layout, tokens, estados, objetivo táctil, contenido real, propiedades, slots, documentación, referencias y contraste.',
    en: 'Generated with DoD Lint. The checks follow a component Definition of Done: auto layout, tokens, states, touch target, real content, properties, slots, documentation, references and contrast.',
  }));
  return lines.join('\n');
}

/** Copia lo que hay en un campo de texto, y lo deja seleccionado por si hay que copiarlo a mano. Devuelve si ha podido. */
async function copyFrom(field: HTMLTextAreaElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch {
    // El iframe del plugin suele denegar la Clipboard API: se copia lo seleccionado, como con el teclado.
  }
  field.focus();
  field.select();
  return document.execCommand('copy');
}

/** Copia los ajustes que se ven, también los que aún no se han guardado, para pegarlos en otro archivo. */
async function copySettings() {
  if (!state.draft) return;
  const back = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.className = 'sr-only';
  field.value = settingsToText(state.draft, state.collections);
  app.append(field);
  const ok = await copyFrom(field);
  field.remove();
  back?.focus({ preventScroll: true });
  if (ok) {
    const message = tx({ es: 'Ajustes copiados. Pégalos en los ajustes de DoD Lint del otro archivo.', en: 'Settings copied. Paste them into DoD Lint’s settings in the other file.' });
    post({ type: 'notify', message });
    announce(message);
  }
  state.copyByHand = ok ? null : field.value;
  render();
  // El campo dice qué hacer con él, y ya está seleccionado.
  const byHand = document.getElementById('f-by-hand') as HTMLInputElement | null;
  byHand?.focus();
  byHand?.select();
}

/** Deja en el borrador los ajustes pegados: se ven, y no se guardan hasta pulsar Guardar. */
function pasteSettings(text: string) {
  if (!state.draft || !state.settings) return;
  const read = settingsFromText(text, state.draft, state.collections);
  if (!read) {
    state.pasted = {
      ok: false,
      text: tx({ es: 'Ese texto no son unos ajustes de DoD Lint. Cópialos con «Copiar ajustes» en el otro archivo.', en: 'That text isn’t a set of DoD Lint settings. Copy them with “Copy settings” in the other file.' }),
    };
  } else {
    const n = countEdits(settingsEdits(state.settings, read.settings));
    state.draft = read.settings;
    state.badPattern = null;
    const names = read.missing.map((name) => tx({ es: `«${name}»`, en: `“${name}”` })).join(', ');
    state.pasted = {
      ok: true,
      text:
        (n
          ? tx({ es: `Pegados, con ${n} ${n === 1 ? 'cambio' : 'cambios'}. Revísalos y pulsa Guardar.`, en: `Pasted, with ${n} ${n === 1 ? 'change' : 'changes'}. Review them and press Save.` })
          : tx({ es: 'Son los mismos que ya tiene este archivo.', en: 'They’re the same ones this file already has.' })) +
        (names ? tx({ es: ` En este archivo no hay ninguna colección ${names}: revisa las primitivas.`, en: ` This file has no ${names} collection: check the primitive ones.` }) : ''),
    };
  }
  announce(state.pasted.text);
  render();
  document.getElementById('f-paste-help')?.scrollIntoView({ block: 'nearest' });
}

async function copyReport() {
  const copied = tx({ es: 'Informe copiado al portapapeles', en: 'Report copied to the clipboard' });
  const field = document.getElementById('report-text') as HTMLTextAreaElement | null;
  if (!field) return;
  const ok = await copyFrom(field);
  const manual = tx({ es: 'No se pudo copiar automáticamente: el texto queda seleccionado, pulsa Ctrl/Cmd+C', en: 'Couldn’t copy automatically: the text is selected, press Ctrl/Cmd+C' });
  post({ type: 'notify', message: ok ? copied : manual });
}

function downloadReport() {
  const text = buildReport();
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const base =
    state.fileName
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || tx({ es: 'informe', en: 'report' });
  a.href = url;
  a.download = `dod-lint-${base}.md`;
  document.body.appendChild(a);
  a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1000);
}

// ---------- Render ----------

function render() {
  document.documentElement.lang = lang();
  if (!state.ready) {
    app.innerHTML = `<div class="ok"><span class="muted">${tx({ es: 'Cargando variables y ajustes…', en: 'Loading variables and settings…' })}</span></div>`;
    return;
  }
  // Conserva scroll, foco y cursor: el DOM se reconstruye entero. Cada vista tiene su scroll: con uno para todas, los
  // ajustes se abrían a la altura a la que estaba la lista.
  const prevBody = app.querySelector<HTMLElement>('.body');
  if (prevBody && painted) scrolls[painted] = prevBody.scrollTop;
  const pinned = prevBody && painted === 'main' && state.view === 'main' ? pinnedIn(prevBody) : null;
  if (painted !== state.view && state.view !== 'main') scrolls[state.view] = 0;
  painted = state.view;
  const focus = rememberFocus();

  let html = '';
  if (state.view === 'settings') html = renderSettings();
  else if (state.view === 'report') html = renderReport();
  else html = renderMain();
  app.innerHTML = html;
  bind();

  const nextBody = app.querySelector<HTMLElement>('.body');
  if (nextBody) {
    measureTitles(nextBody);
    resizing.disconnect();
    resizing.observe(nextBody);
    const top = state.scrollToResults && state.view === 'main';
    if (top) {
      state.scrollToResults = false;
      scrolls.main = 0;
    }
    nextBody.scrollTop = scrolls[state.view];
    if (pinned && !top) keepPinned(nextBody, pinned);
  }
  if (focus) restoreFocus(focus);
}

// ---------- Títulos fijos ----------
// Al bajar por la lista se quedan arriba, uno debajo de otro, los filtros, el título del grupo abierto y el del valor
// abierto. El sitio de cada uno depende de lo que miden los de encima, que cambia con el ancho y con los avisos.

const OPEN = ".group[data-open='true'], .value[data-open='true']";

/**
 * Mide los títulos fijos y la columna de botones, y se lo dice a ui.css. Con sus decimales: con la pantalla al 150 %, un
 * borde de 1 px mide menos.
 */
function measureTitles(body: HTMLElement) {
  const sizes: Array<[box: HTMLElement, name: string, px: number]> = [
    [app, '--filters', body.querySelector('.filters')?.getBoundingClientRect().height ?? 0],
    [app, '--fix-col', Math.max(0, ...Array.from(body.querySelectorAll('.fix-col > button'), (b) => b.getBoundingClientRect().width))],
  ];
  for (const box of Array.from(body.querySelectorAll<HTMLElement>(OPEN))) sizes.push([box, box.matches('.value') ? '--value-title' : '--title', box.firstElementChild!.getBoundingClientRect().height]);
  // Se lee todo antes de escribir nada, y se escribe solo lo que cambia: cada cambio recalcula la lista entera.
  const changed = sizes.filter(([box, name, px]) => getComputedStyle(box).getPropertyValue(name).trim() !== `${px}px`);
  for (const [box, name, px] of changed) box.style.setProperty(name, `${px}px`);
}
// Al estirar la ventana desde la esquina no se redibuja nada.
const resizing = new ResizeObserver(([entry]) => measureTitles(entry.target as HTMLElement));

/** Dónde empieza y cuánto mide lo que tiene el título fijo, y adónde ir si desaparece. */
interface Pinned {
  places: string[];
  top: number;
  height: number;
}

const titleOf = (box: Element) => selectorFor(box.querySelector('.group-toggle, .value-toggle, .finding'));
/** ¿Asoma por debajo de lo que tiene fijo encima: los filtros o, si es un valor, el título de su grupo? */
function inSight(box: Element): boolean {
  const above = (box.matches('.value') && box.closest('.group')?.firstElementChild) || app.querySelector('.filters')!;
  return box.getBoundingClientRect().bottom > above.getBoundingClientRect().bottom;
}

/** Lo abierto que se está recorriendo, con su título fijo arriba: el valor o, si no, el grupo. */
function pinnedIn(body: HTMLElement): Pinned | null {
  for (const box of Array.from(body.querySelectorAll<HTMLElement>(OPEN)).reverse()) {
    const { top, height } = box.getBoundingClientRect();
    if (box.firstElementChild!.getBoundingClientRect().top - top < 2 || !inSight(box)) continue;
    // En la vista por impacto no hay grupos: sus problemas son la lista.
    const group = box.closest('.group');
    const lines = Array.from(box.parentElement!.children);
    const groups = Array.from(body.querySelectorAll('.group'));
    const near = [...(box === group ? [] : [box, ...neighbours(lines, lines.indexOf(box))]), ...(group ? [group, ...neighbours(groups, groups.indexOf(group))] : [])];
    return { places: near.flatMap(titleOf), top, height };
  }
  return null;
}

/**
 * Tras redibujar, lo que se estaba recorriendo sigue en su sitio. Si se ha cerrado, corregido o ignorado desde su título
 * fijo, o si con otro filtro ya no llega hasta aquí, sube él o lo que ocupe su lugar. Si no, la lista daba un salto.
 */
function keepPinned(body: HTMLElement, { places, top, height }: Pinned) {
  const [first, ...rest] = places;
  const boxAt = (place: string) => body.querySelector(place)?.closest<HTMLElement>('.finding-row, .value, .group');
  const same = boxAt(first);
  if (same?.dataset.open === 'true') {
    const now = same.getBoundingClientRect();
    body.scrollTop += now.top - top;
    // Entero, puede quedar justo debajo de los filtros si crecen con un aviso: sigue en su sitio.
    if (now.height >= height || inSight(same)) return;
  }
  (same ?? rest.map(boxAt).find(Boolean))?.scrollIntoView({ block: 'start' });
}

// ---------- Foco ----------

let painted: State['view'] | null = null;
const scrolls: Record<State['view'], number> = { main: 0, settings: 0, report: 0 };

/** Adónde llevar el foco al redibujar: el primer selector que se encuentre. */
interface FocusMemory {
  selectors: string[];
  /** Dónde estaba el cursor, en un campo de texto. */
  caret: number | null;
  /** Cambia de sitio a propósito: hay que llevarlo a la vista. */
  moved: boolean;
}
/** Adónde va el foco en el próximo redibujado, en vez de quedarse donde estaba: al cambiar de vista y al deshacer. */
let focusNext: string[] | null = null;
/** La línea de lo último que se corrigió o se ignoró: al deshacerlo, el foco vuelve a ella. */
let actedOn: string[] = [];
/** El último sitio con el foco fuera del aviso de abajo: ahí vuelve cuando el aviso se va. */
let lastFocus: string[] = [];
/** El foco que se perdió al redibujar con el foco en Figma: vuelve a su sitio cuando se vuelve al plugin. */
let focusLater: FocusMemory | null = null;
/**
 * ¿Lo último ha sido con el ratón? Entonces el foco no salta a un botón que no se ha pulsado: con él en «Cancelar» tras
 * pulsar «Auditar», la barra espaciadora, que en Figma mueve el lienzo, cancelaría la auditoría.
 */
let byPointer = false;
document.addEventListener('pointerdown', () => (byPointer = true), true);
document.addEventListener('keydown', () => (byPointer = false), true);
// Un clic del teclado o de un lector de pantalla llega sin pulsaciones de ratón.
document.addEventListener('click', (ev) => ev.detail === 0 && (byPointer = false), true);

const selectorFor = (el: Element | null | undefined): string[] => {
  const selector = el instanceof HTMLElement ? selectorOf({ ...el.dataset }) : undefined;
  return selector ? [selector] : [];
};

/** El sitio del foco y, por si desaparece, a los que puede ir: la fila de al lado, su grupo, los demás grupos. */
function placesFor(active: HTMLElement): string[] {
  const places = selectorFor(active);
  const row = active.closest('.finding-row, .value-head');
  // De una opción que ya no está, a su línea, si le quedan capas.
  if (active.closest('.choices')) places.push(...selectorFor(row!.querySelector('.finding, .value-toggle')));
  if (row) {
    // Al botón principal de la fila, no a su «Corregir» ni a su «Ignorar»: el lector dice qué hallazgo es, y otro
    // Intro solo lo selecciona.
    const rows = Array.from(app.querySelectorAll('.finding-row, .value-head'));
    const group = row.closest('.group');
    for (const next of neighbours(rows, rows.indexOf(row))) if (next.closest('.group') === group) places.push(...selectorFor(next.querySelector('.finding, .value-toggle')));
  }
  const group = active.closest('.group');
  if (group) {
    const groups = Array.from(app.querySelectorAll('.group'));
    for (const g of [group, ...neighbours(groups, groups.indexOf(group))]) places.push(...selectorFor(g.querySelector('.group-toggle')));
  }
  return places;
}

function rememberFocus(): FocusMemory | null {
  const wanted = focusNext;
  focusNext = null;
  const active = document.activeElement;
  const inside = active instanceof HTMLElement && app.contains(active);
  const selectors = !inside ? [] : active.closest('.toast') ? [...selectorFor(active), ...lastFocus] : placesFor(active);
  if (wanted) return { selectors: [...wanted, ...selectors], caret: null, moved: true };
  // Redibujado otra vez sin que haya vuelto el foco al plugin: sigue pendiente el de antes.
  if (!inside) return focusLater;
  const caret = active instanceof HTMLInputElement && active.type === 'text' ? active.selectionStart : null;
  return { selectors, caret, moved: false };
}

function restoreFocus(memory: FocusMemory) {
  // Con el foco en el lienzo no se toca: enfocar algo aquí se lo quitaría a Figma en mitad de otra cosa.
  if (!document.hasFocus()) {
    focusLater = memory;
    return;
  }
  focusLater = null;
  // Con el teclado, lo último es el botón de la barra, que está siempre: «Cancelar» mientras se audita y si no, «Auditar».
  const last = byPointer ? [] : ['[data-action="cancel"]', '[data-action="audit"]'];
  for (const [i, selector] of [...memory.selectors, ...last].entries()) {
    const el = app.querySelector<HTMLElement>(selector);
    if (!el || el.matches(':disabled')) continue;
    el.focus({ preventScroll: true });
    if ((i > 0 || memory.moved) && !byPointer) el.scrollIntoView({ block: 'nearest' });
    else if (i === 0 && memory.caret !== null && el instanceof HTMLInputElement) el.setSelectionRange(memory.caret, memory.caret);
    return;
  }
}

app.addEventListener('focusin', (ev) => {
  const el = ev.target as HTMLElement;
  if (!el.closest('.toast')) lastFocus = placesFor(el);
});
window.addEventListener('focus', () => {
  if (focusLater && document.activeElement === document.body) restoreFocus(focusLater);
});

function renderSubheader(title: string): string {
  const back = tx({ es: 'Volver', en: 'Back' });
  return `<div class="subheader"><button class="icon-btn" data-action="view" data-view="main" title="${back}" aria-label="${back}">${ICON.back}</button><h1 tabindex="-1">${esc(title)}</h1></div>`;
}

function renderError(): string {
  if (!state.error) return '';
  return `<div class="error-box"><b>${esc(state.error.message)}</b>${state.error.detail ? `<div class="tiny muted">${esc(state.error.detail)}</div>` : ''}</div>`;
}

function renderNotice(): string {
  if (!state.notice) return '';
  const close = tx({ es: 'Cerrar', en: 'Close' });
  return `<div class="notice"><span>${esc(state.notice)}</span><button class="icon-btn" data-action="dismiss" title="${close}" aria-label="${close}">${ICON.close}</button></div>`;
}

/** La esquina que cambia el tamaño: arrastrando, con las flechas o, al pulsarla, entre el de siempre y uno mayor. */
function renderGrip(): string {
  const title = tx({ es: 'Arrastra o usa las flechas para cambiar el tamaño. Al pulsar, agranda la ventana o la deja como estaba.', en: 'Drag, or use the arrow keys, to resize. Click to enlarge the window or put it back.' });
  return `<button class="grip" data-action="grip" title="${title}" aria-label="${tx({ es: 'Tamaño de la ventana', en: 'Window size' })}">${ICON.grip}</button>`;
}

/** Flota sobre la lista, justo encima del pie: se ve aunque se haya bajado hasta la fila corregida. */
function renderToast(): string {
  const t = state.toast;
  if (!t) return '';
  const close = tx({ es: 'Cerrar', en: 'Close' });
  const undo = t.undo ? `<button class="toast-action" data-action="undo" title="${tx({ es: 'Ctrl+Z (Cmd+Z en Mac)', en: 'Ctrl+Z (Cmd+Z on Mac)' })}">${tx({ es: 'Deshacer', en: 'Undo' })}</button>` : '';
  return `<div class="toast-slot"><div class="toast"><span>${esc(t.text)}</span>${undo}<button class="icon-btn" data-action="dismiss-toast" title="${close}" aria-label="${close}">${ICON.close}</button></div></div>`;
}

const scopeBtn = (scope: Scope, label: string, extra: string, disabled = false, title = '') =>
  `<button data-action="scope" data-scope="${scope}" aria-pressed="${state.scope === scope}" ${disabled ? 'disabled' : ''} ${title ? `title="${title}"` : ''}>${label}${extra}</button>`;

/** El botón de la selección, con cuántas capas hay: cambia con cada clic en el lienzo. */
function selectionScopeBtn(): string {
  const n = state.selectionCount;
  return scopeBtn('selection', tx({ es: 'Selección', en: 'Selection' }), n ? `<span class="count">${num(n)}</span>` : '', n === 0, n ? '' : tx({ es: 'Selecciona capas en el lienzo', en: 'Select layers on the canvas' }));
}

/** Cambia el botón de la selección en su sitio, sin redibujar nada más. false si no está pintado. */
function swapSelectionButton(): boolean {
  const old = app.querySelector<HTMLElement>('[data-action="scope"][data-scope="selection"]');
  if (!old) return false;
  const tmp = document.createElement('template');
  tmp.innerHTML = selectionScopeBtn();
  const next = tmp.content.firstElementChild as HTMLElement;
  const focused = document.activeElement === old;
  old.replaceWith(next);
  bindAction(next);
  if (focused) next.focus();
  return true;
}

function renderMain(): string {
  const s = state.settings!;
  const enabledCount = state.checks.filter((c) => s.enabled[c.id]).length;
  const settingsLabel = tx({ es: 'Ajustes', en: 'Settings' });

  const bar = `<div class="bar">
      <div class="segmented" role="group" aria-label="${tx({ es: 'Alcance', en: 'Scope' })}">
        ${selectionScopeBtn()}
        ${scopeBtn('page', tx({ es: 'Página', en: 'Page' }), '')}
        ${scopeBtn('file', tx({ es: 'Archivo', en: 'File' }), '', false, tx({ es: 'Todas las páginas', en: 'Every page' }))}
      </div>
      ${
        state.running
          ? `<button class="secondary" data-action="cancel" aria-disabled="${state.cancelling}">${state.cancelling ? tx({ es: 'Cancelando…', en: 'Cancelling…' }) : tx({ es: 'Cancelar', en: 'Cancel' })}</button>`
          : `<button class="primary" data-action="audit" ${enabledCount === 0 ? 'disabled' : ''}>${tx({ es: 'Auditar', en: 'Audit' })}</button>`
      }
      <button class="icon-btn" data-action="view" data-view="settings" title="${settingsLabel}" aria-label="${settingsLabel}">${ICON.settings}</button>
    </div>`;
  const progress = state.running ? `<div class="progress"><div></div></div>` : '';

  let content: string;
  // Con hallazgos en la lista, los avisos van en su cabecera fija (renderResults).
  const inHeader = !!state.results && state.findings.length > 0;
  if (state.results) content = renderResults();
  else if (state.running) content = renderRunning();
  else content = renderEmpty(enabledCount);

  const ignoredCount = state.findings.filter((f) => f.ignored).length;
  const activeCount = state.findings.length - ignoredCount;
  const footerNote = state.results
    ? tx({
        es: `${findingsText(activeCount)}${ignoredCount ? ` (+${num(ignoredCount)} ignorados)` : ''} · ${layersText(state.results.scanned)} · ${seconds(state.results.durationMs)}`,
        en: `${findingsText(activeCount)}${ignoredCount ? ` (+${num(ignoredCount)} ignored)` : ''} · ${layersText(state.results.scanned)} · ${seconds(state.results.durationMs)}`,
      })
    : tx({ es: 'Gratis, y sin conexión a internet: todo se queda en Figma.', en: 'Free, with no network access: everything stays in Figma.' });

  // Sin cabecera propia: la ventana de Figma ya lleva el nombre del plugin justo encima.
  return `<h1 class="sr-only">DoD Lint</h1>${bar}${progress}
    <div class="body${state.toast ? ' with-toast' : ''}">${inHeader ? '' : renderNotice() + renderError()}${content}</div>
    ${renderToast()}
    <div class="footer">
      <span class="muted tiny">${footerNote}</span>
      <span class="spacer"></span>
      ${state.results ? `<button class="secondary small" data-action="view" data-view="report">${tx({ es: 'Informe', en: 'Report' })}</button>` : ''}
      ${renderGrip()}
    </div>`;
}

/** ¿Son los resultados de otra Definición de hecho? Alguien ha cambiado los ajustes después de auditar. */
const outdatedSettings = () => !!state.results && !!state.settings && changesAudit(state.results.settings, state.settings);

const PAGE_CHANGED = () => tx({ es: 'La página ha cambiado desde la auditoría.', en: 'The page changed since the audit.' });

/**
 * Franja de «página cambiada»: el único momento en que tiene sentido revisar de nuevo solo lo señalado, que es
 * más rápido que auditar otra vez.
 */
function renderStale(): string {
  // Con otra Definición de hecho, revisar solo lo señalado no basta: lo que ahora se pide puede estar en cualquier capa.
  if (outdatedSettings() && !state.running) {
    const anyRule = state.checks.some((c) => state.settings!.enabled[c.id]);
    return `<div class="stale">${ICON.refresh}<span>${tx({ es: 'Los ajustes han cambiado desde la auditoría.', en: 'The settings changed since the audit.' })}</span>
      <button class="primary small" data-action="audit" ${anyRule ? '' : 'disabled'}>${tx({ es: 'Auditar de nuevo', en: 'Audit again' })}</button></div>`;
  }
  if (!state.stale || state.running || (!state.findings.length && !state.fixedSince.length)) return '';
  const title = tx({ es: 'Vuelve a revisar solo las capas con hallazgos, más rápido que auditar de nuevo', en: 'Checks only the layers with findings again, faster than a new audit' });
  return `<div class="stale">${ICON.refresh}<span>${PAGE_CHANGED()}</span>
      <button class="primary small" data-action="recheck" title="${title}">${tx({ es: 'Actualizar la lista', en: 'Update the list' })}</button></div>`;
}

function renderRules(s: Settings): string {
  const infoLabel = tx({ es: 'Qué revisa', en: 'What it checks' });
  const cats = CATEGORY_ORDER.map((cat) => {
    const rows = state.checks
      .filter((c) => c.category === cat)
      .map((c) => {
        const open = state.rulesInfo.has(c.id);
        return `<div class="rule"><label><input type="checkbox" data-field="check" data-id="${c.id}" ${s.enabled[c.id] ? 'checked' : ''}/><span>${esc(tx(c.title))}</span></label>
            ${mark(c.severity, tx(SEVERITY_LABEL[c.severity]))}
            <button class="icon-btn" data-action="rule-info" data-id="${c.id}" aria-expanded="${open}" title="${infoLabel}" aria-label="${esc(`${infoLabel}: ${tx(c.title)}`)}">${ICON.info}</button></div>
          ${open ? `<div class="rule-desc">${esc(tx(c.description))}</div>` : ''}`;
      })
      .join('');
    return rows ? `<h3 class="cat">${tx(CATEGORIES[cat])}</h3>${rows}` : '';
  }).join('');
  return `<div class="rules">${cats}
      <div class="rules-actions"><button class="link" data-action="all-checks" data-value="1">${tx({ es: 'Activar todas', en: 'Turn all on' })}</button><button class="link" data-action="all-checks" data-value="0">${tx({ es: 'Desactivar todas', en: 'Turn all off' })}</button></div>
    </div>`;
}

function renderEmpty(enabledCount: number): string {
  const rules = tx({ es: `${enabledCount} de ${state.checks.length} reglas activas`, en: `${enabledCount} of ${state.checks.length} rules on` });
  return `<div class="empty">${MASCOT.empty}
      <h2>${tx({ es: 'Revisa componentes y pantallas contra tu Definición de hecho', en: 'Check components and screens against your Definition of Done' })}</h2>
      <p>${tx({
        es: 'Elige qué auditar y pulsa Auditar. Cada hallazgo te lleva a su capa y, si tiene una única solución correcta, se corrige solo. Si tiene varias, eliges tú.',
        en: 'Pick what to audit and press Audit. Each finding takes you to its layer and, when it has a single right answer, fixes itself. When it has several, you choose.',
      })}</p>
      <div class="tags">${Object.values(CATEGORIES).map((label) => `<span class="tag">${tx(label)}</span>`).join('')}</div>
      <button class="link rules-link" data-action="view" data-view="settings">${rules} · ${tx({ es: 'Elegir', en: 'Choose' })}</button>
    </div>`;
}

function renderRunning(): string {
  const scope = { selection: tx({ es: 'la selección', en: 'the selection' }), page: tx({ es: 'la página', en: 'the page' }), file: tx({ es: 'el archivo', en: 'the file' }) }[state.scope];
  const counts = runningText();
  return `<div class="running">
      ${MASCOT.running}
      <h2>${tx({ es: `Auditando ${scope}`, en: `Auditing ${scope}` })}</h2>
      <span id="progress-text">${counts}</span>
      <p>${tx({ es: 'Si cancelas, verás lo encontrado hasta ese momento.', en: 'If you cancel, you’ll see what was found up to that point.' })}</p>
    </div>`;
}

/** De qué bibliotecas; sin nombre, es que Figma ni siquiera dijo cuáles hay. */
function librariesText(missing: string[]): string {
  const names = missing.filter(Boolean);
  return names.length
    ? tx({ es: `de ${names.map((n) => `«${n}»`).join(', ')}`, en: `from ${names.map((n) => `“${n}”`).join(', ')}` })
    : tx({ es: 'de las bibliotecas', en: 'from the libraries' });
}

/** Las bibliotecas que no contestaron a tiempo, y qué le falta a la lista por eso. Vacío si no falta ninguna. */
function missingLibraryTexts(r: NonNullable<State['results']>): string[] {
  if (!r.missingLibraries?.length) return [];
  const from = librariesText(r.missingLibraries);
  return [
    tx({
      es: `Figma no ha cargado a tiempo las variables ${from}: faltan las correcciones que las usan, y no se sabe si se enlazan primitivas. Vuelve a auditar con este archivo a la vista`,
      en: `Figma didn’t load the variables ${from} in time: the fixes that use them are missing, and links to primitives can’t be told apart. Audit again with this file in view`,
    }),
  ];
}

/** Lo escrito a mano que no se avisa capa a capa porque no se usan variables de ese tipo. */
function untokenizedTexts(results: NonNullable<State['results']>): string[] {
  const out: string[] = [];
  const s = results.untokenized?.spacing ?? 0;
  const r = results.untokenized?.radius ?? 0;
  if ((s || r) && results.missingLibraries?.length) {
    // Que no haya variables de ese tipo no se sabe: pueden estar en la biblioteca que falta.
    return [tx({ es: `Sin esas variables, ${num(s + r)} medidas escritas a mano (padding, gap o radio) no se avisan una a una`, en: `Without those variables, ${num(s + r)} hand-typed values (padding, gap or radius) aren’t flagged one by one` })];
  }
  if (s) {
    out.push(
      s === 1
        ? tx({ es: 'Sin variables de espaciado en uso: 1 padding o gap escrito a mano no se avisa', en: 'No spacing variables in use: 1 hand-typed padding or gap isn’t flagged' })
        : tx({ es: `Sin variables de espaciado en uso: ${num(s)} paddings y gaps escritos a mano no se avisan uno a uno`, en: `No spacing variables in use: ${num(s)} hand-typed paddings and gaps aren’t flagged one by one` }),
    );
  }
  if (r) {
    out.push(
      r === 1
        ? tx({ es: 'Sin variables de radio en uso: 1 radio escrito a mano no se avisa', en: 'No radius variables in use: 1 hand-typed radius isn’t flagged' })
        : tx({ es: `Sin variables de radio en uso: ${num(r)} radios escritos a mano no se avisan uno a uno`, en: `No radius variables in use: ${num(r)} hand-typed radii aren’t flagged one by one` }),
    );
  }
  return out;
}

/** Lo que la auditoría no pudo comprobar, por regla: ahí no se sabe si se cumple. */
function failureTexts(r: NonNullable<State['results']>): string[] {
  const out = orderedChecks().flatMap((c) => {
    const n = r.failed?.[c.id];
    return n ? [tx({ es: `«${tx(c.title)}» falló en ${layersText(n)}`, en: `“${tx(c.title)}” failed on ${layersText(n)}` })] : [];
  });
  if (r.unread) out.push(tx({ es: `No se pudo leer todo el contenido de ${layersText(r.unread)}`, en: `Couldn’t read everything inside ${layersText(r.unread)}` }));
  return out;
}

/** Los textos, y los iconos y bordes, a los que no se les pudo medir el contraste. Vacío si no hay ninguno. */
function skippedLayers(r: NonNullable<State['results']>): string {
  const [texts, graphics] = [r.skippedContrast, r.skippedGraphics];
  const out: string[] = [];
  if (texts) out.push(tx({ es: `${num(texts)} ${texts === 1 ? 'texto' : 'textos'}`, en: `${num(texts)} text ${texts === 1 ? 'layer' : 'layers'}` }));
  if (graphics) out.push(tx({ es: `${num(graphics)} ${graphics === 1 ? 'icono o borde' : 'iconos o bordes'}`, en: `${num(graphics)} ${graphics === 1 ? 'icon or border' : 'icons or borders'}` }));
  return out.join(tx({ es: ' y ', en: ' and ' }));
}
function skippedContrastText(r: NonNullable<State['results']>): string {
  const layers = skippedLayers(r);
  return layers && tx({ es: `${layers} sin fondo evaluable para contraste`, en: `${layers} without a background to check contrast against` });
}

/** Las capas bloqueadas que se han saltado, si se ha pedido en los ajustes. Vacío si no hay ninguna. */
function lockedText(r: NonNullable<State['results']>): string {
  const n = r.locked?.length ?? 0;
  if (!n) return '';
  return n === 1
    ? tx({ es: '1 capa bloqueada sin revisar, con lo que contiene', en: '1 locked layer skipped, with everything inside it' })
    : tx({ es: `${num(n)} capas bloqueadas sin revisar, con lo que contienen`, en: `${num(n)} locked layers skipped, with everything inside them` });
}

/**
 * Un sitio que, si no cabe, se recorta por partes: primero lo que agrupa (la carpeta del set, el principio de la
 * ruta), después el nombre del set y lo último la capa, cada parte con sus puntos suspensivos. Recortadas al
 * final, dos filas de sets distintos parecían iguales («Building Blocks/Segmented button/Bu…», en Material 3).
 */
function shrinkable(group: string, set: string, layer: string): string {
  // Un espacio al principio de una parte se perdería al principio de su caja: va como espacio duro.
  const part = (cls: string, text: string) => (text ? `<span class="${cls}"><bdi>${esc(text.replace(/^ /, ' '))}</bdi></span>` : '');
  return part('group', group) + part('set', set) + part('layer', layer);
}

/** Una ruta partida antes de su último tramo, que es lo más cercano a la capa. */
function lastStep(path: string): [string, string] {
  let cut = path.lastIndexOf('/');
  if (cut <= 0) return ['', path];
  if (path[cut - 1] === ' ') cut--;
  return [path.slice(0, cut), path.slice(cut)];
}

/** Dónde está una capa dentro de su componente: vacío si es la primera por debajo, o el propio componente. */
function pathInside(f: Finding, component: ComponentInfo): string {
  const base = component.path ? `${component.path} / ${component.name}` : component.name;
  if (f.path === base || f.path === component.path) return '';
  return f.path.startsWith(`${base} / `) ? f.path.slice(base.length + 3) : f.path;
}

/** Las filas de un grupo, como lista: el lector dice cuántas son. */
const rowList = (rows: string[]) => `<div role="list">${rows.join('')}</div>`;

/** Con qué claves se ignora una fila o, si se están viendo los ignorados, con cuáles se recupera. */
const keysOf = (row: Row) => [...new Set(row.findings.map((f) => (state.showIgnored ? f.ignored! : f.ignoreKey)))];

let keysMemo: { key: unknown[]; counts: Map<string, number> } | null = null;
/**
 * Cuántos hallazgos más van con los de una fila al ignorarla o recuperarla: los del mismo texto o icono en otras
 * instancias, si dan otro resultado, y los que se ignoraron con la regla entera, como se guardaba antes.
 */
function alsoIgnored(row: Row): number {
  const key = [state.findings, state.showIgnored, ignoredVersion];
  if (!keysMemo || !key.every((k, i) => k === keysMemo!.key[i])) {
    const counts = new Map<string, number>();
    for (const f of state.findings) {
      if (!!f.ignored !== state.showIgnored) continue;
      const k = f.ignored ?? f.ignoreKey;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    keysMemo = { key, counts };
  }
  let total = 0;
  for (const k of keysOf(row)) total += keysMemo.counts.get(k) ?? 0;
  return total - row.findings.length;
}

/** Lo que hace el ojo de una fila o de un valor. */
function ignoreLabelOf(row: Row): string {
  const n = row.findings.length;
  const verb = state.showIgnored ? tx({ es: 'Dejar de ignorar', en: 'Stop ignoring' }) : tx({ es: 'Ignorar', en: 'Ignore' });
  const which = n === 1 ? tx({ es: 'este hallazgo', en: 'this finding' }) : tx({ es: `estos ${num(n)} hallazgos`, en: `these ${num(n)} findings` });
  const everywhere = row.findings.some((f) => isPlacedKey(f.ignoreKey)) ? tx({ es: ' en todas sus instancias', en: ` in all ${n === 1 ? 'its' : 'their'} instances` }) : '';
  const more = alsoIgnored(row);
  const others = !more
    ? ''
    : more === 1
      ? tx({ es: ' (y otro de la misma capa)', en: ' (and 1 more on the same layer)' })
      : tx({ es: ` (y otros ${num(more)} de las mismas capas)`, en: ` (and ${num(more)} more on the same layers)` });
  return `${verb} ${which}${everywhere}${others}`;
}

/** Lo que explica un hallazgo debajo de su mensaje, sin lo que ya dice su botón de corregir. */
function notesOf(parts: ReturnType<typeof splitMessage>, fixer: { label: string } | null, fixTo?: string): string[] {
  const notes = parts.notes.filter((note) => !(fixer && fixTo && note.includes(fixTo)));
  return parts.arrow && !fixer ? [`→ ${parts.arrow}`, ...notes] : notes;
}
/** Caben dos líneas: entera, al pasar el ratón. */
const renderNote = (notes: string[]) => (notes.length ? `<span class="note" title="${esc(notes.join(' · '))}">${esc(notes.join(' · '))}</span>` : '');
/** El nombre de un botón de corregir: lleva lo que se lee en él, para quien lo pulsa con la voz, y de qué hallazgo es. */
const fixName = (label: string, title: string, about: string) => `${title.includes(label) ? '' : `${label}. `}${title}: ${about}`;

/** El botón de una línea sin una sola respuesta: abre debajo las que hay. En las capas de un valor, solo el icono. */
function renderChoose(row: Row, about: string, brief = false): string {
  if (state.showIgnored || row.fixes.length || !row.findings.some((f) => f.choices)) return '';
  const title = tx({ es: 'Elegir la corrección', en: 'Choose the fix' });
  return `<button class="row-choose" data-action="choose" data-key="${esc(row.key)}" aria-expanded="${state.choosing === row.key}" title="${title}" aria-label="${esc(`${title}: ${about}`)}">${brief ? ICON.fix : `<span>${tx({ es: 'Elegir', en: 'Choose' })}</span>`}${ICON.down}</button>`;
}

/** Lo que lleva delante una opción: la llave inglesa o, si cambia el color, el que hay junto al que quedaría. */
function renderSwatch({ fix, seen }: Option): string {
  const { was, now } = seen ?? (fix.kind === 'bind-color' ? { was: fix.from.color, now: fix.to } : {});
  if (!was || !now) return ICON.fix;
  const css = ({ r, g, b, a }: RGBA) => `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(' ')} / ${a})`;
  return `<span class="swatch" aria-hidden="true" style="--was:${css(was)};--now:${css(now)}"></span>`;
}

/** Las opciones de una línea, si las tiene abiertas. Al pulsar una se corrigen con ella todas las capas que la admiten. */
function renderChoices(row: Row, about: string): string {
  if (state.choosing !== row.key || state.showIgnored) return '';
  const options = optionsOf(row.findings);
  const total = new Set(row.findings.flatMap((f) => (f.choices ? [f.nodeId] : []))).size;
  const option = (o: Option) => {
    const { key, fix, to, changes, items, layers } = o;
    // Los lados de un padding cambian de una capa a otra: con varias, no se dice cuántos.
    const { title } = fixLabel(fix.kind === 'bind-float' && items.length > 1 ? { ...fix, fields: undefined } : fix, to);
    const name = 'snapTo' in fix ? `${fix.snapTo} · ${to}` : to;
    const some = layers < total ? ` <span class="some">${tx({ es: `en ${num(layers)} de ${num(total)}`, en: `on ${num(layers)} of ${num(total)}` })}</span>` : '';
    return `<button class="choice" data-action="apply-choice" data-key="${esc(row.key)}" data-id="${esc(key)}" title="${esc(title)}">${renderSwatch(o)}<span><b>${esc(name)}</b>${changes.length ? ` <span class="changes">${esc(changes.join(', '))}</span>` : ''}</span>${some}</button>`;
  };
  const what = total > 1 ? tx({ es: `Corregir las ${num(total)} capas con:`, en: `Fix all ${num(total)} layers with:` }) : tx({ es: 'Corregir con:', en: 'Fix with:' });
  return `<div class="choices" role="group" aria-label="${esc(`${tx({ es: 'Elegir la corrección', en: 'Choose the fix' })}: ${about}`)}"><p>${what}</p><div class="options">${options.map(option).join('')}</div></div>`;
}

/** ¿Se cortó la regla de esta fila en su tope? Entonces sus capas son esas o más. */
const isCut = (row: Row) => state.results!.truncated.includes(row.finding.checkId);
const reachText = (row: Row) => `${num(row.nodeIds.length)}${isCut(row) ? '+' : ''}`;
/** En cuántas capas está un valor o un problema. */
function renderCount(row: Row, cls: 'pill' | 'reach'): string {
  const pages = new Set(row.findings.map((x) => x.pageId)).size;
  const layers = `${layersText(row.nodeIds.length)}${pages > 1 ? tx({ es: ` en ${pages} páginas`, en: ` on ${pages} pages` }) : ''}`;
  const cut = cls === 'reach' && isCut(row) ? `. ${CUT_OFF()}` : '';
  return `<span class="${cls}" role="img" aria-label="${layers}${cut}" title="${layers}${cut}">${cls === 'reach' ? reachText(row) : num(row.nodeIds.length)}</span>`;
}

/**
 * Un valor que se repite en varias capas: cuántas son y, si se abre, cuáles. Un problema de la vista por impacto es lo mismo,
 * con el recuento delante, que es lo que da el orden.
 */
function renderValue(value: Value | Problem): string {
  rowIndex.set(value.key, value);
  const f = value.finding;
  const problem = 'said' in value ? value : null;
  const parts = { flags: [], ...(problem?.said ?? splitMessage(f.message)) };
  const open = state.open.has(value.key);
  const shown = state.shown.get(value.key) ?? PAGE_SIZE;
  const n = value.nodeIds.length;
  const ignoreLabel = ignoreLabelOf(value);
  const selectLabel = n === 1 ? tx({ es: 'Seleccionar la capa en el lienzo', en: 'Select the layer on canvas' }) : tx({ es: `Seleccionar las ${num(n)} capas en el lienzo`, en: `Select the ${num(n)} layers on canvas` });
  const fixes = state.showIgnored ? 0 : value.fixes.length;
  // El botón dice qué va a poner; en cuántas capas, su descripción y la píldora de al lado. Los lados de un padding
  // cambian de una capa a otra: aquí no se dice cuántos.
  const first = value.fixes[0]?.fix;
  const { fixTo } = value.findings.find((x) => x.fix) ?? f;
  const fixer = fixes ? fixLabel(first.kind === 'bind-float' ? { ...first, fields: undefined } : first, fixTo) : null;
  const fixTitle = fixer ? `${fixes > 1 ? tx({ es: `Corregir las ${num(fixes)}`, en: `Fix all ${num(fixes)}` }) : tx({ es: 'Corregir 1', en: 'Fix 1' })}: ${fixer.title}` : '';
  const notes = notesOf(parts, fixer, fixTo);
  const about = esc(parts.title);
  const key = esc(value.key);
  const left = value.rows.length - shown;
  const choose = renderChoose(value, parts.title);
  return `<div class="value" role="listitem" data-open="${open}"><div class="value-head problem${fixer || choose ? ' fixable' : ''}"><button class="value-toggle" data-action="toggle-group" data-id="${key}" aria-expanded="${open}">
      ${ICON.chevron}${problem ? renderCount(value, 'reach') : ''}${mark(f.severity, tx(SEVERITY_LABEL[f.severity]))}
      <span class="said"><span class="msg">${about}</span>${problem ? '' : renderCount(value, 'pill')}</span>${renderNote(notes)}</button>
      <span class="row-actions"><button class="icon-btn" data-action="select-value" data-key="${key}" title="${selectLabel}" aria-label="${selectLabel}: ${about}">${ICON.locate}</button>
      <button class="icon-btn" data-action="ignore" data-key="${key}" title="${ignoreLabel}" aria-label="${ignoreLabel}: ${about}">${state.showIgnored ? ICON.eye : ICON.eyeOff}</button>
      <span class="fix-slot">${fixer ? `<button class="row-fix" data-action="fix-row" data-key="${key}" title="${esc(fixTitle)}" aria-label="${esc(fixName(fixer.label, fixTitle, parts.title))}">${ICON.fix}<span>${esc(fixer.label)}</span></button>` : choose}</span></span>${renderChoices(value, parts.title)}</div>
      ${open ? `<div class="layers">${rowList(value.rows.slice(0, shown).map((row) => renderRow(row, { brief: true, detail: problem?.differ ? detailOf(row.findings) : '' })))}${left > 0 ? renderMore(value.key, left) : ''}</div>` : ''}</div>`;
}

const renderLine = (line: Value | Row, within?: ComponentInfo) => (isValue(line) ? renderValue(line) : renderRow(line, { within }));
const renderMore = (id: string, left: number) =>
  `<button class="more" data-action="more" data-id="${esc(id)}">${left > PAGE_SIZE ? tx({ es: `Mostrar ${PAGE_SIZE} más de ${num(left)}`, en: `Show ${PAGE_SIZE} more of ${num(left)}` }) : tx({ es: `Mostrar ${left} más`, en: `Show ${left} more` })}</button>`;

interface RowLook {
  /** El componente bajo el que sale, que no se repite en su sitio. */
  within?: ComponentInfo;
  /** Bajo su valor, que ya dice lo que pasa: solo la capa y dónde está. */
  brief?: boolean;
  /** Lo propio de esta capa, si las de su problema no dicen todas lo mismo. */
  detail?: string;
  /** El problema entero de la vista por impacto, que es solo esta fila: lleva delante en cuántas capas está. */
  problem?: Problem;
}

/** Una fila de la lista: un hallazgo, que lleva a su capa. */
function renderRow(row: Row, { within, brief, detail, problem }: RowLook = {}): string {
  rowIndex.set(row.key, row);
  const f = row.finding;
  const canFix = row.fixes.length > 0 && !state.showIgnored;
  const n = row.fixes.length;
  const parts = { ...splitMessage(f.message), ...problem?.said };
  const { fixTo } = row.findings.find((x) => x.fix) ?? f;
  const fixer = canFix ? fixLabel(row.fixes[0].fix, fixTo) : null;
  const notes = problem?.differ ? [detailOf(row.findings)] : notesOf(parts, fixer, fixTo);
  // La misma capa en varias variantes: en cuántas de sus variantes sale, delante para que no se corte, y
  // el set y la capa. Si no, la capa y dónde está.
  const v = row.variants > 1 ? f.variantOf : undefined;
  let place: string;
  let placeText: string;
  if (v) {
    // Del set se acorta lo que agrupa («Building Blocks/Segmented button/»); su nombre corto y la capa
    // se ven siempre.
    // La barra va con el nombre del set: recortada la carpeta, se lee «…/Button group».
    const cut = Math.max(0, v.setName.lastIndexOf('/'));
    const layer = v.layerPath ? ` / ${v.layerPath}` : '';
    const count = tx({ es: `${row.variants} de ${v.variants} variantes`, en: `${row.variants} of ${v.variants} variants` });
    // Bajo su componente, su nombre ya está arriba.
    place = `<span class="fixed">${count}${within && !v.layerPath ? '' : ' ·'}</span><b class="mid">${within ? shrinkable('', '', v.layerPath) : shrinkable(v.setName.slice(0, cut), v.setName.slice(cut), layer)}</b>`;
    placeText = `${count} · ${v.setName}${layer}`;
  } else {
    // En la raíz de la página no hay ruta.
    const route = within ? pathInside(f, within) : [state.results!.scope === 'file' ? f.pageName : '', f.path].filter(Boolean).join(' / ');
    const inWord = tx({ es: 'en', en: 'in' });
    const [head, tail] = lastStep(route);
    // Se distinguen por el tono; el lector los oye con su «en».
    place = `<b class="name">${esc(f.nodeName)}</b>${route ? `<span class="sr-only"> ${inWord} </span><span class="mid">${shrinkable(head, '', tail)}</span>` : ''}`;
    placeText = route ? `${f.nodeName} ${inWord} ${route}` : f.nodeName;
  }
  const flags = [...parts.flags, ...(f.anchored ? [ANCHORED] : [])].map((flag) => `<span class="flag" title="${esc(tx(flag.title))}">${esc(tx(flag.label))}</span>`).join('');
  const fixTitle = fixer ? (n > 1 ? tx({ es: `Corregir las ${n} de esta fila: `, en: `Fix the ${n} in this row: ` }) : '') + fixer.title : '';
  const times = !v && row.findings.length > 1 ? `<span class="pill">×${row.findings.length}</span>` : '';
  const ignoreLabel = ignoreLabelOf(row);
  const layers = row.nodeIds.length;
  const selectLabel = `${layers > 1 ? tx({ es: `Seleccionar las ${layers} en el lienzo`, en: `Select the ${layers} on canvas` }) : tx({ es: 'Seleccionar en el lienzo', en: 'Select on canvas' })} · ${tx({ es: '↑ y ↓, otro hallazgo', en: '↑ and ↓, another finding' })}`;
  const current = state.active === row.key;
  // El nombre de cada botón dice de qué fila es: con el mismo en todas, el lector no las distingue.
  const about = `${v ? placeText : f.nodeName}, ${parts.title}`;
  if (brief) {
    return `<div class="finding-row brief${current ? ' current' : ''}" role="listitem"><button class="finding" data-action="select" data-key="${esc(row.key)}" aria-current="${current}" title="${selectLabel}">
      <span><span class="where" title="${esc(placeText)}"><span class="place">${place}</span>${flags}</span>${renderNote(detail ? [detail] : [])}</span>${times}</button>
      <span class="row-actions"><button class="icon-btn ignore" data-action="ignore" data-key="${esc(row.key)}" title="${ignoreLabel}" aria-label="${esc(`${ignoreLabel}: ${about}`)}">${state.showIgnored ? ICON.eye : ICON.eyeOff}</button>
      ${fixer ? `<button class="row-fix" data-action="fix-row" data-key="${esc(row.key)}" title="${esc(fixTitle)}" aria-label="${esc(fixName(fixer.label, fixTitle, about))}">${ICON.fix}</button>` : renderChoose(row, about, true)}</span>${renderChoices(row, about)}</div>`;
  }
  const choose = renderChoose(row, about);
  return `<div class="finding-row problem${fixer || choose ? ' fixable' : ''}${current ? ' current' : ''}" role="listitem"><button class="finding" data-action="select" data-key="${esc(row.key)}" aria-current="${current}" title="${selectLabel}">
      ${problem ? renderCount(problem, 'reach') : ''}${mark(f.severity, tx(SEVERITY_LABEL[f.severity]))}
      <span class="said"><span class="msg">${esc(parts.title)}${flags}</span>${times}</span>
      <span class="where" title="${esc(placeText)}"><span class="place">${place}</span></span>${renderNote(notes)}</button>
      <span class="row-actions"><button class="icon-btn ignore" data-action="ignore" data-key="${esc(row.key)}" title="${ignoreLabel}" aria-label="${esc(`${ignoreLabel}: ${about}`)}">${state.showIgnored ? ICON.eye : ICON.eyeOff}</button>
      <span class="fix-slot">${fixer ? `<button class="row-fix" data-action="fix-row" data-key="${esc(row.key)}" title="${esc(fixTitle)}" aria-label="${esc(fixName(fixer.label, fixTitle, about))}">${ICON.fix}<span>${esc(fixer.label)}</span></button>` : choose}</span></span>${renderChoices(row, about)}</div>`;
}

const countText = (s: Severity, n: number) =>
  ({
    error: n === 1 ? tx({ es: '1 error', en: '1 error' }) : tx({ es: `${num(n)} errores`, en: `${num(n)} errors` }),
    warning: n === 1 ? tx({ es: '1 aviso', en: '1 warning' }) : tx({ es: `${num(n)} avisos`, en: `${num(n)} warnings` }),
    info: tx({ es: `${num(n)} de información`, en: `${num(n)} info` }),
  })[s];

/** Lo que llevan los títulos de una lista: cuántos hay de cada gravedad, y si la regla se cortó en su tope. */
interface Tally {
  counts: Counts;
  cut?: boolean;
}
const tallyText = ({ counts, cut }: Tally, s: Severity) => (counts[s] ? `${num(counts[s])}${cut ? '+' : ''}` : '');

/**
 * Las columnas de recuentos de una lista, que casan de un título a otro: solo las gravedades que salen en alguno, cada
 * una con el ancho de su número más largo. `attrs` va en la lista, que los guarda.
 */
function columnsOf(list: Tally[]): { shown: Severity[]; attrs: string } {
  const shown = SEVERITIES.filter((s) => list.some((t) => t.counts[s]));
  const widths = shown.map((s) => `--w-${s}:${Math.max(...list.map((t) => tallyText(t, s).length))}ch`).join(';');
  return { shown, attrs: `data-columns="${shown.length}" style="${widths}"` };
}

const CUT_OFF = () => tx({ es: 'Se cortó a 1.000 hallazgos: corrige estos y vuelve a auditar para ver el resto.', en: 'Cut off at 1,000 findings: fix these and audit again to see the rest.' });
/** Los recuentos de un título. El lector los oye en una frase. */
function renderTally(tally: Tally, shown: Severity[]): string {
  const cut = tally.cut ? CUT_OFF() : '';
  const said = shown.filter((s) => tally.counts[s]).map((s) => countText(s, tally.counts[s])).join(', ');
  const cells = shown.map((s) => `<span class="n ${s}">${tally.counts[s] ? mark(s) + tallyText(tally, s) : ''}</span>`).join('');
  return `<span class="tally" role="img" aria-label="${said}${cut ? `. ${cut}` : ''}"${cut ? ` title="${cut}"` : ''}>${cells}</span>`;
}

/** El botón que corrige todo lo que se ve de una regla o, con `group`, lo de esa regla en un componente. */
function renderFixAll(check: CheckMeta, fixable: number, group?: string): string {
  const title = group === undefined
    ? tx({ es: 'Aplica todas las correcciones seguras de esta regla', en: 'Apply all of this rule’s safe fixes' })
    : tx({ es: 'Aplica aquí todas las correcciones seguras de esta regla', en: 'Apply all of this rule’s safe fixes here' });
  const verb = fixable > 1 ? tx({ es: 'Corregir las', en: 'Fix all' }) : tx({ es: 'Corregir', en: 'Fix' });
  const label = `${verb} ${num(fixable)}`;
  return `<button class="fix-btn" data-action="fix" data-id="${check.id}"${group === undefined ? '' : ` data-group="${esc(group)}"`} title="${title}" aria-label="${esc(`${label}: ${tx(check.title)}`)}">${ICON.fix}<span><span class="verb">${verb} </span>${num(fixable)}</span></button>`;
}

const componentsText = (n: number) => (n === 1 ? tx({ es: '1 componente', en: '1 component' }) : tx({ es: `${num(n)} componentes`, en: `${num(n)} components` }));
const checkTitles = (ids: CheckId[]) => orderedChecks().filter((c) => ids.includes(c.id)).map((c) => tx(c.title)).join(' · ');

/** Lo que le falta a un componente, para la línea de debajo de su nombre y para el informe. */
function pendingTexts(component: ComponentInfo, status: ComponentStatus): string[] {
  const out: string[] = [];
  if (status.missing.length) out.push(tx({ es: `Falta: ${checkTitles(status.missing)}`, en: `To do: ${checkTitles(status.missing)}` }));
  if (status.unknown.length) out.push(tx({ es: `Sin comprobar: ${checkTitles(status.unknown)}`, en: `Not checked: ${checkTitles(status.unknown)}` }));
  if (component.partial) out.push(tx({ es: 'No se ha revisado entero', en: 'Only partly checked' }));
  return out;
}

/** Lo mismo debajo de su nombre, con la gravedad de cada regla delante: de ella sale el orden de la lista. */
function renderPending({ component, status, worstOf }: ComponentGroup): string {
  const texts = pendingTexts(component, status);
  if (!texts.length) return '';
  const severity = (c: CheckMeta) => worstOf.get(c.id)!;
  const missing = orderedChecks()
    .filter((c) => status.missing.includes(c.id))
    .sort((a, b) => WORST[severity(a)] - WORST[severity(b)])
    .map((c) => `&ensp;<span>${mark(severity(c), tx(SEVERITY_LABEL[severity(c)]))} ${esc(tx(c.title))}</span>`);
  const lines = texts.map(esc);
  if (missing.length) lines[0] = tx({ es: 'Falta:', en: 'To do:' }) + missing.join('');
  return `<span class="pending" title="${esc(texts.join('. '))}">${lines.join('. ')}</span>`;
}

/** Los hallazgos de un componente, o los de fuera de ellos, por regla. */
function renderComponentRules(rules: ComponentGroup['rules'], group: string, within?: ComponentInfo): string {
  let left = state.shown.get(group) ?? PAGE_SIZE;
  const listed = rules.map((r) => ({ ...r, lines: linesOf(r.rows, r.values, (key) => state.open.has(key), valueSizes) }));
  const more = listed.reduce((n, r) => n + r.lines.length, 0) - left;
  // En un componente son pocos y están a la vista; fuera, el título de cada regla dice cuántos.
  const columns = columnsOf(within ? [] : listed.map((r) => ({ counts: countBySeverity(r.findings) })));
  const html = listed
    .map(({ check, rows, findings, lines }) => {
      if (left <= 0) return '';
      const visible = lines.slice(0, left);
      left -= visible.length;
      const withFixes = rows.filter((row) => row.fixes.length).length;
      // Con una sola fila que corregir, ya está su botón.
      const fixable = check.fixable && withFixes > 1 ? findings.filter((f) => f.fix).length : 0;
      return `<div class="${findings.some(canFix) ? 'with-fixes' : ''}"><div class="rule-head"><h4 class="title">${esc(tx(check.title))}</h4>${within ? '' : renderTally({ counts: countBySeverity(findings) }, columns.shown)}${within && !fixable ? '' : `<span class="fix-col">${fixable ? renderFixAll(check, fixable, group) : ''}</span>`}</div>
          ${rowList(visible.map((line) => renderLine(line, within)))}</div>`;
    })
    .join('');
  return `<div ${columns.attrs}>${html}${more > 0 ? renderMore(group, more) : ''}</div>`;
}

/** El nombre de un componente: si no cabe, se recorta antes la carpeta que lo agrupa. */
function componentName(c: ComponentInfo): string {
  const cut = Math.max(0, c.name.lastIndexOf('/'));
  return `<span class="title mid" title="${esc(c.name)}">${shrinkable(c.name.slice(0, cut), c.name.slice(cut), '')}</span>`;
}

/** La lista por componente: lo que le falta a cada uno, lo de fuera de ellos y los que ya cumplen. */
function renderComponents(): string {
  const r = state.results!;
  const view = componentView();
  const rulesOn = state.checks.filter((c) => r.settings.enabled[c.id]).length;
  const goTo = tx({ es: 'Seleccionar el componente en el lienzo', en: 'Select the component on canvas' });
  const locate = (c: ComponentInfo) => `<button class="icon-btn" data-action="select-component" data-id="${esc(c.id)}" title="${goTo}" aria-label="${goTo}: ${esc(c.name)}">${ICON.locate}</button>`;
  const shown = (key: string) => state.shown.get(key) ?? PAGE_SIZE;
  const more = (key: string, total: number) => {
    const n = total - shown(key);
    return n > 0 ? renderMore(key, n) : '';
  };
  const listed = view.listed
    .slice(0, shown('components'))
    .map((g) => {
      const { component: c, status, rules } = g;
      const open = state.open.has(c.id) && rules.length > 0;
      // Sin haberlo visto entero, la cuenta diría que cumple reglas que no se saben.
      const scoreTitle = tx({ es: `Cumple ${status.met} de las ${rulesOn} reglas activas`, en: `Meets ${status.met} of the ${rulesOn} active rules` });
      const score = c.partial
        ? ''
        : `<span class="score" role="img" aria-label="${scoreTitle}" title="${scoreTitle}">${status.meets ? mark('met') : `<i style="--met:${Math.round((status.met / rulesOn) * 100)}%"></i>`}${status.met}/${rulesOn}</span>`;
      return `<div class="group component" data-open="${open}">
          <div class="group-head"><h3><button class="group-toggle" data-action="toggle-group" data-id="${esc(c.id)}" aria-expanded="${open}" ${rules.length ? '' : 'disabled'}>
            ${ICON.chevron}<span class="about">${componentName(c)}${renderPending(g)}</span>${score}</button></h3>${locate(c)}</div>
          ${open ? `<div class="group-body">${renderComponentRules(rules, c.id, c)}</div>` : ''}</div>`;
    })
    .join('');
  /** Un grupo que no es un componente: los que ya cumplen, o lo de fuera de ellos. */
  const other = (id: string, title: string, tally: string, body: () => string) => {
    const open = state.open.has(id);
    return `<div class="group" data-open="${open}"><div class="group-head"><h3><button class="group-toggle" data-action="toggle-group" data-id="${id}" aria-expanded="${open}">${ICON.chevron}<span class="title">${title}</span>${tally}</button></h3></div>
        ${open ? `<div class="group-body">${body()}</div>` : ''}</div>`;
  };
  const outsideTally = { counts: countBySeverity(view.outside.flatMap((g) => g.findings)) };
  const outsideColumns = columnsOf([outsideTally]);
  const others = [
    view.outside.length
      ? other(OUTSIDE, tx({ es: 'Fuera de los componentes', en: 'Outside components' }), renderTally(outsideTally, outsideColumns.shown), () => renderComponentRules(view.outside, OUTSIDE))
      : '',
    view.meeting.length
      ? other(MEETING, tx({ es: 'Cumplen todas las reglas', en: 'Meet every rule' }), `<span class="tally" role="img" aria-label="${componentsText(view.meeting.length)}"><span class="n">${mark('met')}${num(view.meeting.length)}</span></span>`, () =>
          rowList(view.meeting.slice(0, shown(MEETING)).map((c) => `<div class="met-row" role="listitem">${componentName(c)}${locate(c)}</div>`)) + more(MEETING, view.meeting.length),
        )
      : '',
  ].join('');
  const summary = tx({
    es: `${num(view.met)} de ${componentsText(view.total)} ${view.met === 1 ? 'cumple' : 'cumplen'} la Definición de hecho`,
    en: `${num(view.met)} of ${componentsText(view.total)} ${view.met === 1 ? 'meets' : 'meet'} the Definition of Done`,
  });
  const none = listed || others ? '' : `<div class="ok"><span class="muted">${tx({ es: 'Ningún componente con estos filtros.', en: 'No components match these filters.' })}</span></div>`;
  return `<h2 class="summary">${summary}</h2>${listed ? `<div class="groups">${listed}${more('components', view.listed.length)}</div>` : ''}${others ? `<div class="groups" ${outsideColumns.attrs}>${others}</div>` : ''}${none}`;
}

const TOP = 10;
/** La lista por impacto: los problemas de todas las reglas, de los que están en más capas a los que están en menos. */
function renderProblems(): string {
  const problems = visibleProblems();
  const n = problems.length;
  const shown = state.shown.get('impact') ?? PAGE_SIZE;
  const listed = problems.slice(0, shown);
  const width = Math.max(...listed.map((p) => reachText(p).length));
  const lines = listed.map((p) => (p.rows.length > 1 || state.open.has(p.key) ? renderValue(p) : renderRow({ ...p.rows[0], nodeIds: p.nodeIds }, { problem: p })));
  const summary = n === 1 ? tx({ es: '1 problema', en: '1 problem' }) : tx({ es: `${num(n)} problemas, de más a menos capas`, en: `${num(n)} problems, from most to fewest layers` });
  const share = n > TOP ? tx({ es: `Los ${TOP} primeros reúnen el ${shareOf(problems, TOP)} % de los hallazgos.`, en: `The first ${TOP} account for ${shareOf(problems, TOP)}% of the findings.` }) : '';
  return `<div class="summary"><h2>${summary}</h2>${share ? `<p class="muted">${share}</p>` : ''}</div>
    <div class="groups impact" style="--w-reach:${width}ch">${rowList(lines)}${n > shown ? renderMore('impact', n - shown) : ''}</div>`;
}

function renderResults(): string {
  const r = state.results!;
  rowIndex = new Map();
  const ignoredTotal = state.findings.filter((f) => f.ignored).length;
  if (!ignoredTotal) state.showIgnored = false;
  forgetSizes();
  // Lo que se ve: los hallazgos vigentes o, con el filtro de ignorados, solo los ignorados.
  const pool = state.findings.filter((f) => !!f.ignored === state.showIgnored);
  const skipped = [...missingLibraryTexts(r), ...failureTexts(r), lockedText(r), skippedContrastText(r), ...untokenizedTexts(r)].filter(Boolean).map((t) => `. ${esc(t)}`).join('');
  // Sin nada por corregir, pero solo se da por bueno lo que se ha revisado entero (ver `verdictOf`).
  const verdict = (detail: string) => {
    const kind = verdictOf(r);
    if (kind === 'meets') return `<div class="ok meets">${MASCOT.meets}<h2>${tx({ es: 'Cumple la Definición de hecho', en: 'Meets the Definition of Done' })}</h2>${detail}${skipped}.</div>`;
    if (kind === 'nothing') {
      const { skipLocked } = r.settings;
      return `<div class="ok"><h2>${tx({ es: 'No hay nada que auditar', en: 'Nothing to audit' })}</h2>${tx({
        es: `No hay capas, o están ocultas${skipLocked ? ', bloqueadas' : ''} o empiezan por un prefijo que se ignora. Puedes cambiarlo en ajustes.`,
        en: `There are no layers, or they’re hidden${skipLocked ? ', locked' : ''} or start with an ignored prefix. You can change this in settings.`,
      })}</div>`;
    }
    const title = {
      cancelled: tx({ es: 'Auditoría sin terminar', en: 'Audit not finished' }),
      incomplete: tx({ es: 'No se ha podido comprobar todo', en: 'Not everything could be checked' }),
      truncated: tx({ es: 'Quedan capas por revisar', en: 'Some layers are still unchecked' }),
    }[kind];
    const cut = kind === 'truncated' ? tx({ es: '. Alguna regla se cortó a 1.000 hallazgos: vuelve a auditar', en: '. Some checks were cut off at 1,000 findings: audit again' }) : '';
    return `<div class="ok"><h2>${title}</h2>${detail}${cut}${skipped}.</div>`;
  };
  if (!state.findings.length) {
    // Todo corregido, pero algo ha cambiado después: la franja deja comprobar que sigue corregido.
    const bar = renderStale();
    return `${bar ? `<div class="filters">${bar}</div>` : ''}${verdict(tx({ es: `${scannedText(r.scanned)} sin hallazgos`, en: `${scannedText(r.scanned)}, no findings` }))}`;
  }
  const count = (sev: Severity) => pool.filter((f) => f.severity === sev).length;
  const fixableTotal = pool.filter((f) => canFix(f) && state.severities.has(f.severity)).length;
  // Cada severidad se enciende y se apaga sola: errores y avisos empiezan a la vista, y la información, no.
  const chip = (sev: Severity, label: string) =>
    `<button class="chip" data-action="sev" data-sev="${sev}" aria-pressed="${state.severities.has(sev)}">${mark(sev)}${label} <b>${num(count(sev))}</b></button>`;
  const ignoredTitle = tx({ es: 'Ver los hallazgos ignorados en este archivo', en: 'Show the findings ignored in this file' });
  const by = (value: State['groupBy'], label: string) => `<button data-action="group-by" data-view="${value}" aria-pressed="${viewNow() === value}">${label}</button>`;
  const viewBy = tx({ es: 'Ver por', en: 'View by' });
  // Se va con la lista al bajar: se usa una vez, y arriba ya se quedan fijos los filtros.
  const views = state.showIgnored
    ? ''
    : `<div class="views"><span class="muted" aria-hidden="true">${viewBy}</span><div class="segmented" role="group" aria-label="${viewBy}">
        ${by('rule', tx({ es: 'Reglas', en: 'Rules' }))}${by('impact', tx({ es: 'Impacto', en: 'Impact' }))}${r.components?.length ? by('component', tx({ es: 'Componentes', en: 'Components' })) : ''}
      </div></div>`;
  // Severidad en una fila y, debajo, búsqueda, "Corregibles" e "Ignorados": en inglés no caben todos en una.
  // Los avisos y errores van en la cabecera fija: responden a una fila y se ven aunque se haya bajado hasta ella.
  const filters = `${views}<div class="filters">${renderNotice()}${renderError()}${renderStale()}
      <div class="sev">
        ${chip('error', tx({ es: 'Errores', en: 'Errors' }))}
        ${chip('warning', tx({ es: 'Avisos', en: 'Warnings' }))}
        ${chip('info', 'Info')}
      </div>
      <div class="find">
        <label class="search">${ICON.search}<input type="text" data-action="query" value="${esc(state.query)}" placeholder="${tx({ es: 'Buscar por capa o mensaje', en: 'Search layers or messages' })}" aria-label="${tx({ es: 'Buscar', en: 'Search' })}"/></label>
        ${state.showIgnored ? '' : `<button class="chip" data-action="fixable" aria-pressed="${state.fixableOnly}" title="${tx({ es: 'Ver solo los hallazgos que se pueden corregir desde aquí', en: 'Show only the findings you can fix from here' })}">${state.fixableOnly ? ICON.checked : ICON.unchecked}${tx({ es: 'Solo corregibles', en: 'Fixable only' })} <b>${num(fixableTotal)}</b></button>`}
        ${ignoredTotal ? `<button class="chip" data-action="show-ignored" aria-pressed="${state.showIgnored}" title="${ignoredTitle}">${ICON.eyeOff}${tx({ es: 'Ignorados', en: 'Ignored' })} <b>${num(ignoredTotal)}</b></button>` : ''}
      </div>
    </div>`;
  // Todo lo que queda está ignorado: se cumple, y los ignorados siguen a un clic.
  if (!pool.length) {
    const n = ignoredTotal;
    return `${filters}${verdict(tx({ es: `${scannedText(r.scanned)}; ${num(n)} ${n === 1 ? 'hallazgo ignorado' : 'hallazgos ignorados'}`, en: `${scannedText(r.scanned)}; ${num(n)} ${n === 1 ? 'finding' : 'findings'} ignored` }))}`;
  }
  // Sin errores ni avisos también se cumple: la información, oculta, sigue a un clic.
  const infoLeft = count('info');
  if (viewNow() !== 'component' && !state.showIgnored && !state.severities.has('info') && infoLeft && !count('error') && !count('warning')) {
    const rest =
      infoLeft === 1
        ? tx({ es: 'queda 1 hallazgo de información: pulsa Info para verlo', en: '1 info finding left: click Info to see it' })
        : tx({ es: `quedan ${num(infoLeft)} hallazgos de información: pulsa Info para verlos`, en: `${num(infoLeft)} info findings left: click Info to see them` });
    return `${filters}${verdict(tx({ es: `${scannedText(r.scanned)} sin errores ni avisos; ${rest}`, en: `${scannedText(r.scanned)}, no errors or warnings; ${rest}` }))}`;
  }

  const notes: string[] = [];
  if (r.truncated.length) notes.push(tx({ es: 'Algunas comprobaciones se cortaron: caben 1.000 hallazgos de cada una en los componentes y otros 1.000 fuera.', en: 'Some checks were cut off: each one lists up to 1,000 findings in components and 1,000 elsewhere.' }));
  for (const t of [...missingLibraryTexts(r), ...failureTexts(r)]) notes.push(`${esc(t)}.`);
  for (const t of [lockedText(r), skippedContrastText(r)]) if (t) notes.push(`${t}.`);
  for (const t of untokenizedTexts(r)) notes.push(`${t}.`);
  const foot = notes.length ? `<div class="notes">${notes.join(' ')}</div>` : '';
  if (viewNow() === 'component') return `${filters}${renderComponents()}${foot}`;

  const visible = visibleGroups();
  const listed = orderedChecks().flatMap((check) => {
    const group = visible.get(check.id);
    return group ? [{ check, group, tally: { counts: group.counts, cut: r.truncated.includes(check.id) }, fixable: check.fixable && !state.showIgnored ? group.fixable : 0 }] : [];
  });
  if (!listed.length) return `${filters}<div class="ok"><span class="muted">${tx({ es: 'Ningún hallazgo con estos filtros.', en: 'No findings match these filters.' })}</span></div>${foot}`;
  if (viewNow() === 'impact') return `${filters}${renderProblems()}${foot}`;
  const columns = columnsOf(listed.map((l) => l.tally));
  const fixColumn = listed.some((l) => l.fixable);
  const groups = listed.map(({ check, group, tally, fixable }) => {
    const { id } = check;
    const title = esc(tx(check.title));
    const open = state.open.has(id);
    const shown = state.shown.get(id) ?? PAGE_SIZE;
    // Si alguna fila de la regla se puede corregir, todas guardan el hueco del botón: así los ojos quedan en columna.
    const withFixes = !state.showIgnored && group.hasFixes;
    const lines = open ? linesOf(group.rows, group.values, (key) => state.open.has(key), valueSizes) : [];
    return `<div class="group${withFixes ? ' with-fixes' : ''}" data-open="${open}">
        <div class="group-head"><h2><button class="group-toggle" data-action="toggle-group" data-id="${id}" aria-expanded="${open}">
          ${ICON.chevron}<span class="title" title="${title}">${title}</span>${renderTally(tally, columns.shown)}</button></h2>${fixColumn ? `<span class="fix-col">${fixable ? renderFixAll(check, fixable) : ''}</span>` : ''}</div>
        ${open ? `<div class="group-body">${rowList(lines.slice(0, shown).map((line) => renderLine(line)))}${lines.length > shown ? renderMore(id, lines.length - shown) : ''}</div>` : ''}</div>`;
  });
  return `${filters}<div class="groups" ${columns.attrs}>${groups.join('')}</div>${foot}`;
}

function renderSettings(): string {
  if (!state.draft) state.draft = JSON.parse(JSON.stringify(state.settings)) as Settings;
  const d = state.draft;
  const auto = d.primitiveAuto;
  const detected = new Set(state.collections.filter((c) => c.isPrimitive).map((c) => c.id));
  const manual = new Set(d.primitiveCollectionIds);
  const marked = (id: string) => (auto ? detected.has(id) : manual.has(id));
  const collections = state.collections.length
    ? state.collections
        .map(
          (c, i) => `<label class="coll"><input type="checkbox" data-field="primitive" data-id="${c.id}" aria-labelledby="n-coll-${i}" aria-describedby="h-coll-${i}" ${marked(c.id) ? 'checked' : ''} ${auto ? 'disabled' : ''}/>
            <span><b id="n-coll-${i}">${esc(c.name)}</b><br/><span class="meta" id="h-coll-${i}">${tx({
              es: `${c.colorCount} colores · ${c.floatCount} números · modos: ${esc(c.modeNames.join(', '))}${c.hidden ? ' · oculta' : ''}${c.library ? ` · de la biblioteca ${esc(c.library)}` : c.library === '' ? ' · de fuera del archivo' : ''}`,
              en: `${c.colorCount} colors · ${c.floatCount} numbers · modes: ${esc(c.modeNames.join(', '))}${c.hidden ? ' · hidden' : ''}${c.library ? ` · from the ${esc(c.library)} library` : c.library === '' ? ' · from outside the file' : ''}`,
            })}</span></span>
            <span class="badge">${marked(c.id) ? tx({ es: 'primitiva', en: 'primitive' }) : tx({ es: 'semántica', en: 'semantic' })}</span></label>`,
        )
        .join('')
    : `<div class="muted">${tx({ es: 'Este archivo no tiene colecciones de variables locales.', en: 'This file has no local variable collections.' })}</div>`;
  const toggle = (field: keyof Settings, label: Text, help: Text) =>
    `<label class="toggle"><input type="checkbox" data-field="${field}" aria-labelledby="n-${field}" aria-describedby="h-${field}" ${d[field] ? 'checked' : ''}/><span><b id="n-${field}">${tx(label)}</b><br/><span class="help" id="h-${field}">${tx(help)}</span></span></label>`;
  const option = (value: LanguageSetting, label: string) => `<option value="${value}" ${d.language === value ? 'selected' : ''}>${label}</option>`;
  const on = state.checks.filter((c) => d.enabled[c.id]).length;
  return `${renderSubheader(tx({ es: 'Ajustes', en: 'Settings' }))}
    <div class="body">
    ${renderError()}
    <p class="help settings-note">${tx({
      es: 'Estos ajustes se guardan en el archivo y valen para todo el que lo abra con DoD Lint. El idioma, solo para ti. Al final puedes llevarlos a otro archivo.',
      en: 'These settings are saved in the file and apply to everyone who opens it with DoD Lint. The language is just for you. At the end, you can take them to another file.',
    })}</p>
    <div class="section rules-section">
      <h2 class="section-title">${tx({ es: 'Reglas', en: 'Rules' })} <span class="muted">${tx({ es: `${on} de ${state.checks.length} activas`, en: `${on} of ${state.checks.length} on` })}</span></h2>
      ${renderRules(d)}
    </div>
    <div class="section">
      <h2 class="section-title">${tx({ es: 'Idioma · Language', en: 'Language · Idioma' })}</h2>
      <div class="field"><select id="f-lang" data-field="language" aria-label="${tx({ es: 'Idioma', en: 'Language' })}" aria-describedby="f-lang-help">
        ${option('auto', tx({ es: 'Automático (idioma del sistema)', en: 'Automatic (system language)' }))}${option('en', 'English')}${option('es', 'Español')}
      </select><span class="help" id="f-lang-help">${tx({ es: 'Los hallazgos de una auditoría ya hecha siguen en su idioma hasta que vuelvas a auditar.', en: 'Findings from an audit you already ran stay in their language until you audit again.' })}</span></div>
    </div>
    <div class="section">
      <h2 class="section-title">${tx({ es: 'Colecciones primitivas', en: 'Primitive collections' })}</h2>
      ${toggle('primitiveAuto', { es: 'Detectar automáticamente', en: 'Detect automatically' }, {
        es: 'Se consideran primitivas las colecciones ocultas de publicación o con nombre de primitiva que no contienen alias. Desactívalo para elegirlas a mano; sin ninguna marcada, no se comprueba el uso de primitivas.',
        en: 'Collections hidden from publishing, or named like primitives, that contain no aliases count as primitive. Turn this off to pick them yourself; with none selected, primitive usage isn’t checked.',
      })}
      <p class="help" id="library-load" ${state.libraryLoad ? '' : 'hidden'}>${state.libraryLoad ? libraryLoadText(state.libraryLoad) : ''}</p>
      ${collections}
    </div>
    <div class="section">
      <h2 class="section-title">${tx({ es: 'Umbrales', en: 'Thresholds' })}</h2>
      <div class="field"><label for="f-touch">${tx({ es: 'Tamaño mínimo de un control (px)', en: 'Minimum control size (px)' })}</label><input id="f-touch" aria-describedby="f-touch-help" type="number" min="24" max="96" data-field="touchMin" value="${d.touchMin}"/><span class="help" id="f-touch-help">${tx({ es: 'El lado más corto. 24 es el mínimo de WCAG 2.2 AA; 44, el de Apple y el de WCAG AAA.', en: 'The shorter side. 24 is the WCAG 2.2 AA minimum; 44 is Apple’s and WCAG AAA’s.' })}</span></div>
      <div class="field"><label for="f-states">${tx({ es: 'Estados de botones y demás controles', en: 'States for buttons and other controls' })}</label><input id="f-states" aria-describedby="f-states-help" type="text" data-field="requiredStates" value="${esc(d.requiredStates.join(', '))}"/><span class="help" id="f-states-help">${tx({ es: 'Separados por comas. Valen los sinónimos, también en otros idiomas (Active o Pulsado = Pressed; Enabled o Défaut = Default).', en: 'Comma-separated. Synonyms count, in other languages too (Active or Gedrückt = Pressed; Enabled or Défaut = Default).' })}</span></div>
      <div class="field"><label for="f-field-states">${tx({ es: 'Estados de campos y controles de selección', en: 'States for fields and selection controls' })}</label><input id="f-field-states" aria-describedby="f-field-states-help" type="text" data-field="fieldStates" value="${esc(d.fieldStates.join(', '))}"/><span class="help" id="f-field-states-help">${tx({ es: 'Campos de texto, selectores, casillas, radios e interruptores. No se pulsan como un botón, así que por defecto no piden Pressed.', en: 'Text fields, selects, checkboxes, radios and switches. They aren’t pressed like a button, so by default they don’t need Pressed.' })}</span></div>
      <div class="field"><label for="f-pattern">${tx({ es: 'Nombres que identifican un control interactivo', en: 'Names that identify an interactive control' })}</label><input id="f-pattern" type="text" data-field="interactivePattern" value="${esc(state.badPattern ?? d.interactivePattern)}" aria-invalid="${state.badPattern !== null}" aria-describedby="f-pattern-error f-pattern-help"/><span class="field-error" id="f-pattern-error" role="alert" ${state.badPattern === null ? 'hidden' : ''}>${tx({ es: 'Esta expresión regular no es válida: revisa los paréntesis y los corchetes. No se puede guardar así.', en: 'This regular expression isn’t valid: check its parentheses and brackets. It can’t be saved like this.' })}</span><span class="help" id="f-pattern-help">${tx({ es: 'Expresión regular, sin distinguir mayúsculas ni acentos. Trae palabras en seis idiomas; añade las de otro, en cualquier alfabeto. Vacío = valor por defecto.', en: 'Regular expression, ignoring case and accents. It comes with words in six languages; add your own, in any script. Empty = default.' })}</span></div>
      <div class="field"><label for="f-desc">${tx({ es: 'Longitud mínima de la descripción', en: 'Minimum description length' })}</label><input id="f-desc" type="number" min="0" max="500" data-field="minDescriptionLength" value="${d.minDescriptionLength}"/></div>
      ${toggle('requireDocLinks', { es: 'Pedir enlace de documentación', en: 'Require a documentation link' }, { es: 'Cada componente con su enlace en el campo de documentación de Figma. Muchos equipos no lo usan, así que viene desactivado.', en: 'Every component with a link in Figma’s documentation field. Many teams don’t use it, so it’s off by default.' })}
      <div class="field"><label for="f-ignore">${tx({ es: 'Prefijos de capa que se ignoran', en: 'Ignored layer prefixes' })}</label><input id="f-ignore" aria-describedby="f-ignore-help" type="text" data-field="ignorePrefixes" value="${esc(d.ignorePrefixes.join(' '))}"/><span class="help" id="f-ignore-help">${tx({ es: 'Separados por espacios. Por defecto "_" y ".".', en: 'Space-separated. Defaults: "_" and ".".' })}</span></div>
    </div>
    <div class="section">
      <h2 class="section-title">${tx({ es: 'Alcance del recorrido', en: 'Traversal' })}</h2>
      ${toggle('includeHidden', { es: 'Incluir capas ocultas', en: 'Include hidden layers' }, {
        es: 'Por defecto se saltan las capas invisibles y todo lo que contienen, salvo las que puede mostrar una propiedad booleana o una variable.',
        en: 'By default, invisible layers and everything inside them are skipped, except those a boolean property or a variable can show.',
      })}
      ${toggle('skipLocked', { es: 'Saltarse las capas bloqueadas', en: 'Skip locked layers' }, {
        es: 'Una capa bloqueada no se revisa, ni nada de lo que contiene. Sirve para apartar ilustraciones, referencias o documentación sin cambiarles el nombre. Los candados de dentro de un componente no afectan a sus instancias.',
        en: 'A locked layer isn’t checked, and neither is anything inside it. Use it to set aside illustrations, references or documentation without renaming them. Locks inside a component don’t affect its instances.',
      })}
      ${toggle('includeInstanceInternals', { es: 'Entrar en las instancias', en: 'Go inside instances' }, {
        es: 'Audita las capas internas de cada instancia. Sin esto, de una instancia solo se revisan sus overrides propios, lo que se haya puesto en sus slots y el contraste de sus textos, iconos y bordes.',
        en: 'Audits the inner layers of every instance. Without this, only an instance’s own overrides, the content placed in its slots and the contrast of its text, icons and borders are checked.',
      })}
      ${toggle('includeTopLevelFrames', { es: 'Exigir auto layout a los frames de primer nivel', en: 'Require auto layout on top-level frames' }, { es: 'Los artboards de una página suelen ser lienzos libres; actívalo para bibliotecas.', en: 'Top-level artboards are usually free canvases; turn this on for libraries.' })}
      ${toggle('spacingComponentsOnly', { es: 'Espaciado y radio, solo dentro de componentes', en: 'Spacing and radius, only inside components' }, {
        es: 'Para archivos de biblioteca: la documentación, los bocetos y las pantallas de ejemplo no se revisan. En un archivo de producto, déjalo desactivado para revisar también sus pantallas.',
        en: 'For library files: documentation, sketches and sample screens aren’t checked. In a product file, leave it off so its screens are checked too.',
      })}
      ${toggle('snapToScale', { es: 'Al corregir, ajustar al paso de escala más cercano', en: 'When fixing, snap to the nearest scale step' }, {
        es: 'Si un padding de 10 no existe como variable pero sí 12, la corrección lo mueve a 12 y lo enlaza. Cambia la medida, así que viene desactivado: sin esto solo se enlazan solas las coincidencias exactas, y en el resto eliges tú el paso.',
        en: 'If there’s no variable for a padding of 10 but there is one for 12, the fix moves it to 12 and binds it. It changes the measurement, so it’s off by default: without it, only exact matches are bound automatically, and you choose the step for the rest.',
      })}
    </div>
    <div class="section">
      <h2 class="section-title">${tx({ es: 'Los mismos ajustes en otro archivo', en: 'The same settings in another file' })}</h2>
      <div class="field"><button class="secondary" data-action="copy-settings" aria-describedby="f-copy-help">${tx({ es: 'Copiar ajustes', en: 'Copy settings' })}</button><span class="help" id="f-copy-help">${tx({ es: 'Los que ves aquí, menos el idioma.', en: 'The ones you see here, except the language.' })}</span></div>
      ${state.copyByHand === null ? '' : `<div class="field"><label for="f-by-hand">${tx({ es: 'Figma no ha dejado copiarlos: pulsa Ctrl+C (Cmd+C en Mac)', en: 'Figma didn’t allow copying them: press Ctrl+C (Cmd+C on Mac)' })}</label><input id="f-by-hand" type="text" readonly value="${esc(state.copyByHand)}"/></div>`}
      <div class="field"><label for="f-paste">${tx({ es: 'Pegar los de otro archivo', en: 'Paste the ones from another file' })}</label><input id="f-paste" type="text" autocomplete="off" data-action="paste-settings" placeholder="${tx({ es: 'Pega aquí lo copiado', en: 'Paste what you copied here' })}" aria-invalid="${state.pasted?.ok === false}" aria-describedby="f-paste-help"/><span class="${state.pasted ? (state.pasted.ok ? 'field-ok' : 'field-error') : 'help'}" id="f-paste-help">${
        state.pasted ? esc(state.pasted.text) : tx({ es: 'Sustituyen a los de arriba. No se guardan hasta que pulses Guardar.', en: 'They replace the ones above. Nothing is saved until you press Save.' })
      }</span></div>
    </div>
    </div>
    <div class="footer">
      <button class="secondary" data-action="cancel-settings">${tx({ es: 'Cancelar', en: 'Cancel' })}</button>
      <span class="spacer"></span>
      <button class="primary" data-action="save-settings">${tx({ es: 'Guardar', en: 'Save' })}</button>
      ${renderGrip()}
    </div>`;
}

function renderReport(): string {
  const title = tx({ es: 'Informe en Markdown', en: 'Markdown report' });
  return `${renderSubheader(title)}
    <div class="body pad report">
      ${renderError()}
      <textarea id="report-text" readonly aria-label="${title}">${esc(buildReport())}</textarea>
      <div class="muted tiny" style="margin-top:6px">${tx({ es: 'Si la descarga no empieza, selecciona el texto y cópialo.', en: 'If the download doesn’t start, select the text and copy it.' })}</div>
    </div>
    <div class="footer">
      <span class="spacer"></span>
      <button class="secondary" data-action="copy-report">${tx({ es: 'Copiar', en: 'Copy' })}</button>
      <button class="primary" data-action="download-report">${tx({ es: 'Descargar .md', en: 'Download .md' })}</button>
      ${renderGrip()}
    </div>`;
}

// ---------- Eventos (delegados) ----------

/** Al abrir una vista, el foco va a su título; al volver, al botón que la abrió. */
const viewFocus = (from: State['view'], to: State['view']): string[] => (to === 'main' ? [`[data-action="view"][data-view="${from}"]`] : ['h1']);

let sizeTimer = 0;

function bindGrip(grip: HTMLElement) {
  const size = () => ({ width: window.innerWidth, height: window.innerHeight });
  const resize = (to: { width: number; height: number }) => {
    post({ type: 'resize', ...fitPanel(to) });
    // Figma recorta la ventana a lo que cabe en la suya (pedida de 860 de alto, quedó en 689): se dice lo que mide.
    clearTimeout(sizeTimer);
    sizeTimer = window.setTimeout(() => {
      const { width, height } = size();
      announce(tx({ es: `Ventana de ${width} por ${height}`, en: `Window ${width} by ${height}` }));
    }, 300);
  };
  let dragged = false;
  grip.addEventListener('keydown', (ev) => {
    const next = resizeByKey(size(), ev.key, ev.shiftKey);
    if (!next) return;
    ev.preventDefault();
    resize(next);
  });
  grip.addEventListener('click', () => {
    // Soltar después de arrastrar también llega como clic.
    if (!dragged) resize(toggledPanel(size()));
    dragged = false;
  });
  grip.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    dragged = false;
    const start = { x: ev.clientX, y: ev.clientY, w: window.innerWidth, h: window.innerHeight };
    grip.setPointerCapture(ev.pointerId);
    let frame = 0;
    const move = (e: PointerEvent) => {
      if (Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 3) dragged = true;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        post({ type: 'resize', width: start.w + e.clientX - start.x, height: start.h + e.clientY - start.y });
      });
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  });
}

/** Lo que ofrece el aviso de abajo: la última tanda corregida, con el deshacer de Figma, o lo último ignorado. */
function undoFromToast(): boolean {
  const u = state.toast?.undo;
  if (!u) return false;
  state.toast = null;
  state.nextFix = null;
  if (u.kind === 'fix') {
    state.undoing = u;
    post({ type: 'undo', id: u.id });
  } else {
    state.undoingIgnore = true;
    post({ type: 'ignore', keys: u.keys, ignore: !u.ignore });
  }
  render();
  return true;
}

// Con el foco en el plugin, Figma no recibe sus atajos (una petición abierta en su foro desde 2021). Ctrl+Z
// (Cmd+Z en Mac) hace lo que ofrezca el aviso de abajo y, si no ofrece nada, el deshacer de siempre de Figma.
// En un campo de texto deshace lo escrito, y dejar la tecla pulsada no encadena deshaceres.
document.addEventListener('keydown', (ev) => {
  if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'z') return;
  if ((ev.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
  ev.preventDefault();
  // Mientras se aplica una tanda, se deshace otra o se audita, el deshacer de Figma se llevaría lo que está a medias.
  if (ev.repeat || !state.ready || state.fixing || state.undoing || state.running) return;
  if (undoFromToast()) return;
  // Hay otra esperando: se aplicaría encima de lo que deshiciera Figma.
  if (state.nextFix) return;
  post({ type: 'undo-last' });
  // No se sabe qué deshace Figma, y quitar algo ignorado no llega como cambio de la página: la lista queda por actualizar.
  if (state.results) {
    state.stale = true;
    if (state.view === 'main') render();
  }
});

let selectTimer = 0;
/** Marca una fila y selecciona sus capas en el lienzo, enseguida o pasados `wait` ms si no se pasa antes a otra. */
function selectRow(button: HTMLElement, wait = 0) {
  const row = rowIndex.get(button.dataset.key!);
  if (!row) return;
  state.active = row.key;
  clearTimeout(selectTimer);
  const go = () => post({ type: 'select', nodeIds: row.nodeIds });
  if (wait) selectTimer = window.setTimeout(go, wait);
  else go();
  // Solo cambia la fila marcada: con miles de hallazgos, redibujar la lista en cada clic se notaba.
  app.querySelectorAll('.finding-row.current').forEach((r) => {
    r.classList.remove('current');
    r.querySelector('.finding')?.setAttribute('aria-current', 'false');
  });
  button.closest('.finding-row')?.classList.add('current');
  button.setAttribute('aria-current', 'true');
}

/** Cierra las opciones de una línea; el foco, si estaba en ellas, vuelve al botón que las abrió. */
function closeChoices() {
  const open = app.querySelector('.choices');
  if (open?.contains(document.activeElement)) focusNext = selectorFor(open.parentElement!.querySelector('.row-choose'));
  state.choosing = null;
  render();
}
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || !state.choosing || state.view !== 'main' || !(ev.target as HTMLElement | null)?.closest?.('.finding-row, .value-head')?.querySelector('.choices')) return;
  ev.preventDefault();
  closeChoices();
});

/** Por dónde pasan las flechas: los títulos de los grupos y los valores, que se abren con Intro, los hallazgos, las opciones y «Mostrar más». */
const STOPS = '.group-toggle:not(:disabled), .value-toggle, .finding, .choice, .more';

// ↑ y ↓ van de hallazgo en hallazgo y lo seleccionan en el lienzo. Con el tabulador había que pasar por los dos o tres
// botones de cada fila. También valen desde la búsqueda y los filtros, para bajar a la lista.
document.addEventListener('keydown', (ev) => {
  if ((ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.isComposing) return;
  const from = ev.target as HTMLElement | null;
  if (state.view !== 'main' || !state.results || !from?.closest?.('.body')) return;
  const stops = Array.from(app.querySelectorAll<HTMLElement>(STOPS));
  const side = ev.key === 'ArrowDown' ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  // Desde un botón de la fila, ↓ va a la fila siguiente y ↑ al hallazgo de la suya.
  const onSide = (stop: HTMLElement) => stop !== from && !!(from.compareDocumentPosition(stop) & side);
  const next = ev.key === 'ArrowDown' ? stops.find(onSide) : stops.reverse().find(onSide);
  if (!next) return;
  ev.preventDefault();
  next.focus();
  // Con la tecla pulsada se pasa de largo por muchas: el lienzo solo va a la última.
  if (next.matches('.finding')) selectRow(next, 120);
});

function bind() {
  app.querySelectorAll<HTMLElement>('[data-action]').forEach(bindAction);
  bindFields();
}

let queryTimer = 0;

/** Ata la acción de un elemento: al pintar la vista, y al cambiar un botón suelto en su sitio. */
function bindAction(el: HTMLElement) {
  const action = el.dataset.action!;
  if (action === 'query') {
    el.addEventListener('input', () => {
      state.query = (el as HTMLInputElement).value;
      // Con miles de hallazgos, cada filtrado cuesta: se espera a que pare de escribir.
      clearTimeout(queryTimer);
      queryTimer = window.setTimeout(render, 150);
    });
    return;
  }
  if (action === 'paste-settings') {
    const field = el as HTMLInputElement;
    field.addEventListener('paste', (ev) => {
      const text = ev.clipboardData?.getData('text/plain').trim();
      if (!text) return;
      ev.preventDefault();
      pasteSettings(text);
    });
    // Arrastrado, o escrito y con Intro.
    field.addEventListener('change', () => {
      if (field.value.trim()) pasteSettings(field.value);
    });
    return;
  }
  if (action === 'grip') {
    bindGrip(el);
    return;
  }
  el.addEventListener('click', (ev) => {
    ev.preventDefault();
    // El segundo clic de un doble clic cae en lo que la vista pone en su sitio: la fila de debajo de una corregida,
    // o «Cancelar» donde estaba «Auditar». Ninguna acción cuenta más que el primero.
    if (ev.detail > 1) return;
    if (action === 'fix' || action === 'fix-row' || action === 'apply-choice' || action === 'ignore') actedOn = selectorFor(el.closest('.finding-row, .value-head, .group')?.querySelector('.finding, .value-toggle, .group-toggle'));
    switch (action) {
      case 'scope':
        state.scope = el.dataset.scope as Scope;
        render();
        break;
      case 'audit':
        startAudit();
        break;
      case 'cancel':
        // Sin `disabled`, que soltaría el foco: el segundo clic no hace nada.
        if (state.cancelling) break;
        state.cancelling = true;
        announce(tx({ es: 'Cancelando…', en: 'Cancelling…' }));
        post({ type: 'cancel' });
        render();
        break;
      case 'rule-info': {
        const id = el.dataset.id as CheckId;
        if (state.rulesInfo.has(id)) state.rulesInfo.delete(id);
        else state.rulesInfo.add(id);
        render();
        break;
      }
      case 'all-checks':
        setAllChecks(el.dataset.value === '1');
        break;
      case 'sev': {
        // Cada severidad se enciende y se apaga por su lado; un conjunto nuevo, para que la lista se rehaga.
        const sev = el.dataset.sev as Severity;
        const next = new Set(state.severities);
        if (next.has(sev)) next.delete(sev);
        else next.add(sev);
        state.severities = next;
        render();
        break;
      }
      case 'group-by':
        state.groupBy = el.dataset.view as State['groupBy'];
        state.choosing = null;
        // Otra lista: se empieza por el principio, y en orden aunque se haya corregido algo.
        problemSizes.clear();
        problemsMemo = null;
        state.scrollToResults = true;
        render();
        break;
      case 'select-component':
        post({ type: 'select', nodeIds: [el.dataset.id!] });
        break;
      case 'select-value': {
        const value = rowIndex.get(el.dataset.key!);
        if (value) post({ type: 'select', nodeIds: value.nodeIds });
        break;
      }
      case 'fixable':
        state.fixableOnly = !state.fixableOnly;
        render();
        break;
      case 'show-ignored':
        state.showIgnored = !state.showIgnored;
        render();
        break;
      case 'recheck':
        if (!state.settings || state.running || state.fixing || state.undoing) break;
        // Se reusa el estado de auditoría en marcha: barra de progreso y Cancelar, con la lista a la vista.
        state.running = true;
        state.cancelling = false;
        state.error = null;
        state.notice = null;
        // La lista va a cambiar: lo corregido antes ya no se deshace desde aquí.
        state.toast = null;
        post({ type: 'recheck', targets: recheckTargets([...state.findings, ...state.fixedSince]), components: (state.results?.components ?? []).map((c) => c.id) });
        announce(tx({ es: 'Revisando de nuevo las capas con hallazgos', en: 'Checking the layers with findings again' }));
        render();
        break;
      case 'ignore': {
        // Ignorar escribe en el archivo: la última tanda corregida ya no se deshace desde aquí.
        if (state.toast?.undo?.kind === 'fix') state.toast.undo = undefined;
        // En la vista de ignorados, el mismo botón los recupera.
        const row = rowIndex.get(el.dataset.key!);
        if (row) post({ type: 'ignore', keys: keysOf(row), ignore: !state.showIgnored });
        break;
      }
      case 'toggle-group': {
        const id = el.dataset.id!;
        if (state.open.has(id)) state.open.delete(id);
        else state.open.add(id);
        render();
        break;
      }
      case 'more': {
        const id = el.dataset.id!;
        // Lo nuevo sale donde estaba este botón, y ahí sigue el foco: en la primera fila que no se había visto.
        const at = Array.from(app.querySelectorAll('.body button')).indexOf(el);
        state.shown.set(id, (state.shown.get(id) ?? PAGE_SIZE) + PAGE_SIZE);
        render();
        app.querySelectorAll<HTMLElement>('.body button')[at]?.focus({ preventScroll: true });
        break;
      }
      case 'select':
        selectRow(el);
        break;
      case 'fix':
        fixGroup(el.dataset.id as CheckId, el.dataset.group);
        break;
      case 'fix-row':
        fixRow(el.dataset.key!);
        break;
      case 'choose':
        if (state.choosing === el.dataset.key) {
          closeChoices();
          break;
        }
        state.choosing = el.dataset.key!;
        render();
        // En una fila del final de la lista, las opciones quedarían por debajo de lo que se ve.
        app.querySelector('.choices')?.scrollIntoView({ block: 'nearest' });
        break;
      case 'apply-choice':
        applyChoice(el.dataset.key!, el.dataset.id!);
        break;
      case 'dismiss':
        state.notice = null;
        render();
        break;
      case 'dismiss-toast':
        state.toast = null;
        render();
        break;
      case 'undo':
        undoFromToast();
        break;
      case 'view':
        focusNext = viewFocus(state.view, el.dataset.view as State['view']);
        state.view = el.dataset.view as State['view'];
        state.error = null;
        if (state.view !== 'settings') {
          state.draft = null;
          state.badPattern = null;
          state.pasted = null;
          state.copyByHand = null;
        }
        render();
        break;
      case 'save-settings':
        if (state.badPattern !== null) {
          // Se guardaría el patrón de antes sin decirlo: primero hay que corregirlo.
          document.getElementById('f-pattern')?.focus();
          break;
        }
        if (state.draft && state.settings) {
          const before = lang();
          const edits = settingsEdits(state.settings, state.draft);
          state.settings = state.draft;
          // Guardar escribe en el archivo: la última tanda ya no es lo último del historial.
          state.toast = null;
          post({ type: 'save-settings', edits });
          // Los mensajes de los hallazgos los escribe el sandbox al auditar.
          if (state.results && lang() !== before) {
            state.notice = tx({ es: 'Vuelve a auditar para ver los hallazgos en español.', en: 'Audit again to see the findings in English.' });
            announce(state.notice);
          }
        }
        state.draft = null;
        state.pasted = null;
        state.copyByHand = null;
        focusNext = viewFocus('settings', 'main');
        state.view = 'main';
        render();
        break;
      case 'cancel-settings':
        focusNext = viewFocus('settings', 'main');
        state.draft = null;
        state.badPattern = null;
        state.pasted = null;
        state.copyByHand = null;
        state.view = 'main';
        render();
        break;
      case 'copy-settings':
        void copySettings();
        break;
      case 'copy-report':
        void copyReport();
        break;
      case 'download-report':
        downloadReport();
        break;
    }
  });
}

function bindFields() {
  // Campos de ajustes: escriben en el borrador en cada tecla; el toggle de autodetección sí re-renderiza.
  app.querySelectorAll<HTMLInputElement>('[data-field]').forEach((input) => {
    const handler = () => {
      const d = state.draft;
      if (!d) return;
      const field = input.dataset.field!;
      switch (field) {
        case 'check':
          d.enabled[input.dataset.id as CheckId] = input.checked;
          render();
          break;
        case 'primitive': {
          const current = new Set(d.primitiveCollectionIds);
          if (input.checked) current.add(input.dataset.id!);
          else current.delete(input.dataset.id!);
          d.primitiveCollectionIds = [...current];
          break;
        }
        case 'primitiveAuto':
          d.primitiveAuto = input.checked;
          // Al pasar a manual, se parte de lo detectado para no empezar de cero.
          if (!d.primitiveAuto && !d.primitiveCollectionIds.length) {
            d.primitiveCollectionIds = state.collections.filter((c) => c.isPrimitive).map((c) => c.id);
          }
          render();
          break;
        case 'touchMin':
          d.touchMin = Math.max(0, Number(input.value) || DEFAULT_SETTINGS.touchMin);
          break;
        case 'minDescriptionLength':
          d.minDescriptionLength = Math.max(0, Number(input.value) || 0);
          break;
        case 'requiredStates':
        case 'fieldStates':
          d[field] = input.value.split(',').map((s) => s.trim()).filter(Boolean);
          break;
        case 'interactivePattern': {
          const v = input.value.trim() || DEFAULT_SETTINGS.interactivePattern;
          try {
            new RegExp(v, 'i');
            d.interactivePattern = v;
            state.badPattern = null;
          } catch {
            state.badPattern = input.value;
          }
          // En sitio: redibujar movería el cursor mientras se escribe.
          input.setAttribute('aria-invalid', String(state.badPattern !== null));
          document.getElementById('f-pattern-error')!.hidden = state.badPattern === null;
          break;
        }
        case 'language':
          d.language = input.value as LanguageSetting;
          break;
        case 'ignorePrefixes':
          d.ignorePrefixes = input.value.split(/\s+/).map((s) => s.trim()).filter(Boolean);
          break;
        case 'includeHidden':
        case 'skipLocked':
        case 'includeInstanceInternals':
        case 'includeTopLevelFrames':
        case 'spacingComponentsOnly':
        case 'snapToScale':
        case 'requireDocLinks':
          (d as unknown as Record<string, boolean>)[field] = input.checked;
          break;
      }
    };
    input.addEventListener('input', handler);
    input.addEventListener('change', handler);
  });
}

render();
post({ type: 'init', locale: navigator.language });
