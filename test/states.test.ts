import { test } from 'node:test';
import assert from 'node:assert/strict';
import { context, node, page, place, reset } from './figma';
import { statesCheck } from '../src/checks/components';

/** Hallazgos de la regla de estados sobre un set con esos ejes de variante. */
async function states(name: string, axes: Record<string, string[]>) {
  reset();
  const definitions = Object.fromEntries(Object.entries(axes).map(([key, options]) => [key, { type: 'VARIANT', variantOptions: options }]));
  const set = node('COMPONENT_SET', { name, componentPropertyDefinitions: definitions });
  place([set]);
  const found = await statesCheck.run(set, await context(), page);
  return found?.map((f) => `[${f.severity}] ${f.message}`) ?? [];
}

test('un eje Status de negocio no pide estados de interacción', async () => {
  assert.deepEqual(await states('Badge', { Status: ['Success', 'Warning', 'Error'] }), []);
  assert.deepEqual(await states('Card/Flight', { Status: ['Published', 'Accepted', 'Confirmed'], Favorite: ['true', 'false'] }), []);
  assert.deepEqual(await states('Avatar', { Status: ['Online', 'Offline'] }), []);
});

test('Active y Desactivado no bastan para tomar un eje Status por uno de interacción', async () => {
  assert.deepEqual(await states('Tag', { Status: ['Active', 'Inactive'] }), []);
  assert.deepEqual(await states('Pill', { Status: ['Activo', 'Desactivado'] }), []);
});

test('un eje State pide los estados aunque no tenga ninguno de interacción', async () => {
  // Un desplegable es un control de selección, como un Select: no se le pide Pressed.
  assert.deepEqual(await states('Dropdown-trigger', { State: ['Open', 'Closed'] }), ['[warning] Faltan estados en State: Default, Hover, Focus, Disabled']);
  assert.deepEqual(await states('Card', { State: ['Default', 'Hover'] }), ['[warning] Faltan estados en State: Pressed, Focus, Disabled']);
});

test('un eje State que habla de otra cosa solo informa', async () => {
  // Una burbuja enviada o leída, o una cabecera con el menú abierto, no se pulsan (FlySplit y SDS, 01-01-2027).
  assert.deepEqual(await states('Chat/Bubble', { Author: ['Me', 'Them'], State: ['Sent', 'Read'] }), ['[info] Eje State sin estados de interacción; si se pulsa, faltan Hover, Pressed, Focus, Disabled']);
  assert.deepEqual(await states('Header', { Platform: ['Desktop', 'Mobile'], State: ['Open', 'Default'] }), ['[info] Eje State sin estados de interacción; si se pulsa, faltan Hover, Pressed, Focus, Disabled']);
  // Tampoco se le piden a cada combinación.
  assert.deepEqual(await combos('Banner', ['Size=md, State=Default', 'Size=md, State=Dismissed', 'Size=sm, State=Dismissed']), ['[info] Eje State sin estados de interacción; si se pulsa, faltan Hover, Pressed, Focus, Disabled']);
  // Lo que se puede elegir, o tiene un estado en otro eje, sí responde a quien lo usa.
  assert.deepEqual(await states('Card', { State: ['Default', 'Selected'] }), ['[warning] Faltan estados en State: Hover, Pressed, Focus, Disabled']);
  assert.deepEqual(await states('Row', { State: ['Default', 'Read'], Hover: ['true', 'false'] }), ['[warning] Faltan estados en State: Pressed, Focus, Disabled']);
});

test('con varios ejes manda el que tiene estados de interacción', async () => {
  assert.deepEqual(await states('Input', { Status: ['Default', 'Error', 'Success'], State: ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled'] }), []);
});

test('un componente con nombre interactivo y solo un eje Status sí se avisa', async () => {
  assert.deepEqual(await states('Button', { Status: ['Success', 'Error'] }), ['[warning] Faltan estados en Status: Default, Hover, Pressed, Focus, Disabled']);
});

test('un componente con nombre interactivo sin eje de estado sale como info', async () => {
  assert.deepEqual(await states('Button', { Size: ['sm', 'md'] }), ['[info] Componente interactivo sin eje de estado (State)']);
});

test('a los campos y controles de selección no se les pide Pressed; a lo que se pulsa, sí', async () => {
  const withoutPressed = ['Default', 'Hover', 'Focus', 'Disabled'];
  assert.deepEqual(await states('Input', { State: withoutPressed }), []);
  assert.deepEqual(await states('Forms/Checkbox', { State: withoutPressed, Checked: ['true', 'false'] }), []);
  assert.deepEqual(await states('Interruptor', { Estado: ['Por defecto', 'Hover', 'Foco', 'Deshabilitado'] }), []);
  // Un nombre de botón manda aunque diga también otra cosa.
  assert.deepEqual(await states('Toggle button', { State: withoutPressed }), ['[warning] Faltan estados en State: Pressed']);
  assert.deepEqual(await states('Chip', { State: withoutPressed }), ['[warning] Faltan estados en State: Pressed']);
  // A un campo le siguen faltando los suyos.
  assert.deepEqual(await states('Text field', { State: ['Default', 'Focus'] }), ['[warning] Faltan estados en State: Hover, Disabled']);
});

test('los estados se reconocen por sus sinónimos', async () => {
  assert.deepEqual(await states('Button', { State: ['Enabled', 'Hovered', 'Active', 'Focused', 'Disabled'] }), []);
});

test('los estados se reconocen en español, también en femenino', async () => {
  // Las pestañas de un sistema de pruebas: «Inactiva» es el reposo, y faltan los de interacción.
  assert.deepEqual(await states('BK / Carta / Pestaña', { Estado: ['Activa', 'Inactiva'] }), ['[warning] Faltan estados en Estado: Hover, Pressed, Focus, Disabled']);
  assert.deepEqual(await states('Botón', { Estado: ['Por defecto', 'Hover', 'Pulsada', 'Enfocada', 'Deshabilitada'] }), []);
});

/** Un set con las combinaciones que se le den; los ejes salen de los nombres de sus variantes. */
async function combos(name: string, variants: string[]) {
  reset();
  const axes: Record<string, Set<string>> = {};
  for (const variant of variants) for (const part of variant.split(', ')) (axes[part.split('=')[0]] ??= new Set()).add(part.split('=')[1]);
  const definitions = Object.fromEntries(Object.entries(axes).map(([key, options]) => [key, { type: 'VARIANT', variantOptions: [...options] }]));
  const set = node('COMPONENT_SET', { name, componentPropertyDefinitions: definitions }, variants.map((v) => node('COMPONENT', { name: v })));
  place([set]);
  const found = await statesCheck.run(set, await context(), page);
  return found?.map((f) => `[${f.severity}] ${f.message}`) ?? [];
}
const ALL = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled'];
const each = (prefix: string, states: string[]) => states.map((s) => `${prefix}, State=${s}`);

test('un tamaño al que le faltan estados se avisa aunque el set los tenga', async () => {
  assert.deepEqual(await combos('Button', [...each('Size=md', ALL), ...each('Size=sm', ALL)]), []);
  assert.deepEqual(await combos('Button', [...each('Size=md', ALL), 'Size=sm, State=Default']), [
    '[warning] A 1 de 2 combinaciones le faltan estados (Size=sm: Hover, Pressed, Focus, Disabled)',
  ]);
  assert.deepEqual(await combos('Button', [...each('Size=md, Icon=No', ALL), ...each('Size=md, Icon=Yes', ALL.slice(0, 4)), ...each('Size=sm, Icon=No', ALL.slice(0, 3))]), [
    '[warning] A 2 de 3 combinaciones les faltan estados (por ejemplo, Size=md, Icon=Yes: Disabled)',
  ]);
});

test('lo que le falta a todo el set se dice una vez, no por combinación', async () => {
  assert.deepEqual(await combos('Button', [...each('Size=md', ['Default', 'Hover']), ...each('Size=sm', ['Default', 'Hover'])]), ['[warning] Faltan estados en State: Pressed, Focus, Disabled']);
  assert.deepEqual(await combos('Button', [...each('Size=md', ['Default', 'Hover']), 'Size=sm, State=Default']), [
    '[warning] Faltan estados en State: Pressed, Focus, Disabled',
    '[warning] A 1 de 2 combinaciones le faltan estados (Size=sm: Hover)',
  ]);
});

test('una combinación deshabilitada, cargando o con error no pide los demás estados', async () => {
  assert.deepEqual(await combos('Button', [...each('Loading=False', ALL), 'Loading=True, State=Default']), []);
  assert.deepEqual(await combos('Input', [...each('Status=None', ALL), 'Status=Error, State=Default']), []);
  assert.deepEqual(await combos('Checkbox', [...each('Disabled=False', ['Default', 'Hover', 'Focus']), 'Disabled=True, State=Default']), []);
  // Seleccionado no los excluye, tampoco si se llama Active.
  assert.deepEqual(await combos('Tab', [...each('Active=False', ALL), 'Active=True, State=Default']), [
    '[warning] A 1 de 2 combinaciones le faltan estados (Active=True: Hover, Pressed, Focus, Disabled)',
  ]);
  assert.deepEqual(await combos('Chip', [...each('Selected=False', ALL), 'Selected=True, State=Default']), [
    '[warning] A 1 de 2 combinaciones le faltan estados (Selected=True: Hover, Pressed, Focus, Disabled)',
  ]);
});

test('Disabled=True/False es otra forma de tener el estado', async () => {
  const states4 = ['Default', 'Hover', 'Pressed', 'Focus'];
  const bool = ['True', 'False'];
  assert.deepEqual(await states('Button', { State: states4, Disabled: bool }), []);
  assert.deepEqual(await states('Button', { State: states4, isDisabled: bool }), []);
  assert.deepEqual(await states('Botón', { Estado: ['Por defecto', 'Hover', 'Pulsado', 'Foco'], 'Está deshabilitado': ['Sí', 'No'] }), []);
  // Sin eje de estado, se dice lo que falta.
  assert.deepEqual(await states('Button', { Size: ['sm', 'md'], Disabled: bool }), ['[warning] Faltan estados: Hover, Pressed, Focus']);
  assert.deepEqual(await states('Button', { Hover: bool, Pressed: bool, Focus: bool, Disabled: bool }), []);
  // Un eje sin el valor que lo activa no lo es, y Active suele ser la pestaña seleccionada.
  assert.deepEqual(await states('Button', { State: states4, Disabled: ['False'] }), ['[warning] Faltan estados en State: Disabled']);
  assert.deepEqual(await states('Tab', { State: ['Default', 'Hover', 'Focus', 'Disabled'], Active: bool }), ['[warning] Faltan estados en State: Pressed']);
});
