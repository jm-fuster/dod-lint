// Un DOM mínimo para probar el panel entero en Node: lo justo de lo que usa src/ui/ui.ts, sin medidas ni estilos. El HTML
// se lee en estricto: una etiqueta sin cerrar o un atributo sin comillas hacen fallar la prueba.
const VOID = new Set(['input', 'br', 'img', 'meta', 'link', 'hr']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", ensp: '\u2002', nbsp: '\u00a0' };
const decode = (s: string) => s.replace(/&([\w#]+);/g, (all, name: string) => ENTITIES[name] ?? all);
const camel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

// ---------- Selectores ----------

type Test = (el: El) => boolean;
/** Un tramo de un selector, y cómo cuelga del anterior: «>» o a cualquier profundidad. */
interface Step {
  child: boolean;
  tests: Test[];
}
const unquote = (s: string) => s.slice(1, -1).replace(/\\a |\\([^])/g, (_, c?: string) => c ?? '\n');
/** Lo que admite un tramo: cada forma, con la prueba que hace. */
const FORMS: Array<[RegExp, (m: RegExpMatchArray) => Test]> = [
  [/^\.([\w-]+)/, ([, name]) => (el) => el.classes().includes(name)],
  [/^#([\w-]+)/, ([, id]) => (el) => el.id === id],
  [/^\[([\w-]+)(?:=("(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'))?\]/, ([, name, value]) => (el) => (value === undefined ? el.attrs.has(name) : el.attrs.get(name) === unquote(value))],
  [/^:not\(([^)]*)\)/, ([, inner]) => (el) => !el.matches(inner)],
  [/^:disabled/, () => (el) => el.attrs.has('disabled')],
  [/^:focus-within/, () => (el) => el.contains(document.activeElement as unknown as El)],
  // El ratón no está encima de nada.
  [/^:hover/, () => () => false],
  [/^[a-zA-Z][\w-]*/, ([tag]) => (el) => el.tag === tag.toLowerCase()],
];
const parsed = new Map<string, Step[][]>();
function parse(selector: string): Step[][] {
  const known = parsed.get(selector);
  if (known) return known;
  const list: Step[][] = [[{ child: false, tests: [] }]];
  for (let rest = selector.trim(); rest; ) {
    const chain = list[list.length - 1];
    const between = rest.match(/^\s*([,>])\s*|^\s+/);
    if (between) {
      if (between[1] === ',') list.push([{ child: false, tests: [] }]);
      else chain.push({ child: between[1] === '>', tests: [] });
      rest = rest.slice(between[0].length);
      continue;
    }
    const form = FORMS.find(([re]) => re.test(rest));
    if (!form) throw new Error(`Selector no entendido: «${rest}» en «${selector}»`);
    const match = rest.match(form[0])!;
    chain[chain.length - 1].tests.push(form[1](match));
    rest = rest.slice(match[0].length);
  }
  parsed.set(selector, list);
  return list;
}
function fits(el: El, chain: Step[], at = chain.length - 1): boolean {
  if (!chain[at].tests.every((test) => test(el))) return false;
  if (!at) return true;
  if (chain[at].child) return !!el.parentElement && fits(el.parentElement, chain, at - 1);
  for (let up = el.parentElement; up; up = up.parentElement) if (fits(up, chain, at - 1)) return true;
  return false;
}

// ---------- Elementos ----------

export class El {
  attrs = new Map<string, string>();
  kids: Array<El | string> = [];
  parentElement: El | null = null;
  listeners = new Map<string, Array<(ev: any) => void>>();
  dataset: Record<string, string> = {};
  style = { setProperty() {} };
  scrollTop = 0;
  selectionStart = 0;
  value = '';
  checked = false;
  hidden = false;
  constructor(readonly tag: string) {}

  classes = () => (this.attrs.get('class') ?? '').split(/\s+/).filter(Boolean);
  get classList() {
    const set = (list: string[]) => this.attrs.set('class', list.join(' '));
    return { add: (name: string) => set([...new Set([...this.classes(), name])]), remove: (name: string) => set(this.classes().filter((c) => c !== name)) };
  }
  set className(names: string) {
    this.attrs.set('class', names);
  }
  get id() {
    return this.attrs.get('id') ?? '';
  }
  get type() {
    return this.attrs.get('type') ?? '';
  }
  get children() {
    return this.kids.filter((kid): kid is El => kid instanceof El);
  }
  get firstElementChild() {
    return this.children[0] ?? null;
  }
  /** El de un `<template>`. */
  get content() {
    return this;
  }
  getAttribute = (name: string) => this.attrs.get(name) ?? null;
  setAttribute(name: string, value: string) {
    this.attrs.set(name, String(value));
    if (name.startsWith('data-')) this.dataset[camel(name.slice(5))] = String(value);
  }
  get textContent(): string {
    return this.kids.map((kid) => (kid instanceof El ? kid.textContent : kid)).join('');
  }
  set textContent(text: string) {
    this.kids = [text];
  }
  set innerHTML(html: string) {
    const active = document.activeElement as unknown as El;
    const lost = this !== active && this.contains(active);
    for (const kid of this.children) kid.parentElement = null;
    this.kids = [];
    build(this, html);
    if (lost) (document as any).activeElement = document.body;
  }
  append(kid: El) {
    this.kids.push(kid);
    kid.parentElement = this;
  }
  appendChild = (kid: El) => this.append(kid);
  remove() {
    if (this.parentElement) this.parentElement.kids = this.parentElement.kids.filter((kid) => kid !== this);
    this.parentElement = null;
  }
  replaceWith(other: El) {
    const { kids } = this.parentElement!;
    kids[kids.indexOf(this)] = other;
    other.parentElement = this.parentElement;
    this.parentElement = null;
  }
  *walk(): Generator<El> {
    for (const kid of this.children) {
      yield kid;
      yield* kid.walk();
    }
  }
  matches = (selector: string) => parse(selector).some((chain) => fits(this, chain));
  querySelectorAll = (selector: string) => [...this.walk()].filter((el) => el.matches(selector));
  querySelector(selector: string): El | null {
    for (const el of this.walk()) if (el.matches(selector)) return el;
    return null;
  }
  closest(selector: string): El | null {
    for (let el: El | null = this; el; el = el.parentElement) if (el.matches(selector)) return el;
    return null;
  }
  contains(other: El | null) {
    for (let el = other; el; el = el.parentElement) if (el === this) return true;
    return false;
  }
  compareDocumentPosition(other: El) {
    const all = [...(document.body as unknown as El).walk()];
    return all.indexOf(other) > all.indexOf(this) ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  }
  addEventListener(type: string, listener: (ev: any) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  focus() {
    if (this.attrs.has('disabled')) return;
    (document as any).activeElement = this;
    fire(this, 'focusin');
  }
  // Aquí nada tiene medidas.
  getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
  insertAdjacentHTML() {}
  scrollIntoView() {}
  setSelectionRange() {}
  setPointerCapture() {}
  select() {}
}

/** Lee un HTML y lo cuelga de `root`. */
function build(root: El, html: string) {
  const tokens = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w-:]+(?:=(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/g;
  let open = root;
  let read = 0;
  for (const m of html.matchAll(tokens)) {
    if (m.index !== read) break;
    read += m[0].length;
    const [, closing, name, attrs, selfClosed, text] = m;
    if (text !== undefined) {
      open.kids.push(decode(text));
      continue;
    }
    const tag = name.toLowerCase();
    if (closing) {
      if (open === root || open.tag !== tag) throw new Error(`</${tag}> cierra <${open.tag}>`);
      open = open.parentElement!;
      continue;
    }
    const el = new El(tag);
    for (const [, key, double, single] of attrs.matchAll(/([\w-:]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g)) el.setAttribute(key, decode(double ?? single ?? ''));
    el.value = el.attrs.get('value') ?? '';
    el.checked = el.attrs.has('checked');
    el.hidden = el.attrs.has('hidden');
    open.append(el);
    if (!selfClosed && !VOID.has(tag)) open = el;
  }
  if (read !== html.length) throw new Error(`HTML no entendido: ${html.slice(read, read + 120)}`);
  if (open !== root) throw new Error(`<${open.tag}> sin cerrar`);
}

// ---------- El documento ----------

const onDocument: Array<{ type: string; listener: (ev: any) => void; capture: boolean }> = [];
/** Un evento en un elemento, que pasa también por lo que lo contiene y por el documento. */
export function fire(target: El, type: string, init: Record<string, unknown> = {}) {
  const ev = {
    type, target, detail: 1, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...init,
  };
  const across = (capture: boolean) => onDocument.filter((l) => l.type === type && l.capture === capture).forEach((l) => l.listener(ev));
  across(true);
  const path: El[] = [];
  for (let el: El | null = target; el; el = el.parentElement) path.push(el);
  for (const el of path) for (const listener of el.listeners.get(type) ?? []) listener(ev);
  across(false);
  return ev;
}

const [html, head, body] = ['html', 'head', 'body'].map((tag) => new El(tag));
html.append(head);
html.append(body);
/** Un elemento de ui.html, por su id. */
const fixed = (tag: string, id: string) => {
  const el = new El(tag);
  el.setAttribute('id', id);
  body.append(el);
  return el;
};
/** El panel, y lo que dice el lector de pantalla. */
export const app = fixed('main', 'app');
export const status = fixed('div', 'status');

class Input {
  static [Symbol.hasInstance](el: unknown) {
    return el instanceof El && el.tag === 'input';
  }
}
Object.assign(globalThis, {
  document: {
    documentElement: html,
    head,
    body,
    activeElement: body,
    getElementById: (id: string) => html.querySelector(`#${id}`),
    querySelector: (selector: string) => html.querySelector(selector),
    createElement: (tag: string) => new El(tag),
    addEventListener: (type: string, listener: (ev: any) => void, capture = false) => onDocument.push({ type, listener, capture }),
    hasFocus: () => true,
  },
  window: {
    innerWidth: 440,
    innerHeight: 700,
    addEventListener() {},
    // Los avisos que se van solos no dejan la prueba esperando.
    setTimeout: (job: () => void, ms: number) => setTimeout(job, ms).unref(),
  },
  HTMLElement: El,
  HTMLInputElement: Input,
  Node: { DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4 },
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
});
Object.defineProperty(globalThis, 'navigator', { value: { language: 'es-ES' }, configurable: true });
