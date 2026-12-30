import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowsOf } from '../src/rows';
import { isValue, linesOf, valuesOf } from '../src/ui/values';
import type { Row } from '../src/rows';
import type { Value } from '../src/ui/values';
import type { CheckId, Finding, Severity } from '../src/types';

let seq = 0;
const f = (message: string, extra: Partial<Finding> & { nodeId?: string } = {}) => {
  const nodeId = extra.nodeId ?? `n${++seq}`;
  const checkId: CheckId = extra.checkId ?? 'spacing';
  return { checkId, nodeId, message, severity: 'warning' as Severity, ignoreKey: `${checkId}|${nodeId}`, ...extra } as Finding;
};
const fix = { kind: 'bind-float', field: 'itemSpacing', variableId: 'V1', from: 8 } as const;
const closed = () => false;
const lines = (findings: Finding[], isOpen: (key: string) => boolean = closed, sizes = new Map<string, number>()) => {
  const rows = rowsOf(findings);
  return linesOf(rows, valuesOf(rows), isOpen, sizes);
};
const text = (list: Array<Value | Row>) => list.map((l) => (isValue(l) ? `${l.finding.message} ×${l.rows.length}` : l.finding.message));

test('un valor en tres capas o más va en una línea, de más a menos, y lo demás después y en su orden', () => {
  const list = lines([
    f('Gap 6 fuera de escala'),
    ...[1, 2, 3].map(() => f('Radio 6 fuera de escala')),
    f('Padding 10 fuera de escala'),
    ...[1, 2, 3, 4].map(() => f('Gap 8 sin token (existe space/2)', { fix })),
    f('Gap 6 fuera de escala'),
  ]);
  assert.deepEqual(text(list), ['Gap 8 sin token (existe space/2) ×4', 'Radio 6 fuera de escala ×3', 'Gap 6 fuera de escala', 'Padding 10 fuera de escala', 'Gap 6 fuera de escala']);
  const [gap] = list as [Value];
  // Se corrige, se selecciona y se ignora como una fila cualquiera.
  assert.equal(gap.fixes.length, 4);
  assert.equal(gap.nodeIds.length, 4);
  assert.equal(new Set(gap.findings.map((x) => x.ignoreKey)).size, 4);
});

test('las etiquetas de cada capa no separan un valor; lo que explica, la gravedad y la regla, sí', () => {
  const same = lines([f('Relleno #151515 sin token (coincide con ink)', { checkId: 'color' }), f('Relleno #151515 sin token (coincide con ink) (override en instancia)', { checkId: 'color' }), f('Relleno #151515 sin token (coincide con ink) (se repite en 3 instancias)', { checkId: 'color' })]);
  assert.equal(same.length, 1);
  assert.ok(isValue(same[0]));
  const apart = [f('Gap 8 sin token (existe space/2)'), f('Gap 8 sin token (existe gap/sm)'), f('Gap 8 sin token (existe space/2)', { severity: 'error' })];
  assert.equal(lines(apart).length, 3);
  assert.equal(valuesOf(rowsOf(apart)).length, 3);
  assert.equal(valuesOf(rowsOf([f('Relleno enlazado a gray/1 → text', { checkId: 'primitive' }), f('Relleno enlazado a gray/1 → icon', { checkId: 'primitive' })])).length, 2);
});

test('lo que se resuelve capa a capa no se junta aunque el mensaje sea el mismo', () => {
  const list = lines([1, 2, 3, 4].map(() => f('Sin descripción', { checkId: 'description' })));
  assert.equal(list.length, 4);
  assert.ok(!list.some(isValue));
});

test('al corregir de una en una, un valor abierto no se deshace ni cambia de sitio', () => {
  const eight = [1, 2, 3, 4].map(() => f('Gap 8 sin token'));
  const six = [1, 2, 3].map(() => f('Radio 6 fuera de escala'));
  const sizes = new Map<string, number>();
  const open = (lines([...six, ...eight], closed, sizes)[0] as Value).key;
  const isOpen = (key: string) => key === open;
  assert.deepEqual(text(lines([...six, ...eight.slice(2)], isOpen, sizes)), ['Gap 8 sin token ×2', 'Radio 6 fuera de escala ×3']);
  assert.deepEqual(text(lines([...six, ...eight.slice(3)], isOpen, sizes)), ['Gap 8 sin token ×1', 'Radio 6 fuera de escala ×3']);
  // Cerrado, con dos vuelve a sus filas.
  assert.deepEqual(text(lines([...six, ...eight.slice(2)], closed, sizes)), ['Radio 6 fuera de escala ×3', 'Gap 8 sin token', 'Gap 8 sin token']);
});

test('la misma capa en varias variantes cuenta como una fila, y sus capas van todas en el valor', () => {
  const variant = (i: number) => f('Radio 6 fuera de escala', { variantOf: { setId: 'S', setName: 'Button', variantId: `v${i}`, variants: 4, layerPath: 'Label' } });
  assert.ok(!lines([variant(1), variant(2), variant(3), f('Radio 6 fuera de escala')]).some(isValue));
  const [value] = lines([variant(1), variant(2), f('Radio 6 fuera de escala'), f('Radio 6 fuera de escala')]) as [Value];
  assert.equal(value.rows.length, 3);
  assert.equal(value.nodeIds.length, 4);
});

test('el mismo valor en dos listas a la vez tiene dos claves, para abrir solo una', () => {
  const rows = rowsOf([1, 2, 3].map(() => f('Gap 8 sin token')));
  assert.notEqual(valuesOf(rows)[0].key, valuesOf(rows, 'outside|')[0].key);
});
