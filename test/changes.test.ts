import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alias, node, solid } from './figma';
import { OwnChanges, SelectedComponents } from '../src/changes';

const change = (origin: 'LOCAL' | 'REMOTE', properties: string[]) => (...ids: string[]) => ids.map((id) => ({ id, origin, properties }));
const local = change('LOCAL', ['fills']);
const remote = change('REMOTE', ['fills']);
const moved = change('LOCAL', ['relativeTransform', 'y']);

test('el aviso de lo que ha corregido el plugin no cuenta, llegue cuando llegue, ni lo que se mueve de rebote', () => {
  const own = new OwnChanges();
  own.expect('a', 'b');
  assert.deepEqual(own.others([...local('b'), ...moved('hermana', 'marco')]), []);
  // Corregir y deshacer antes de que Figma avise llegan en el mismo aviso.
  own.expect('a');
  own.expect('a', 'b');
  assert.deepEqual(own.others(local('a', 'b')), []);
});

test('después de ese aviso, un cambio en la misma capa ya es de otro', () => {
  const own = new OwnChanges();
  own.expect('a');
  own.others(local('a'));
  assert.deepEqual(own.others(local('a')), local('a'));
});

test('un aviso sin nada de lo corregido cuenta entero, y ya no se espera el del plugin', () => {
  const own = new OwnChanges();
  // Lo que se corrige en un componente no llega nunca.
  own.expect('componente');
  assert.deepEqual(own.others(local('x')), local('x'));
  assert.deepEqual(own.others(local('componente')), local('componente'));
});

test('lo que has cambiado tú u otra persona cuenta aunque venga con lo del plugin', () => {
  const own = new OwnChanges();
  own.expect('a');
  assert.deepEqual(own.others([...local('a'), ...local('x'), ...moved('hermana')]), local('x'));
  own.expect('a');
  assert.deepEqual(own.others([...local('a'), ...remote('a')]), remote('a'));
  // Una capa nueva no trae propiedades.
  own.expect('a');
  const created = [{ id: 'nueva', origin: 'LOCAL' as const }];
  assert.deepEqual(own.others([...local('a'), ...created]), created);
});

test('si el plugin no ha cambiado nada, mover una capa cuenta', () => {
  assert.deepEqual(new OwnChanges().others(moved('x')), moved('x'));
});

test('tras olvidar, cuenta también lo que se había corregido', () => {
  const own = new OwnChanges();
  own.expect('a');
  own.forget();
  assert.deepEqual(own.others(local('a')), local('a'));
});

test('cambiar a mano un componente seleccionado se nota, y sin cambios no', () => {
  const card = node('COMPONENT', { name: 'Card', paddingLeft: 14, fills: [solid({ r: 1, g: 1, b: 1, a: 1 })] });
  const selected = new SelectedComponents();
  const edits: Array<() => void> = [
    () => (card.paddingLeft = 16),
    // El gap en automático deja el número como estaba.
    () => (card.primaryAxisAlignItems = 'SPACE_BETWEEN'),
    () => (card.boundVariables = { paddingLeft: alias('V16') }),
    () => (card.fills = [solid({ r: 0, g: 0, b: 1, a: 1 })]),
    () => (card.description = 'Una tarjeta'),
    () => (card.name = 'Tarjeta'),
    () => (card.locked = true),
    () => (card.removed = true),
  ];
  for (const edit of edits) {
    selected.take([card]);
    assert.equal(selected.changed(), false);
    edit();
    assert.equal(selected.changed(), true);
  }
  // Con otra selección se deja de mirar.
  selected.take([]);
  assert.equal(selected.changed(), false);
});

test('de un set se miran también sus variantes: una nueva o con otro nombre', () => {
  const [on, off] = [node('COMPONENT', { name: 'State=On' }), node('COMPONENT', { name: 'State=Off' })];
  const set = node('COMPONENT_SET', { name: 'Switch' }, [on, off]);
  const selected = new SelectedComponents();
  selected.take([set]);
  off.name = 'State=Disabled';
  assert.equal(selected.changed(), true);
  selected.take([set]);
  set.children.push(node('COMPONENT', { name: 'State=Hover' }));
  assert.equal(selected.changed(), true);
});

test('solo se miran componentes y sets, y una propiedad que Figma no deja leer no lo impide', () => {
  const frame = node('FRAME', { paddingLeft: 14 });
  const variant = node('COMPONENT', { name: 'State=On', itemSpacing: 8 });
  Object.defineProperty(variant, 'componentPropertyDefinitions', {
    get() {
      throw new Error('Can only get component property definitions of a component set or non-variant component');
    },
  });
  const selected = new SelectedComponents();
  selected.take([frame, variant]);
  frame.paddingLeft = 16;
  assert.equal(selected.changed(), false);
  variant.itemSpacing = 12;
  assert.equal(selected.changed(), true);
});
