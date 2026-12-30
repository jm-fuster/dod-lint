import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audit, node, place, reset } from './figma';
import { isGenericLayer, isGenericProperty, isGenericValue } from '../src/names';
import { rowsOf } from '../src/rows';
import { ALL_CHECKS } from '../src/settings';
import type { Settings } from '../src/types';

const only = { enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, id === 'names'])) as Settings['enabled'] };
const found = async () => (await audit(only)).findings;
const lines = async () => (await found()).map((f) => `[${f.severity}] ${f.nodeName}: ${f.message}`);
const text = () => node('TEXT', { name: 'Label' });

test('es genérico el tipo con un número; lo demás dice algo', () => {
  for (const name of ['Frame 12', 'Frame12', 'Group 3', 'Component 1', 'Grupo 4', 'frame 1', 'フレーム 1']) assert.equal(isGenericLayer(name), true, name);
  for (const name of ['Frame', 'Group', 'Step 2', 'Row 3', 'Button 2', 'Frame 12 copy', 'price-group', 'Frame rate 60', 'Group A']) assert.equal(isGenericLayer(name), false, name);
  for (const name of ['Property 1', 'Property 12', 'Propiedad 2', 'Propriété 1', 'プロパティ1']) assert.equal(isGenericProperty(name), true, name);
  // Estos los pone alguien; un eje «Variant» es de los más usados.
  for (const name of ['Variant', 'Option 1', 'Show step 5', 'Property', 'Property type']) assert.equal(isGenericProperty(name), false, name);
  for (const name of ['Variant2', 'Variant 3', 'Variante 2', 'Frame 12']) assert.equal(isGenericValue(name), true, name);
  for (const name of ['1', 'Default', 'Variant A', 'H1', '2xl']) assert.equal(isGenericValue(name), false, name);
});

test('avisa del componente, de sus propiedades y de los valores de sus ejes', async () => {
  reset();
  place([
    node('COMPONENT_SET', {
      name: 'Button',
      componentPropertyDefinitions: {
        'Property 1': { type: 'VARIANT', variantOptions: ['Default', 'Variant2', 'Variant3'] },
        Size: { type: 'VARIANT', variantOptions: ['sm', 'Variant 4'] },
        'Property 2#12:3': { type: 'BOOLEAN' },
        'Show icon#12:4': { type: 'BOOLEAN' },
      },
    }, [node('COMPONENT', { name: 'Property 1=Default, Size=sm' })]),
    node('COMPONENT', { name: 'Forms/Component 4' }),
    node('COMPONENT', { name: 'Divider' }),
  ]);
  assert.deepEqual(await lines(), [
    '[warning] Button: Propiedades con un nombre genérico: Property 1, Property 2',
    '[warning] Button: 2 valores con un nombre genérico en Property 1: Variant2, Variant3',
    '[warning] Button: Valor con un nombre genérico en Size: Variant 4',
    '[warning] Forms/Component 4: Componente con un nombre genérico',
  ]);
});

test('un set con dos variantes iguales, del que Figma no da las propiedades, se lee por sus nombres', async () => {
  reset();
  const set = node('COMPONENT_SET', { name: 'Card' }, ['Propiedad 1=Predeterminada', 'Propiedad 1=Predeterminada', 'Propiedad 1=Variante2'].map((name) => node('COMPONENT', { name })));
  Object.defineProperty(set, 'componentPropertyDefinitions', { get: () => { throw new Error('Component set has existing errors'); } });
  place([set]);
  assert.deepEqual(await lines(), [
    '[warning] Card: Propiedad con un nombre genérico: Propiedad 1',
    '[warning] Card: Valor con un nombre genérico en Propiedad 1: Variante2',
  ]);
});

test('las capas solo cuentan dentro de un componente, como información, y no las de un dibujo ni las de una instancia', async () => {
  reset();
  const main = node('COMPONENT', { name: 'Badge' });
  place([
    node('FRAME', { name: 'Frame 1' }, [node('FRAME', { name: 'Frame 2' }, [text()])]),
    node('COMPONENT', { name: 'Card' }, [
      node('FRAME', { name: 'Frame 3' }, [node('FRAME', { name: 'Header' }, [text()])]),
      node('GROUP', { name: 'Group 4' }, [node('VECTOR', { name: 'Vector' })]),
      node('INSTANCE', { id: '2:1', name: 'Component 5', main }, [node('FRAME', { id: 'I2:1;1:2', name: 'Frame 6' }, [text()])]),
    ]),
  ]);
  assert.deepEqual(await lines(), ['[info] Frame 3: Capa con un nombre genérico']);
  assert.deepEqual((await audit({ ...only, includeInstanceInternals: true })).findings.map((f) => f.nodeName), ['Frame 3']);
});

test('la misma capa en todas las variantes es una fila, aunque cambie su número', async () => {
  reset();
  place([node('COMPONENT_SET', { name: 'Card' }, ['S', 'M'].map((v, i) => node('COMPONENT', { name: `Size=${v}` }, [node('FRAME', { name: `Frame ${10 + i}` }, [text()])])))]);
  const rows = rowsOf(await found());
  assert.deepEqual(rows.map((r) => [r.variants, r.nodeIds.length, r.finding.variantOf!.layerPath]), [[2, 2, 'Frame']]);
});
