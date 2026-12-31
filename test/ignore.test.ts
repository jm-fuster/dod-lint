import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLUE, WHITE, addCollection, addTextStyle, alias, audit, collection, color, library, node, place, reset, shadow, solid, useVariables, withTokens } from './figma';
import type { Color } from './figma';
import { IGNORED_KEY, ignoreKeyOf, keyAt, readIgnored, writeIgnored } from '../src/ignore';
import { ALL_CHECKS } from '../src/settings';
import type { CheckId } from '../src/types';

const INK: Color = { r: 0.1, g: 0.1, b: 0.1, a: 1 };
const DARK: Color = { r: 0.12, g: 0.12, b: 0.12, a: 1 };

test('los ignorados se guardan en la raíz del archivo y se pueden quitar', () => {
  reset();
  writeIgnored(['color|1:2', 'spacing|1:3'], true);
  assert.deepEqual(Object.keys(readIgnored()).sort(), ['color|1:2', 'spacing|1:3']);
  writeIgnored(['color|1:2'], false);
  assert.deepEqual(Object.keys(readIgnored()), ['spacing|1:3']);
  writeIgnored(['spacing|1:3'], false);
  assert.equal(figma.root.getPluginData(IGNORED_KEY), '');
});

test('unos datos ilegibles no tumban nada: no hay ignorados', () => {
  reset();
  figma.root.setPluginData(IGNORED_KEY, '{roto');
  assert.deepEqual(readIgnored(), {});
});

test('ignorar un hallazgo no se lleva los demás de su regla en la misma capa, y si el valor cambia vuelve a salir', async () => {
  reset();
  const card = node('FRAME', { id: '3:1', name: 'Card', layoutMode: 'HORIZONTAL', paddingLeft: 16, paddingTop: 12, itemSpacing: 8, cornerRadius: 8 }, [node('FRAME'), node('FRAME')]);
  place([node('FRAME', { id: '3:0', name: 'Pantalla' }, [card])]);
  const spacing = async (language: 'es' | 'en' = 'es') => (await audit({}, { ...withTokens, lang: language })).findings.filter((f) => f.checkId === 'spacing').map((f) => [f.message, f.ignored]);
  writeIgnored([(await audit({}, withTokens)).findings.find((f) => f.message === 'Padding 16 sin token')!.ignoreKey], true);
  assert.deepEqual(Object.keys(readIgnored()), ['spacing|3:1|padding=16']);
  // Las claves no llevan idioma: quien abra el archivo en inglés lo ve ignorado igual.
  assert.deepEqual(await spacing('en'), [
    ['Padding 16 is hard-coded', 'spacing|3:1|padding=16'],
    ['Padding 12 is hard-coded', undefined],
    ['Gap 8 is hard-coded', undefined],
    ['Radius 8 is hard-coded', undefined],
  ]);
  card.paddingLeft = 20;
  card.paddingBottom = 16;
  assert.deepEqual(await spacing(), [
    ['Padding 20 sin token', undefined],
    ['Padding 12 sin token', undefined],
    ['Padding 16 sin token', 'spacing|3:1|padding=16'],
    ['Gap 8 sin token', undefined],
    ['Radio 8 sin token', undefined],
  ]);
});

test('dos hallazgos distintos de una regla en una capa no comparten clave, y las claves no cambian con el idioma', async () => {
  reset();
  addCollection({ ...collection('CG', 'Densidad', ['compacta']), remote: false });
  addTextStyle('Body', 'Body');
  const mixed = (globalThis as any).figma.mixed;
  const stop = (c: Color) => ({ position: 0, color: c, boundVariables: { color: alias('V:gone') } });
  const box = node(
    'FRAME',
    {
      name: 'Component 1', layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', paddingLeft: 16, paddingTop: 12, itemSpacing: 8, counterAxisSpacing: 4, topLeftRadius: 3, topRightRadius: 5, cornerRadius: mixed,
      fills: [solid(WHITE), solid(BLUE), solid(BLUE, { boundVariables: { color: alias('V:gone') } }), { type: 'GRADIENT_LINEAR', visible: true, gradientStops: [stop(WHITE), { position: 1, color: WHITE }] }], strokes: [solid(WHITE)],
      effects: [shadow(0, 1, 2, INK)], boundVariables: { width: alias('V:gone'), minWidth: alias('V:other') }, fillStyleId: '', explicitVariableModes: { CG: 'compacta', CX: '1:0' },
    },
    [node('FRAME'), node('FRAME')],
  );
  const text = node('TEXT', { name: 'Label', textAutoResize: 'NONE', fills: [], textStyleId: '' });
  const def = (type: string, extra = {}) => ({ type, defaultValue: '', ...extra });
  const set = node(
    'COMPONENT_SET',
    {
      name: 'Botón ▸ 1|2', description: '', documentationLinks: [], width: 10, height: 10,
      componentPropertyDefinitions: {
        'Property 1': def('VARIANT', { variantOptions: ['Default', 'Variant2'] }), 'Property 2': def('VARIANT', { variantOptions: ['Default', 'Variant3'] }),
        'Contenido ▸#1:0': def('SLOT', { slotSettings: { allowPreferredValuesOnly: true } }), 'Pie#1:1': def('SLOT'),
      },
    },
    [node('COMPONENT', { name: 'Property 1=Default, Property 2=Default', width: 10, height: 10 }, [node('SLOT', { name: 'Contenido', componentPropertyReferences: { slotContentId: 'Contenido ▸#1:0' }, limitViolations: [] })]), node('COMPONENT', { name: 'Property 1=Variant2, Property 2=Variant3', width: 10, height: 10 })],
  );
  place([node('FRAME', { name: 'Pantalla' }, [box, text]), set]);
  const all = { enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, true])) as Record<CheckId, boolean>, requireDocLinks: true, interactivePattern: 'bot[oó]n' };
  const [es, en] = [await audit(all, { ...withTokens, lang: 'es' }), await audit(all, { ...withTokens, lang: 'en' })];
  assert.deepEqual(es.findings.map((f) => f.ignoreKey), en.findings.map((f) => f.ignoreKey));
  const byKey = new Map<string, Set<string>>();
  for (const f of es.findings) byKey.set(f.ignoreKey, (byKey.get(f.ignoreKey) ?? new Set()).add(f.message));
  for (const [key, messages] of byKey) {
    assert.equal(messages.size, 1, `${key}: ${[...messages].join(' / ')}`);
    // Figma cuenta bytes: con una clave en ASCII, cada carácter es uno.
    assert.match(key, /^[a-z]+\|[\w:;]+(\|[ -{}~]*)?$/);
  }
  const said = (id: CheckId) => es.findings.filter((f) => f.checkId === id).length;
  // La prueba solo vale si hay reglas con varios en una capa.
  assert.deepEqual([said('color') >= 4, said('spacing') >= 6, said('broken') >= 5, said('names') >= 3, said('slots') >= 3, said('text') >= 2, said('description') >= 2], Array(7).fill(true));
});

test('la clave escapa lo que no es ASCII y su propio separador, y se puede llevar a otra capa', () => {
  assert.equal(ignoreKeyOf('names', '1:2', 'values=Tamaño|50%'), 'names|1:2|values=Tama%00f1o%007c50%0025');
  assert.equal(ignoreKeyOf('touch', '1:2'), 'touch|1:2');
  assert.equal(keyAt('names|1:2|values=Tama%00f1o', '3:4'), 'names|3:4|values=Tama%00f1o');
  assert.equal(keyAt('contrast|src:6:2', '3:4'), 'contrast|3:4');
});

test('lo que se ignoró cuando se guardaba la regla entera en la capa sigue ignorado, y solo lo de esa regla', async () => {
  reset();
  useVariables([collection('C3', 'Semantic')], [color('surface', 'surface/default', 'C3', { value: WHITE })]);
  const card = node('FRAME', { id: '3:1', name: 'Card', fills: [solid(WHITE)], layoutMode: 'HORIZONTAL', paddingLeft: 10 });
  place([node('FRAME', { id: '3:0', name: 'Pantalla' }, [card])]);
  writeIgnored(['color|3:1'], true);
  const result = await audit({}, withTokens);
  const of = (checkId: string) => result.findings.filter((f) => f.nodeId === '3:1' && f.checkId === checkId).map((f) => [f.ignoreKey, f.ignored]);
  assert.deepEqual(of('color'), [['color|3:1|fills=#FFFFFF', 'color|3:1']]);
  assert.deepEqual(of('spacing'), [['spacing|3:1|padding=10', undefined]]);
});

test('el texto de un componente en varias instancias se ignora en todas con una sola clave', async () => {
  reset();
  const main = node('COMPONENT', { id: '6:1', name: 'Button' }, [node('TEXT', { id: '6:2', name: 'Label', fills: [solid(INK)] })]);
  place([main], library);
  const instance = (id: string) => node('INSTANCE', { id, name: 'Button', main }, [node('TEXT', { id: `I${id};6:2`, name: 'Label', fills: [solid(INK)] })]);
  place([node('FRAME', { id: '7:0', name: 'Pantalla', fills: [solid(DARK)] }, [instance('7:1'), instance('7:2')])]);
  const contrast = async () => (await audit()).findings.filter((f) => f.checkId === 'contrast').map((f) => [f.ignoreKey, !!f.ignored]);
  assert.deepEqual(await contrast(), [['contrast|src:6:2', false]]);
  writeIgnored(['contrast|src:6:2'], true);
  assert.deepEqual(await contrast(), [['contrast|src:6:2', true]]);
});

const keysOf = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `contrast|I${1000 + from + i}:2345;1234:5678;9012:3456`);

test('miles de ignorados se reparten en varias partes, porque Figma no guarda más de 100 kB en cada una', () => {
  reset();
  const keys = keysOf(4000);
  writeIgnored(keys, true);
  assert.deepEqual(Object.keys(readIgnored()).sort(), [...keys].sort());
  const parts = figma.root.getPluginDataKeys();
  assert.ok(parts.length > 1 && parts.includes(IGNORED_KEY), parts.join(' '));
  // Quitarlos vacía sus partes, y lo que queda sigue estando.
  writeIgnored(keys.slice(1), false);
  assert.deepEqual(Object.keys(readIgnored()), [keys[0]]);
  writeIgnored([keys[0]], false);
  assert.deepEqual(figma.root.getPluginDataKeys(), []);
});

test('una lista de antes se sigue leyendo, y lo nuevo va donde quepa sin reescribirla', () => {
  reset();
  // Casi llena, como la dejaba la versión de una sola entrada.
  const old = Object.fromEntries(keysOf(1250).map((k) => [k, { at: '2026-10-03T00:00:00.000Z' }]));
  const saved = JSON.stringify(old);
  assert.ok(saved.length > 90_000 && saved.length < 99_000, String(saved.length));
  figma.root.setPluginData(IGNORED_KEY, saved);
  writeIgnored(['color|1:2', keysOf(1)[0]], true);
  assert.equal(figma.root.getPluginData(IGNORED_KEY), saved);
  assert.equal(Object.keys(readIgnored()).length, 1251);
  assert.ok(readIgnored()['color|1:2']);
});

test('lo ignorado no gasta el tope de una regla: lo que queda por ver sigue saliendo', async () => {
  reset();
  const boxes = Array.from({ length: 15 }, (_, i) => node('FRAME', { id: `9:${i}`, name: `Caja ${i}`, fills: [solid(INK)] }));
  place([node('FRAME', { id: '8:0', name: 'Pantalla' }, boxes)]);
  writeIgnored(boxes.slice(0, 10).map((b) => `color|${b.id}`), true);
  const colors = async (maxPerCheck: number) => {
    const { findings, truncated } = await audit({}, { maxPerCheck });
    const found = findings.filter((f) => f.checkId === 'color');
    return { active: found.filter((f) => !f.ignored).length, ignored: found.filter((f) => f.ignored).length, cut: truncated.includes('color') };
  };
  assert.deepEqual(await colors(6), { active: 5, ignored: 10, cut: false });
  assert.deepEqual(await colors(3), { active: 3, ignored: 10, cut: true });
});

test('tampoco gasta el del espaciado, que se cuenta al final si no hay escala', async () => {
  reset();
  const boxes = Array.from({ length: 8 }, (_, i) => node('FRAME', { id: `9:${i}`, name: `Caja ${i}`, layoutMode: 'VERTICAL', paddingLeft: 10 }));
  place([node('FRAME', { id: '8:0', name: 'Pantalla' }, boxes)]);
  writeIgnored(boxes.slice(0, 5).map((b) => `spacing|${b.id}`), true);
  const { findings, truncated } = await audit({}, { ...withTokens, maxPerCheck: 3 });
  const spacing = findings.filter((f) => f.checkId === 'spacing');
  assert.deepEqual([spacing.filter((f) => !f.ignored).length, spacing.length, truncated.includes('spacing')], [3, 8, false]);
});
