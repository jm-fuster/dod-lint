import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PANEL_LARGE, PANEL_SIZE, fitPanel, resizeByKey, toggledPanel } from '../src/panel';

// Cambiar el tamaño de la ventana sin arrastrar.

test('cada flecha mueve un lado, con Mayús más, y sin bajar del mínimo', () => {
  assert.deepEqual(resizeByKey(PANEL_SIZE, 'ArrowRight', false), { width: 460, height: 700 });
  assert.deepEqual(resizeByKey(PANEL_SIZE, 'ArrowUp', true), { width: 440, height: 620 });
  assert.deepEqual(resizeByKey({ width: 365, height: 400 }, 'ArrowLeft', false), { width: 360, height: 400 });
  assert.equal(resizeByKey(PANEL_SIZE, 'Enter', false), undefined);
  assert.deepEqual(fitPanel({ width: 100.4, height: 500.6 }), { width: 360, height: 501 });
});

test('al pulsar la esquina, la ventana crece, y otra vez vuelve a su tamaño', () => {
  assert.deepEqual(toggledPanel(PANEL_SIZE), PANEL_LARGE);
  assert.deepEqual(toggledPanel(PANEL_LARGE), PANEL_SIZE);
  assert.deepEqual(toggledPanel({ width: 360, height: 400 }), PANEL_LARGE);
});
