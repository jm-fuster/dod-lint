import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, audit, library, node, page, place, reset, settings, solid } from './figma';
import { runAudit } from '../src/audit';
import { findingsByComponent, mergeComponents, statusOf } from '../src/components';
import { ALL_CHECKS } from '../src/settings';
import type { CheckId, Settings } from '../src/types';

const only = (...ids: CheckId[]) => ({ enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, ids.includes(id)])) as Settings['enabled'] });
const literal = (name: string) => node('FRAME', { name, fills: [solid(WHITE)] });
const set = (name: string, kids: () => any[] = () => []) =>
  node('COMPONENT_SET', { name }, ['Size=S', 'Size=M'].map((v) => node('COMPONENT', { name: v }, kids())));

/** Qué le falta a cada componente, por su nombre. */
async function pending(rules: CheckId[], result: Awaited<ReturnType<typeof runAudit>>) {
  const own = findingsByComponent(result.findings, result.components);
  return Object.fromEntries(result.components.map((c) => [c.name, statusOf(c, own.get(c.id) ?? [], rules)]));
}

test('cada componente, set o suelto, con lo que le falta; una variante no es un componente aparte', async () => {
  reset();
  place([
    node('FRAME', { name: 'Zona' }, [set('Button', () => [literal('Caja')])]),
    node('COMPONENT', { name: 'Divider' }),
    node('FRAME', { name: 'Pantalla' }, [literal('Suelta')]),
  ]);
  const result = await audit(only('color', 'spacing'));
  assert.deepEqual(result.components.map((c) => [c.name, c.path, c.variants]), [['Button', 'Zona', 2], ['Divider', '', 0]]);
  const status = await pending(['color', 'spacing'], result);
  assert.deepEqual(status.Button, { missing: ['color'], unknown: [], met: 1, meets: false });
  assert.deepEqual(status.Divider, { missing: [], unknown: [], met: 2, meets: true });
  // Lo de las pantallas no es de ningún componente.
  assert.deepEqual(findingsByComponent(result.findings, result.components).get('')!.map((f) => f.nodeName), ['Suelta']);
});

test('ni lo ignorado ni la información le quitan el aprobado a un componente', async () => {
  reset();
  place([set('Button', () => [literal('Caja')])]);
  const { components, findings } = await audit(only('color'));
  assert.equal(statusOf(components[0], findings, ['color']).meets, false);
  assert.equal(statusOf(components[0], findings.map((f) => ({ ...f, ignored: f.ignoreKey })), ['color']).meets, true);
  assert.equal(statusOf(components[0], findings.map((f) => ({ ...f, severity: 'info' as const })), ['color']).meets, true);
});

test('un texto que se repite en dos componentes les falta a los dos, aunque en la lista sea una fila', async () => {
  reset();
  const main = node('COMPONENT', { id: '1:1', name: 'Badge' });
  place([main], library);
  // Texto blanco sobre blanco, el mismo del Badge, en dos componentes y dos veces en el primero.
  const badge = (i: number) => node('INSTANCE', { id: `2:${i}`, name: 'Badge', main, fills: [solid(WHITE)] }, [node('TEXT', { id: `I2:${i};1:2`, name: 'Label', fills: [solid(WHITE)] })]);
  place([node('COMPONENT', { name: 'Card' }, [badge(1), badge(2)]), node('COMPONENT', { name: 'Banner' }, [badge(3)])]);
  const result = await audit(only('contrast'));
  assert.equal(result.findings.length, 1);
  assert.match(result.findings[0].message, /3 instancias/);
  const own = findingsByComponent(result.findings, result.components);
  const nodes = Object.fromEntries(result.components.map((c) => [c.name, (own.get(c.id) ?? []).map((f) => [f.nodeId, f.path])]));
  assert.deepEqual(nodes, { Card: [['I2:1;1:2', 'Card / Badge']], Banner: [['I2:3;1:2', 'Banner / Badge']] });
  // Ignorarlo lo ignora en todas sus instancias, así que también en los dos componentes.
  assert.equal(result.findings[0].elsewhere![0].ignoreKey, result.findings[0].ignoreKey);
  const ignored = findingsByComponent([{ ...result.findings[0], ignored: result.findings[0].ignoreKey }], result.components);
  for (const c of result.components) assert.equal(statusOf(c, ignored.get(c.id)!, ['contrast']).meets, true);
});

test('una regla que falla en un componente queda sin comprobar en ese, y no en los demás', async () => {
  reset();
  const broken = node('FRAME', { name: 'Caja' });
  Object.defineProperty(broken, 'fills', { get: () => { throw new Error('in get_fills'); } });
  place([node('COMPONENT', { name: 'Card' }, [broken]), node('COMPONENT', { name: 'Divider' })]);
  const status = await pending(['color', 'spacing'], await audit(only('color', 'spacing')));
  assert.deepEqual(status.Card, { missing: [], unknown: ['color'], met: 1, meets: false });
  assert.equal(status.Divider.meets, true);
});

test('una regla cortada en su tope queda sin comprobar en los componentes que faltaban', async () => {
  reset();
  place([node('COMPONENT', { name: 'Uno' }, [literal('A')]), node('COMPONENT', { name: 'Dos' }, [literal('B')])]);
  const result = await audit(only('color'), { maxPerCheck: 1 });
  const status = await pending(['color'], result);
  assert.deepEqual([status.Uno.missing, status.Dos.unknown], [['color'], ['color']]);
});

test('lo de fuera de los componentes no gasta su tope, ni al revés', async () => {
  reset();
  place([
    node('FRAME', { name: 'Pantalla' }, [literal('A'), literal('B'), literal('C')]),
    node('COMPONENT', { name: 'Uno' }, [literal('D')]),
    node('COMPONENT', { name: 'Dos' }),
    node('FRAME', { name: 'Otra' }, [literal('E')]),
  ]);
  const result = await audit(only('color'), { maxPerCheck: 2 });
  assert.deepEqual(result.findings.map((f) => f.nodeName), ['A', 'B', 'D']);
  assert.deepEqual(result.truncated, ['color']);
  const status = await pending(['color'], result);
  assert.deepEqual([status.Uno.missing, status.Dos.meets], [['color'], true]);
});

test('con los tokens sin usar todavía, el tope también se cuenta aparte', async () => {
  reset();
  const gap = (name: string) => node('FRAME', { name, layoutMode: 'VERTICAL', itemSpacing: 13 }, [node('FRAME', { name: 'x' }), node('FRAME', { name: 'y' })]);
  place([node('FRAME', { name: 'Pantalla' }, [gap('A'), gap('B'), gap('C')]), node('COMPONENT', { name: 'Uno' }, [gap('D')]), node('COMPONENT', { name: 'Dos' })]);
  const result = await audit(only('spacing'), { maxPerCheck: 2, withoutTokens: [] });
  assert.deepEqual(result.findings.map((f) => f.nodeName), ['A', 'B', 'D']);
  const status = await pending(['spacing'], result);
  assert.deepEqual([status.Uno.missing, status.Uno.unknown, status.Dos.meets], [['spacing'], [], true]);
});

test('al cancelar, lo que quedaba a medias no se da por bueno', async () => {
  reset();
  place([node('COMPONENT', { name: 'Card' }, [node('FRAME', { name: 'A' }), node('FRAME', { name: 'B' })]), node('COMPONENT', { name: 'Divider' })]);
  let stops = 0;
  const result = await audit(only('color'), { yieldMs: 0, pause: async () => {}, shouldStop: () => ++stops === 2 });
  assert.equal(result.cancelled, true);
  // El segundo componente no se llegó a mirar: ni cumple ni deja de cumplir.
  assert.deepEqual(result.components.map((c) => [c.name, c.partial]), [['Card', true]]);
});

test('una parte seleccionada de un componente no es el componente', async () => {
  reset();
  const button = set('Button', () => [literal('Caja')]);
  place([button]);
  page.selection = [button.children[0]];
  const result = await runAudit('selection', settings(only('color')), { lang: 'es' });
  assert.deepEqual(result.components, []);
  assert.equal(findingsByComponent(result.findings, result.components).get('')!.length, 1);
});

test('al actualizar la lista se van los componentes borrados, se renombran y se apunta lo que falle', () => {
  const info = (id: string, extra = {}) => ({ id, name: id, path: '', pageName: 'P', variants: 0, ...extra });
  const merged = mergeComponents([info('a', { unchecked: ['color'] }), info('b'), info('c')], [{ id: 'a', name: 'a' }, { id: 'b', name: 'Nuevo' }], [info('a', { unchecked: ['contrast'] }), info('b', { partial: true })]);
  assert.deepEqual(merged, [info('a', { unchecked: ['color', 'contrast'] }), info('b', { name: 'Nuevo', partial: true })]);
});
