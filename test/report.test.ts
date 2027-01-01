import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportLines } from '../src/ui/report';
import type { Finding, FixHint } from '../src/types';

let seq = 0;
const fix = { kind: 'bind-float', field: 'itemSpacing', variableId: 'V1', from: 8 } as FixHint;
const f = (message: string, nodeName: string, extra: Partial<Finding> = {}) =>
  ({ checkId: 'spacing', nodeId: `n${++seq}`, nodeName, path: 'Cards / Plant card', pageId: '0:1', pageName: 'Components', message, severity: 'warning', ...extra }) as Finding;
const times = (n: number, make: (i: number) => Finding) => Array.from({ length: n }, (_, i) => make(i));

test('un valor en varias capas es una línea con las capas debajo, y lo demás sale capa a capa', () => {
  const list = [
    f('Padding 10 fuera de escala (paso más cercano: 12, space/3)', 'Media', { severity: 'error', path: '' }),
    ...times(3, (i) => f(`Gap 8 sin token (existe space/2)${i ? '' : ' (override en instancia)'}`, `Fila ${i + 1}`, { fix })),
    f('Radio 6 fuera de escala', 'Card'),
  ];
  assert.deepEqual(reportLines(list, 'es'), [
    '- [Aviso] Gap 8 sin token (existe space/2) · 3 capas _(corregible)_',
    '  - Cards / Plant card / **Fila 1** · override',
    '  - Cards / Plant card / **Fila 2**',
    '  - Cards / Plant card / **Fila 3**',
    '- [Error] **Media**: Padding 10 fuera de escala (paso más cercano: 12, space/3)',
    '- [Aviso] Cards / Plant card / **Card**: Radio 6 fuera de escala',
    '',
  ]);
});

test('de un valor en muchas capas se nombran unas pocas y se cuentan las demás, y las que se pueden corregir', () => {
  const list = times(1200, (i) => f('Fill #FFFFFF bound to the primitive white → surface/default', `Layer ${i + 1}`, { checkId: 'primitive', ...(i < 2 ? {} : { fix }) }));
  const lines = reportLines(list, 'en');
  assert.deepEqual([lines[0], lines[5], lines[6], lines.length], [
    '- [Warning] Fill #FFFFFF bound to the primitive white → surface/default · 1,200 layers _(1,198 fixable)_',
    '  - Cards / Plant card / **Layer 5**',
    '  - … and 1,195 more layers',
    8,
  ]);
});

test('lo que tiene varias salidas dice que hay que elegir', () => {
  const choices = [{ fix, to: 'space/2' }, { fix, to: 'gap/sm' }];
  const list = [...times(3, (i) => f('Gap 8 sin token', `Fila ${i + 1}`, { choices })), f('Gap 6 fuera de escala', 'Card', { choices }), f('Gap 5 fuera de escala', 'Card')];
  const lines = reportLines(list, 'es');
  assert.deepEqual([lines[0], ...lines.slice(4)], [
    '- [Aviso] Gap 8 sin token · 3 capas _(corrección a elegir)_',
    '- [Aviso] Cards / Plant card / **Card**: Gap 6 fuera de escala _(corrección a elegir)_',
    '- [Aviso] Cards / Plant card / **Card**: Gap 5 fuera de escala',
    '',
  ]);
  assert.match(reportLines([f('Gap 6 is off the scale', 'Card', { choices })], 'en')[0], / _\(choose the fix\)_$/);
});

test('la misma capa en varias variantes es una fila, y sus capas cuentan todas en el valor', () => {
  const inSet = (variant: number, layerPath: string) => ({ variantOf: { setId: 's', setName: 'Forms/Button', variantId: `v${variant}`, variants: 36, layerPath } });
  const list = [
    ...times(18, (i) => f('Gap 4 sin token', 'Label', inSet(i, 'Row / Label'))),
    ...times(2, (i) => f('Gap 6 sin token', 'Size=S', inSet(i, ''))),
    ...times(2, () => f('Radio 6 sin token', 'Icon', { nodeId: 'same' })),
  ];
  assert.deepEqual(reportLines(list, 'es'), [
    '- [Aviso] 18 de 36 variantes · Forms/Button / Row / **Label**: Gap 4 sin token',
    '- [Aviso] 2 de 36 variantes · **Forms/Button**: Gap 6 sin token',
    '- [Aviso] Cards / Plant card / **Icon** ×2: Radio 6 sin token',
    '',
  ]);
  const value = reportLines([...times(18, (i) => f('Gap 4 sin token', 'Label', inSet(i, 'Label'))), ...times(8, (i) => f('Gap 4 sin token', `Fila ${i}`))], 'es');
  assert.deepEqual([value[0], value[1], value[6]], ['- [Aviso] Gap 4 sin token · 26 capas', '  - 18 de 36 variantes · Forms/Button / **Label**', '  - … y 4 capas más']);
});

test('con varias páginas, el valor dice cuántas capas hay en cada una, de más a menos; lo suelto va por página', () => {
  const on = (page: number) => ({ pageId: `0:${page}`, pageName: `Página ${page}` });
  const list = [f('Gap 6 sin token', 'A', on(1)), ...[1, 2, 2].map((page) => f('Gap 8 sin token', 'Fila', on(page))), f('Gap 10 sin token', 'B', on(2)), f('Gap 12 sin token', 'C', on(1))];
  assert.deepEqual(reportLines(list, 'es'), [
    '- [Aviso] Gap 8 sin token · 3 capas en 2 páginas',
    '  - Página 2: 2 capas, p. ej. Cards / Plant card / **Fila**',
    '  - Página 1: Cards / Plant card / **Fila**',
    '',
    '**Página 1**',
    '- [Aviso] Cards / Plant card / **A**: Gap 6 sin token',
    '- [Aviso] Cards / Plant card / **C**: Gap 12 sin token',
    '',
    '**Página 2**',
    '- [Aviso] Cards / Plant card / **B**: Gap 10 sin token',
    '',
  ]);
});

test('de un valor en muchas páginas se nombran las que más tienen, y uno que está en una sola dice cuál es', () => {
  const on = (page: number) => ({ pageId: `0:${page}`, pageName: `Page ${page}` });
  const list = [...[1, 2, 3, 4, 5, 6, 7].flatMap((page) => times(page, () => f('Gap 8 is hard-coded', 'Row', on(page)))), ...times(3, () => f('Gap 6 is hard-coded', 'Row', on(2)))];
  const lines = reportLines(list, 'en');
  assert.deepEqual(lines.slice(0, 8), [
    '- [Warning] Gap 8 is hard-coded · 28 layers on 7 pages',
    '  - Page 7: 7 layers, e.g. Cards / Plant card / **Row**',
    '  - Page 6: 6 layers, e.g. Cards / Plant card / **Row**',
    '  - Page 5: 5 layers, e.g. Cards / Plant card / **Row**',
    '  - Page 4: 4 layers, e.g. Cards / Plant card / **Row**',
    '  - Page 3: 3 layers, e.g. Cards / Plant card / **Row**',
    '  - … and 3 more layers on 2 other pages',
    '- [Warning] Gap 6 is hard-coded · 3 layers on Page 2',
  ]);
  assert.equal(reportLines(list.filter((x) => x.pageId !== '0:1'), 'es')[6], '  - … y 2 capas más en otra página');
});

test('las aclaraciones van en un paréntesis y las etiquetas aparte, también en las filas sueltas', () => {
  const list = [
    f('Variable eliminada en itemSpacing (se llamaba space/2) (usada en 3 capas) (override en instancia)', 'Name', { checkId: 'broken' }),
    f('Relleno enlazado a la primitiva green/700 → text/plant (se repite en 3 instancias)', 'Price', { checkId: 'primitive', fix }),
    f('Contraste 1.60:1, mínimo 4.5:1 para 14 px sobre Card (#194A22)', 'Label', { checkId: 'contrast', severity: 'error' }),
  ];
  assert.deepEqual(reportLines(list, 'es'), [
    '- [Aviso] Cards / Plant card / **Name**: Variable eliminada en itemSpacing (se llamaba space/2 · usada en 3 capas) · override',
    '- [Aviso] Cards / Plant card / **Price**: Relleno enlazado a la primitiva green/700 → text/plant · en 3 instancias _(corregible)_',
    '- [Error] Cards / Plant card / **Label**: Contraste 1.60:1, mínimo 4.5:1 para 14 px sobre Card (#194A22)',
    '',
  ]);
});

test('las filas sueltas se cortan en 300 y se dice cuántas faltan', () => {
  const lines = reportLines(times(1401, (i) => f('Sin descripción', `Card ${i}`, { checkId: 'description' })), 'es');
  assert.equal(lines.length, 302);
  assert.equal(lines[300], '- … y 1101 más');
});
