// Acciones al azar en el panel, sobre un archivo con un poco de todo: tras cada una, la lista tiene que decir lo que diría una
// auditoría nueva, y «Deshacer», devolver la de antes. Con más vueltas: SEEDS=20 STEPS=20 node scripts/test.mjs walk
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, addEffectStyle, addTextStyle, alias, collection, color, float, node, reset, resolve, shadow, solid, useVariables, variableById } from './figma';
import type { Color } from './figma';
import { $$, ABOUT, FIELDS, action, audit, click, clean, everyLayer, grey, hugging, inFile, inPanel, label, open, screen, sent, settle, text, undo, undoLate, update } from './ui';

const SEEDS = Number(process.env.SEEDS ?? 4);
const STEPS = Number(process.env.STEPS ?? 10);

// ---------- El archivo ----------

const black: Color = { r: 0, g: 0, b: 0, a: 0.1 };
const filled = (hex: string) => ({ fills: [solid(grey(hex))] });
const corners = (r: number) => ({ cornerRadius: r, topLeftRadius: r, topRightRadius: r, bottomLeftRadius: r, bottomRightRadius: r });
const small = { width: 24, height: 24, absoluteBoundingBox: { x: 0, y: 0, width: 24, height: 24 } };
const icon = (id: string, name: string, hex: string) => node('FRAME', { id, name, ...small }, [node('VECTOR', { id: `${id}1`, name: 'Vector', ...small, ...filled(hex) })]);
const words = (id: string, name: string, hex: string) => label(name, hex, { id, fontSize: 15 });

const COPIED = [...FIELDS, 'layoutMode', 'width', 'height', 'absoluteBoundingBox', 'characters', 'strokeWeight', 'componentPropertyReferences'];
const valuesOf = (n: any) => structuredClone(Object.fromEntries(COPIED.filter((field) => field in n).map((field) => [field, n[field]])));
/** Una instancia, con las capas de su componente y lo que sobrescribe en alguna, por su id en él. */
function instance(id: string, main: any, own: Record<string, Record<string, unknown>> = {}): any {
  const idOf = (layer: string) => (layer === main.id ? id : `I${id};${layer.replace(/^I/, '')}`);
  const copy = (n: any): any => {
    const nested = n.type === 'INSTANCE' ? { main: n.main } : {};
    return node(n.type, { name: n.name, ...valuesOf(n), ...nested, id: idOf(n.id), ...own[n.id] }, (n.children ?? []).map(copy));
  };
  const overrides = Object.entries(own).map(([layer, values]) => ({ id: idOf(layer), overriddenFields: Object.keys(values) }));
  return node('INSTANCE', { name: main.parent?.name ?? main.name, ...valuesOf(main), id, main, overrides, ...own[main.id] }, main.children.map(copy));
}

/** Un botón con variantes, una tarjeta con un slot, un campo, una barra con botones dentro y una pantalla que lo usa todo, con una parte en oscuro. */
async function file() {
  reset();
  const theme = (scope: string, values: Record<string, [string, string]>) =>
    Object.entries(values).map(([name, [light, dark]]) => color(name, name, 'C', { Light: grey(light), Dark: grey(dark) }, [scope]));
  const steps = (kind: string, scope: string, ...values: number[]) => values.map((value) => float(`${kind}${value}`, `${kind}/${value}`, 'S', { value }, [scope]));
  useVariables(
    [collection('C', 'Color', ['Light', 'Dark']), collection('S', 'Dimensions')],
    [
      ...theme('TEXT_FILL', { 'text/primary': ['1E', 'FF'], 'text/secondary': ['5C', 'B0'], 'text/tertiary': ['8A', '80'] }),
      ...theme('FRAME_FILL', { 'bg/default': ['FF', '1E'], 'bg/subtle': ['F5', '2C'], 'bg/muted': ['E8', '3A'] }),
      ...theme('STROKE_COLOR', { 'border/default': ['C8', '50'], 'border/strong': ['80', '90'] }),
      ...theme('SHAPE_FILL', { 'icon/default': ['44', 'D0'], 'icon/subtle': ['A0', '70'] }),
      ...steps('space', 'GAP', 4, 8, 12, 16, 24),
      ...steps('radius', 'CORNER_RADIUS', 4, 8, 12),
    ],
  );
  for (const fontSize of [14, 16]) addTextStyle(`T${fontSize}`, `body/${fontSize}`, { fontSize });
  addEffectStyle('E1', 'shadow/sm', [shadow(0, 1, 2, black)]);
  addEffectStyle('E2', 'shadow/md', [shadow(0, 4, 8, black)]);

  const states = ['Default', 'Hover', 'Disabled'];
  const variants = states.map((state, i) =>
    hugging('COMPONENT', `State=${state}`, 3, () => 17, { id: `1:${i + 2}`, paddingLeft: 10, paddingRight: 10, itemSpacing: 7, ...filled('F0'), ...corners(9) }, [
      words(`1:${i + 2}1`, 'Label', '8E'),
      icon(`1:${i + 2}2`, 'icon/plus', '9C'),
    ]),
  );
  const button = node('COMPONENT_SET', { id: '1:1', name: 'Button', description: ABOUT, componentPropertyDefinitions: { State: { type: 'VARIANT', defaultValue: 'Default', variantOptions: states } } }, variants);
  const slot = { type: 'SLOT', description: 'Filas', slotSettings: { minChildren: null, maxChildren: 1 }, preferredValues: [] };
  const card = node(
    'COMPONENT',
    { id: '2:1', name: 'Card', description: ABOUT, layoutMode: 'VERTICAL', paddingLeft: 10, paddingRight: 14, ...filled('FA'), effects: [shadow(0, 2, 3, black)], componentPropertyDefinitions: { 'Content#2:0': slot } },
    [
      words('2:3', 'Title', '8E'),
      node('SLOT', { id: '2:2', name: 'Content', componentPropertyReferences: { slotContentId: 'Content#2:0' }, ...filled('F2') }, [words('2:4', 'Uno', '8E'), words('2:5', 'Dos', '1E')]),
    ],
  );
  const input = node(
    'COMPONENT',
    { id: '3:1', name: 'Input', description: ABOUT, layoutMode: 'HORIZONTAL', paddingLeft: 12, fills: [solid(WHITE, { boundVariables: { color: alias('bg/default') } })], strokes: [solid(grey('D0'))], strokeWeight: 1, ...corners(6) },
    [words('3:2', 'Value', '8E')],
  );
  const bar = node('COMPONENT', { id: '4:1', name: 'Toolbar', description: ABOUT, layoutMode: 'HORIZONTAL', paddingLeft: 10, ...filled('F0') }, [
    instance('4:2', variants[0]),
    instance('4:3', variants[1]),
    words('4:4', 'Nota', '8E'),
  ]);
  const panel = node('FRAME', { id: '9:9', name: 'Panel', layoutMode: 'VERTICAL', itemSpacing: 7, ...filled('F0'), ...corners(9) }, [words('9:10', 'Texto', '8E'), words('9:11', 'Otro', '5C')]);
  // Con los mismos grises que fuera, que aquí son de otras variables o de ninguna.
  const night = node('FRAME', { id: '9:30', name: 'Noche', layoutMode: 'VERTICAL', explicitVariableModes: { C: 'Dark' }, ...filled('1E') }, [
    words('9:31', 'Precio', 'B0'),
    words('9:32', 'Fecha', '5C'),
    words('9:33', 'Letra pequeña', '8A'),
    icon('9:34', 'icon/star', 'D0'),
    instance('9:36', variants[0]),
  ]);
  await open([
    button,
    card,
    input,
    bar,
    screen(
      [
        instance('9:2', variants[0]),
        // Dos con el mismo texto cambiado: llega a 4,5:1, y con una de las que se ofrecen deja de llegar.
        instance('9:3', variants[0], { '1:21': filled('6B') }),
        instance('9:14', variants[0], { '1:21': filled('6B') }),
        instance('9:4', variants[1], { '1:3': filled('EA') }),
        instance('9:5', card),
        instance('9:6', input),
        instance('9:20', bar),
        words('9:7', 'Aviso', '8E'),
        words('9:8', 'Pie', '8A'),
        panel,
        icon('9:12', 'icon/search', '99'),
        night,
      ],
      { id: '9:1', layoutMode: 'VERTICAL', itemSpacing: 10, paddingLeft: 24 },
    ),
  ]);
}

// ---------- Las acciones ----------

/** ¿Ha cambiado de color algún fondo? Lo que tiene encima no se vuelve a medir hasta la siguiente auditoría (ver docs/desarrollo.md). */
function newBackground(from: number): boolean {
  const layers = new Map(everyLayer().map((n) => [n.id, n]));
  const fixed = sent('fixed').slice(from).flatMap((msg) => msg.fixed);
  return fixed.some(({ nodeId, fix }) => fix.kind === 'bind-color' && fix.target === 'fills' && !['TEXT', 'VECTOR'].includes(layers.get(nodeId)?.type));
}
/** Los colores que se ven en cada capa, con sus variables ya resueltas. */
const drawn = () =>
  new Map(everyLayer().map((n) => [n.id, JSON.stringify([n.fills, n.strokes].map((paints) => paints.map((p: any) => (p.boundVariables?.color ? resolve(variableById(p.boundVariables.color.id), n).value : { ...p.color, a: 1 }))))]));
/** Lo que eso puede dejar atrás: los contrastes y, con ellos, las reglas que cumple cada componente. */
const onTop = (row: string) => row.startsWith('Contraste') || !row.includes(' § ');

test('tras cualquier acción, la lista dice lo mismo que una auditoría nueva', async () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    let s = seed * 7919;
    const random = (n: number) => Math.floor(((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x80000000) * n);
    const one = <T>(list: T[]): T => list[random(list.length)];
    await file();
    assert.deepEqual(inPanel(), await inFile());
    const trail: string[] = [];
    /** La lista de antes de la última corrección, mientras se pueda deshacer desde el aviso. */
    let before: string[] | null = null;
    /** Correcciones que Ctrl+Z puede deshacer. */
    let done = 0;
    for (let step = 0; step < STEPS; step++) {
      click(one($$('[data-action="group-by"]')));
      // Al abrir una regla se vuelve a pintar todo: se buscan cada vez.
      for (let closed = 3; closed; closed--) {
        const groups = $$('[data-action="toggle-group"][aria-expanded="false"]');
        if (groups.length) click(one(groups));
      }
      const buttons = { choose: $$('.row-choose'), fix: $$('.row-fix'), all: $$('.fix-btn'), undo: before ? $$(action('undo')) : [], update: $$(action('recheck')), late: done ? $$('body') : [] };
      const weights = { choose: 6, fix: 3, all: 1, undo: 3, update: 8, late: 2 };
      const kinds = (Object.keys(weights) as Array<keyof typeof weights>).filter((kind) => buttons[kind].length || (kind === 'late' && done));
      if (!kinds.length) break;
      const kind = one(kinds.flatMap((k) => Array<keyof typeof weights>(weights[k]).fill(k)));
      const [list, fixes, look] = [inPanel(), sent('fixed').length, drawn()];
      if (kind === 'undo') await undo();
      else if (kind === 'update') await update();
      else if (kind === 'late') {
        await undoLate();
        await update();
      } else {
        const button = one(buttons[kind]);
        let what = `${kind}: ${button.getAttribute('aria-label')}`;
        click(button);
        if (kind === 'choose') {
          const option = one($$('.choice'));
          what += ` → ${clean(option.textContent)}`;
          click(option);
        }
        trail.push(what);
        await settle();
      }
      if (kind === 'undo' || kind === 'late' || kind === 'update') trail.push(kind);
      const why = `vuelta ${seed}, tras: ${trail.slice(-3).join(' | ')}`;
      const now = inPanel();
      if (kind === 'undo') assert.deepEqual(now, before, why);
      // Lo que se corrige solo es lo que vale lo mismo: la capa se sigue viendo igual.
      const seen = drawn();
      if (kind === 'fix' || kind === 'all') for (const { nodeId } of sent('fixed').slice(fixes).flatMap((msg) => msg.fixed)) assert.equal(seen.get(nodeId), look.get(nodeId), `${why}, en ${nodeId}`);
      assert.equal(text('.notice'), '', why);
      if (kind === 'undo' || kind === 'late') done--;
      else if (sent('fixed').length > fixes) done++;
      before = $$(action('undo')).length ? list : null;
      const file = await inFile();
      if (!newBackground(fixes)) assert.deepEqual(now, file, why);
      else {
        assert.deepEqual(now.filter((row) => !onTop(row)), file.filter((row) => !onTop(row)), why);
        await audit();
        before = null;
        done = 0;
      }
    }
  }
});
