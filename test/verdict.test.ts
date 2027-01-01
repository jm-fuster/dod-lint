import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audit, node, page, place, reset, settings } from './figma';
import { runAudit } from '../src/audit';
import { ALL_CHECKS, changesAudit } from '../src/settings';
import type { CheckId, Settings } from '../src/types';
import { mergeFailed, verdictOf } from '../src/ui/verdict';

const only = (...ids: CheckId[]) => ({ enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, ids.includes(id)])) as Settings['enabled'] });

/** Una capa cuyos rellenos no se pueden leer: la regla de color falla en ella. */
function unreadable() {
  const box = node('FRAME', { name: 'Caja' });
  Object.defineProperty(box, 'fills', { get: () => { throw new Error('in get_fills'); } });
  return box;
}

test('una auditoría entera y sin hallazgos cumple', async () => {
  reset();
  place([node('FRAME', { name: 'Pantalla' })]);
  const result = await audit(only('color'));
  assert.deepEqual([result.findings.length, result.failed, result.unread], [0, {}, 0]);
  assert.equal(verdictOf(result), 'meets');
});

test('sin capas que mirar no se cumple nada', async () => {
  reset();
  assert.equal(verdictOf(await audit(only('color'))), 'nothing');
  place([node('FRAME', { name: 'Pantalla', visible: false })]);
  assert.equal(verdictOf(await audit(only('color'))), 'nothing');
  place([node('FRAME', { name: 'Ilustración', locked: true })]);
  assert.equal(verdictOf(await audit({ ...only('color'), skipLocked: true })), 'nothing');
});

test('una auditoría cancelada no cumple, aunque no haya encontrado nada', async () => {
  reset();
  place([node('FRAME', { name: 'Uno' }), node('FRAME', { name: 'Dos' })]);
  const result = await audit(only('color'), { yieldMs: 0, shouldStop: () => true });
  assert.equal(result.findings.length, 0);
  assert.equal(verdictOf(result), 'cancelled');
});

test('una regla que falla se cuenta, y entonces no se afirma que se cumpla', async () => {
  reset();
  place([node('FRAME', { name: 'Pantalla' }, [unreadable(), unreadable()])]);
  const result = await audit(only('color', 'states'));
  assert.deepEqual([result.findings.length, result.failed], [0, { color: 2 }]);
  assert.equal(verdictOf(result), 'incomplete');
});

test('una capa en la que no se puede entrar también se cuenta; una borrada mientras tanto, no', async () => {
  const broken = async (removed: boolean) => {
    reset();
    const frame = node('FRAME', { name: 'Pantalla', removed });
    Object.defineProperty(frame, 'children', { get: () => { throw new Error('in get_children'); } });
    place([frame]);
    return audit(only('states'));
  };
  const result = await broken(false);
  assert.equal(result.unread, 1);
  assert.equal(verdictOf(result), 'incomplete');
  assert.equal((await broken(true)).unread, 0);
});

test('si una regla se cortó en su tope, corregir lo que salió no es cumplir', () => {
  assert.equal(verdictOf({ scanned: 5000, truncated: ['color'], failed: {}, unread: 0 }), 'truncated');
});

test('al revisar de nuevo, los fallos no se suman a los de las mismas capas', () => {
  assert.deepEqual(mergeFailed({ color: 3 }, { color: 1, text: 2 }), { color: 3, text: 2 });
  assert.deepEqual(mergeFailed(undefined, undefined), {});
});

test('los resultados quedan viejos si cambian los ajustes, salvo el idioma', () => {
  const audited = settings();
  assert.equal(changesAudit(audited, settings({ language: 'en' })), false);
  assert.equal(changesAudit(audited, settings({ touchMin: 44 })), true);
  assert.equal(changesAudit(audited, settings(only('color'))), true);
  // Volver a dejarlos como estaban los pone al día.
  assert.equal(changesAudit(audited, settings({ touchMin: audited.touchMin })), false);
});

test('una selección vacía de capas auditables tampoco cumple', async () => {
  reset();
  place([node('FRAME', { name: '_borrador' })]);
  page.selection = page.children;
  assert.equal(verdictOf(await runAudit('selection', settings(only('color')), { lang: 'es' })), 'nothing');
});
