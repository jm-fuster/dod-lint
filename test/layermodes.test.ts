import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, addTextStyle, alias, audit, choicesOf, collection, color, context, float, node, page, place, reset, resolve, solid, string, useVariables } from './figma';
import type { Color } from './figma';
import { applyFix } from '../src/fixes';
import type { CheckId } from '../src/types';

// En qué modo se compara cada capa. Figma solo dice el de las colecciones que usa la capa o lo que lleva dentro: una escrita a
// mano, que es de las que hablan las reglas de tokens, no dice ninguno, aunque su pantalla esté en oscuro (medido el 01-01-2027).

const INK: Color = { r: 0.1, g: 0.1, b: 0.1, a: 1 };
const DARK = { explicitVariableModes: { S: 'dark' } };
const found = async (check: CheckId) => (await audit()).findings.filter((f) => f.checkId === check);

/** Dos textos que cambian con el tema: el que es tinta en claro es blanco en oscuro, y al revés. */
function themed() {
  reset();
  const primary = color('primary', 'text/primary', 'S', { light: alias('ink'), dark: alias('white') }, ['TEXT_FILL']);
  const inverse = color('inverse', 'text/inverse', 'S', { light: alias('white'), dark: alias('ink') }, ['TEXT_FILL']);
  useVariables([collection('P', 'Primitives', ['value'], true), collection('S', 'Semantic', ['light', 'dark'])], [color('ink', 'neutral/900', 'P', { value: INK }), color('white', 'neutral/0', 'P', { value: WHITE }), primary, inverse]);
}
const label = (fill: Color = INK, props: Record<string, unknown> = {}) => node('TEXT', { name: 'Label', fills: [solid(fill, props)] });
const screen = (name: string, kids: any[], props: Record<string, unknown> = {}) => node('FRAME', { name, ...props }, kids);

test('un color escrito a mano se compara en el modo de su pantalla, y al corregir varios a la vez ninguno cambia', async () => {
  themed();
  const layers = [label(), label(), label()];
  place([screen('Clara', [layers[0]]), screen('Oscura', [screen('Tarjeta', [layers[1]])], DARK), screen('Clara', [layers[2]])]);
  const colors = await found('color');
  assert.deepEqual(colors.map((f) => f.fixTo), ['text/primary', 'text/inverse', 'text/primary']);
  const ctx = await context();
  for (const [i, layer] of layers.entries()) {
    assert.equal(await applyFix(layer, colors[i].fix!, ctx), true);
    const v = (await ctx.getVariable(layer.fills[0].boundVariables.color.id))!;
    assert.deepEqual(resolve(v, layer).value, INK);
  }
});

test('una variable que ya no vale ese color en el modo de la pantalla no se enlaza', async () => {
  themed();
  const layers = [label(), label()];
  place([screen('Clara', [layers[0]]), screen('Oscura', [layers[1]], DARK)]);
  const ctx = await context();
  const [{ fix }] = await found('color');
  assert.deepEqual([await applyFix(layers[0], fix!, ctx), await applyFix(layers[1], fix!, ctx)], [true, false]);
});

test('el modo lo puede fijar la página, y manda el ancestro más cercano', async () => {
  themed();
  place([screen('Sin modo', [label()]), screen('Clara', [label()], { explicitVariableModes: { S: 'light' } })]);
  page.explicitVariableModes = { S: 'dark' };
  assert.deepEqual((await found('color')).map((f) => f.fixTo), ['text/inverse', 'text/primary']);
});

test('de una primitiva se pasa a la semántica que la usa en el modo de la pantalla', async () => {
  themed();
  const bound = () => label(INK, { boundVariables: { color: alias('ink') } });
  place([screen('Clara', [bound()]), screen('Oscura', [bound()], DARK)]);
  assert.deepEqual((await found('primitive')).map((f) => f.fixTo), ['text/primary', 'text/inverse']);
});

test('los colores para un contraste que no llega son los que llegan en el modo de la pantalla', async () => {
  themed();
  const grey: Color = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
  place([screen('Clara', [label(grey)], { fills: [solid(WHITE)] }), screen('Oscura', [label(grey)], { fills: [solid({ r: 0.2, g: 0.2, b: 0.2, a: 1 })], ...DARK })]);
  assert.deepEqual((await found('contrast')).map(choicesOf), [['text/primary · #1A1A1A · 17.49:1'], ['text/primary · #FFFFFF · 12.63:1']]);
});

test('un padding se compara con los pasos del modo de la pantalla', async () => {
  reset();
  useVariables([collection('S', 'Spacing', ['compact', 'dark'])], [float('sm', 'space/sm', 'S', { compact: 8, dark: 12 }, ['GAP']), float('md', 'space/md', 'S', { compact: 12, dark: 16 }, ['GAP'])]);
  const box = () => node('FRAME', { name: 'Caja', layoutMode: 'VERTICAL', itemSpacing: 12 }, [node('RECTANGLE'), node('RECTANGLE')]);
  place([screen('Compacta', [box()]), screen('Cómoda', [box()], DARK)]);
  assert.deepEqual((await found('spacing')).map((f) => f.fixTo), ['space/md', 'space/sm']);
});

test('un estilo con la fuente en una variable se compara con la fuente del modo de la pantalla', async () => {
  reset();
  useVariables([collection('S', 'Brand', ['base', 'dark'])], [string('family', 'text/family', 'S', { base: 'Inter', dark: 'Roboto Mono' }, ['FONT_FAMILY'])]);
  addTextStyle('Body', 'Body', { boundVariables: { fontFamily: alias('family') } });
  const typed = (family: string) => node('TEXT', { name: 'Label', fontName: { family, style: 'Regular' } });
  place([screen('Base', [typed('Inter')]), screen('Otra marca', [typed('Roboto Mono'), typed('Inter')], DARK)]);
  assert.deepEqual((await found('text')).map((f) => [f.message, f.fixTo]), [
    ['Inter Regular 14 sin estilo (coincide con Body)', 'Body'],
    ['Roboto Mono Regular 14 sin estilo (coincide con Body)', 'Body'],
    ['Inter Regular 14 sin estilo', undefined],
  ]);
});
