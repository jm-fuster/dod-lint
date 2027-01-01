import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, addCollection, alias, collection, color, library, node, page, place, reset, settings, solid, useVariables } from './figma';
import type { Color } from './figma';
import { runAudit } from '../src/audit';
import type { AuditOptions } from '../src/audit';
import { mergeRechecked, recheckTargets, targetsAfterFix } from '../src/recheck';
import type { Finding, FixHint, RecheckTarget, Settings } from '../src/types';

const INK: Color = { r: 0.1, g: 0.1, b: 0.1, a: 1 };
const DARK: Color = { r: 0.12, g: 0.12, b: 0.12, a: 1 };

const audit = (overrides: Partial<Settings> = {}) => runAudit('page', settings(overrides), { pages: [page], lang: 'es' });
const recheck = (targets: RecheckTarget[], overrides: Partial<Settings> = {}, opts: AuditOptions = {}) => runAudit('page', settings(overrides), { recheck: targets, lang: 'es', ...opts });
const at = (...nodeIds: string[]): RecheckTarget[] => nodeIds.map((nodeId) => ({ nodeId }));
const summary = (fs: Finding[], checkId: string) => fs.filter((f) => f.checkId === checkId).map((f) => [f.nodeId, f.message]);

function whiteToken() {
  reset();
  useVariables([collection('C3', 'Semantic')], [color('surface', 'surface/default', 'C3', { value: WHITE })]);
}

test('qué revisar: cada capa una vez, los textos de instancia con sus repetidos y lo suelto con su instancia', () => {
  const f = (nodeId: string, extra: Partial<Finding> = {}) => ({ checkId: 'color', nodeId, ignoreKey: `color|${nodeId}`, ...extra }) as Finding;
  const targets = recheckTargets([
    f('1:1'),
    f('1:1', { checkId: 'spacing' }),
    f('I7:1;6:2', { checkId: 'contrast', ignoreKey: 'contrast|src:6:2', alsoAt: ['I7:2;6:2'] }),
    f('4:171', { anchored: true }),
  ]);
  assert.deepEqual(targets, [
    { nodeId: '1:1' },
    { nodeId: 'I7:1;6:2', placed: true },
    { nodeId: 'I7:2;6:2', placed: true },
    { nodeId: '4:171', deep: true },
  ]);
});

test('lo nuevo sustituye a lo viejo en su sitio, y lo de capas sin hallazgo propio va al final', () => {
  const f = (nodeId: string, message: string) => ({ checkId: 'color', nodeId, message, ignoreKey: `color|${nodeId}` }) as Finding;
  const merged = mergeRechecked(
    [f('a', 'viejo a'), f('b', 'b se queda'), f('a', 'otro viejo a'), f('c', 'viejo c')],
    at('a', 'c', 'd'),
    [f('a', 'nuevo a'), f('d', 'nuevo d')],
  );
  assert.deepEqual(merged.map((m) => m.message), ['nuevo a', 'b se queda', 'nuevo d']);
});

test('lo que se mira en otra capa se sustituye al mirar esa, y lo de dentro de una instancia, al entrar en ella', () => {
  const f = (nodeId: string, message: string, extra: Partial<Finding> = {}) => ({ checkId: 'slots', nodeId, message, ignoreKey: `slots|${nodeId}`, ...extra }) as Finding;
  const list = [f('slot', 'su color'), f('slot', 'su definición', { checkedOn: 'main' }), f('list', 'suelto', { anchored: true }), f('list', 'suyo')];
  const says = (targets: RecheckTarget[], fresh: Finding[] = []) => mergeRechecked(list, targets, fresh).map((m) => m.message);
  assert.deepEqual(says(at('slot')), ['su definición', 'suelto', 'suyo']);
  assert.deepEqual(says(at('main'), [f('slot', 'su definición, ahora', { checkedOn: 'main' })]), ['su color', 'su definición, ahora', 'suelto', 'suyo']);
  assert.deepEqual(says(at('list')), ['su color', 'su definición', 'suelto']);
  assert.deepEqual(says([{ nodeId: 'list', deep: true }]), ['su color', 'su definición']);
  assert.deepEqual(recheckTargets(list), [{ nodeId: 'slot' }, { nodeId: 'main' }, { nodeId: 'list', deep: true }]);
});

test('tras corregir se mira la capa, los contrastes en los que entra su color y el componente que cambia de medida', () => {
  const f = (checkId: string, nodeId: string, extra: Partial<Finding> = {}) => ({ checkId, nodeId, ignoreKey: `${checkId}|${nodeId}`, ...extra }) as Finding;
  const placed = (nodeId: string, source: string, extra: Partial<Finding> = {}) => f('contrast', nodeId, { ignoreKey: `contrast|src:${source}`, uses: [source, '1:1', '9:9'], ...extra });
  const list = [
    f('spacing', '1:1', { componentId: '1:0' }),
    f('color', '1:2', { componentId: '1:0' }),
    f('contrast', '1:2', { componentId: '1:0', uses: ['1:2', '1:1'] }),
    f('color', '1:3', { componentId: '1:0' }),
    // La misma capa en dos instancias da una cosa, y en una tercera, otra.
    placed('I2:1;1:2', '1:2', { alsoAt: ['I2:2;1:2'] }),
    placed('I2:3;1:2', '1:2', { message: 'sobre otro fondo' }),
    f('placeholder', 'I2:2;1:2', { overridden: true }),
    f('slots', '3:2', { checkedOn: '3:1' }),
    f('color', '3:2'),
    f('color', 'I4:1;1:4', { overridden: true }),
    f('slots', '4:1', { anchored: true }),
    f('color', '4:1'),
  ];
  const components = new Set(['1:0', '3:1']);
  const after = (nodeId: string, fix: FixHint) => targetsAfterFix(list, [{ nodeId, fix }], components);
  const paint = (to?: Color): FixHint => ({ kind: 'bind-color', target: 'fills', index: 0, variableId: 'v', from: { color: INK }, ...(to ? { to } : {}) });
  const step = (field: string, snapTo?: number): FixHint => ({ kind: 'bind-float', field, variableId: 'v', from: 2, ...(snapTo === undefined ? {} : { snapTo }) });
  const style = (field: 'textStyleId' | 'effectStyleId', changes?: string): FixHint => ({ kind: 'apply-style', field, styleId: 's', ...(changes ? { changes } : {}) });
  const instances: RecheckTarget[] = [{ nodeId: 'I2:1;1:2', placed: true }, { nodeId: 'I2:2;1:2', placed: true, overridden: true }, { nodeId: 'I2:3;1:2', placed: true }];

  // El color de un texto: también el mismo, que en otro modo puede ser otro.
  for (const fix of [paint(WHITE), paint()]) assert.deepEqual(after('1:2', fix), [{ nodeId: '1:2' }, ...instances]);
  // El del fondo: lo que se mide sobre él.
  assert.deepEqual(after('1:1', paint(WHITE)), [{ nodeId: '1:1' }, { nodeId: '1:2' }, ...instances]);
  assert.deepEqual(after('1:3', paint(WHITE)), at('1:3'));
  // Una medida: la capa y su componente. De un radio no depende ninguna otra regla, y lo que vale lo mismo no cambia nada.
  assert.deepEqual(after('1:1', step('paddingLeft', 4)), at('1:1', '1:0'));
  assert.deepEqual(after('1:2', style('textStyleId', 'tamaño 16')), [...at('1:2', '1:0'), ...instances]);
  assert.deepEqual([step('cornerRadius', 4), step('topLeftRadius', 4), step('paddingLeft'), style('textStyleId'), style('effectStyleId')].map((fix) => after('1:1', fix)), [[], [], [], [], []]);
  // Lo que se dice de un slot desde su componente se queda; lo que sobrescribe una instancia se mide también por contraste;
  // y en una instancia con capas sueltas no se entra.
  assert.deepEqual(after('3:2', paint(WHITE)), at('3:2'));
  assert.deepEqual(after('I4:1;1:4', paint(WHITE)), [{ nodeId: 'I4:1;1:4', placed: true, overridden: true }]);
  assert.deepEqual(after('4:1', paint(WHITE)), at('4:1'));
});

test('revisar de nuevo mira solo la capa, sin bajar a sus hijos', async () => {
  whiteToken();
  const child = node('FRAME', { id: '3:2', name: 'Hijo', fills: [solid(WHITE)] });
  const parent = node('FRAME', { id: '3:1', name: 'Padre', fills: [solid(WHITE)] }, [child]);
  place([parent]);
  const first = await audit();
  assert.deepEqual(summary(first.findings, 'color').map(([id]) => id), ['3:1', '3:2']);
  // Se corrige el padre a mano: se enlaza su relleno.
  parent.fills = [solid(WHITE, { boundVariables: { color: alias('surface') } })];
  const again = await recheck([{ nodeId: '3:1' }]);
  assert.deepEqual(summary(again.findings, 'color'), []);
  assert.equal(again.scanned, 1);
  // En la lista, el hijo sigue con lo suyo.
  const merged = mergeRechecked(first.findings, at('3:1'), again.findings);
  assert.deepEqual(summary(merged, 'color').map(([id]) => id), ['3:2']);
});

test('un resultado repetido en varias instancias se revisa en todas y la cuenta se rehace', async () => {
  reset();
  const main = node('COMPONENT', { id: '6:1', name: 'Button' }, [node('TEXT', { id: '6:2', name: 'Label', fills: [solid(INK)] })]);
  place([main], library);
  const instance = (id: string) => node('INSTANCE', { id, name: 'Button', main }, [node('TEXT', { id: `I${id};6:2`, name: 'Label', fills: [solid(INK)] })]);
  const [one, two, three] = [instance('7:1'), instance('7:2'), instance('7:3')];
  place([node('FRAME', { id: '7:0', name: 'Pantalla', fills: [solid(DARK)] }, [one, two, three])]);
  const first = await audit();
  assert.deepEqual(summary(first.findings, 'contrast'), [['I7:1;6:2', 'Contraste 1.06:1, mínimo 4.5:1 para 14 px sobre Pantalla (#1F1F1F) (se repite en 3 instancias)']]);
  // Se arregla a mano el texto de la primera instancia.
  one.children[0].fills = [solid(WHITE)];
  const again = await recheck(recheckTargets(first.findings));
  assert.deepEqual(summary(again.findings, 'contrast'), [['I7:2;6:2', 'Contraste 1.06:1, mínimo 4.5:1 para 14 px sobre Pantalla (#1F1F1F) (se repite en 2 instancias)']]);
  // Los textos de las instancias, solo por contraste, como en la auditoría (el frame de la pantalla se revisa entero).
  assert.deepEqual([...new Set(again.findings.filter((f) => f.nodeId.startsWith('I')).map((f) => f.checkId))], ['contrast']);
});

test('un hallazgo de la propia página se revisa con su regla de página', async () => {
  reset();
  addCollection({ ...collection('VariableCollectionId:9:1018', 'Tokens', ['light']), remote: false });
  page.explicitVariableModes = { 'VariableCollectionId:9:1018': 'light' };
  place([node('FRAME', { id: '3:1', name: 'Pantalla' })]);
  const again = await recheck([{ nodeId: page.id }]);
  assert.deepEqual(summary(again.findings, 'broken'), [[page.id, 'Modo «light» de «Tokens», una colección que ya no existe']]);
  assert.equal(again.scanned, 0);
});

test('una capa que ya no existe se queda fuera y sus hallazgos desaparecen de la lista', async () => {
  whiteToken();
  const frame = node('FRAME', { id: '3:1', name: 'Borrada', fills: [solid(WHITE)] });
  place([frame]);
  const first = await audit();
  place([]);
  const again = await recheck([{ nodeId: 'no-existe' }]);
  assert.deepEqual(again.findings, []);
  assert.deepEqual(mergeRechecked(first.findings, at('3:1', 'no-existe'), again.findings), []);
});

// ---------- Lo que una auditoría de ahora ya no miraría ----------

test('una capa ocultada, renombrada o bloqueada después sale de la lista, ella o lo que la contiene', async () => {
  const skipLocked = { skipLocked: true };
  const edits: Array<[Record<string, unknown>, boolean]> = [[{ visible: false }, false], [{ name: '_borrador' }, false], [{ locked: true }, true]];
  for (const [edit, locks] of edits) {
    for (const id of ['3:1', '3:2', '3:3']) {
      whiteToken();
      const layer = node('FRAME', { id: '3:3', name: 'Caja', fills: [solid(WHITE)] });
      const zone = node('FRAME', { id: '3:2', name: 'Zona' }, [layer]);
      const screen = node('FRAME', { id: '3:1', name: 'Pantalla' }, [zone]);
      place([screen]);
      const first = await audit(skipLocked);
      assert.deepEqual(summary(first.findings, 'color').map(([at]) => at), ['3:3']);
      Object.assign([screen, zone, layer].find((n) => n.id === id), edit);
      const again = await recheck([{ nodeId: '3:3' }], skipLocked);
      assert.deepEqual([again.findings, again.scanned, again.locked], [[], 0, locks ? [id] : []], `${JSON.stringify(edit)} en ${id}`);
      // Con el ajuste apagado, bloquear no cambia nada.
      if (locks) assert.equal((await recheck([{ nodeId: '3:3' }])).findings.length, first.findings.filter((f) => f.nodeId === '3:3').length);
    }
  }
});

test('de una selección no se mira lo que la contiene, tampoco al revisarla de nuevo', async () => {
  whiteToken();
  const layer = node('FRAME', { id: '3:3', name: 'Caja', fills: [solid(WHITE)] });
  const box = node('FRAME', { id: '3:2', name: 'Zona' }, [layer]);
  place([node('FRAME', { id: '3:1', name: 'Ilustración', locked: true }, [box])]);
  const colored = async (within?: string[]) => summary((await recheck([{ nodeId: '3:3' }], { skipLocked: true }, { within })).findings, 'color').length;
  assert.deepEqual([await colored(['3:2']), await colored(['3:3']), await colored()], [1, 1, 0]);
  // Lo de dentro de la selección sí cuenta.
  box.locked = true;
  assert.equal(await colored(['3:2']), 0);
});

test('al ocultar algo dentro de una instancia, lo suyo sale de la lista y la revisión no falla', async () => {
  reset();
  const main = node('COMPONENT', { id: '6:1', name: 'Button' });
  place([main], library);
  // Como apagar el icono de un botón, que lo muestra una propiedad.
  const icon = node('FRAME', { id: 'I7:1;6:5', name: 'Icono', componentPropertyReferences: { visible: 'Icono#6:0' } }, [node('TEXT', { id: 'I7:1;6:6', name: 'Label', fills: [solid(INK)] })]);
  place([node('FRAME', { id: '7:0', name: 'Pantalla', fills: [solid(DARK)] }, [node('INSTANCE', { id: '7:1', name: 'Button', main }, [icon])])]);
  const first = await audit();
  assert.deepEqual(summary(first.findings, 'contrast').map(([id]) => id), ['I7:1;6:6']);
  icon.visible = false;
  const again = await recheck(recheckTargets(first.findings));
  assert.deepEqual([summary(again.findings, 'contrast'), again.unread], [[], 0]);
  assert.equal(figma.skipInvisibleInstanceChildren, false);
});

test('lo puesto en un slot se revisa aunque el componente lo tenga en un marco con un prefijo ignorado', async () => {
  whiteToken();
  const main = node('COMPONENT', { id: '1:1', name: 'Card' });
  place([main], library);
  const own = node('FRAME', { id: 'I2:1;1:10;5:1', name: 'Propio', fills: [solid(WHITE)] });
  const slot = node('SLOT', { id: 'I2:1;1:10', name: 'Content', componentPropertyReferences: { slotContentId: 'Content#1:0' }, limitViolations: [] }, [own]);
  place([node('INSTANCE', { id: '2:1', name: 'Card', main }, [node('FRAME', { id: 'I2:1;1:9', name: '_marco' }, [slot])])]);
  const first = await audit();
  assert.deepEqual(summary(first.findings, 'color').map(([id]) => id), ['I2:1;1:10;5:1']);
  assert.deepEqual((await recheck([{ nodeId: 'I2:1;1:10;5:1' }])).findings, first.findings);
});

test('un componente borrado, bloqueado o dentro de algo que se salta deja de estar en la lista', async () => {
  reset();
  const component = (id: string, name: string, extra = {}) => node('COMPONENT', { id, name, ...extra });
  place([component('1:1', 'Botón'), component('1:2', 'Bloqueado', { locked: true }), node('FRAME', { id: '1:9', name: '_zona' }, [component('1:3', 'Apartado')])]);
  const after = await recheck([], { skipLocked: true }, { components: ['1:1', '1:2', '1:3', '1:4'] });
  assert.deepEqual([after.alive, after.locked], [[{ id: '1:1', name: 'Botón' }], ['1:2']]);
  assert.deepEqual((await recheck([], {}, { components: ['1:1', '1:2'] })).alive.map((c) => c.name), ['Botón', 'Bloqueado']);
});

test('lo suelto de un slot se revisa recorriendo su instancia entera', async () => {
  whiteToken();
  const layer = node('SLOT', { id: '4:150', name: 'Content', componentPropertyReferences: { slotContentId: 'Content#9:0' } });
  const definitions = { 'Content#9:0': { type: 'SLOT', description: 'Filas', slotSettings: { minChildren: null, maxChildren: 2 }, preferredValues: [] } };
  const main = node('COMPONENT', { id: '4:100', name: 'List', componentPropertyDefinitions: definitions }, [layer]);
  place([main], library);
  const rows = ['4:201', '4:202', '4:203'].map((id) => node('FRAME', { id, name: id }));
  const slot = node('SLOT', { id: 'I4:171;4:150', name: 'Content' }, rows);
  const instance = node('INSTANCE', { id: '4:171', name: 'List', main }, [slot]);
  slot.parent = null;
  place([instance]);
  const first = await audit();
  const again = await recheck(recheckTargets(first.findings));
  assert.deepEqual(summary(again.findings, 'slots'), summary(first.findings, 'slots'));
  assert.equal(again.looseNodes, 4);
});
