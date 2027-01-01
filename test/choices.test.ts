// Un hallazgo con varias salidas posibles las lleva todas, para que elija quien corrige.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLUE, WHITE, addEffectStyle, addTextStyle, alias, audit, choicesOf, collection, color, context, float, library, node, page, place, reset, settings, shadow, solid, useVariables, withTokens } from './figma';
import type { Color } from './figma';
import { runAudit } from '../src/audit';
import { applyFix, fixApplied } from '../src/fixes';
import { ALL_CHECKS } from '../src/settings';
import { canFix, fixedBy, optionsOf } from '../src/ui/choices';
import { mergeRechecked, targetsAfterFix } from '../src/recheck';
import type { CheckId, Choice, Finding, FixHint, Settings } from '../src/types';

/** Los hallazgos de una regla en unas capas, dentro de un frame: un texto suelto en la página es un rótulo del lienzo. */
async function run(id: CheckId, layers: any[], overrides: Partial<Settings> = {}): Promise<Finding[]> {
  place([node('FRAME', { name: 'Pantalla' }, layers)]);
  const only = { enabled: Object.fromEntries(ALL_CHECKS.map((c) => [c, c === id])) as any };
  return (await audit({ ...only, ...overrides }, withTokens)).findings;
}
const apply = async (layer: any, f: Finding, at: number) => applyFix(layer, f.choices![at].fix, await context());

// ---------- Espaciado y radio ----------

/** Variables de espaciado o de radio con esos nombres y valores. */
function steps(scope: 'GAP' | 'CORNER_RADIUS', values: Record<string, number>) {
  reset();
  useVariables([collection('S', 'Dimensions')], Object.entries(values).map(([name, value]) => float(name, name, 'S', { value }, [scope])));
}
const box = (props: Record<string, unknown>) => node('FRAME', { name: 'Caja', layoutMode: 'VERTICAL', ...props });
const rounded = (width: number, height: number, radius: number) =>
  node('FRAME', { name: 'Caja', width, height, cornerRadius: radius, topLeftRadius: radius, topRightRadius: radius, bottomLeftRadius: radius, bottomRightRadius: radius });

test('con varias variables del mismo valor se elige una, y enlazarla no cambia la medida', async () => {
  steps('GAP', { 'space/16': 16, 'layout/gutter': 16 });
  const layer = box({ paddingLeft: 16, paddingRight: 16 });
  const [found] = await run('spacing', [layer]);
  assert.deepEqual([found.fix, choicesOf(found)], [undefined, ['space/16', 'layout/gutter']]);
  assert.equal(await apply(layer, found, 1), true);
  assert.deepEqual([layer.paddingLeft, layer.boundVariables.paddingLeft.id, layer.boundVariables.paddingRight.id], [16, 'layout/gutter', 'layout/gutter']);
  assert.equal(fixApplied(layer, found.choices![1].fix), true);
  assert.equal(fixApplied(layer, found.choices![0].fix), false);
});

test('fuera de la escala se elige entre los pasos de los dos lados, el más cercano primero', async () => {
  steps('GAP', { 'space/16': 16, 'space/4': 4, 'space/8': 8, 'layout/gutter': 8 });
  const layers = [9, 13, 12, 2, 40].map((paddingLeft) => box({ paddingLeft }));
  const found = await run('spacing', layers);
  assert.deepEqual(found.map(choicesOf), [
    ['space/8 · 8', 'layout/gutter · 8', 'space/16 · 16'],
    ['space/16 · 16', 'space/8 · 8', 'layout/gutter · 8'],
    // A la misma distancia de los dos, el menor va antes, que es el que dice el mensaje.
    ['space/8 · 8', 'layout/gutter · 8', 'space/16 · 16'],
    ['space/4 · 4'],
    ['space/16 · 16'],
  ]);
  assert.ok(found.every((f) => !f.fix));
  assert.equal(await apply(layers[0], found[0], 2), true);
  assert.deepEqual([layers[0].paddingLeft, layers[0].boundVariables.paddingLeft.id], [16, 'space/16']);
});

test('con «ajustar a la escala», el paso más cercano se corrige solo si lo da una sola variable', async () => {
  steps('GAP', { 'space/4': 4, 'space/8': 8, 'layout/gutter': 8 });
  const found = await run('spacing', [box({ paddingLeft: 5 }), box({ paddingLeft: 9 })], { snapToScale: true });
  assert.deepEqual(found.map((f) => [f.fixTo, choicesOf(f)]), [['space/4', undefined], [undefined, ['space/8 · 8', 'layout/gutter · 8']]]);
});

test('un paso que solo existe en otro modo se salta: en el de la capa no hay variable que lo dé', async () => {
  reset();
  useVariables([collection('S', 'Spacing', ['compact', 'comfortable'])], [
    float('sm', 'space/sm', 'S', { compact: 8, comfortable: 12 }, ['GAP']),
    float('md', 'space/md', 'S', { compact: 16, comfortable: 24 }, ['GAP']),
  ]);
  const found = await run('spacing', [box({ paddingLeft: 11 }), box({ paddingLeft: 11, explicitVariableModes: { S: 'comfortable' } }), box({ paddingLeft: 12 })]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Padding 11 fuera de escala (paso más cercano: 12)', ['space/sm · 8', 'space/md · 16']],
    ['Padding 11 fuera de escala (paso más cercano: 12, space/sm)', ['space/sm · 12']],
    // 12 es de la escala, pero en el modo de esta capa tampoco lo da ninguna.
    ['Padding 12 sin token', ['space/sm · 8', 'space/md · 16']],
  ]);
});

test('a un hueco no se le propone un paso negativo, que es el de un solape', async () => {
  steps('GAP', { 'space/overlap': -2, 'space/8': 8, 'space/16': 16 });
  const found = await run('spacing', [box({ paddingLeft: 1 }), box({ paddingLeft: 1 })], { snapToScale: true });
  assert.deepEqual(found.map((f) => [f.message, f.fixTo]), Array(2).fill(['Padding 1 fuera de escala (paso más cercano: 8, space/8)', 'space/8']));
  assert.deepEqual((await run('spacing', [box({ paddingLeft: 9 }), box({ paddingLeft: 1 })])).map(choicesOf), [['space/8 · 8', 'space/16 · 16'], ['space/8 · 8']]);
});

test('en un radio solo se ofrecen los pasos con los que la capa no cambia de forma', async () => {
  steps('CORNER_RADIUS', { 'radius/sm': 4, 'radius/md': 8, 'radius/lg': 12 });
  const found = await run('spacing', [rounded(100, 60, 10), rounded(40, 20, 9), rounded(20, 8, 1), rounded(100, 60, 40)]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Radio 10 fuera de escala (paso más cercano: 8, radius/md)', ['radius/md · 8', 'radius/lg · 12']],
    // Con 12, una caja de 20 de alto sería una píldora.
    ['Radio 9 fuera de escala (paso más cercano: 8, radius/md)', ['radius/md · 8']],
    ['Radio 1 fuera de escala (el paso más cercano, 4, la convertiría en una píldora)', undefined],
    // Ya lo es, y ningún paso llega a la mitad de su alto: con todos dejaría de serlo.
    ['Radio 40 fuera de escala (el paso más cercano, 12, dejaría de ser una píldora)', undefined],
  ]);
  steps('CORNER_RADIUS', { 'radius/sm': 4, 'radius/full': 999, 'radius/pill': 999 });
  const pill = rounded(40, 20, 100);
  const [round] = await run('spacing', [pill]);
  assert.deepEqual([round.message, choicesOf(round)], ['Radio 100 sin token: ya es una píldora', ['radius/full · 999', 'radius/pill · 999']]);
  assert.equal(await apply(pill, round, 0), true);
  assert.deepEqual([pill.cornerRadius, fixApplied(pill, round.choices![0].fix)], [999, true]);
});

test('no hay entre qué elegir con una sola respuesta, sin escala o si lo que coincide es de otra cosa', async () => {
  steps('GAP', { 'space/16': 16 });
  assert.deepEqual((await run('spacing', [box({ paddingLeft: 16 })])).map((f) => [f.fixTo, choicesOf(f)]), [['space/16', undefined]]);
  reset();
  useVariables([collection('T', 'Tokens')], [float('touch', 'touch-target/min', 'T', { value: 44 }, ['WIDTH_HEIGHT'])]);
  assert.deepEqual((await run('spacing', [box({ paddingLeft: 44 }), box({ paddingLeft: 20 })])).map(choicesOf), [undefined, undefined]);
});

// ---------- Color ----------

const SEMANTIC = collection('C', 'Semantic');
const white = (name: string, scopes: string[]) => color(name, name, 'C', { value: WHITE }, scopes);
const filled = (type = 'FRAME', fill: any = solid(WHITE)) => node(type, { name: 'Capa', fills: [fill] });

test('entre los colores que coinciden se ofrecen los que sirven para ese uso', async () => {
  reset();
  useVariables([SEMANTIC], [white('surface/default', ['FRAME_FILL']), white('surface/raised', ['FRAME_FILL', 'SHAPE_FILL']), white('text/on-brand', ['TEXT_FILL'])]);
  const frame = filled();
  const found = await run('color', [frame, filled('TEXT'), filled('ELLIPSE')]);
  assert.deepEqual(found.map((f) => [f.fixTo, choicesOf(f)]), [[undefined, ['surface/default', 'surface/raised']], ['text/on-brand', undefined], ['surface/raised', undefined]]);
  assert.equal(await apply(frame, found[0], 1), true);
  assert.equal(frame.fills[0].boundVariables.color.id, 'surface/raised');
});

test('si ninguna es de ese uso, solo se puede elegir una que valga para todos', async () => {
  reset();
  useVariables([SEMANTIC], [white('white', ['ALL_SCOPES']), white('text/on-brand', ['TEXT_FILL'])]);
  assert.deepEqual((await run('color', [filled()])).map((f) => [f.message, choicesOf(f)]), [['Relleno #FFFFFF sin token (2 variables coinciden)', ['white']]]);
  useVariables([SEMANTIC], [white('text/on-brand', ['TEXT_FILL'])]);
  assert.deepEqual((await run('color', [filled()])).map(choicesOf), [undefined]);
});

const grey = (hex: string, a = 1): Color => ({ r: parseInt(hex, 16) / 255, g: parseInt(hex, 16) / 255, b: parseInt(hex, 16) / 255, a });
const semantic = (values: Record<string, Color>, scopes: string[]) => Object.entries(values).map(([name, value]) => color(name, name, 'C', { value }, scopes));

test('un color que no es de ninguna puede llevar una parecida que sirva para ese uso, y se dice cuál quedaría', async () => {
  reset();
  const variables = [...semantic({ 'text/primary': grey('2E'), 'text/secondary': grey('5C') }, ['TEXT_FILL']), ...semantic({ 'bg/inverse': grey('15'), 'bg/raised': WHITE }, ['FRAME_FILL'])];
  useVariables([SEMANTIC], variables);
  const [text, frame] = [filled('TEXT', solid(grey('1C'))), filled('FRAME', solid(grey('1C')))];
  const found = await run('color', [text, frame, filled('RECTANGLE', solid(grey('1C')))]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Relleno #1C1C1C sin token (el más cercano es text/primary: #2E2E2E)', ['text/primary · #2E2E2E']],
    ['Relleno #1C1C1C sin token (el más cercano es bg/inverse: #151515)', ['bg/inverse · #151515']],
    // En una forma no sirve ninguna.
    ['Relleno #1C1C1C sin token', undefined],
  ]);
  assert.equal(await apply(text, found[0], 0), true);
  assert.equal(text.fills[0].boundVariables.color.id, 'text/primary');
  assert.equal(fixApplied(text, found[0].choices![0].fix), true);
  // Si la capa o la variable han cambiado desde la auditoría, ya no quedaría como se dijo.
  frame.fills = [solid(grey('1D'))];
  assert.equal(await apply(frame, found[1], 0), true);
  frame.fills = [solid(grey('30'))];
  assert.equal(await apply(frame, found[1], 0), false);
  frame.fills = [solid(grey('1C'))];
  useVariables([SEMANTIC], semantic({ 'bg/inverse': grey('1C') }, ['FRAME_FILL']));
  assert.equal(await apply(frame, found[1], 0), false);
});

test('de los colores parecidos salen cuatro, y los que valen lo mismo que el cuarto; los que quedan mucho más lejos que el primero, no', async () => {
  reset();
  const list = (values: Record<string, Color>, fill: Color) => {
    useVariables([SEMANTIC], semantic(values, ['ALL_FILLS']));
    return run('color', [filled('FRAME', solid(fill))]).then(([f]) => [f.message.split(' (')[1], choicesOf(f)]);
  };
  assert.deepEqual(await list({ e: grey('F6'), d2: grey('F2'), d1: grey('F2'), c: grey('E0'), b: grey('E4'), a: grey('EB') }, grey('E8')), [
    'el más cercano es a: #EBEBEB)',
    ['a · #EBEBEB', 'b · #E4E4E4', 'c · #E0E0E0', 'd2 · #F2F2F2', 'd1 · #F2F2F2'],
  ]);
  // A 2,2 el casi negro, a 7,3 el gris y a 17,3 el azul marino.
  const navy = { r: 0x17 / 255, g: 0x33 / 255, b: 0x56 / 255, a: 1 };
  assert.deepEqual(await list({ navy, icon: grey('33'), inverse: grey('15') }, grey('1C')), ['el más cercano es inverse: #151515)', ['inverse · #151515', 'icon · #333333']]);
  // Los que empatan se dicen todos.
  assert.deepEqual(await list({ tertiary: grey('6B'), disabled: grey('6B') }, grey('76')), ['los más cercanos son tertiary y disabled: #6B6B6B)', ['tertiary · #6B6B6B', 'disabled · #6B6B6B']]);
  // Un rojo no se parece a un azul.
  assert.deepEqual(await list({ blue: BLUE }, { r: 1, g: 0, b: 0, a: 1 }), [undefined, undefined]);
});

test('un color con transparencia solo se parece a los que tienen la misma', async () => {
  reset();
  useVariables([SEMANTIC], semantic({ scrim: grey('10', 0.4), 'scrim/soft': grey('00', 0.2), black: grey('00') }, ['ALL_FILLS']));
  const found = await run('color', [filled('FRAME', solid(grey('00'), { opacity: 0.4 })), filled('FRAME', solid(grey('00'), { opacity: 0.6 }))]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Relleno #000000 40% sin token (el más cercano es scrim: #101010 40%)', ['scrim · #101010 40%']],
    ['Relleno #000000 60% sin token', undefined],
  ]);
});

test('el parecido se busca en el modo de la capa, y también si lo que coincide es de otro uso', async () => {
  reset();
  useVariables([collection('C', 'Semantic', ['light', 'dark'])], [
    color('text/primary', 'text/primary', 'C', { light: grey('2E'), dark: grey('F0') }, ['TEXT_FILL']),
    color('icon/default', 'icon/default', 'C', { light: grey('1C'), dark: grey('1C') }, ['SHAPE_FILL']),
  ]);
  const text = (fill: Color, props: Record<string, unknown> = {}) => node('TEXT', { name: 'Label', fills: [solid(fill)], ...props });
  const found = await run('color', [text(grey('1C')), text(grey('E8'), { explicitVariableModes: { C: 'dark' } }), text(grey('E8'))]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Relleno #1C1C1C sin token (icon/default coincide, pero su ámbito no cubre los rellenos de texto)', ['text/primary · #2E2E2E']],
    ['Relleno #E8E8E8 sin token (el más cercano es text/primary: #F0F0F0)', ['text/primary · #F0F0F0']],
    ['Relleno #E8E8E8 sin token', undefined],
  ]);
});

/** Una capa con su tamaño: un trazado pequeño es un icono, y uno grande, un dibujo. */
const sized = (type: string, size: number, props: Record<string, unknown> = {}, kids: any[] = []) =>
  node(type, { name: 'Capa', width: size, height: size, absoluteBoundingBox: { x: 0, y: 0, width: size, height: size }, ...props }, kids);

test('el nombre también dice para qué es una variable: a un icono no se le pone sola una de fondos', async () => {
  reset();
  // Los iconos de los bocetos de FlySplit: color/bg/inverse vale lo mismo y su ámbito cubre las formas.
  const inverse = semantic({ 'color/bg/inverse': grey('15') }, ['FRAME_FILL', 'SHAPE_FILL']);
  const icons = semantic({ 'color/icon/default': grey('33'), 'color/icon/subtle': grey('6B') }, ['SHAPE_FILL', 'STROKE_COLOR']);
  const ink = { fills: [solid(grey('15'))] };
  useVariables([SEMANTIC], [...inverse, ...icons]);
  const icon = sized('VECTOR', 24, ink);
  const found = await run('color', [icon, sized('VECTOR', 300, ink), sized('FRAME', 24, ink)]);
  assert.deepEqual(found.map((f) => [f.message, f.fixTo, choicesOf(f)]), [
    ['Relleno #151515 sin token (color/bg/inverse coincide, pero por su nombre no es para iconos)', undefined, ['color/icon/default · #333333', 'color/bg/inverse · mismo color']],
    ['Relleno #151515 sin token (coincide con color/bg/inverse)', 'color/bg/inverse', undefined],
    ['Relleno #151515 sin token (coincide con color/bg/inverse)', 'color/bg/inverse', undefined],
  ]);
  // Quien quiera, la enlaza igual: el color no cambia.
  assert.equal(await apply(icon, found[0], 1), true);
  assert.equal(icon.fills[0].boundVariables.color.id, 'color/bg/inverse');
  // Sin variables de icono no hay otra que poner, y vale la que hay.
  useVariables([SEMANTIC], inverse);
  assert.deepEqual((await run('color', [sized('VECTOR', 24, ink)])).map((f) => [f.fixTo, choicesOf(f)]), [['color/bg/inverse', undefined]]);
});

test('un trazo es de un borde o de un icono, y cada uno lleva las suyas', async () => {
  reset();
  useVariables([SEMANTIC], [...semantic({ 'icon/default': grey('33'), 'icon/subtle': grey('6B'), brand: grey('6B'), 'border/strong': grey('6B'), 'border/focus': grey('6B') }, ['STROKE_COLOR'])]);
  const line = (type: string, hex: string) => sized(type, 24, { strokes: [solid(grey(hex))], strokeWeight: 1 });
  const found = await run('color', [line('FRAME', '6B'), line('VECTOR', '6B'), line('FRAME', '30'), line('VECTOR', '30'), line('FRAME', '70')]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    // Primero las que lo dicen, y después la que no dice para qué es.
    ['Trazo #6B6B6B sin token (3 variables coinciden)', ['border/strong', 'border/focus', 'brand']],
    ['Trazo #6B6B6B sin token (2 variables coinciden)', ['icon/subtle', 'brand']],
    // A un borde casi negro no le sale el color de los iconos.
    ['Trazo #303030 sin token', undefined],
    ['Trazo #303030 sin token (el más cercano es icon/default: #333333)', ['icon/default · #333333']],
    ['Trazo #707070 sin token (los más cercanos son border/strong, border/focus y brand: #6B6B6B)', ['border/strong · #6B6B6B', 'border/focus · #6B6B6B', 'brand · #6B6B6B']],
  ]);
});

test('las formas de un icono son todas del icono; la caja de una casilla, un fondo, un adorno o una línea, no', async () => {
  reset();
  useVariables([SEMANTIC], semantic({ 'icon/default': grey('6B'), 'border/strong': grey('6B'), 'bg/muted': grey('6B') }, ['ALL_SCOPES']));
  const ink = [solid(grey('6B'))];
  const line = (type: string, name: string, size = 16) => sized(type, size, { name, strokes: ink, strokeWeight: 2 });
  const plain = (type: string, name: string, size = 16) => sized(type, size, { name, fills: ink });
  const found = await run('color', [
    sized('FRAME', 24, { name: 'search' }, [line('ELLIPSE', 'lente'), line('VECTOR', 'mango', 8)]),
    sized('FRAME', 24, { name: 'Icon / Close' }, [line('LINE', 'aspa')]),
    sized('FRAME', 24, { name: 'valorar' }, [plain('STAR', 'estrella')]),
    sized('COMPONENT', 20, { name: 'Checkbox' }, [line('RECTANGLE', 'caja'), line('VECTOR', 'marca', 12)]),
    sized('FRAME', 40, { name: 'Avatar' }, [plain('ELLIPSE', 'círculo', 40), plain('VECTOR', 'persona')]),
    sized('FRAME', 300, { name: 'Tooltip' }, [node('TEXT', { name: 'Texto', fills: [] }), plain('POLYGON', 'pico', 12)]),
    node('FRAME', { name: 'separador', width: 100, height: 1, fills: ink }),
  ]);
  const all = ['icon/default', 'border/strong', 'bg/muted'];
  assert.deepEqual(Object.fromEntries(found.map((f) => [f.nodeName, f.fixTo ?? choicesOf(f)])), {
    lente: 'icon/default',
    mango: 'icon/default',
    aspa: 'icon/default',
    estrella: 'icon/default',
    caja: 'border/strong',
    marca: 'icon/default',
    círculo: all,
    persona: 'icon/default',
    pico: all,
    separador: all,
  });
});

test('en un archivo sin ámbitos, el nombre basta para saber cuál es', async () => {
  reset();
  const all = semantic({ 'text/primary': grey('1C'), 'bg/inverse': grey('1C'), 'border/strong': grey('1C') }, ['ALL_SCOPES']);
  const ink = solid(grey('1C'));
  const layers = () => [
    filled('TEXT', ink),
    filled('FRAME', ink),
    node('FRAME', { name: 'Capa', strokes: [ink], strokeWeight: 1 }),
    // Un rectángulo puede ser un fondo, una línea o parte de un dibujo.
    filled('RECTANGLE', ink),
    // Con una fuente de iconos, el texto es un icono, y no hay ninguna que diga que es para eso.
    node('TEXT', { name: 'Icono', fontName: { family: 'Material Symbols Rounded', style: 'Regular' }, fills: [ink] }),
  ];
  useVariables([SEMANTIC], all);
  assert.deepEqual((await run('color', layers())).map((f) => [f.fixTo, choicesOf(f)]), [
    ['text/primary', undefined],
    ['bg/inverse', undefined],
    ['border/strong', undefined],
    [undefined, ['text/primary', 'bg/inverse', 'border/strong']],
    [undefined, ['text/primary', 'bg/inverse', 'border/strong']],
  ]);
  // Con otra que no dice para qué es, se elige.
  useVariables([SEMANTIC], [...all, ...semantic({ card: grey('1C') }, ['ALL_SCOPES'])]);
  assert.deepEqual((await run('color', layers())).slice(0, 2).map((f) => [f.message, choicesOf(f)]), [
    ['Relleno #1C1C1C sin token (4 variables coinciden)', ['text/primary', 'card']],
    ['Relleno #1C1C1C sin token (4 variables coinciden)', ['bg/inverse', 'card']],
  ]);
});

test('una primitiva se puede cambiar por cualquiera de las semánticas que la usan, salvo si viene de un estilo', async () => {
  reset();
  useVariables([collection('P', 'Primitives', ['value'], true), SEMANTIC], [
    color('blue', 'blue/500', 'P', { value: BLUE }),
    color('brand', 'color/brand', 'C', { value: alias('blue') }),
    color('link', 'color/link', 'C', { value: alias('blue') }),
  ]);
  const bound = (props: Record<string, unknown> = {}) => node('RECTANGLE', { name: 'Capa', fills: [solid(BLUE, { boundVariables: { color: alias('blue') } })], ...props });
  const layer = bound();
  const found = await run('primitive', [layer, bound({ fillStyleId: 'S:9' })]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Relleno enlazado a la primitiva blue/500 (2 semánticas la usan)', ['color/brand', 'color/link']],
    ['Relleno enlazado a la primitiva blue/500 (2 semánticas la usan) (del estilo)', undefined],
  ]);
  assert.equal(await apply(layer, found[0], 1), true);
  assert.equal(layer.fills[0].boundVariables.color.id, 'link');
});

test('una primitiva sin semántica para ese uso se puede cambiar por la de color más parecido', async () => {
  reset();
  const primitives = [color('slate', 'slate/400', 'P', { value: grey('80') }), color('ink', 'slate/900', 'P', { value: grey('1C') })];
  const texts = semantic({ 'text/primary': grey('2E'), 'text/secondary': grey('77') }, ['TEXT_FILL']);
  useVariables([collection('P', 'Primitives', ['value'], true), SEMANTIC], [...primitives, ...texts, color('bg', 'bg/muted', 'C', { value: alias('slate') }, ['FRAME_FILL'])]);
  const bound = (id: string, hex: string, props: Record<string, unknown> = {}) => node('TEXT', { name: 'Label', fills: [solid(grey(hex), { boundVariables: { color: alias(id) } })], ...props });
  const layer = bound('slate', '80');
  const found = await run('primitive', [layer, bound('ink', '1C'), bound('ink', '1C', { fillStyleId: 'S:9' })]);
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Relleno enlazado a la primitiva slate/400 (bg/muted la usa, pero su ámbito no cubre los rellenos de texto)', ['text/secondary · #777777']],
    ['Relleno enlazado a la primitiva slate/900 (ninguna semántica la usa)', ['text/primary · #2E2E2E']],
    ['Relleno enlazado a la primitiva slate/900 (ninguna semántica la usa) (del estilo)', undefined],
  ]);
  // Lleva el color que daba la primitiva, para enseñarlo junto al que quedaría.
  assert.deepEqual(found[0].choices![0].fix.kind === 'bind-color' && found[0].choices![0].fix.from, { variableId: 'slate', color: grey('80') });
  assert.equal(await apply(layer, found[0], 0), true);
  assert.equal(layer.fills[0].boundVariables.color.id, 'text/secondary');
  // Si la semántica ha cambiado de color desde la auditoría, ya no quedaría como se dijo.
  useVariables([collection('P', 'Primitives', ['value'], true), SEMANTIC], [...primitives, ...semantic({ 'text/secondary': grey('5C') }, ['TEXT_FILL'])]);
  layer.fills = [solid(grey('80'), { boundVariables: { color: alias('slate') } })];
  assert.equal(await apply(layer, found[0], 0), false);
  // Y si la que ha cambiado es la primitiva, tampoco: la capa ya no tiene el color que se dijo.
  useVariables([collection('P', 'Primitives', ['value'], true), SEMANTIC], [color('slate', 'slate/500', 'P', { value: grey('90') }), ...semantic({ 'text/secondary': grey('77') }, ['TEXT_FILL'])]);
  assert.equal(await apply(layer, found[0], 0), false);
});

// ---------- Contraste ----------

const letters = (fill: any, props: Record<string, unknown> = {}) => node('TEXT', { name: 'Label', fontWeight: 400, fills: [fill], ...props });
const on = (fill: Color, ...layers: any[]) => node('FRAME', { name: 'Input', fills: [solid(fill)] }, layers);

test('a un texto que no llega se le ofrecen las variables con las que sí, las más parecidas primero y con lo que daría cada una', async () => {
  reset();
  // Los campos de FlySplit: #A1A1A1 sobre blanco. #949494 se parece más, pero tampoco llega.
  const texts = { 'text/primary': grey('2E'), 'text/secondary': grey('5C'), 'text/tertiary': grey('6B'), 'text/placeholder': grey('94') };
  const variables = [...semantic(texts, ['TEXT_FILL']), ...semantic({ 'bg/muted': grey('70') }, ['FRAME_FILL'])];
  useVariables([SEMANTIC], variables);
  const [literal, bound] = [letters(solid(grey('A1'))), letters(solid(grey('94'), { boundVariables: { color: alias('text/placeholder') } }))];
  const found = await run('contrast', [on(WHITE, literal), on(WHITE, bound)]);
  const passing = ['text/tertiary · #6B6B6B · 5.33:1', 'text/secondary · #5C5C5C · 6.69:1'];
  assert.deepEqual(found.map((f) => [f.message, choicesOf(f)]), [
    ['Contraste 2.58:1, mínimo 4.5:1 para 14 px sobre Input (#FFFFFF)', passing],
    ['Contraste 3.03:1, mínimo 4.5:1 para 14 px sobre Input (#FFFFFF)', passing],
  ]);
  for (const [layer, f] of [[literal, found[0]], [bound, found[1]]]) {
    assert.equal(await apply(layer, f, 1), true);
    assert.equal(layer.fills[0].boundVariables.color.id, 'text/secondary');
    // Ya no está como en la auditoría: la otra opción no se aplica encima.
    assert.equal(await apply(layer, f, 0), false);
  }
  // A uno grande le basta con 3:1, y con eso ya llega el más parecido; los demás quedan mucho más lejos.
  assert.deepEqual((await run('contrast', [on(WHITE, letters(solid(grey('A1')), { fontSize: 24 }))])).map(choicesOf), [['text/placeholder · #949494 · 3.03:1']]);
});

test('las que llegan son del mismo tono, y de otro solo si no hay ninguna', async () => {
  reset();
  const rgb = (hex: string): Color => ({ r: parseInt(hex.slice(0, 2), 16) / 255, g: parseInt(hex.slice(2, 4), 16) / 255, b: parseInt(hex.slice(4), 16) / 255, a: 1 });
  const [greys, tones] = [semantic({ 'text/tertiary': grey('6B') }, ['TEXT_FILL']), semantic({ 'text/info': rgb('3D6B7F'), 'text/success': rgb('367C39'), 'text/error': rgb('B53030') }, ['TEXT_FILL'])];
  const layers = () => [on(WHITE, letters(solid(grey('A1')))), on(WHITE, letters(solid(rgb('FF7A7A'))))];
  useVariables([SEMANTIC], [...tones, ...greys]);
  assert.deepEqual((await run('contrast', layers())).map(choicesOf), [['text/tertiary · #6B6B6B · 5.33:1'], ['text/error · #B53030 · 6.12:1']]);
  // Sin otro gris, salen los demás tonos, y el azul, que casi es gris, antes.
  useVariables([SEMANTIC], tones);
  assert.deepEqual((await run('contrast', layers().slice(0, 1))).map(choicesOf), [['text/info · #3D6B7F · 5.82:1', 'text/success · #367C39 · 5.12:1', 'text/error · #B53030 · 6.12:1']]);
});

test('dentro de un componente solo se ofrecen las que llegan en todos sus modos, y se enseñan en el que falla', async () => {
  reset();
  const both = (name: string, light: string, dark: string, scopes: string[]) => color(name, name, 'C', { light: grey(light), dark: grey(dark) }, scopes);
  const surface = (...layers: any[]) => node('COMPONENT', { name: 'Card', fills: [solid(WHITE, { boundVariables: { color: alias('bg/surface') } })] }, layers);
  // El fondo cambia con el modo y el texto, escrito a mano, no. text/fixed es el más parecido, y en oscuro tampoco llega;
  // text/dim llega en oscuro, y en claro no.
  const variables = [both('text/fixed', '2E', '2E', ['TEXT_FILL']), both('text/primary', '1C', 'F0', ['TEXT_FILL']), both('text/dim', '94', 'F0', ['TEXT_FILL']), both('bg/surface', 'FF', '1E', ['FRAME_FILL'])];
  useVariables([collection('C', 'Semantic', ['light', 'dark'])], variables);
  const layer = letters(solid(grey('33')));
  const [found, ...rest] = await run('contrast', [surface(layer), node('FRAME', { name: 'Card', fills: [solid(WHITE, { boundVariables: { color: alias('bg/surface') } })] }, [letters(solid(grey('33')))])]);
  assert.deepEqual([found.message, choicesOf(found), rest], ['Contraste 1.32:1 en dark, mínimo 4.5:1 para 14 px sobre Card (#1E1E1E)', ['text/primary · #F0F0F0 · 14.63:1'], []]);
  assert.deepEqual(found.choices![0].seen, { was: grey('33'), now: grey('F0') });
  // Lo que se comprueba al aplicarla es lo que se ve en el modo de la capa.
  assert.deepEqual(found.choices![0].fix.kind === 'bind-color' && found.choices![0].fix.to, grey('1C'));
  assert.equal(await apply(layer, found, 0), true);

  // Un texto enlazado se enseña también con el color que tiene en ese modo, y si falla en el de la capa, no hace falta.
  const bound = (id: string) => letters(solid(grey('2E'), { boundVariables: { color: alias(id) } }));
  useVariables([collection('C', 'Semantic', ['light', 'dark'])], [...variables, both('text/pale', '33', '3A', ['TEXT_FILL'])]);
  const [inDark, inLight] = await run('contrast', [surface(bound('text/pale')), surface(bound('text/dim'))]);
  assert.deepEqual([inDark.choices![0].seen, choicesOf(inDark)], [{ was: grey('3A'), now: grey('F0') }, ['text/primary · #F0F0F0 · 14.63:1']]);
  assert.deepEqual([inLight.message.split(',')[0], inLight.choices![0].seen, choicesOf(inLight)], ['Contraste 3.03:1 en light', undefined, ['text/primary · #1C1C1C · 17.04:1']]);
});

test('donde no se puede medir la capa no se pide que lleguen, y sí donde solo falla la variable', async () => {
  reset();
  const both = (name: string, light: string, dark: string, scopes: string[]) => color(name, name, 'C', { light: grey(light), dark: grey(dark) }, scopes);
  /** Como en una colección extendida: Figma da otra cosa que sus valores, y en otro modo no se sabe cuál. */
  const extended = (v: any, seen: string) => ({ ...v, resolveForConsumer: () => ({ value: grey(seen), resolvedType: 'COLOR' }) });
  const card = (surface: string) => node('COMPONENT', { name: 'Card', fills: [solid(WHITE, { boundVariables: { color: alias(surface) } })] }, [letters(solid(grey('A1')))]);
  useVariables([collection('C', 'Semantic', ['light', 'dark'])], [
    both('text/secondary', '5C', '5C', ['TEXT_FILL']),
    extended(both('text/odd', '6B', '6B', ['TEXT_FILL']), '66'),
    both('bg/plain', 'FF', 'FF', ['FRAME_FILL']),
    extended(both('bg/odd', 'F0', '1E', ['FRAME_FILL']), 'FF'),
  ]);
  const [plain, odd] = await run('contrast', [card('bg/plain'), card('bg/odd')]);
  assert.deepEqual(choicesOf(plain), ['text/secondary · #5C5C5C · 6.69:1']);
  assert.deepEqual(choicesOf(odd), ['text/odd · #666666 · 5.74:1', 'text/secondary · #5C5C5C · 6.69:1']);
});

test('si la que se elige por cómo queda en otro modo ha cambiado en ese modo, no se enlaza', async () => {
  reset();
  const variables = (dark: string) => [
    color('text', 'text/primary', 'C', { light: grey('1C'), dark: alias('pale') }, ['TEXT_FILL']),
    color('surface', 'bg/surface', 'C', { light: WHITE, dark: grey('1E') }, ['FRAME_FILL']),
    color('pale', 'grey/pale', 'P', { value: grey(dark) }),
  ];
  const use = (dark: string) => useVariables([collection('P', 'Primitives', ['value'], true), collection('C', 'Semantic', ['light', 'dark'])], variables(dark));
  use('F0');
  const layer = letters(solid(grey('33')));
  const [found] = await run('contrast', [node('COMPONENT', { name: 'Card', fills: [solid(WHITE, { boundVariables: { color: alias('surface') } })] }, [layer])]);
  assert.deepEqual(choicesOf(found), ['text/primary · #F0F0F0 · 14.63:1']);
  // En claro, el modo de la capa, sigue dando lo mismo.
  use('55');
  assert.equal(await apply(layer, found, 0), false);
  use('F0');
  assert.equal(await apply(layer, found, 0), true);
});

test('a un texto del color del fondo también se le ofrecen, y no hay nada que elegir si su color no es suyo', async () => {
  reset();
  useVariables([SEMANTIC], semantic({ 'text/secondary': grey('5C') }, ['TEXT_FILL']));
  const pale = solid(grey('A1'));
  const found = await run('contrast', [
    on(WHITE, letters(solid(WHITE))),
    // Con un estilo, con dos pinturas, translúcido o deshabilitado, que WCAG exime.
    on(WHITE, letters(pale, { fillStyleId: 'S:9' })),
    on(WHITE, letters(pale, { fills: [solid(grey('C0')), solid(grey('A1'), { opacity: 0.9 })] })),
    on(WHITE, letters(solid(grey('60'), { opacity: 0.4 }))),
    node('COMPONENT', { name: 'State=Disabled', fills: [solid(WHITE)] }, [letters(pale)]),
  ]);
  assert.deepEqual(found.map((f) => [f.message.split(',')[0].split(' (')[0], choicesOf(f)]), [
    ['Texto del mismo color que el fondo', ['text/secondary · #5C5C5C · 6.69:1']],
    ['Contraste 2.58:1', undefined],
    ['Contraste 2.49:1', undefined],
    ['Contraste 1.83:1', undefined],
    ['Contraste 2.58:1', undefined],
  ]);
  // El de una instancia se arregla en su componente.
  const main = node('COMPONENT', { id: '1:1', name: 'Chip' }, []);
  place([main], library);
  const label = letters(pale, { id: 'I2:1;1:2' });
  place([on(WHITE, node('INSTANCE', { id: '2:1', name: 'Chip', main, overrides: [] }, [label]))]);
  const inside = (found: Finding[]) => found.filter((f) => f.checkId === 'contrast').map((f) => [f.nodeId, choicesOf(f)]);
  assert.deepEqual(inside((await audit({}, withTokens)).findings), [['I2:1;1:2', undefined]]);
  // Y si se elige ese texto y se audita solo él, igual; entrando en las instancias, se corrige en ella.
  page.selection = [label];
  const alone = async (overrides: Partial<Settings> = {}) => inside((await runAudit('selection', settings(overrides), { lang: 'es', ...withTokens })).findings);
  assert.deepEqual(await alone(), [['I2:1;1:2', undefined]]);
  assert.deepEqual(await alone({ includeInstanceInternals: true }), [['I2:1;1:2', ['text/secondary · #5C5C5C · 6.69:1']]]);
  page.selection = [];
});

test('al borde de un campo que no llega se le ofrecen los trazos con los que sí, si el borde es suyo', async () => {
  reset();
  useVariables([SEMANTIC], [...semantic({ 'border/default': grey('D9'), 'border/medium': grey('8A'), 'border/strong': grey('7A'), 'border/soft': grey('A1') }, ['STROKE_COLOR']), ...semantic({ 'bg/muted': grey('70') }, ['FRAME_FILL'])]);
  const size = { width: 320, height: 50, absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 50 } };
  const box = (type: string, props: Record<string, unknown>) =>
    node(type, { ...size, fills: [solid(WHITE)], strokes: [solid(grey('D9'), { boundVariables: { color: alias('border/default') } })], strokeWeight: 1, ...props }, [letters(solid(grey('1C')))]);
  const input = (props: Record<string, unknown> = {}) => node('COMPONENT', { name: 'Input', ...size, fills: [] }, [box('FRAME', { name: 'field', ...props })]);
  const layer = input();
  const found = await run('graphics', [
    layer,
    // Con un estilo, sin borde, o en una instancia, que se arregla en su componente.
    input({ strokeStyleId: 'S:9' }),
    node('FRAME', { name: 'Pantalla', ...size, fills: [solid(WHITE)] }, [box('INSTANCE', { name: 'Input', strokes: [], fills: [solid(grey('F2'))] })]),
    node('FRAME', { name: 'Pantalla', ...size, fills: [solid(WHITE)] }, [box('INSTANCE', { name: 'Input' })]),
  ]);
  assert.deepEqual(found.map((f) => [f.message.split(',')[0], choicesOf(f)]), [
    ['Contraste del borde 1.41:1', ['border/medium · #8A8A8A · 3.45:1', 'border/strong · #7A7A7A · 4.29:1']],
    ['Contraste del borde 1.41:1', undefined],
    ['Contraste del relleno 1.12:1', undefined],
    ['Contraste del borde 1.41:1', undefined],
  ]);
  const [field] = layer.children;
  assert.equal(await apply(field, found[0], 1), true);
  assert.equal(field.strokes[0].boundVariables.color.id, 'border/strong');
  assert.deepEqual(await run('graphics', [layer]), []);
});

// ---------- Estilos ----------

test('entre los estilos de sombra con los mismos valores se elige uno', async () => {
  reset();
  const soft: Color = { r: 0, g: 0, b: 0, a: 0.1 };
  addEffectStyle('S1', 'elevation/sm', [shadow(0, 1, 3, soft)]);
  addEffectStyle('S2', 'elevation/card', [shadow(0, 1, 3, soft)]);
  addEffectStyle('S3', 'elevation/lg', [shadow(0, 8, 24, soft)]);
  const card = node('FRAME', { name: 'Card', effects: [shadow(0, 1, 3, soft)] });
  const [found] = await run('effects', [card]);
  assert.deepEqual([found.fix, choicesOf(found)], [undefined, ['elevation/sm', 'elevation/card']]);
  assert.equal(await apply(card, found, 1), true);
  assert.equal(card.effectStyleId, 'S2');
});

const inter = (style: string, size: number, line: number, extra: Record<string, unknown> = {}) => ({ fontName: { family: 'Inter', style }, fontSize: size, lineHeight: { unit: 'PIXELS', value: line }, ...extra });
const text = (props: Record<string, unknown>) => node('TEXT', { name: 'Label', ...props });
function styles() {
  reset();
  addTextStyle('Title', 'Title', inter('Semi Bold', 16, 24));
  addTextStyle('Label', 'Label', inter('Medium', 14, 20));
  addTextStyle('Body', 'Body', inter('Regular', 14, 20, { paragraphSpacing: 8 }));
  addTextStyle('Small', 'Small', inter('Regular', 13, 18));
  addTextStyle('Caption', 'Caption', inter('Regular', 12, 16));
}

test('un texto que no es como ningún estilo puede llevar uno de los parecidos, y se dice todo lo que cambia', async () => {
  styles();
  const layer = text(inter('Regular', 14, 22));
  const [found] = await run('text', [layer]);
  assert.equal(found.message, 'Inter Regular 14 sin estilo (el más cercano es Body: interlineado 20)');
  // El mensaje dice lo principal; aquí también los detalles.
  assert.deepEqual(choicesOf(found), [
    'Body · interlineado 20 · otro espaciado entre párrafos',
    'Label · Medium · interlineado 20',
    'Small · tamaño 13 · interlineado 18',
    'Caption · tamaño 12 · interlineado 16',
  ]);
  assert.equal(await apply(layer, found, 1), true);
  assert.equal(layer.textStyleId, 'Label');
  assert.deepEqual(await run('text', [layer]), []);
});

test('entre los estilos que valen lo mismo que un texto se elige uno, y sin su fuente no se puede aplicar ninguno', async () => {
  styles();
  addTextStyle('Button', 'Button', inter('Medium', 14, 20));
  const found = await run('text', [text(inter('Medium', 14, 20)), text(inter('Medium', 14, 20, { hasMissingFont: true })), text(inter('Medium', 13, 20, { hasMissingFont: true }))]);
  assert.deepEqual(found.map((f) => [f.fix, choicesOf(f)]), [[undefined, ['Label', 'Button']], [undefined, undefined], [undefined, undefined]]);
});

test('el estilo parecido no se aplica si desde la auditoría ha cambiado algo de lo que se dijo', async () => {
  styles();
  const hint = async () => (await run('text', [text(inter('Regular', 14, 22))]))[0].choices![0].fix;
  const attempt = async (layer: any) => {
    const done = await applyFix(layer, await hint(), await context());
    assert.equal(layer.textStyleId, done ? 'Body' : '');
    return done;
  };
  assert.equal(await attempt(text(inter('Regular', 14, 22))), true);
  assert.equal(await attempt(text(inter('Regular', 14, 24))), false);
  assert.equal(await attempt(text(inter('Bold', 14, 22))), false);
  assert.equal(await attempt(text(inter('Regular', 14, 22, { textCase: 'UPPER' }))), false);
  assert.equal(await attempt(text(inter('Regular', 14, 22, { boundVariables: { letterSpacing: alias('V') } }))), false);
  // Si ya vale lo mismo que el estilo, tampoco: se dijo que cambiaría.
  assert.equal(await attempt(text(inter('Regular', 14, 20, { paragraphSpacing: 8 }))), false);
  const layer = text(inter('Regular', 14, 22));
  const before = await hint();
  addTextStyle('Body', 'Body', inter('Regular', 16, 24, { paragraphSpacing: 8 }));
  assert.equal(await applyFix(layer, before, await context()), false);
});

// ---------- Dónde no se ofrecen ----------

test('lo que solo se puede leer, porque se arregla en el componente, no da a elegir', async () => {
  steps('GAP', { 'space/16': 16, 'layout/gutter': 16 });
  const main = node('COMPONENT', { id: '1:1', name: 'Card' }, [node('SLOT', { id: '1:2', name: 'Content' }, [box({ id: '1:3', paddingLeft: 16 })])]);
  place([main], library);
  const instance = node('INSTANCE', { id: '2:1', name: 'Card', main }, [node('SLOT', { id: 'I2:1;1:2', name: 'Content' }, [box({ id: 'I2:1;1:3', paddingLeft: 16 })])]);
  const inside = await run('spacing', [instance], { includeInstanceInternals: true });
  assert.deepEqual(inside.map((f) => [f.nodeId, choicesOf(f)]), [['I2:1;1:3', undefined]]);
  assert.deepEqual((await run('spacing', [box({ paddingLeft: 16 })])).map(choicesOf), [['space/16', 'layout/gutter']]);
});

test('con otro color, lo demás que se decía de esa capa se vuelve a mirar', async () => {
  reset();
  useVariables([SEMANTIC], semantic({ 'text/secondary': grey('6B') }, ['TEXT_FILL']));
  const only = { enabled: Object.fromEntries(ALL_CHECKS.map((c) => [c, c === 'color' || c === 'contrast'])) as any };
  const text = node('TEXT', { name: 'Label', characters: 'Hola', fontSize: 14, fontWeight: 400, fills: [solid(grey('8A'))] });
  place([node('FRAME', { name: 'Pantalla', fills: [solid(WHITE)] }, [text])]);
  const { findings } = await audit(only, withTokens);
  const own = findings.filter((f) => f.nodeId === text.id);
  assert.deepEqual(own.map((f) => f.checkId), ['color', 'contrast']);
  assert.equal(await apply(text, own[0], 0), true);
  const again = targetsAfterFix(findings, [{ nodeId: text.id, fix: own[0].choices![0].fix }], new Set());
  const { findings: fresh } = await audit(only, { ...withTokens, recheck: again });
  assert.deepEqual(mergeRechecked(findings.filter((f) => f !== own[0]), again, fresh).filter((f) => f.nodeId === text.id), []);
});

// ---------- En el panel ----------

const bind = (variableId: string, snapTo: number): Choice => ({ fix: { kind: 'bind-float', field: 'cornerRadius', variableId, from: 6, snapTo }, to: `radius/${variableId}` });
const [small, medium] = [bind('sm', 4), bind('md', 8)];
const inLayer = (nodeId: string, choices?: Choice[], fix?: FixHint) => ({ nodeId, choices, fix }) as Finding;
const shown = (findings: Finding[]) => optionsOf(findings).map((o) => [o.to, o.layers, o.items.map((i) => i.nodeId).join(' ')]);

test('las opciones de una línea juntan las de sus capas: primero la que sirve en más y, si empatan, la más cercana', () => {
  assert.deepEqual(shown([inLayer('a', [small]), inLayer('b', [small, medium]), inLayer('c', [medium]), inLayer('d', [medium]), inLayer('e')]), [['radius/md', 3, 'b c d'], ['radius/sm', 2, 'a b']]);
  assert.deepEqual(shown([inLayer('a', [medium, small]), inLayer('b', [medium, small])]), [['radius/md', 2, 'a b'], ['radius/sm', 2, 'a b']]);
  // Dos esquinas de una capa son una capa y dos correcciones.
  assert.deepEqual(shown([inLayer('a', [small]), inLayer('a', [small])]), [['radius/sm', 1, 'a a']]);
  // La misma variable con otro valor, en una capa con otro modo, no pone lo mismo.
  assert.equal(optionsOf([inLayer('a', [small]), inLayer('b', [bind('sm', 2)])]).length, 2);
  const paint = (to: Color): Choice => ({ fix: { kind: 'bind-color', target: 'fills', index: 0, variableId: 'text', from: { color: BLUE }, to }, to: 'text/primary' });
  assert.equal(optionsOf([inLayer('a', [paint(grey('2E'))]), inLayer('b', [paint(grey('F0'))]), inLayer('c', [paint(grey('2E'))])]).length, 2);
  // Salvo si se enseña con el mismo: el que tendría en oscuro, donde fallan las dos.
  const inDark = { ...paint(grey('2E')), seen: { was: grey('33'), now: grey('F0') } };
  assert.deepEqual(optionsOf([inLayer('a', [inDark]), inLayer('b', [paint(grey('F0'))])]).map((o) => [o.layers, o.seen?.now, o.items.map(({ fix }) => fix)]), [[2, grey('F0'), [inDark.fix, paint(grey('F0')).fix]]]);
  assert.deepEqual(shown([inLayer('a')]), []);
});

test('una opción dice todo lo que cambiaría en alguna de sus capas', () => {
  const body = (changes: string[]): Choice => ({ fix: { kind: 'apply-style', field: 'textStyleId', styleId: 'Body', changes: changes.join('|') }, to: 'Body', changes });
  const [option, ...rest] = optionsOf([inLayer('a', [body(['tamaño 16'])]), inLayer('b', [body(['tamaño 16', 'interlineado 24'])])]);
  assert.deepEqual([option.changes, option.layers, rest], [['tamaño 16', 'interlineado 24'], 2, []]);
  // Cada capa se corrige con lo suyo, que es lo que se comprueba al aplicarlo.
  assert.deepEqual(option.items.map(({ fix }) => fix.kind === 'apply-style' && fix.changes), ['tamaño 16', 'tamaño 16|interlineado 24']);
});

test('un hallazgo está corregido si se le aplicó su corrección o una de sus opciones', () => {
  const list = [inLayer('a', [small, medium]), inLayer('b', [small]), inLayer('c', undefined, medium.fix), inLayer('a'), inLayer('a', [bind('sm', 2)])];
  const done = fixedBy([{ nodeId: 'a', fix: medium.fix }, { nodeId: 'c', fix: medium.fix }]);
  assert.deepEqual(list.map(done), [true, false, true, false, false]);
  assert.deepEqual(list.map(canFix), [true, true, true, false, true]);
});
