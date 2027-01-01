import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, alias, audit, collection, color, library, node, place, reset, solid, useVariables } from './figma';
import type { Color } from './figma';
import { recheckTargets } from '../src/recheck';
import { writeIgnored } from '../src/ignore';
import { ALL_CHECKS } from '../src/settings';
import { isBoxedControl } from '../src/names';

const hex = (h: string): Color => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255, a: 1 });
const INK = hex('#1A1A1A');
const DARK = hex('#1F1F1F');
/** 1,42:1 sobre blanco: el borde de los campos de FlySplit. */
const FAINT = hex('#D3D9DE');
/** 2,24:1 sobre blanco: las estrellas de su valoración. */
const AMBER = hex('#E5A02A');

const box = (width: number, height = width, x = 0, y = 0) => ({ width, height, absoluteBoundingBox: { x, y, width, height } });
const vector = (fill: Color, props: Record<string, unknown> = {}) => node('VECTOR', { name: 'Vector', ...box(16), fills: [solid(fill)], ...props });
/** Una instancia de icono de 24 px con un trazado. */
const icon = (fill: Color, props: Record<string, unknown> = {}) => node('INSTANCE', { name: 'icon', ...box(24), ...props }, [vector(fill)]);
const field = (stroke: Color, props: Record<string, unknown> = {}, kids: any[] = [node('TEXT', { name: 'Valor', fills: [solid(INK)] })]) =>
  node('FRAME', { name: 'field', ...box(320, 50), fills: [solid(WHITE)], strokes: [solid(stroke)], strokeWeight: 1, ...props }, kids);

const only = { enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, id === 'graphics'])) as any };
const run = async (nodes: any[]) => {
  place(nodes);
  return audit(only);
};
const found = async (nodes: any[]) => (await run(nodes)).findings.map((f) => [f.nodeName, f.message]);

// ---------- Iconos ----------

test('un icono por debajo de 3:1 avisa, en su instancia y con su fondo; uno que llega, no', async () => {
  reset();
  const card = (fill: Color) => node('COMPONENT', { name: 'Card', ...box(320, 200), fills: [solid(WHITE)] }, [icon(fill)]);
  assert.deepEqual(await found([card(AMBER)]), [['icon', 'Contraste del icono 2.24:1, mínimo 3:1 sobre Card (#FFFFFF)']]);
  assert.deepEqual(await found([card(hex('#949494'))]), []); // 3,03:1
  // 2,995:1 no se redondea: WCAG pide llegar a 3.
  assert.deepEqual(await found([card(hex('#959595'))]), [['icon', 'Contraste del icono 2.99:1, mínimo 3:1 sobre Card (#FFFFFF)']]);
});

test('un icono oculto que muestra una propiedad se mide desde la primera auditoría', async () => {
  reset();
  const hidden = icon(AMBER, { visible: false, componentPropertyReferences: { visible: 'Mostrar icono#1:0' } });
  const card = node('COMPONENT', { name: 'Card', ...box(320, 200), fills: [solid(WHITE)] }, [hidden]);
  assert.deepEqual(await found([card]), [['icon', 'Contraste del icono 2.24:1, mínimo 3:1 sobre Card (#FFFFFF)']]);
});

test('en un icono de varias partes basta con que se distinga una', async () => {
  reset();
  const parts = (...fills: Color[]) => node('INSTANCE', { name: 'icon', ...box(24) }, fills.map((f) => vector(f)));
  const card = (i: any) => node('FRAME', { name: 'Card', ...box(320, 200), fills: [solid(WHITE)] }, [i]);
  assert.deepEqual(await found([card(parts(FAINT, INK))]), []);
  assert.equal((await found([card(parts(FAINT, AMBER))])).length, 1);
  // Lo que se ve de un icono de línea es el trazo.
  const line = node('INSTANCE', { name: 'icon', ...box(24) }, [node('VECTOR', { ...box(16), strokes: [solid(INK)], strokeWeight: 2 })]);
  assert.deepEqual(await found([card(line)]), []);
  // Una máscara no se ve, aunque sea negra.
  const masked = node('INSTANCE', { name: 'icon', ...box(24) }, [node('RECTANGLE', { ...box(24), fills: [solid(INK)], isMask: true }), vector(FAINT)]);
  assert.equal((await found([card(masked)])).length, 1);
});

test('un icono sobre un círculo se mide contra el círculo', async () => {
  reset();
  const badge = node('INSTANCE', { name: 'icon', ...box(24) }, [node('ELLIPSE', { name: 'bg', ...box(24), fills: [solid(FAINT)] }), vector(WHITE, box(12, 12, 6, 6))]);
  const [[, message]] = await found([node('FRAME', { name: 'Card', ...box(320, 200), fills: [solid(WHITE)] }, [badge])]);
  assert.match(message, /^Contraste del icono 1\.42:1/);
});

test('dentro de un componente, un icono se mira en todos los modos', async () => {
  reset();
  useVariables([collection('S', 'Semantic', ['Claro', 'Oscuro'])], [
    color('icon', 'icon/default', 'S', { Claro: INK, Oscuro: INK }),
    color('surface', 'bg/surface', 'S', { Claro: WHITE, Oscuro: DARK }),
  ]);
  const bound = (c: Color, id: string) => solid(c, { boundVariables: { color: alias(id) } });
  const card = node('COMPONENT', { name: 'Card', ...box(320, 200), fills: [bound(WHITE, 'surface')] }, [node('INSTANCE', { name: 'icon', ...box(24) }, [vector(INK, { fills: [bound(INK, 'icon')] })])]);
  assert.deepEqual(await found([card]), [['icon', 'Contraste del icono 1.06:1 en Oscuro, mínimo 3:1 sobre Card (#1F1F1F)']]);
});

test('un icono del mismo color que su fondo es un error, con el modo en el que desaparece', async () => {
  reset();
  // «Plant card» del archivo de prueba: el fondo está escrito a mano y en oscuro el icono pasa a ser de su color.
  useVariables([collection('S', 'Semantic', ['Claro', 'Oscuro'])], [color('icon', 'icon/plant', 'S', { Claro: INK, Oscuro: FAINT })]);
  const plant = node('INSTANCE', { name: 'icon', ...box(24) }, [vector(INK, { fills: [solid(INK, { boundVariables: { color: alias('icon') } })] })]);
  const { findings } = await run([node('COMPONENT', { name: 'Card', ...box(320, 200), fills: [solid(FAINT)] }, [plant])]);
  assert.deepEqual(findings.map((f) => [f.severity, f.message]), [['error', 'Icono del mismo color que el fondo en Oscuro (sobre Card)']]);
});

test('no son iconos: un trazado sin nombre de icono, una línea, un punto, un logo, una ilustración, ni nada deshabilitado', async () => {
  reset();
  const screen = (...kids: any[]) => node('FRAME', { name: 'Pantalla', ...box(400, 800), fills: [solid(WHITE)] }, kids);
  const text = node('TEXT', { name: 'Título', fills: [solid(INK)] });
  assert.deepEqual(await found([screen(text, vector(FAINT, { name: 'Pico' }))]), []);
  assert.deepEqual(await found([screen(text, vector(FAINT, { name: 'icon/line', ...box(200, 1) }))]), []);
  assert.deepEqual(await found([screen(text, node('FRAME', { name: 'dot', ...box(8) }, [node('ELLIPSE', { ...box(8), fills: [solid(FAINT)] })]))]), []);
  assert.deepEqual(await found([screen(text, icon(FAINT, { name: 'logo' }))]), []);
  assert.deepEqual(await found([screen(text, node('FRAME', { name: 'illustration', ...box(80) }, [icon(FAINT)]))]), []);
  assert.deepEqual(await found([screen(text, node('FRAME', { name: 'State=Disabled' }, [text, icon(FAINT)]))]), []);
  assert.deepEqual(await found([screen(text, icon(FAINT, { ...box(120) }))]), []);
  // Con nombre, sí: también el que se dibuja suelto.
  assert.deepEqual(await found([screen(text, vector(FAINT, { name: 'chevron' }))]), [['chevron', 'Contraste del icono 1.42:1, mínimo 3:1 sobre Pantalla (#FFFFFF)']]);
});

test('un icono o un texto con opacidad 0 no se ve, y no se mide; con poca, sí', async () => {
  reset();
  // Material 3: dos iconos superpuestos, y el que no toca, con opacidad 0.
  const button = (opacity: number) => node('COMPONENT', { name: 'Icon button', ...box(48), fills: [solid(WHITE)] }, [icon(INK), icon(INK, { opacity }), node('FRAME', { name: 'Fuera', ...box(24), opacity }, [icon(INK)])]);
  assert.deepEqual(await found([button(0)]), []);
  assert.equal((await found([button(0.3)])).length, 2);
  place([node('FRAME', { name: 'Pantalla', ...box(400, 800), fills: [solid(WHITE)] }, [node('FRAME', { name: 'Aviso', opacity: 0 }, [node('TEXT', { fills: [solid(INK)] })])])]);
  assert.deepEqual((await audit({ enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, id === 'contrast'])) as any })).findings, []);
});

test('lo que hay dentro de una operación booleana no se mide: el color que se ve es el de la operación', async () => {
  reset();
  const union = node('BOOLEAN_OPERATION', { name: 'Union', ...box(16), fills: [solid(INK)] });
  union.children = [vector(FAINT)];
  union.children[0].parent = union;
  const button = node('INSTANCE', { id: '7:1', name: 'Icon button', ...box(44), fills: [solid(WHITE)] }, [node('INSTANCE', { id: 'I7:1;1:1', name: 'icon', ...box(24) }, [union])]);
  assert.deepEqual(await found([node('FRAME', { name: 'Pantalla', ...box(400, 800), fills: [solid(WHITE)] }, [button])]), []);
});

test('un icono de un botón sin fondo se mide donde se coloca el botón, y sale una vez', async () => {
  reset();
  const main = node('COMPONENT', { id: '6:1', name: 'Ghost button', ...box(44) }, [icon(INK, { id: '6:2' })]);
  const alone = await run([main]);
  assert.deepEqual(alone.findings, []);
  assert.equal(alone.skippedGraphics, 1);
  const instance = (id: string) => node('INSTANCE', { id, name: 'Ghost button', main, ...box(44) }, [icon(INK, { id: `I${id};6:2` })]);
  place([main], library);
  const { findings, skippedGraphics } = await run([node('FRAME', { id: '7:0', name: 'Pantalla', ...box(400, 800), fills: [solid(DARK)] }, [instance('7:1'), instance('7:2')])]);
  assert.equal(skippedGraphics, 0);
  assert.deepEqual(findings.map((f) => [f.nodeId, f.message, f.ignoreKey]), [['I7:1;6:2', 'Contraste del icono 1.06:1, mínimo 3:1 sobre Pantalla (#1F1F1F) (se repite en 2 instancias)', 'graphics|src:6:2']]);
  writeIgnored(['graphics|src:6:2'], true);
  assert.deepEqual((await audit(only)).findings.map((f) => f.ignored), ['graphics|src:6:2']);
});

test('un componente que es solo un icono no cuenta como sin medir', async () => {
  reset();
  const { findings, skippedGraphics } = await run([node('COMPONENT', { name: 'icon/leaf', ...box(24) }, [vector(FAINT)])]);
  assert.deepEqual([findings.length, skippedGraphics], [0, 0]);
});

// ---------- Campos y controles de selección ----------

test('el borde de un campo se mide contra su relleno en el componente y contra lo que tiene alrededor en una pantalla', async () => {
  reset();
  const label = () => node('TEXT', { name: 'Etiqueta', fills: [solid(INK)] });
  assert.deepEqual(await found([node('COMPONENT', { name: 'Input', ...box(320, 90) }, [label(), field(FAINT)])]), [['field', 'Contraste del borde 1.42:1, mínimo 3:1 sobre field (#FFFFFF)']]);
  assert.deepEqual(await found([node('COMPONENT', { name: 'Input', ...box(320, 90) }, [label(), field(hex('#767676'))])]), []);
  // Un campo blanco sobre un fondo oscuro se ve sin borde.
  const placed = (screen: Color, props: Record<string, unknown> = {}) => node('FRAME', { name: 'Pantalla', ...box(400, 800), fills: [solid(screen)] }, [node('INSTANCE', { name: 'Input', ...box(320, 90) }, [label(), field(FAINT, props)])]);
  assert.deepEqual(await found([placed(DARK)]), []);
  assert.equal((await found([placed(WHITE)])).length, 1);
  // Sin borde, el relleno tiene que distinguirse del fondo.
  assert.deepEqual(await found([placed(WHITE, { strokes: [], fills: [solid(hex('#F2F2F2'))] })]), [['field', 'Contraste del relleno 1.12:1, mínimo 3:1 sobre Pantalla (#FFFFFF)']]);
});

test('si el recuadro es el propio componente, también se mira en todos los modos', async () => {
  reset();
  useVariables([collection('S', 'Semantic', ['Claro', 'Oscuro'])], [
    color('border', 'border/default', 'S', { Claro: INK, Oscuro: INK }),
    color('surface', 'bg/surface', 'S', { Claro: WHITE, Oscuro: DARK }),
  ]);
  const paint = (id: string) => solid(WHITE, { boundVariables: { color: alias(id) } });
  const input = (name: string) => node('COMPONENT', { name, ...box(320, 50), fills: [paint('surface')], strokes: [paint('border')], strokeWeight: 1 }, [node('TEXT', { name: 'Valor', fills: [solid(INK)] })]);
  const says = 'Contraste del borde 1.06:1 en Oscuro, mínimo 3:1 sobre ';
  assert.deepEqual(await found([input('Input'), node('COMPONENT_SET', { name: 'Input' }, [input('Size=S')])]), [['Input', `${says}Input (#1F1F1F)`], ['Size=S', `${says}Size=S (#1F1F1F)`]]);
});

test('un campo relleno se reconoce por su línea de abajo, y una casilla, por el recuadro que hay dentro del halo', async () => {
  reset();
  const screen = (...kids: any[]) => node('FRAME', { name: 'Pantalla', ...box(400, 800), fills: [solid(WHITE)] }, kids);
  // Material 3: relleno claro y un indicador de 1 px de lado a lado.
  const filled = (line: Color) => node('INSTANCE', { name: 'Text field', ...box(320, 56), fills: [solid(hex('#E6E0E9'))] }, [node('RECTANGLE', { name: 'Active indicator', ...box(320, 1), fills: [solid(line)] })]);
  assert.deepEqual(await found([screen(filled(hex('#49454F')))]), []);
  assert.equal((await found([screen(filled(hex('#CAC4D0')))])).length, 1);
  // Un icono que se ve no delimita un campo.
  const search = node('INSTANCE', { name: 'Search bar', ...box(320, 48), fills: [solid(hex('#F2F2F2'))] }, [icon(INK)]);
  assert.deepEqual(await found([screen(search)]), [['Search bar', 'Contraste del relleno 1.12:1, mínimo 3:1 sobre Pantalla (#FFFFFF)']]);
  const checkbox = (stroke: Color) =>
    node('INSTANCE', { name: 'Checkbox', ...box(40) }, [node('FRAME', { name: 'state-layer', ...box(40), fills: [solid(hex('#F0F0F0'))] }, [node('FRAME', { name: 'container', ...box(18), strokes: [solid(stroke)], strokeWeight: 2 })])]);
  assert.deepEqual(await found([screen(checkbox(INK))]), []);
  assert.equal((await found([screen(checkbox(FAINT))])).length, 1);
  // Un interruptor claro con un botón que se distingue se reconoce.
  const toggle = (knob: Color) => node('INSTANCE', { name: 'Switch', ...box(44, 24) }, [node('FRAME', { name: 'track', ...box(44, 24), fills: [solid(FAINT)] }, [node('ELLIPSE', { name: 'knob', ...box(20), fills: [solid(knob)] })])]);
  assert.deepEqual(await found([screen(toggle(INK))]), []);
  assert.equal((await found([screen(toggle(WHITE))])).length, 1);
});

test('a un botón, una tarjeta o un campo deshabilitado no se les pide borde', async () => {
  reset();
  const boxed = (name: string) => node('FRAME', { name: 'Pantalla', ...box(400, 800), fills: [solid(WHITE)] }, [node('INSTANCE', { name, ...box(200, 40), fills: [solid(WHITE)], strokes: [solid(FAINT)], strokeWeight: 1 }, [node('TEXT', { fills: [solid(INK)] })])]);
  for (const name of ['Button', 'Card', 'Input/Stepper', 'Select menu', 'Radio group']) assert.deepEqual(await found([boxed(name)]), [], name);
  for (const name of ['Input', 'Campo de texto', 'TextField', 'Eingabefeld']) assert.equal((await found([boxed(name)])).length, 1, name);
  const set = node('COMPONENT_SET', { name: 'Input' }, [
    node('COMPONENT', { name: 'State=Default', ...box(320, 50) }, [field(FAINT)]),
    node('COMPONENT', { name: 'State=Disabled', ...box(320, 50) }, [field(FAINT)]),
  ]);
  assert.deepEqual((await run([set])).findings.map((f) => f.path), ['Input / State=Default']);
});

test('una etiqueta que se pulsa se reconoce por su texto; en la fila de una casilla se mide la casilla', async () => {
  reset();
  const text = () => node('TEXT', { name: 'Title', fills: [solid(INK)] });
  const screen = (kid: any) => node('FRAME', { name: 'Pantalla', ...box(400, 800), fills: [solid(WHITE)] }, [kid]);
  const PALE = [solid(hex('#F5F5F5'))];
  // Simple Design System: «Tag Toggle», un relleno gris claro con texto.
  assert.deepEqual(await found([screen(node('INSTANCE', { name: 'Tag Toggle', ...box(58, 32), fills: PALE }, [text()]))]), []);
  const row = (stroke: Color) => node('INSTANCE', { name: 'Radio button', ...box(320, 48), fills: PALE }, [node('ELLIPSE', { name: 'circle', ...box(20), strokes: [solid(stroke)], strokeWeight: 2 }), text()]);
  assert.deepEqual(await found([screen(row(INK))]), []);
  assert.deepEqual(await found([screen(row(FAINT))]), [['circle', 'Contraste del borde 1.31:1, mínimo 3:1 sobre Radio button (#F5F5F5)']]);
});

test('un componente no se mide contra la página de documentación, y una capa sin nombre no deja el mensaje a medias', async () => {
  reset();
  const docs = (kid: any, fill = DARK) => node('FRAME', { name: ' ', ...box(800, 800), fills: [solid(fill)] }, [kid]);
  // Sobre el marco oscuro se vería; donde se coloque, no se sabe.
  const pale = await run([docs(node('COMPONENT', { name: 'Input', ...box(320, 50), fills: [solid(hex('#F2F2F2'))] }))]);
  assert.deepEqual([pale.findings.length, pale.skippedGraphics], [0, 1]);
  assert.deepEqual(await found([docs(node('COMPONENT', { name: 'Input', ...box(320, 50), fills: [solid(WHITE)], strokes: [solid(FAINT)], strokeWeight: 1 }))]), [['Input', 'Contraste del borde 1.42:1, mínimo 3:1 sobre Input (#FFFFFF)']]);
  assert.deepEqual(await found([docs(icon(AMBER), WHITE)]), [['icon', 'Contraste del icono 2.24:1, mínimo 3:1 sobre la capa de detrás (#FFFFFF)']]);
});

test('los nombres de control valen en seis idiomas, y sus partes no cuentan', () => {
  for (const name of ['Input', 'Text Field', 'Search field', 'Select', 'Dropdown', 'Combobox', 'Checkbox', 'Switch', 'Campo', 'Desplegable', 'Interruptor', 'Champ de saisie', 'Case à cocher', 'Kontrollkästchen', 'Kippschalter', 'Caixa de texto', 'Casella', 'Form field'])
    assert.equal(isBoxedControl(name), true, name);
  for (const name of ['Button', 'Toggle button', 'Input/Label', 'Input helper', 'Dropdown menu', 'Select option', 'Checkbox list', 'Switch/Thumb', 'Selected card', 'Slider', 'Slider Field', 'Stepper', 'Form field group', 'Grupo de casillas'])
    assert.equal(isBoxedControl(name), false, name);
});

test('un campo cuyo recuadro es el componente sale una vez con todas sus instancias, y se vuelven a revisar todas', async () => {
  reset();
  const main = node('COMPONENT', { id: '6:1', name: 'Input', ...box(320, 50) });
  place([main], library);
  const instance = (id: string, y: number) => node('INSTANCE', { id, name: 'Input', main, ...box(320, 50, 0, y), fills: [solid(WHITE)], strokes: [solid(FAINT)], strokeWeight: 1 }, [node('TEXT', { id: `I${id};6:2`, fills: [solid(INK)] })]);
  const [one, two, three] = [instance('7:1', 0), instance('7:2', 60), instance('7:3', 120)];
  const first = await run([node('FRAME', { id: '7:0', name: 'Pantalla', ...box(400, 800), fills: [solid(WHITE)] }, [one, two, three])]);
  assert.deepEqual(first.findings.map((f) => [f.nodeId, f.message, f.ignoreKey]), [['7:1', 'Contraste del borde 1.42:1, mínimo 3:1 sobre Pantalla (#FFFFFF) (se repite en 3 instancias)', 'graphics|src:6:1']]);
  one.strokes = [solid(INK)];
  const again = await audit(only, { recheck: recheckTargets(first.findings) });
  assert.deepEqual(again.findings.map((f) => [f.nodeId, f.message]), [['7:2', 'Contraste del borde 1.42:1, mínimo 3:1 sobre Pantalla (#FFFFFF) (se repite en 2 instancias)']]);
});

test('una capa con otros hallazgos se vuelve a revisar entera, aunque uno salga con todas sus instancias', () => {
  const f = (checkId: string, ignoreKey: string, extra = {}) => ({ checkId, nodeId: '7:1', ignoreKey, ...extra }) as any;
  assert.deepEqual(recheckTargets([f('graphics', 'graphics|src:6:1'), f('spacing', 'spacing|7:1')]), [{ nodeId: '7:1' }]);
  assert.deepEqual(recheckTargets([f('graphics', 'graphics|src:6:1')]), [{ nodeId: '7:1', placed: true }]);
  assert.deepEqual(recheckTargets([f('contrast', 'contrast|src:6:1'), f('color', 'color|7:1', { overridden: true })]), [{ nodeId: '7:1', placed: true, overridden: true }]);
});

test('de un icono que ya se ve no se lee el trazo', async () => {
  reset();
  const shape = vector(INK);
  let reads = 0;
  Object.defineProperty(shape, 'strokes', { get: () => (reads++, []) });
  await run([node('FRAME', { name: 'Card', ...box(320, 200), fills: [solid(WHITE)] }, [node('INSTANCE', { name: 'icon', ...box(24) }, [shape])])]);
  assert.equal(reads, 0);
});
