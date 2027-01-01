// El panel (src/ui/ui.ts) y el sandbox (src/code.ts) de verdad, hablándose como en el plugin, sobre el Figma y el DOM
// simulados. Los dos viven en variables globales: cada archivo de pruebas que importa este tiene los suyos.
import assert from 'node:assert/strict';
import { app, fire } from './dom';
import type { El } from './dom';
import { WHITE, collection, color, library, node, page, place, solid, useVariables } from './figma';
import type { Color } from './figma';
import { runAudit } from '../src/audit';
import { CHECK_METAS } from '../src/checks';
import { findingsByComponent, statusOf } from '../src/components';
import { loadSettings } from '../src/settings';
import { reportLines } from '../src/ui/report';
import type { CodeToUI, UIToCode } from '../src/types';

// ---------- Los mensajes ----------

type Sent = { to: 'code'; msg: UIToCode } | { to: 'ui'; msg: CodeToUI };
/** Todos los mensajes, en el orden en que se mandaron. */
export const wire: Sent[] = [];
/** Los de un tipo. */
export const sent = <T extends Sent['msg']['type']>(type: T) => wire.flatMap(({ msg }) => (msg.type === type ? [msg as Extract<Sent['msg'], { type: T }>] : []));

/** Mensajes sin entregar, o que aún no se han acabado de atender. */
let pending = 0;
/** Como entre el iframe y el sandbox: una copia, y nunca enseguida. */
function deliver(job: () => unknown) {
  pending++;
  setTimeout(async () => {
    try {
      await job();
    } finally {
      pending--;
    }
  });
}
/** Lo que espera a llegar al sandbox (ver `hold`). */
let held: UIToCode[] | null = null;
const toCode = (msg: UIToCode) => deliver(() => (figma.ui.onmessage as any)(msg));
/** El sandbox deja de recibir, como si estuviera ocupado. Devuelve cómo volver. */
export function hold(): () => void {
  held = [];
  return () => {
    const waiting = held!;
    held = null;
    waiting.forEach(toCode);
  };
}
/** Hasta que no quede nada en marcha. */
export async function settle() {
  for (let still = 0; still < 3; still = pending ? 0 : still + 1) await new Promise((r) => setTimeout(r, 2));
}
/** Hasta que se mande un mensaje de ese tipo, y ni un paso más. */
export async function until(type: Sent['msg']['type']) {
  const from = wire.length;
  for (let i = 0; i < 2000 && !wire.slice(from).some(({ msg }) => msg.type === type); i++) await new Promise((r) => setTimeout(r));
}

// ---------- Figma: los avisos y el historial ----------

/** Lo que el sandbox escucha de Figma, para avisarle de lo que se cambia a mano. */
export const handlers: Record<string, (event?: any) => void> = {};
const on = (type: string, handler: (event?: any) => void) => (handlers[type] = handler);
const nothing = () => {};
Object.assign(page, { on, off: nothing });
Object.assign(library, { on: nothing, off: nothing });

/** Lo que cambian las correcciones, que es lo que una instancia toma de su componente. */
export const FIELDS = [
  'fills', 'strokes', 'effects', 'fillStyleId', 'strokeStyleId', 'effectStyleId', 'textStyleId', 'boundVariables', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'itemSpacing',
  'cornerRadius', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius', 'fontSize', 'fontName', 'lineHeight', 'letterSpacing', 'fontWeight',
];
export function everyLayer(): any[] {
  const skip = figma.skipInvisibleInstanceChildren;
  figma.skipInvisibleInstanceChildren = false;
  const inside = (n: any): any[] => (n.children ?? []).flatMap((kid: any) => [kid, ...inside(kid)]);
  const all = [page, library].flatMap(inside);
  figma.skipInvisibleInstanceChildren = skip;
  return all;
}
/** Lo que Figma hace solo: una capa de una instancia tiene lo que su componente, salvo lo que la instancia le sobrescriba. */
function inherit() {
  const all = everyLayer();
  const byId = new Map(all.map((n) => [n.id, n]));
  for (const n of all) {
    const from = n.id.startsWith('I') ? byId.get(n.id.split(';').pop()) : n.type === 'INSTANCE' ? n.main : null;
    if (!from) continue;
    const own = new Set<string>();
    for (let up = n; up; up = up.parent) for (const o of up.overrides ?? []) if (o.id === n.id) o.overriddenFields.forEach((field: string) => own.add(field));
    for (const field of FIELDS) if (field in from && field in n && !own.has(field)) n[field] = structuredClone(from[field]);
  }
}
const snapshot = () => everyLayer().map((n) => ({ n, values: structuredClone(Object.fromEntries([...FIELDS, 'visible', 'locked', 'name'].filter((field) => field in n && typeof n[field] !== 'symbol').map((field) => [field, n[field]]))) }));
const told = (shot: ReturnType<typeof snapshot>) => JSON.stringify(shot.map(({ n, values }) => [n.id, values]));
let past: Array<ReturnType<typeof snapshot>> = [];

Object.assign(figma, {
  on,
  showUI: nothing,
  notify: nothing,
  viewport: { scrollAndZoomIntoView: nothing },
  setCurrentPageAsync: async (to: any) => ((figma as any).currentPage = to),
  commitUndo: () => {
    inherit();
    const now = snapshot();
    if (told(past[past.length - 1]) !== told(now)) past.push(now);
  },
  triggerUndo: () => {
    figma.commitUndo();
    if (past.length < 2) return;
    past.pop();
    for (const { n, values } of past[past.length - 1]) Object.assign(n, structuredClone(values));
  },
  ui: {
    resize: nothing,
    postMessage: (msg: CodeToUI) => {
      if (msg.type !== 'pause') wire.push({ to: 'ui', msg: structuredClone(msg) });
      const copy = structuredClone(msg);
      deliver(() => (window as any).onmessage({ data: { pluginMessage: copy } }));
    },
  },
});
Object.assign(globalThis, {
  __html__: '',
  setInterval: nothing,
  parent: {
    postMessage: ({ pluginMessage }: { pluginMessage: UIToCode }) => {
      const msg = structuredClone(pluginMessage);
      if (msg.type !== 'resume') wire.push({ to: 'code', msg });
      if (held && msg.type !== 'resume' && msg.type !== 'cancel') held.push(msg);
      else toCode(msg);
    },
  },
});

await import('../src/code');
await import('../src/ui/ui');
await settle();

// ---------- El panel ----------

export const $ = (selector: string, within: El = app) => within.querySelector(selector) ?? assert.fail(`No hay ningún «${selector}»`);
export const $$ = (selector: string, within: El = app) => within.querySelectorAll(selector);
export const clean = (text: string) => text.replace(/[\s\u2002\u00a0]+/g, ' ').trim();
/** Lo que se lee en lo que haya con ese selector; vacío si no hay nada. */
export const text = (selector: string) => clean($$(selector)[0]?.textContent ?? '');
export const action = (name: string, data: Record<string, string> = {}) =>
  `[data-action="${name}"]${Object.entries(data).map(([key, value]) => `[data-${key}=${JSON.stringify(value)}]`).join('')}`;

/** Con el ratón. */
export function click(target: El | string) {
  const el = typeof target === 'string' ? $(target) : target;
  assert.ok(!el.attrs.has('disabled'), `está desactivado: ${clean(el.textContent)}`);
  fire(el, 'pointerdown');
  el.focus();
  fire(el, 'click');
}
/** Una tecla, donde esté el foco. */
export const press = (key: string, init: Record<string, unknown> = {}) => fire(document.activeElement as unknown as El, 'keydown', { key, ...init });

/** Abre el plugin sobre unas capas recién puestas y audita la página. */
export async function open(layers: any[], components: any[] = []) {
  place(layers);
  place(components, library);
  past = [snapshot()];
  await audit();
}
export async function audit() {
  click(action('audit'));
  await settle();
}
/** Cambia un ajuste, desde los ajustes. */
export async function set(field: string, value: string | boolean) {
  click(action('view', { view: 'settings' }));
  const input = $(`[data-field="${field}"]`);
  if (typeof value === 'boolean') input.checked = value;
  else input.value = value;
  fire(input, 'change');
  click(action('save-settings'));
  await settle();
}

/** Una regla de la lista, abierta. */
function group(id: string): El {
  if ($(action('toggle-group', { id })).getAttribute('aria-expanded') === 'false') click(action('toggle-group', { id }));
  return $(action('toggle-group', { id })).closest('.group')!;
}
/** Las líneas de una regla que dicen algo, o todas. */
export const lines = (id: string, says = '') => ($$(action('toggle-group', { id })).length ? $$('.finding-row, .value', group(id)).filter((row) => clean(row.textContent).includes(says)) : []);
export const line = (id: string, says = '') => lines(id, says)[0] ?? assert.fail(`No hay ninguna línea «${says}» en ${id}`);
/** Abre las opciones de una línea y elige una, por su sitio o por lo que dice, sin esperar. Devuelve las que había. */
export function pick(row: El, which: number | RegExp = 0): string[] {
  click($('.row-choose', row));
  const all = $$('.choice');
  const options = all.map((option) => clean(option.textContent));
  click((typeof which === 'number' ? all[which] : all.find((option) => which.test(option.textContent))) ?? assert.fail(`No hay ninguna opción ${which}: ${options.join(' | ')}`));
  return options;
}
export async function choose(row: El, which: number | RegExp = 0): Promise<string[]> {
  const options = pick(row, which);
  await settle();
  return options;
}
/** «Corregir» en una regla: todas o, si solo hay una, esa. */
export async function fix(id: string) {
  const own = group(id);
  click($$('.fix-btn', own)[0] ?? $('.row-fix', own));
  await settle();
}
/** «Deshacer», en el aviso de abajo. */
export async function undo() {
  click(action('undo'));
  await settle();
}
/** Ctrl+Z cuando el aviso ya se ha ido: deshace Figma, y la franja ofrece actualizar la lista. */
export async function undoLate() {
  if ($$(action('dismiss-toast')).length) click(action('dismiss-toast'));
  press('z', { ctrlKey: true });
  await settle();
}
export async function update() {
  click(action('recheck'));
  await settle();
}

// ---------- La lista, frente al archivo ----------

/** Los hallazgos del detalle de un informe, uno a uno: su regla, qué dicen y si se corrigen, y dónde están. */
function flat(details: string[]): string[] {
  const out: string[] = [];
  let rule = '';
  let value = '';
  for (const item of details) {
    if (item.startsWith('### ')) rule = item.slice(4).replace(/ \([\d.]+\)$/, '');
    else if (item.startsWith('  - ')) out.push(`${rule} § ${value} § ${item.slice(4)}`);
    else if (/ · \d+ capas?( _\(.*\)_)?$/.test(item)) value = item.slice(2).replace(/ · \d+ capas?/, '');
    else if (item.startsWith('- ')) {
      const [, severity, place, said, flags = '', fixable = ''] = item.match(/^- (\[\w+\]) (.*?\*\*(?: ×\d+)?): (.*?)( · .*?)?( _\(.*\)_)?$/) ?? assert.fail(`Línea del informe no entendida: ${item}`);
      out.push(`${rule} § ${severity} ${said}${fixable} § ${place}${flags}`);
    }
  }
  return out;
}
export function report(): string {
  click(action('view', { view: 'report' }));
  const all = $('#report-text').textContent;
  click(action('view', { view: 'main' }));
  return all;
}
/** Lo que dice la lista: cada hallazgo, y los componentes a los que les falta algo, con las reglas que cumplen. */
export function inPanel(): string[] {
  const all = report();
  const components = [...(all.match(/^## Componentes\n[^]*?(?=^## )/m)?.[0] ?? '').matchAll(/^\| (.+?) \| (\d+\/\d+) \|/gm)].map(([, name, met]) => `${name}: ${met}`);
  const details = all.slice(all.indexOf('## Detalle')).split(/\n(?:## |---)/)[0];
  return [...components, ...flat(details.split('\n'))].sort();
}
/** Lo que diría una auditoría nueva del archivo, tal como está. */
export async function inFile(): Promise<string[]> {
  const settings = await loadSettings();
  const { findings, components } = await runAudit('page', settings, { pages: [page], lang: 'es' });
  const details = CHECK_METAS.flatMap(({ id, title }) => {
    const own = findings.filter((f) => f.checkId === id && !f.ignored);
    return own.length ? [`### ${title.es}`, ...reportLines(own, 'es')] : [];
  });
  const rules = CHECK_METAS.map(({ id }) => id).filter((id) => settings.enabled[id]);
  const own = findingsByComponent(findings, components);
  const scores = components.map((c) => ({ c, status: statusOf(c, own.get(c.id) ?? [], rules) })).filter(({ status }) => !status.meets);
  return [...scores.map(({ c, status }) => `${c.name}: ${status.met}/${rules.length}`), ...flat(details)].sort();
}
/** La lista dice lo mismo que una auditoría nueva, sin avisos de que algo no se ha podido corregir. */
export async function upToDate(why?: string) {
  assert.deepEqual(inPanel(), await inFile(), why);
  assert.equal(text('.notice'), '', why);
}

// ---------- Capas ----------

export const grey = (hex: string): Color => ({ r: parseInt(hex, 16) / 255, g: parseInt(hex, 16) / 255, b: parseInt(hex, 16) / 255, a: 1 });
/** Dos grises de texto: sobre blanco, el primero no llega y el segundo sí. */
export const twoGreys = () =>
  useVariables([collection('S', 'Semantic')], [color('placeholder', 'text/placeholder', 'S', { value: grey('94') }, ['TEXT_FILL']), color('secondary', 'text/secondary', 'S', { value: grey('5C') }, ['TEXT_FILL'])]);
export const label = (name: string, hex = '94', props: Record<string, unknown> = {}) => node('TEXT', { name, fills: [solid(grey(hex))], ...props });
export const screen = (kids: any[], props: Record<string, unknown> = {}) => node('FRAME', { name: 'Pantalla', fills: [solid(WHITE)], ...props }, kids);
export const ABOUT = 'Una descripción que cuenta para qué sirve este componente';
/** Un componente con un slot sin auto layout: un hallazgo que se dice en el slot y se mira en el componente. */
export const cardWithSlot = (props: Record<string, unknown> = {}, slot: Record<string, unknown> = {}) =>
  node(
    'COMPONENT',
    {
      name: 'Card', description: ABOUT, layoutMode: 'VERTICAL',
      componentPropertyDefinitions: { 'Content#1:0': { type: 'SLOT', description: 'Filas', slotSettings: { minChildren: null, maxChildren: 2 }, preferredValues: [] } },
      ...props,
    },
    [node('SLOT', { name: 'Content', componentPropertyReferences: { slotContentId: 'Content#1:0' }, ...slot })],
  );
/** Como en Figma: una capa que se ajusta a su contenido crece con su padding. */
export function hugging(type: string, name: string, pad: number, content: () => number, props: Record<string, unknown> = {}, kids: any[] = []) {
  const n = node(type, { name, layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO', paddingTop: pad, paddingBottom: pad, ...props }, kids);
  const height = () => content() + n.paddingTop + n.paddingBottom;
  const sizes = { width: () => 60, height, absoluteBoundingBox: () => ({ x: n.x ?? 0, y: 0, width: 60, height: height() }) };
  for (const [field, get] of Object.entries(sizes)) Object.defineProperty(n, field, { get, set() {}, configurable: true, enumerable: true });
  return n;
}
/** Un botón con un texto, y cómo hacer instancias suyas. `own`, lo que una instancia le sobrescribe al texto. */
export function button(hex: string) {
  const text = (id: string, fill = hex) => label('Label', fill, { id });
  const main = node('COMPONENT', { id: '1:1', name: 'Button', description: ABOUT, fills: [solid(WHITE)], layoutMode: 'HORIZONTAL' }, [text('1:2')]);
  const instance = (id: string, own?: string) =>
    node('INSTANCE', { id, name: 'Button', main, fills: [solid(WHITE)], layoutMode: 'HORIZONTAL', overrides: own ? [{ id: `I${id};1:2`, overriddenFields: ['fills'] }] : [] }, [text(`I${id};1:2`, own)]);
  return { main, instance };
}
