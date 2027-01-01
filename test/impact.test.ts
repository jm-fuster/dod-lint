import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLUE, GREY, WHITE, addDeleted, alias, audit, collection, color, library, node, place, reset, solid, useVariables, withTokens } from './figma';
import type { Color } from './figma';
import { rowsOf } from '../src/rows';
import { ALL_CHECKS } from '../src/settings';
import { detailOf, problemsOf, shareOf } from '../src/ui/impact';
import type { CheckId, Finding, Settings, Severity } from '../src/types';

let seq = 0;
const f = (message: string, extra: Partial<Finding> = {}) => {
  const nodeId = extra.nodeId ?? `n${++seq}`;
  const checkId: CheckId = extra.checkId ?? 'spacing';
  return { checkId, nodeId, message, severity: 'warning' as Severity, ignoreKey: `${checkId}|${nodeId}`, ...extra } as Finding;
};
const times = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const fix = { kind: 'bind-float', field: 'itemSpacing', variableId: 'V1', from: 8 } as const;
const list = (findings: Finding[], sizes = new Map<string, number>()) => problemsOf(findings, sizes).map((p) => `${p.nodeIds.length} ${p.said.title}`);

// ---------- La lista ----------

test('los problemas de todas las reglas van en una lista, de los que están en más capas a los que están en menos', () => {
  const findings = [
    ...times(2, () => f('Frame sin auto layout', { checkId: 'auto-layout' })),
    f('Gap 6 fuera de escala'),
    ...times(4, () => f('Sin descripción', { checkId: 'description' })),
    ...times(3, () => f('Radio 6 fuera de escala')),
  ];
  assert.deepEqual(list(findings), ['4 Sin descripción', '3 Radio 6 fuera de escala', '2 Frame sin auto layout', '1 Gap 6 fuera de escala']);
});

test('con las mismas capas, primero lo más grave y después lo que se corrige solo', () => {
  assert.deepEqual(
    list([f('Aviso'), f('Aviso a elegir', { choices: [{ fix, to: 'space/2' }] }), f('Aviso corregible', { fix }), f('Información', { severity: 'info' }), f('Error', { severity: 'error' }), f('Error corregible', { severity: 'error', fix })]),
    ['1 Error corregible', '1 Error', '1 Aviso corregible', '1 Aviso a elegir', '1 Aviso', '1 Información'],
  );
});

test('las etiquetas de cada capa no separan un problema; la gravedad, la regla y lo que explica, sí', () => {
  const color = (message: string) => f(message, { checkId: 'color' });
  assert.deepEqual(list([color('Relleno #151515 sin token'), color('Relleno #151515 sin token (override en instancia)'), color('Relleno #151515 sin token (se repite en 3 instancias)')]), ['3 Relleno #151515 sin token']);
  assert.equal(list([f('Gap 8 sin token (existe space/2)'), f('Gap 8 sin token (existe gap/sm)'), f('Gap 8 sin token (existe space/2)', { severity: 'error' }), f('Gap 8 sin token (existe space/2)', { checkId: 'broken' })]).length, 4);
});

test('una capa con el mismo problema en varios sitios sale una vez, con todas sus correcciones', () => {
  const corner = (nodeId: string, field: string) => f(`Variable borrada en ${field} (Radius/xl)`, { checkId: 'broken', nodeId, fix: { kind: 'unbind', field, variableId: 'V1' }, problem: { title: 'Variable borrada: Radius/xl', detail: field } });
  const [problem, ...rest] = problemsOf([corner('a', 'topLeftRadius'), corner('b', 'topLeftRadius'), corner('a', 'topRightRadius'), corner('a', 'topRightRadius')], new Map());
  assert.equal(rest.length, 0);
  assert.deepEqual(problem.nodeIds, ['a', 'b']);
  assert.equal(problem.fixes.length, 4);
  assert.deepEqual(problem.rows.map((r) => [r.nodeIds, detailOf(r.findings)]), [[['a'], 'topLeftRadius · topRightRadius'], [['b'], 'topLeftRadius']]);
});

test('la misma capa en varias variantes es una fila, y cada una cuenta', () => {
  const variant = (i: number, layerPath = 'Label') => f('Radio 6 fuera de escala', { variantOf: { setId: 'S', setName: 'Button', variantId: `v${i}`, variants: 4, layerPath } });
  const [problem] = problemsOf([variant(1), variant(2), variant(3), variant(1, 'Icon')], new Map());
  assert.deepEqual(problem.rows.map((r) => [r.variants, r.nodeIds.length]), [[3, 3], [1, 1]]);
  assert.equal(problem.nodeIds.length, 4);
});

test('las demás instancias con el mismo resultado también son capas, y cada una cuenta una vez', () => {
  assert.deepEqual(list([f('Contraste 2.10:1', { checkId: 'contrast', nodeId: 'a', alsoAt: ['b', 'c'] }), f('Contraste 2.10:1', { checkId: 'contrast', nodeId: 'c' }), f('Gap 6 fuera de escala'), f('Gap 6 fuera de escala')]), ['3 Contraste 2.10:1', '2 Gap 6 fuera de escala']);
});

test('si las capas no dicen todas lo mismo, el título es lo que tienen en común', () => {
  const states = (missing: string) => f(`Faltan estados en State: ${missing}`, { checkId: 'states', problem: { title: 'Faltan estados', detail: `State: ${missing}` } });
  const [apart] = problemsOf([states('Hover'), states('Hover, Focus')], new Map());
  assert.equal(apart.differ, true);
  assert.deepEqual(apart.said, { title: 'Faltan estados', notes: [] });
  assert.deepEqual(apart.rows.map((r) => detailOf(r.findings)), ['State: Hover', 'State: Hover, Focus']);
  // Si dicen todas lo mismo, el mensaje entero, que ya no hay que repetir en cada una.
  const [same] = problemsOf([states('Hover'), states('Hover')], new Map());
  assert.equal(same.differ, false);
  assert.equal(same.said.title, 'Faltan estados en State: Hover');
  const [plain] = problemsOf([f('Gap 6 fuera de escala (paso más cercano: 4, space/4)')], new Map());
  assert.deepEqual([plain.differ, plain.said.title, plain.said.notes], [false, 'Gap 6 fuera de escala', ['paso más cercano: 4, space/4']]);
});

test('al corregir sus capas de una en una, un problema no cambia de sitio', () => {
  const eight = times(4, () => f('Gap 8 sin token'));
  const six = times(3, () => f('Radio 6 fuera de escala'));
  const sizes = new Map<string, number>();
  assert.deepEqual(list([...six, ...eight], sizes), ['4 Gap 8 sin token', '3 Radio 6 fuera de escala']);
  assert.deepEqual(list([...six, ...eight.slice(3)], sizes), ['1 Gap 8 sin token', '3 Radio 6 fuera de escala']);
  // Con otra lista se vuelve a contar.
  assert.deepEqual(list([...six, ...eight.slice(3)]), ['3 Radio 6 fuera de escala', '1 Gap 8 sin token']);
});

test('cuánto reúnen los primeros se mide en hallazgos, no en capas', () => {
  const problems = problemsOf([...times(6, () => f('Gap 8 sin token')), ...times(3, () => f('Radio 6 fuera de escala', { nodeId: 'a' })), f('Gap 6 fuera de escala')], new Map());
  assert.deepEqual([1, 2, 10].map((n) => shareOf(problems, n)), [60, 90, 100]);
});

// ---------- Lo que dice cada regla ----------

const hex = (h: string): Color => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255, a: 1 });
const box = (width: number, height = width) => ({ width, height, absoluteBoundingBox: { x: 0, y: 0, width, height } });
const only = (rule: CheckId) => Object.fromEntries(ALL_CHECKS.map((id) => [id, id === rule])) as Settings['enabled'];

/** Los problemas que da una regla en unas capas: su título y lo propio de cada capa. */
async function caused(rule: CheckId, nodes: any[], overrides: Partial<Settings> = {}) {
  place(nodes);
  const { findings } = await audit({ enabled: only(rule), ...overrides }, withTokens);
  return problemsOf(findings, new Map()).map((p) => [p.said.title, ...p.rows.map((r) => detailOf(r.findings))]);
}

test('capas, color y texto: lo que cambia de una capa a otra no separa el problema', async () => {
  reset();
  const kids = (n: number) => times(n, () => node('TEXT'));
  assert.deepEqual(await caused('auto-layout', [node('FRAME', { layoutMode: 'VERTICAL' }, [node('FRAME', {}, kids(2)), node('FRAME', {}, kids(3)), node('GROUP', {}, kids(2)), node('GROUP', {}, kids(4))])]), [
    ['Frame sin auto layout', '', ''],
    ['Grupo: conviértelo en frame con auto layout', '', ''],
  ]);
  const gradient = (n: number) => node('RECTANGLE', { fills: [{ type: 'GRADIENT_LINEAR', visible: true, gradientStops: times(n, (i) => ({ position: i, color: BLUE })) }] });
  const segments = (n: number) => node('TEXT', { fills: (figma as any).mixed, segments: times(n, (i) => ({ fills: [solid(i ? BLUE : GREY)] })) });
  assert.deepEqual(await caused('color', [node('FRAME', {}, [gradient(2), gradient(3), segments(2), segments(3)])]), [
    ['Texto con segmentos de color literal', '', ''],
    ['Relleno degradado con paradas sin token', '', ''],
  ]);
  assert.deepEqual(await caused('placeholder', [node('COMPONENT', {}, [node('TEXT', { characters: 'Label' }), node('TEXT', { characters: 'Lorem ipsum' })])]), [['Contenido de relleno', '"Label"', '"Lorem ipsum"']]);
});

test('componentes: el problema es el mismo falte lo que falte, y cada uno dice lo suyo', async () => {
  reset();
  const set = (name: string, options: string[], kids: any[] = []) => node('COMPONENT_SET', { name, componentPropertyDefinitions: { State: { type: 'VARIANT', variantOptions: options } } }, kids);
  assert.deepEqual(await caused('states', [set('Button', ['Default', 'Hover', 'Pressed']), set('Tab', ['Default'])]), [['Faltan estados', 'State: Focus, Disabled', 'State: Hover, Pressed, Focus, Disabled']]);
  assert.deepEqual(await caused('touch', [node('COMPONENT', { name: 'Button', ...box(20) }), node('COMPONENT', { name: 'Icon button', ...box(16, 44) })]), [['Control por debajo de 24 px', '20 × 20 px', '16 × 44 px']]);
  // Con un mínimo de 44, a los tamaños pequeños se les piden 24: el problema no dice cuántos.
  assert.deepEqual(await caused('touch', [node('COMPONENT', { name: 'Button', ...box(40) }), node('COMPONENT', { name: 'Button sm', ...box(20) })], { touchMin: 44 }), [['Control por debajo de su tamaño mínimo', '40 × 40 px', '20 × 20 px']]);
  assert.deepEqual(await caused('names', ['Property 1', 'Property 2'].map((prop) => node('COMPONENT_SET', { name: 'Card', componentPropertyDefinitions: { [prop]: { type: 'VARIANT', variantOptions: ['a'] } } }))), [['Propiedad con un nombre genérico', 'Property 1', 'Property 2']]);
  assert.deepEqual(await caused('description', [node('COMPONENT', { description: 'Un botón' }), node('COMPONENT', { description: 'Botón' })]), [['Descripción demasiado corta', '', '']]);
  const texts = (n: number) => node('COMPONENT', { componentPropertyDefinitions: {} }, times(n, () => node('TEXT')));
  assert.deepEqual(await caused('props', [texts(1), texts(2)]), [['Tiene textos pero no expone ninguna propiedad de texto', '', '']]);
  const variant = (name: string) => node('COMPONENT', { name, ...box(100, 40) });
  assert.deepEqual(await caused('stacked', [set('Tag', [], [variant('A'), variant('B')]), set('Chip', [], [variant('C'), variant('D'), variant('E')])]), [['Variantes apiladas sobre otras', '2, por ejemplo «A» y «B»', '3, por ejemplo «C» y «D»']]);
  place([node('COMPONENT_SET', { name: 'Button' }, [node('COMPONENT', { id: '1:6', name: 'Size=Small' }), node('COMPONENT', { id: '1:7', name: 'Size=Large' })])], library);
  const detached = (componentId: string) => node('FRAME', { detachedInfo: { type: 'local', componentId } });
  assert.deepEqual(await caused('detached', [detached('1:6'), detached('1:7')]), [['Instancia desvinculada de «Button»: ya no recibe los cambios del componente', 'Size=Small', 'Size=Large']]);
});

test('slots: el problema no lleva el nombre del slot, que va en cada componente', async () => {
  reset();
  const withSlot = (name: string, def: Record<string, unknown>, slot: Record<string, unknown> | null = {}) =>
    node('COMPONENT', { componentPropertyDefinitions: { [`${name}#1:0`]: { type: 'SLOT', description: 'Filas', slotSettings: { minChildren: null, maxChildren: null }, preferredValues: [], ...def } } }, slot ? [node('SLOT', { name, layoutMode: 'VERTICAL', componentPropertyReferences: { slotContentId: `${name}#1:0` }, limitViolations: [], ...slot })] : []);
  assert.deepEqual(await caused('slots', [withSlot('Content', { description: '' }), withSlot('Footer', { description: '' })]), [['Slot sin descripción: explica qué contenido admite', 'Content', 'Footer']]);
  assert.deepEqual(await caused('slots', [withSlot('Content', {}, null), withSlot('Footer', {}, null)]), [['Propiedad de slot sin capa: no hace nada', 'Content', 'Footer']]);
  assert.deepEqual(await caused('slots', [withSlot('Content', {}, { layoutMode: 'NONE' }), withSlot('Footer', {}, { layoutMode: 'NONE' })]), [['Slot sin auto layout: lo que se inserte no se ordena solo', 'Content', 'Footer']]);
});

test('referencias rotas: el problema es la variable, en los campos que sean', async () => {
  reset();
  useVariables([collection('C', 'Color')], []);
  for (const [id, name] of [['old', 'color/old'], ['other', 'color/other']]) addDeleted(color(id, name, 'C', { value: WHITE }));
  const frame = (fields: Record<string, string>, fill?: string) => node('FRAME', { boundVariables: Object.fromEntries(Object.entries(fields).map(([field, id]) => [field, alias(id)])), fills: fill ? [solid(WHITE, { boundVariables: { color: alias(fill) } })] : [] });
  assert.deepEqual(await caused('broken', [frame({ paddingLeft: 'old', paddingRight: 'old' }), frame({}, 'old'), frame({ itemSpacing: 'other' })]), [
    ['Variable borrada: color/old', 'paddingLeft · paddingRight', 'fills[0]'],
    ['Variable borrada en itemSpacing', 'itemSpacing'],
  ]);
});

test('contraste: los mismos dos colores son un problema, sea cual sea el modo, el tamaño y la capa del fondo', async () => {
  reset();
  useVariables([collection('S', 'Semantic', ['Claro', 'Oscuro'])], [color('muted', 'text/muted', 'S', { Claro: hex('#949494'), Oscuro: hex('#949494') }), color('bg', 'bg/surface', 'S', { Claro: WHITE, Oscuro: hex('#1F1F1F') })]);
  const surface = { fills: [solid(WHITE, { boundVariables: { color: alias('bg') } })], ...box(320, 200) };
  const text = (fontSize: number) => node('TEXT', { fontSize, fills: [solid(hex('#949494'), { boundVariables: { color: alias('muted') } })] });
  // Dentro de un componente se mira cada modo, y el mensaje dice en cuál falla; en una pantalla, no.
  assert.deepEqual(await caused('contrast', [node('COMPONENT', { name: 'Card', ...surface }, [text(14)]), node('FRAME', { name: 'Pantalla', ...surface }, [text(16)])]), [
    ['Contraste 3.03:1, mínimo 4.5:1 sobre #FFFFFF', '14 px sobre Card en Claro', '16 px sobre Pantalla'],
  ]);
  const icon = () => node('INSTANCE', { name: 'icon', ...box(24) }, [node('VECTOR', { ...box(16), fills: [solid(hex('#E5A02A'))] })]);
  const white = { fills: [solid(WHITE)], ...box(320, 200) };
  assert.deepEqual(await caused('graphics', [node('COMPONENT', { name: 'Card', ...white }, [icon()]), node('COMPONENT', { name: 'Panel', ...white }, [icon()])]), [
    ['Contraste del icono 2.24:1, mínimo 3:1 sobre #FFFFFF', 'sobre Card', 'sobre Panel'],
  ]);
});
