import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, audit, collection, color, library, node, place, reset, solid, useVariables, withTokens } from './figma';
import type { Color } from './figma';
import { IGNORED_KEY, readIgnored, writeIgnored } from '../src/ignore';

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

test('ignorar una regla en una capa marca sus hallazgos de esa regla y no los de otras', async () => {
  reset();
  useVariables([collection('C3', 'Semantic')], [color('surface', 'surface/default', 'C3', { value: WHITE })]);
  const card = node('FRAME', { id: '3:1', name: 'Card', fills: [solid(WHITE)], layoutMode: 'HORIZONTAL', paddingLeft: 10 });
  place([node('FRAME', { id: '3:0', name: 'Pantalla' }, [card])]);
  writeIgnored(['color|3:1'], true);
  const result = await audit({}, withTokens);
  const of = (checkId: string) => result.findings.filter((f) => f.nodeId === '3:1' && f.checkId === checkId).map((f) => [f.ignoreKey, !!f.ignored]);
  assert.deepEqual(of('color'), [['color|3:1', true]]);
  assert.deepEqual(of('spacing'), [['spacing|3:1', false]]);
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
