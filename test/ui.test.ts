// El panel entero, con el sandbox de verdad: tras cada corrección, la lista tiene que decir lo que diría una auditoría nueva.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHITE, alias, collection, color, float, node, page, reset, solid, useVariables } from './figma';
import { $, $$, ABOUT, action, audit, button, cardWithSlot, choose, clean, click, fix, grey, handlers, hold, hugging, inPanel, label, line, lines, open, pick, press, report, screen, sent, set, settle, text, twoGreys, undo, undoLate, until, upToDate, update } from './ui';

/** Variables de color de un uso, cada una con su gris. */
const greys = (scope: string, values: Record<string, string>) =>
  useVariables([collection('S', 'Semantic')], Object.entries(values).map(([name, hex]) => color(name, name, 'S', { value: grey(hex) }, [scope])));
const scale = (scope: string, ...steps: number[]) =>
  useVariables([collection('S', 'Dimensions')], steps.map((n) => float(`s${n}`, `step/${n}`, 'S', { value: n }, [scope])));
const colorOf = (layer: any): string | undefined => layer.fills[0].boundVariables?.color?.id;
const findings = (id: string) => inPanel().filter((row) => row.startsWith(id));

// ---------- Lo demás que se decía de la capa ----------

test('tras «Corregir» el color exacto de unos textos, lo que se ofrece para su contraste sigue valiendo', async () => {
  reset();
  twoGreys();
  const texts = ['Uno', 'Dos', 'Tres'].map((name) => label(name));
  await open([screen(texts)]);
  await fix('color');
  assert.deepEqual(texts.map(colorOf), ['placeholder', 'placeholder', 'placeholder']);
  await upToDate();
  await choose(line('contrast'));
  assert.deepEqual(texts.map(colorOf), ['secondary', 'secondary', 'secondary']);
  await upToDate();
});

test('enlazar el color exacto de un texto cambia cómo se ve en oscuro, para bien o para mal, y la lista lo dice', async () => {
  const backgrounds = [
    { fill: solid(WHITE, { boundVariables: { color: alias('bg') } }), before: 1, after: 0 },
    { fill: solid(grey('F2')), before: 0, after: 1 },
  ];
  for (const { fill, before, after } of backgrounds) {
    reset();
    useVariables(
      [collection('C', 'Color', ['Light', 'Dark'])],
      [color('text', 'text/primary', 'C', { Light: grey('1E'), Dark: grey('FF') }, ['TEXT_FILL']), color('bg', 'bg/default', 'C', { Light: grey('FF'), Dark: grey('1E') }, ['FRAME_FILL'])],
    );
    await open([node('COMPONENT', { name: 'Card', description: ABOUT, layoutMode: 'VERTICAL', fills: [fill] }, [label('Title', '1E')])]);
    assert.equal(findings('Contraste').length, before);
    await fix('color');
    assert.equal(findings('Contraste').length, after);
    await upToDate();
  }
});

test('elegir el color de un slot no se lleva lo que se dice de cómo está definido', async () => {
  reset();
  greys('FRAME_FILL', { 'bg/subtle': 'F0', 'bg/muted': 'E6' });
  await open([cardWithSlot({}, { fills: [solid(grey('EE'))] })]);
  assert.equal(findings('Slots').length, 1);
  await choose(line('color', 'Content'));
  assert.equal(findings('Slots').length, 1);
  await upToDate();
});

test('elegir los pasos de un componente, uno tras otro, no repite lo que se dice de sus slots', async () => {
  reset();
  scale('GAP', 8, 12, 16);
  await open([cardWithSlot({ paddingLeft: 10, paddingRight: 11, paddingTop: 13 })]);
  for (let left = 3; left; left--) {
    assert.equal(lines('spacing').length, left);
    await choose(line('spacing'));
    await upToDate();
  }
});

test('elegir el color de una instancia con un slot suelto no repite lo de dentro', async () => {
  reset();
  greys('FRAME_FILL', { 'bg/subtle': 'F0', 'bg/muted': 'E6' });
  const slotOf = (name: string, maxChildren: number | null) => ({ type: 'SLOT', description: name, slotSettings: { minChildren: null, maxChildren }, preferredValues: [] });
  const main = node('COMPONENT', { id: '4:100', name: 'List', fills: [solid(WHITE)], componentPropertyDefinitions: { 'Content#9:0': slotOf('Filas', 2), 'Foot#9:1': slotOf('Pie', null) } }, [
    node('SLOT', { id: '4:150', name: 'Content', componentPropertyReferences: { slotContentId: 'Content#9:0' } }),
    node('SLOT', { id: '4:151', name: 'Foot', componentPropertyReferences: { slotContentId: 'Foot#9:1' } }),
  ]);
  const loose = node('SLOT', { id: 'I4:171;4:150', name: 'Content' }, ['4:201', '4:202', '4:203'].map((id) => node('FRAME', { id, name: id })));
  const foot = node('SLOT', { id: 'I4:171;4:151', name: 'Foot' }, [node('FRAME', { id: '4:301', name: 'Pie propio', fills: [solid(grey('CC'))] })]);
  const instance = node('INSTANCE', { id: '4:171', name: 'List', main, fills: [solid(grey('EE'))], overrides: [{ id: '4:171', overriddenFields: ['fills'] }] }, [loose, foot]);
  loose.parent = null;
  await open([instance], [main]);
  await choose(lines('color', 'List').find((row) => $$('.row-choose', row).length)!);
  await upToDate();
});

// ---------- Lo que se decía en otras capas ----------

test('elegir el color del texto de un componente pone al día el contraste de sus instancias', async () => {
  reset();
  twoGreys();
  const { main, instance } = button('8A');
  await open([main, screen([instance('2:1'), instance('2:2')])]);
  assert.equal(findings('Contraste').length, 2);
  await choose(lines('contrast').find((row) => $$('.row-choose', row).length)!);
  assert.equal(findings('Contraste').length, 0);
  await upToDate();
});

test('elegir el color del trazo de un icono pone al día el contraste del icono', async () => {
  reset();
  greys('SHAPE_FILL', { 'icon/default': '80', 'icon/subtle': 'A0' });
  const small = { width: 24, height: 24, absoluteBoundingBox: { x: 0, y: 0, width: 24, height: 24 } };
  await open([screen([node('FRAME', { name: 'icon/search', ...small }, [node('VECTOR', { name: 'Vector', ...small, fills: [solid(grey('99'))] })])])]);
  assert.equal(findings('Contraste de iconos').length, 1);
  await choose(line('color', 'Vector'), /default/);
  assert.equal(findings('Contraste de iconos').length, 0);
  await upToDate();
});

test('en un texto que cambia su instancia también se vuelve a mirar el contraste', async () => {
  reset();
  greys('TEXT_FILL', { 'text/placeholder': '80', 'text/secondary': '5C' });
  const { main, instance } = button('5C');
  main.children[0].fills = [solid(grey('5C'), { boundVariables: { color: alias('text/secondary') } })];
  await open([screen([instance('2:1', '74')])], [main]);
  assert.equal(findings('Contraste').length, 0);
  await choose(line('color', 'Label'), /placeholder/);
  assert.equal(findings('Contraste').length, 1);
  await upToDate();
});

test('de dos instancias con el mismo texto cambiado, al corregir una se vuelve a contar lo que se repetía', async () => {
  reset();
  twoGreys();
  const { main, instance } = button('5C');
  await open([screen([instance('2:1', '8A'), instance('2:2', '8A')])], [main]);
  await choose(lines('color', 'Label').filter((row) => $$('.row-choose', row).length).pop()!, /placeholder/);
  await upToDate();
});

test('elegir un padding cambia el tamaño del componente, y con él su objetivo táctil', async () => {
  const button = (pad: number, content: number) =>
    node('COMPONENT_SET', { name: 'Button', description: ABOUT, componentPropertyDefinitions: { State: { type: 'VARIANT', defaultValue: 'Default', variantOptions: ['Default', 'Hover'] } } },
      ['Default', 'Hover'].map((state, i) => hugging('COMPONENT', `State=${state}`, pad, () => content, { x: i * 100 })));
  const inner = () => {
    const content = hugging('FRAME', 'Content', 3, () => 17);
    return hugging('COMPONENT', 'Button', 0, () => content.height, { description: ABOUT }, [content]);
  };
  // 23 px pasan a 25, 25 pasan a 23 y, con el padding en una capa de dentro, 23 a 25.
  for (const [main, before, after] of [[() => button(3, 17), 1, 0], [() => button(5, 15), 0, 1], [inner, 1, 0]] as const) {
    reset();
    scale('GAP', 2, 4, 8);
    await open([main()]);
    assert.equal(findings('Objetivo táctil').length, before);
    await choose(line('spacing'), /^4 ·/);
    assert.equal(findings('Objetivo táctil').length, after);
    await upToDate();
  }
});

// ---------- Deshacer ----------

test('tras deshacer con Ctrl+Z, sin el aviso, «Actualizar la lista» trae de vuelta lo que se quitó', async () => {
  const slot = () => {
    greys('FRAME_FILL', { 'bg/subtle': 'F0' });
    return open([cardWithSlot({}, { fills: [solid(grey('EE'))] })]);
  };
  const overridden = () => {
    twoGreys();
    const { main, instance } = button('5C');
    return open([screen([instance('2:1', '7A')])], [main]);
  };
  for (const [start, layer, which] of [[slot, 'Content', 0], [overridden, 'Label', /secondary/]] as const) {
    reset();
    await start();
    const before = inPanel();
    await choose(line('color', layer), which);
    assert.notDeepEqual(inPanel(), before);
    await undoLate();
    await update();
    assert.deepEqual(inPanel(), before);
    await upToDate();
  }
});

test('«Actualizar la lista» no pierde lo de un slot cuando es lo único que se dice de su componente', async () => {
  reset();
  await open([cardWithSlot()]);
  assert.equal(findings('Slots').length, 1);
  await undoLate();
  await update();
  assert.equal(findings('Slots').length, 1);
  await upToDate();
});

test('«Deshacer» devuelve la lista de antes, también antes de que se vuelva a mirar la capa', async () => {
  reset();
  twoGreys();
  const uno = label('Uno', '8A');
  await open([screen([uno])]);
  const before = inPanel();
  await choose(line('contrast', 'Uno'));
  assert.equal(findings('Contraste').length, 0);
  await undo();
  assert.deepEqual([inPanel(), colorOf(uno)], [before, undefined]);
  pick(line('contrast', 'Uno'));
  await until('recheck');
  press('z', { ctrlKey: true });
  await settle();
  assert.deepEqual([inPanel(), colorOf(uno)], [before, undefined]);
  await upToDate();
});

test('dos correcciones seguidas: se deshace la segunda con el aviso y la primera con Ctrl+Z', async () => {
  reset();
  twoGreys();
  const [uno, dos] = [label('Uno', '8A'), label('Dos', '8C', { fills: [solid(grey('70')), solid(grey('8C'))] })];
  await open([screen([uno, dos])]);
  const start = inPanel();
  await choose(line('contrast', 'Uno'));
  const middle = inPanel();
  await choose(line('color', 'Dos'));
  await undo();
  assert.deepEqual(inPanel(), middle);
  press('z', { ctrlKey: true });
  await settle();
  assert.equal(colorOf(uno), undefined);
  await update();
  assert.deepEqual(inPanel(), start);
});

// ---------- Mientras se vuelve a mirar ----------

test('otra corrección de la misma capa, pulsada antes de que se vuelva a mirar, espera y se aplica', async () => {
  reset();
  greys('TEXT_FILL', { 'text/tertiary': '8E', 'text/placeholder': '94', 'text/secondary': '5C' });
  const uno = label('Uno', '90');
  await open([screen([uno])]);
  pick(line('color', 'Uno'));
  await until('recheck');
  await choose(line('contrast', 'Uno'));
  assert.deepEqual([colorOf(uno), findings('Contraste').length], ['text/secondary', 0]);
  await upToDate();
});

test('lo que espera no se aplica si al volver a mirar la capa ya no hace falta', async () => {
  reset();
  greys('TEXT_FILL', { 'text/tertiary': '66', 'text/secondary': '5C' });
  const uno = label('Uno', '90');
  await open([screen([uno])]);
  pick(line('color', 'Uno'), /tertiary/);
  await until('recheck');
  await choose(line('contrast', 'Uno'));
  assert.deepEqual([colorOf(uno), sent('fix').length], ['text/tertiary', sent('fixed').length]);
  await upToDate();
});

test('una corrección que espera lo dice, y Ctrl+Z no deshace otra cosa mientras tanto', async () => {
  const notice = () => [text('.toast span'), $$(action('undo')).length];
  // Con la primera, el texto ya llega, y la segunda no hace falta; o sigue sin llegar.
  for (const [tertiary, bound, last] of [['66', 'text/tertiary', ['', 0]], ['8E', 'text/secondary', ['1 corregido', 1]]] as const) {
    reset();
    greys('TEXT_FILL', { 'text/tertiary': tertiary, 'text/secondary': '5C' });
    const uno = label('Uno', '90');
    await open([screen([uno])]);
    pick(line('color', 'Uno'), /tertiary/);
    await until('fixed');
    const release = hold();
    await until('recheck');
    const first = notice();
    pick(line('contrast', 'Uno'));
    await new Promise((done) => setTimeout(done, 320));
    const waiting = notice();
    press('z', { ctrlKey: true });
    release();
    await settle();
    assert.deepEqual([first, waiting, notice(), colorOf(uno)], [['1 corregido', 1], ['Corrigiendo 1…', 0], last, bound]);
    await upToDate();
  }
});

test('las opciones abiertas en otra línea siguen abiertas cuando vuelve la corrección de antes', async () => {
  reset();
  twoGreys();
  await open([screen([label('Uno'), label('Dos', '80')])]);
  const release = hold();
  click($('.row-fix', line('color', 'Uno')));
  click($('.row-choose', line('color', 'Dos')));
  const options = $$('.choice').length;
  assert.ok(options);
  release();
  await settle();
  assert.equal($$('.choice').length, options);
  await upToDate();
});

// ---------- Lo que se dice ----------

test('con otro idioma en los ajustes, lo que se vuelve a mirar sigue en el de la lista', async () => {
  reset();
  twoGreys();
  await open([screen([label('Uno', '8A'), label('Dos', '8A')])]);
  await set('language', 'en');
  try {
    await choose(line('color', 'Uno'));
    const said = report().match(/Contrast[e]? \d.*/g)!;
    assert.deepEqual([said.length, said.every((message) => message.startsWith('Contraste'))], [2, true], said.join('\n'));
  } finally {
    await set('language', 'auto');
  }
});

test('un radio cambia todas las esquinas que lo tienen, y dice cuántas son si no son todas', async () => {
  for (const [bottom, title] of [[0, 'Ajustar a 12 y enlazar step/12 en 2 esquinas'], [9, 'Ajustar a 12 y enlazar step/12']] as const) {
    reset();
    scale('CORNER_RADIUS', 4, 8, 12);
    const box = node('FRAME', { name: 'Hoja', cornerRadius: bottom ? 9 : figma.mixed, topLeftRadius: 9, topRightRadius: 9, bottomLeftRadius: bottom, bottomRightRadius: bottom });
    await open([screen([box])]);
    assert.equal(lines('spacing').length, 1);
    click($('.row-choose', line('spacing')));
    const option = $$('.choice').find((o) => /12/.test(o.textContent))!;
    assert.equal(option.getAttribute('title'), title);
    click(option);
    await settle();
    const now = bottom ? 12 : 0;
    assert.deepEqual([box.topLeftRadius, box.topRightRadius, box.bottomLeftRadius, box.bottomRightRadius], [12, 12, now, now]);
    await upToDate();
  }
});

test('al corregir dentro de una selección bloqueada, lo demás de la capa sigue en la lista', async () => {
  reset();
  twoGreys();
  const uno = label('Uno', '80');
  await open([screen([uno], { locked: true })]);
  await set('skipLocked', true);
  page.selection = [uno];
  handlers.selectionchange();
  await settle();
  click(action('scope', { scope: 'selection' }));
  await audit();
  await choose(line('color', 'Uno'), /placeholder/);
  const after = inPanel();
  await audit();
  assert.deepEqual(after, inPanel());
  click(action('scope', { scope: 'page' }));
});

test('un nombre con HTML se lee tal cual en la lista y en el informe', async () => {
  reset();
  twoGreys();
  const name = '<b onclick="x()">Uno & "dos"</b>';
  await open([screen([label(name)])]);
  assert.ok(clean(line('color', name).textContent).includes(name));
  assert.ok(report().includes(name));
  assert.equal(text('.notice'), '');
});
