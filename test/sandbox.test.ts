// El sandbox entero, con el Figma simulado: lo que contesta al panel y en qué orden, cuando algo llega mientras hace otra cosa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, collection, color, node, page, place, reset, solid, useVariables } from './figma';
import type { Color } from './figma';
import { recheckTargets } from '../src/recheck';
import type { CodeToUI, Finding, UIToCode } from '../src/types';

const sent: CodeToUI[] = [];
let everySecond = () => {};
const on = () => {};
Object.assign(page, { on, off: on });
Object.assign(globalThis, { __html__: '', setInterval: (job: () => void) => ((everySecond = job), 0) });
Object.assign(figma, {
  on,
  showUI: on,
  notify: on,
  commitUndo: on,
  triggerUndo: on,
  ui: {
    // Como el panel: contesta a cada pausa, y no enseguida.
    postMessage: (msg: CodeToUI) => (msg.type === 'pause' ? void setTimeout(() => send({ type: 'resume', id: msg.id })) : sent.push(msg)),
  },
});
const send = (msg: UIToCode) => (figma.ui.onmessage as unknown as (msg: UIToCode) => Promise<void>)(msg);
/** Lo que ha contestado desde la última vez, de esos tipos. */
const answers = <T extends CodeToUI['type']>(...types: T[]) => sent.splice(0).filter((msg): msg is Extract<CodeToUI, { type: T }> => types.includes(msg.type as T));
await import('../src/code');

const grey = (hex: string): Color => ({ r: parseInt(hex, 16) / 255, g: parseInt(hex, 16) / 255, b: parseInt(hex, 16) / 255, a: 1 });
/** Un texto gris sobre blanco que no llega, con una variable que sí, auditado. */
async function audited(): Promise<{ text: any; findings: Finding[] }> {
  reset();
  useVariables([collection('S', 'Semantic')], [color('secondary', 'text/secondary', 'S', { value: grey('5C') }, ['TEXT_FILL'])]);
  const text = node('TEXT', { name: 'Label', characters: 'Hola', fontSize: 14, fontWeight: 400, fills: [solid(grey('8A'))] });
  place([node('FRAME', { name: 'Pantalla', fills: [solid(WHITE)] }, [text])]);
  await send({ type: 'audit', scope: 'page' });
  return { text, findings: answers('results')[0].findings.filter((f) => f.nodeId === text.id) };
}
const after = (findings: Finding[]): UIToCode => ({ type: 'recheck', targets: recheckTargets(findings), components: [], after: 'fix' });

test('al elegir un color, la capa cambia y se vuelve a mirar sola', async () => {
  const { text, findings } = await audited();
  const contrast = findings.find((f) => f.checkId === 'contrast')!;
  await send({ type: 'fix', checkId: 'contrast', items: [{ nodeId: text.id, fix: contrast.choices![0].fix }] });
  const [fixed] = answers('fixed');
  assert.deepEqual([fixed.fixed.length, fixed.skipped, text.fills[0].boundVariables.color.id], [1, 0, 'secondary']);
  await send(after(findings));
  const [again] = answers('rechecked');
  assert.deepEqual([again.after, again.targets, again.findings.filter((f) => ['color', 'contrast'].includes(f.checkId))], ['fix', [{ nodeId: text.id }], []]);
});

test('«Deshacer» para lo que se esté volviendo a mirar: ya no hace falta', async () => {
  const { text, findings } = await audited();
  await send({ type: 'fix', checkId: 'color', items: [{ nodeId: text.id, fix: findings.find((f) => f.checkId === 'contrast')!.choices![0].fix }] });
  const [{ undoId }] = answers('fixed');
  await Promise.all([send(after(findings)), send({ type: 'undo', id: undoId! })]);
  assert.deepEqual(answers('rechecked', 'undone').map((msg) => [msg.type, 'cancelled' in msg && msg.cancelled]), [['rechecked', true], ['undone', false]]);
});

test('«Cancelar» también vale para la auditoría que espera a que acabe lo anterior', async () => {
  const { findings } = await audited();
  // Se acaba de corregir y se están mirando esas capas; se pide otra auditoría y se cancela antes de que empiece.
  await Promise.all([send(after(findings)), send({ type: 'audit', scope: 'page' }), send({ type: 'cancel' })]);
  assert.deepEqual(answers('results').map((r) => [r.cancelled, r.scanned]), [[true, 0]]);
  // Cancelar una no cancela la siguiente.
  await send({ type: 'audit', scope: 'page' });
  assert.deepEqual(answers('results').map((r) => r.cancelled), [false]);
});

test('lo que cambie en otra capa mientras se miran las corregidas sigue dejando vieja la lista', async () => {
  const { findings } = await audited();
  const card = node('COMPONENT', { name: 'Card' });
  place([card]);
  page.selection = [card];
  await send({ type: 'audit', scope: 'page' });
  answers('results');
  const looking = send(after(findings));
  card.name = 'Tarjeta';
  await looking;
  // Un poco después: lo que cambia justo al corregir es del propio plugin y no cuenta.
  const { now } = Date;
  Date.now = () => now() + 5_000;
  everySecond();
  Date.now = now;
  assert.deepEqual(answers('rechecked', 'stale').map((msg) => msg.type), ['rechecked', 'stale']);
});

test('si falla la revisión que nadie ha pedido, se ofrece actualizar la lista en vez de dar un error', async () => {
  const { findings } = await audited();
  const { getLocalVariablesAsync } = figma.variables;
  const { error } = console;
  console.error = () => {};
  figma.variables.getLocalVariablesAsync = async () => {
    throw new Error('Figma no contesta');
  };
  try {
    await send(after(findings));
    assert.deepEqual(answers('error', 'rechecked', 'stale').map((msg) => [msg.type, 'cancelled' in msg && msg.cancelled]), [['rechecked', true], ['stale', false]]);
    // La que se pide con el botón sí lo dice.
    await send({ type: 'recheck', targets: recheckTargets(findings), components: [] });
    assert.deepEqual(answers('error', 'stale').map((msg) => msg.type), ['error']);
  } finally {
    figma.variables.getLocalVariablesAsync = getLocalVariablesAsync;
    console.error = error;
  }
});
