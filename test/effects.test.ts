import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, addDeleted, addEffectStyle, alias, audit, collection, color, context, float, library, node, place, reset, shadow, solid, useVariables } from './figma';
import type { Color } from './figma';
import { applyFix, fixApplied } from '../src/fixes';
import { ALL_CHECKS } from '../src/settings';
import type { Finding, FixHint } from '../src/types';

const only = { enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, id === 'effects'])) as any };
const ink = (a: number): Color => ({ r: 0, g: 0, b: 0, a });
const card = (effects: any[], props: Record<string, unknown> = {}) => node('FRAME', { name: 'Card', effects, ...props });
const said = (fs: Finding[]) => fs.map((f) => f.message);
const run = async () => (await audit(only)).findings;

test('una sombra escrita a mano se avisa con sus valores; con estilo o con variables, no', async () => {
  reset();
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 3, ink(0.1))]);
  place([
    card([shadow(0, -4, 4, ink(0.25))]),
    card([shadow(0, 4, 12, ink(0.15), { spread: -2 })]),
    card([shadow(0, 1, 3, ink(0.1))], { effectStyleId: 'S1' }),
    card([shadow(0, 2, 6, ink(0.1), { boundVariables: { color: alias('V') } })]),
    card([]),
  ]);
  const found = await run();
  assert.deepEqual(said(found), ['Sombra 0 -4 4 #000000 25% sin estilo', 'Sombra 0 4 12 -2 #000000 15% sin estilo']);
  assert.deepEqual(found.map((f) => [f.severity, f.fix]), [['warning', undefined], ['warning', undefined]]);
});

test('los desenfoques y varias sombras en una capa salen en un solo aviso', async () => {
  reset();
  const blur = (type: string, radius: number, extra = {}) => ({ type, visible: true, radius, blurType: 'NORMAL', boundVariables: {}, ...extra });
  place([
    card([blur('BACKGROUND_BLUR', 12)]),
    card([blur('LAYER_BLUR', 0, { blurType: 'PROGRESSIVE', startRadius: 8 })]),
    card([shadow(0, 0.594, 0, ink(0.15)), shadow(0, -0.594, 0, ink(0.05), { type: 'INNER_SHADOW' })]),
  ]);
  assert.deepEqual(said(await run()), [
    'Desenfoque de fondo 12 sin estilo',
    'Desenfoque 8–0 sin estilo',
    '2 efectos sin estilo (Sombra 0 0.59 0 #000000 15%, Sombra interior 0 -0.59 0 #000000 5%)',
  ]);
});

test('lo que no se ve no cuenta: efectos ocultos, sombras transparentes, desenfoques a 0 y máscaras', async () => {
  reset();
  place([
    card([shadow(0, 4, 4, ink(0.25), { visible: false })]),
    card([shadow(0, 4, 4, ink(0))]),
    card([{ type: 'LAYER_BLUR', visible: true, radius: 0, blurType: 'NORMAL' }]),
    card([shadow(0, 4, 4, ink(0.25))], { isMask: true }),
    // El ruido y la textura no admiten variables, y el marco de un set no lo hereda ninguna instancia.
    card([{ type: 'NOISE', visible: true, noiseSize: 1, density: 0.5, color: ink(0.25) }]),
    node('COMPONENT_SET', { name: 'Button', effects: [shadow(0, 4, 4, ink(0.25))] }),
    node('TEXT', { name: 'Rótulo del lienzo', effects: [shadow(0, 4, 4, ink(0.25))] }),
  ]);
  assert.deepEqual(said(await run()), []);
});

test('si un solo estilo del archivo tiene los mismos valores, se ofrece aplicarlo', async () => {
  reset();
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 3, ink(0.1))]);
  addEffectStyle('S2', 'elevation/md', [shadow(0, 8, 24, ink(0.12)), shadow(0, 2, 6, ink(0.08))]);
  const twin = card([shadow(0, 8, 24, ink(0.12)), shadow(0, 2, 6, ink(0.08))]);
  // En otro orden se pintan distinto: no es el mismo estilo.
  place([twin, card([shadow(0, 2, 6, ink(0.08)), shadow(0, 8, 24, ink(0.12))])]);
  const [first, second] = await run();
  assert.equal(first.message, '2 efectos sin estilo (Sombra 0 8 24 #000000 12%, Sombra 0 2 6 #000000 8%) (coincide con elevation/md)');
  assert.equal(first.fixTo, 'elevation/md');
  assert.deepEqual(first.fix, { kind: 'apply-style', field: 'effectStyleId', styleId: 'S2' });
  assert.equal(second.fix, undefined);
  assert.equal(fixApplied(twin, first.fix!), false);
  assert.equal(await applyFix(twin, first.fix!, await context()), true);
  assert.equal(twin.effectStyleId, 'S2');
  assert.equal(fixApplied(twin, first.fix!), true);
  assert.equal((await run()).length, 1);
});

test('que la sombra se pinte también detrás de la capa solo cuenta si la capa deja verlo', async () => {
  reset();
  // Así las crea un plugin; dibujadas a mano, no se pintan detrás.
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 3, ink(0.1), { showShadowBehindNode: true })]);
  const drawn = (props: Record<string, unknown>) => card([shadow(0, 1, 3, ink(0.1))], props);
  const glass = solid({ ...WHITE, a: 0.5 });
  place([drawn({ fills: [solid(WHITE)] }), drawn({}), drawn({ fills: [glass] }), drawn({ fills: [solid(WHITE)], strokes: [glass] })]);
  assert.deepEqual((await run()).map((f) => f.fixTo), ['elevation/sm', undefined, undefined, undefined]);
});

test('con dos estilos iguales no se elige ninguno, y uno de una biblioteca no se puede proponer', async () => {
  reset();
  addEffectStyle('S1', 'Elevation Light/3', [shadow(0, 1, 3, ink(0.3))]);
  addEffectStyle('S2', 'Elevation Dark/3', [shadow(0, 1, 3, ink(0.3))]);
  addEffectStyle('S3', 'library/md', [shadow(0, 2, 6, ink(0.3))], true);
  place([card([shadow(0, 1, 3, ink(0.3))]), card([shadow(0, 2, 6, ink(0.3))])]);
  const found = await run();
  assert.deepEqual(said(found), ['Sombra 0 1 3 #000000 30% sin estilo (2 estilos coinciden: Elevation Light/3 y Elevation Dark/3)', 'Sombra 0 2 6 #000000 30% sin estilo']);
  assert.deepEqual(found.map((f) => f.fix), [undefined, undefined]);
});

test('un estilo con variables coincide si en el modo de la capa vale lo mismo', async () => {
  reset();
  useVariables(
    [collection('CM', 'Mode', ['light', 'dark']), collection('CS', 'Shadow')],
    [color('VC', 'shadow/color', 'CM', { light: ink(0.1), dark: ink(0.6) }, ['EFFECT_COLOR']), float('VY', 'shadow/y', 'CS', { value: 4 }, ['EFFECT_FLOAT'])],
  );
  // Los números del estilo son los de cuando se creó: manda la variable.
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 12, ink(0.9), { boundVariables: { color: alias('VC'), offsetY: alias('VY') } })]);
  place([card([shadow(0, 4, 12, ink(0.1))]), card([shadow(0, 4, 12, ink(0.1))], { resolvedVariableModes: { CM: 'dark' } })]);
  assert.deepEqual((await run()).map((f) => f.fixTo), ['elevation/sm', undefined]);
});

test('aplicar el estilo se omite si la capa o el estilo cambiaron desde la auditoría', async () => {
  const hint: FixHint = { kind: 'apply-style', field: 'effectStyleId', styleId: 'S1' };
  const attempt = async (layer: any) => {
    const done = await applyFix(layer, hint, await context());
    assert.equal(done, layer.effectStyleId === 'S1');
    return done;
  };
  reset();
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 3, ink(0.1))]);
  assert.equal(await attempt(card([shadow(0, 1, 3, ink(0.1))])), true);
  assert.equal(await attempt(card([shadow(0, 2, 3, ink(0.1))])), false);
  assert.equal(await attempt(card([shadow(0, 1, 3, ink(0.1), { boundVariables: { color: alias('V') } })])), false);
  // Un efecto oculto se perdería al aplicarlo.
  assert.equal(await attempt(card([shadow(0, 1, 3, ink(0.1)), shadow(0, 9, 9, ink(0.1), { visible: false })])), false);
  const styled = card([shadow(0, 1, 3, ink(0.1))], { effectStyleId: 'S9' });
  assert.equal(await applyFix(styled, hint, await context()), false);
  assert.equal(styled.effectStyleId, 'S9');
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 3, ink(0.2))]);
  assert.equal(await attempt(card([shadow(0, 1, 3, ink(0.1))])), false);
  reset();
  assert.equal(await attempt(card([shadow(0, 1, 3, ink(0.1))])), false);
});

test('un estilo con una variable que no se puede resolver no se propone', async () => {
  reset();
  addDeleted(color('VC', 'shadow/color', 'gone', {}, ['EFFECT_COLOR']));
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 3, ink(0.1), { boundVariables: { color: alias('VC') } })]);
  place([card([shadow(0, 1, 3, ink(0.1))])]);
  assert.deepEqual((await run()).map((f) => [f.message, f.fix]), [['Sombra 0 1 3 #000000 10% sin estilo', undefined]]);
});

test('en una instancia cuenta solo la sombra que sobrescribe', async () => {
  reset();
  const main = node('COMPONENT', { id: '1:1', name: 'Card', effects: [shadow(0, 4, 4, ink(0.25))] }, [node('FRAME', { id: '1:2', name: 'Media' })]);
  place([main], library);
  const instance = (id: string, effects: any[], inner: any[], overrides: Array<[string, string[]]>) =>
    node('INSTANCE', { id, name: 'Card', main, effects, overrides: overrides.map(([layer, overriddenFields]) => ({ id: layer, overriddenFields })) }, [
      node('FRAME', { id: `I${id};1:2`, name: 'Media', effects: inner }),
    ]);
  place([
    instance('2:1', main.effects, [], []),
    // Figma la marca como sobrescrita, pero vale lo mismo que en el componente.
    instance('2:2', main.effects, [], [['2:2', ['effects']]]),
    instance('2:3', [shadow(0, 9, 9, ink(0.5))], [shadow(0, 1, 1, ink(0.5))], [['2:3', ['effects']], ['I2:3;1:2', ['effects']]]),
  ]);
  const found = await run();
  assert.deepEqual(found.map((f) => [f.nodeId, f.message]), [
    ['2:3', 'Sombra 0 9 9 #000000 50% sin estilo (override en instancia)'],
    ['I2:3;1:2', 'Sombra 0 1 1 #000000 50% sin estilo (override en instancia)'],
  ]);
});
