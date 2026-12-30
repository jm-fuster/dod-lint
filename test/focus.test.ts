import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neighbours, selectorOf } from '../src/ui/focus';

// Dónde queda el foco al redibujar la lista.

test('un elemento se vuelve a encontrar por todos sus data-*: la clave distingue dos filas con la misma acción', () => {
  // Sin la clave, al corregir una fila el foco iba a la primera de la lista, y la lista con él.
  assert.equal(selectorOf({ action: 'ignore', key: 'color|1:2|Relleno' }), '[data-action="ignore"][data-key="color|1:2|Relleno"]');
  assert.equal(selectorOf({ action: 'all-checks', value: '0' }), '[data-action="all-checks"][data-value="0"]');
  assert.equal(selectorOf({}), undefined);
});

test('los nombres de capa con comillas, barras o saltos de línea no rompen el selector', () => {
  assert.equal(selectorOf({ key: 'Slot "A" \\ B\nC' }), '[data-key="Slot \\"A\\" \\\\ B\\a C"]');
});

test('si la fila ya no está, se sigue por las de después y, si no queda ninguna, por las de antes', () => {
  assert.deepEqual(neighbours(['a', 'b', 'c', 'd'], 1), ['c', 'd', 'a']);
  assert.deepEqual(neighbours(['a', 'b', 'c'], 2), ['b', 'a']);
  assert.deepEqual(neighbours(['a'], 0), []);
  assert.deepEqual(neighbours(['a', 'b'], -1), []);
});
