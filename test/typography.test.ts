import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeleted, addTextStyle, alias, audit, collection, context, float, library, node, place, reset, string, useVariables } from './figma';
import { applyFix, fixApplied, loadFonts } from '../src/fixes';
import { ALL_CHECKS } from '../src/settings';
import type { FixHint } from '../src/types';

const only = { enabled: Object.fromEntries(ALL_CHECKS.map((id) => [id, id === 'text'])) as any };
const inter = (style: string, size: number, line: number | 'AUTO', extra: Record<string, unknown> = {}) => ({
  fontName: { family: 'Inter', style }, fontSize: size, lineHeight: line === 'AUTO' ? { unit: 'AUTO' } : { unit: 'PIXELS', value: line }, ...extra,
});
const text = (props: Record<string, unknown>) => node('TEXT', { name: 'Label', ...props });
/** Dentro de un frame: un texto suelto en la página es un rótulo del lienzo. */
const put = (...texts: any[]) => place([node('FRAME', { name: 'Card' }, texts)]);
const run = async (language: 'es' | 'en' = 'es') => (await audit(only, { lang: language })).findings;
/** Lo que se dice de cada texto detrás de su tipografía. */
const hints = async (language?: 'es' | 'en') => (await run(language)).map((f) => f.message.replace(/^.*? (sin estilo|has no style)/, '').trim());

/** Los estilos del archivo de prueba de la ficha. */
function scale() {
  reset();
  addTextStyle('Heading', 'Heading', inter('Semi Bold', 24, 32));
  addTextStyle('Title', 'Title', inter('Semi Bold', 16, 24));
  addTextStyle('Label', 'Label', inter('Medium', 14, 20));
  addTextStyle('Body', 'Body', inter('Regular', 14, 20));
  addTextStyle('Caption', 'Caption', inter('Regular', 12, 16));
}

test('si un solo estilo del archivo vale lo mismo que un texto, se ofrece aplicarlo', async () => {
  scale();
  const twin = text(inter('Semi Bold', 16, 24));
  put(twin, text(inter('Semi Bold', 16, 24, { textStyleId: 'Title' })));
  const [found, ...rest] = await run();
  assert.equal(found.message, 'Inter Semi Bold 16 sin estilo (coincide con Title)');
  assert.deepEqual([found.fix, found.fixTo, rest.length], [{ kind: 'apply-style', field: 'textStyleId', styleId: 'Title' }, 'Title', 0]);
  assert.equal(fixApplied(twin, found.fix!), false);
  assert.equal(await applyFix(twin, found.fix!, await context()), true);
  assert.equal(twin.textStyleId, 'Title');
  assert.equal(fixApplied(twin, found.fix!), true);
  assert.deepEqual(await run(), []);
});

test('con dos estilos iguales no se elige ninguno, y uno de una biblioteca no se puede proponer', async () => {
  scale();
  addTextStyle('Body2', 'Paragraph', inter('Regular', 14, 20));
  addTextStyle('Lib', 'library/display', inter('Bold', 40, 48), true);
  put(text(inter('Regular', 14, 20)), text(inter('Bold', 40, 48)));
  const found = await run();
  assert.deepEqual(found.map((f) => f.message), ['Inter Regular 14 sin estilo (2 estilos coinciden: Body y Paragraph)', 'Inter Bold 40 sin estilo']);
  assert.deepEqual(found.map((f) => f.fix), [undefined, undefined]);
});

test('si ninguno vale lo mismo, se dice el más cercano y qué cambiaría', async () => {
  scale();
  put(
    text(inter('Semi Bold', 15, 'AUTO')),
    text(inter('Regular', 14, 20, { textCase: 'UPPER' })),
    text(inter('Bold', 24, 32)),
    text(inter('Regular', 12, 16, { textDecoration: 'UNDERLINE', letterSpacing: { unit: 'PERCENT', value: 2 } })),
  );
  assert.deepEqual(await hints(), [
    '(el más cercano es Title: tamaño 16, interlineado 24)',
    '(el más cercano es Body: mayúsculas como se escriben)',
    '(el más cercano es Heading: Semi Bold)',
    '(el más cercano es Caption: espaciado entre letras 0%, sin subrayar ni tachar)',
  ]);
  assert.deepEqual(await hints('en'), [
    '(closest is Title: size 16, line height 24)',
    '(closest is Body: case as typed)',
    '(closest is Heading: Semi Bold)',
    '(closest is Caption: letter spacing 0%, no underline or strikethrough)',
  ]);
  assert.ok((await run()).every((f) => !f.fix));
});

test('entre dos igual de cerca gana el de peso más parecido, después el mayor y después el que menos px cambie; los repetidos se dicen todos', async () => {
  scale();
  put(text(inter('Regular', 13, 'AUTO')), text(inter('Medium', 13, 'AUTO')));
  assert.deepEqual(await hints(), ['(el más cercano es Body: tamaño 14, interlineado 20)', '(el más cercano es Label: tamaño 14, interlineado 20)']);
  addTextStyle('Body2', 'Paragraph', inter('Regular', 14, 20));
  assert.equal((await hints())[0], '(los más cercanos son Body y Paragraph: tamaño 14, interlineado 20)');
  assert.equal((await hints('en'))[0], '(closest are Body and Paragraph: size 14, line height 20)');

  const spaced = (value: number) => ({ letterSpacing: { unit: 'PIXELS', value } });
  addTextStyle('Tight', 'Tight', inter('Bold', 40, 48, spaced(0.1)));
  addTextStyle('Wide', 'Wide', inter('Bold', 40, 48, spaced(0.5)));
  put(text(inter('Bold', 40, 48)), text(inter('Bold', 40, 48, spaced(0.4))), text(inter('Bold', 40, 'AUTO', spaced(0.6))), text(inter('Bold', 40, 48, spaced(0.3))));
  assert.deepEqual(await hints(), [
    '(el más cercano es Tight: espaciado entre letras 0.1 px)',
    '(el más cercano es Wide: espaciado entre letras 0.5 px)',
    '(el más cercano es Wide: interlineado 48, espaciado entre letras 0.5 px)',
    // Justo en medio de dos distintos: no se dice ninguno.
    '',
  ]);
});

test('un estilo de otra familia o de un tamaño lejano no se parece, aunque sea el único', async () => {
  scale();
  put(text(inter('Semi Bold', 19, 24)), text(inter('Regular', 48, 56)), text({ ...inter('Semi Bold', 16, 24), fontName: { family: 'Roboto', style: 'Semi Bold' } }));
  assert.deepEqual(await hints(), ['', '', '']);
});

test('el interlineado y el espaciado entre letras se comparan también entre px y porcentajes', async () => {
  reset();
  addTextStyle('Title', 'Title', inter('Semi Bold', 16, 24, { letterSpacing: { unit: 'PERCENT', value: 2.5 } }));
  put(
    text(inter('Semi Bold', 16, 24, { lineHeight: { unit: 'PERCENT', value: 150 }, letterSpacing: { unit: 'PIXELS', value: 0.4 } })),
    // Al mismo tanto por ciento, pero a otro tamaño: los px no son los del estilo.
    text(inter('Semi Bold', 15, 24, { lineHeight: { unit: 'PERCENT', value: 150 }, letterSpacing: { unit: 'PERCENT', value: 2.5 } })),
  );
  assert.deepEqual(await hints(), ['(coincide con Title)', '(el más cercano es Title: tamaño 16, interlineado 24)']);
});

test('los detalles deciden si es el mismo estilo, y solo se cuentan cuando lo demás coincide', async () => {
  scale();
  const line = { textDecoration: 'UNDERLINE', textDecorationStyle: 'SOLID', textDecorationOffset: { unit: 'AUTO' } };
  addTextStyle('Link', 'Link', inter('Medium', 14, 20, line));
  put(
    text(inter('Regular', 14, 20, { paragraphSpacing: 8 })),
    // Un estilo no dice sus funciones OpenType: con una puesta en el texto, no se sabe si se perdería.
    text(inter('Regular', 14, 20, { openTypeFeatures: { TNUM: true } })),
    text(inter('Regular', 15, 20, { paragraphSpacing: 8 })),
    text(inter('Medium', 14, 20, line)),
    text(inter('Medium', 14, 20, { ...line, textDecorationStyle: 'WAVY' })),
  );
  assert.deepEqual(await hints(), [
    '(el más cercano es Body: otro espaciado entre párrafos)',
    '(el más cercano es Body: puede cambiar las funciones OpenType)',
    '(el más cercano es Body: tamaño 14)',
    '(coincide con Link)',
    '(el más cercano es Link: otro estilo de subrayado)',
  ]);
});

test('con varias tipografías se dicen cuáles, y con alguna variable no se compara; con una parte en otro interlineado, sí', async () => {
  scale();
  const mixed = (globalThis as any).figma.mixed;
  const bold = { family: 'Inter', style: 'Bold' };
  put(
    text({ ...inter('Regular', 14, 20), fontName: mixed, fonts: [bold, { family: 'Inter', style: 'Regular' }, bold] }),
    text({ ...inter('Regular', 14, 20), fontSize: mixed, sizes: [14, 20, 24, 40 / 3] }),
    text(inter('Regular', 14, 20, { boundVariables: { letterSpacing: alias('V') } })),
    text(inter('Regular', 14, 20, { lineHeight: mixed })),
  );
  const found = await run();
  assert.deepEqual(found.map((f) => f.message), [
    'Varias tipografías sin estilo (Inter Bold 14, Inter Regular 14)',
    'Varias tipografías sin estilo (Inter Regular 14, Inter Regular 20, Inter Regular 24…)',
    'Inter Regular 14 sin estilo',
    'Inter Regular 14 sin estilo (el más cercano es Body: interlineado 20)',
  ]);
  assert.ok(found.every((f) => !f.fix));
});

test('una fuente variable que Figma da por mezclada cuenta como una sola si es la misma en todo el texto', async () => {
  scale();
  const mixed = (globalThis as any).figma.mixed;
  const variable = (style: string, wght: number) => ({ family: 'Inter', style, variationSettings: { wght, slnt: 0 } });
  const part = (style: string, wght: number) => ({ fontName: variable(style, wght), fontSize: 14, openTypeFeatures: {} });
  const texts = (extra: Record<string, unknown>, ...segments: any[]) => text({ ...inter('Regular', 14, 20), fontName: mixed, openTypeFeatures: mixed, fonts: segments.map((s) => s.fontName), segments, ...extra });
  const twin = texts({}, part('Regular', 400), part('Regular', 400));
  put(twin, texts({ fontSize: 15 }, { ...part('Regular', 400), fontSize: 15 }), texts({}, part('Regular', 400), part('Regular', 450)), texts({}, part('Regular', 400), part('Bold', 700)));
  const found = await run();
  assert.deepEqual(found.map((f) => f.message), [
    'Inter Regular 14 sin estilo (coincide con Body)',
    'Inter Regular 15 sin estilo (el más cercano es Body: tamaño 14)',
    // Dos pesos distintos del mismo nombre: no es una sola fuente.
    'Inter Regular 14 sin estilo',
    'Varias tipografías sin estilo (Inter Regular 14, Inter Bold 14)',
  ]);
  assert.equal(await applyFix(twin, found[0].fix!, await context()), true);
  assert.equal(twin.textStyleId, 'Body');
});

test('de un texto con estilo solo en una parte se dice la tipografía de lo demás', async () => {
  scale();
  const mixed = (globalThis as any).figma.mixed;
  const part = (textStyleId: string, style: string, fontSize = 14) => ({ textStyleId, fontName: { family: 'Inter', style }, fontSize });
  const texts = (...segments: any[]) => text({ textStyleId: mixed, fontName: mixed, segments });
  put(
    texts(part('Body', 'Regular'), part('', 'Bold'), part('Body', 'Regular'), part('', 'Bold')),
    texts(part('Title', 'Semi Bold', 16), part('', 'Regular', 40 / 3), part('', 'Medium', 12)),
    texts(part('Title', 'Semi Bold', 16), part('Body', 'Regular')),
  );
  assert.deepEqual((await run()).map((f) => f.message), ['Parte del texto sin estilo (Inter Bold 14)', 'Parte del texto sin estilo (Inter Regular 13.33, Inter Medium 12)']);
  assert.deepEqual((await run('en')).map((f) => f.message)[0], 'Part of the text has no style (Inter Bold 14)');
});

test('sin la fuente instalada se dice el estilo, pero no se ofrece aplicarlo', async () => {
  scale();
  put(text(inter('Regular', 14, 20, { hasMissingFont: true })));
  assert.deepEqual((await run()).map((f) => [f.message, f.fix]), [['Inter Regular 14 sin estilo (coincide con Body, pero falta la fuente)', undefined]]);
});

test('un estilo con variables coincide si en el modo de la capa vale lo mismo, también en el peso y la familia', async () => {
  reset();
  useVariables(
    [collection('CM', 'Mode', ['base', 'bold'])],
    [
      float('VS', 'text/size', 'CM', { base: 14, bold: 16 }, ['FONT_SIZE']),
      float('VW', 'text/weight', 'CM', { base: 400, bold: 700 }, ['FONT_WEIGHT']),
      string('VF', 'text/family', 'CM', { base: 'Inter', bold: 'Inter' }, ['FONT_FAMILY']),
      float('VL', 'text/line', 'CM', { base: 20, bold: 24 }, ['LINE_HEIGHT']),
    ],
  );
  // La tipografía del estilo es la del modo por defecto: manda la variable.
  const boundVariables = { fontSize: alias('VS'), fontWeight: alias('VW'), fontFamily: alias('VF'), lineHeight: alias('VL') };
  addTextStyle('Body', 'Body', inter('Regular', 14, 20, { boundVariables }));
  const bold = text(inter('Bold', 16, 24, { explicitVariableModes: { CM: 'bold' } }));
  put(text(inter('Regular', 14, 20)), text(inter('Bold', 16, 24)), bold, text(inter('Medium', 14, 20)), text(inter('Bold Italic', 16, 24, { explicitVariableModes: { CM: 'bold' } })));
  const found = await run();
  assert.deepEqual(found.map((f) => f.message.slice(f.message.lastIndexOf('('))), [
    '(coincide con Body)',
    '(el más cercano es Body: peso 400, tamaño 14, interlineado 20)',
    '(coincide con Body)',
    '(el más cercano es Body: peso 400)',
    '(el más cercano es Body: peso 700)',
  ]);
  assert.equal(await applyFix(bold, found[2].fix!, await context()), true);
});

test('un estilo con una variable que no se puede resolver no se propone ni se compara', async () => {
  reset();
  addDeleted(float('VS', 'text/size', 'gone', {}, ['FONT_SIZE']));
  addTextStyle('Body', 'Body', inter('Regular', 14, 20, { boundVariables: { fontSize: alias('VS') } }));
  put(text(inter('Regular', 14, 20)));
  assert.deepEqual(await hints(), ['']);
});

test('en una instancia, el estilo se dice solo si ella cambia la tipografía', async () => {
  scale();
  const main = node('COMPONENT', { id: '1:1', name: 'Card' }, [text(inter('Regular', 14, 20, { id: '1:2', textStyleId: 'Body' }))]);
  place([main], library);
  const instance = (id: string, props: Record<string, unknown>, fields: string[]) =>
    node('INSTANCE', { id, name: 'Card', main, overrides: [{ id: `I${id};1:2`, overriddenFields: fields }] }, [text({ id: `I${id};1:2`, ...props })]);
  place([
    instance('2:1', inter('Regular', 14, 20, { characters: 'Otro' }), ['characters']),
    instance('2:2', inter('Regular', 12, 16), ['fontSize', 'lineHeight', 'textStyleId']),
  ]);
  const found = await run();
  assert.deepEqual(found.map((f) => [f.nodeId, f.message, f.fixTo]), [
    ['I2:2;1:2', 'Inter Regular 12 sin estilo (coincide con Caption) (override en instancia)', 'Caption'],
  ]);
});

test('aplicar el estilo se omite si el texto o el estilo cambiaron desde la auditoría', async () => {
  const hint: FixHint = { kind: 'apply-style', field: 'textStyleId', styleId: 'Body' };
  const attempt = async (layer: any) => {
    const before = layer.textStyleId;
    const done = await applyFix(layer, hint, await context());
    assert.equal(layer.textStyleId, done ? 'Body' : before);
    return done;
  };
  scale();
  assert.equal(await attempt(text(inter('Regular', 14, 20))), true);
  assert.equal(await attempt(text(inter('Regular', 15, 20))), false);
  assert.equal(await attempt(text(inter('Regular', 14, 20, { paragraphIndent: 4 }))), false);
  assert.equal(await attempt(text(inter('Regular', 14, 20, { boundVariables: { letterSpacing: alias('V') } }))), false);
  assert.equal(await attempt(text(inter('Regular', 14, 20, { textStyleId: 'Label' }))), false);
  assert.equal(await attempt(text({ ...inter('Regular', 14, 20), fontName: (globalThis as any).figma.mixed, fonts: [] })), false);
  assert.equal(await attempt(node('FRAME', { textStyleId: '' })), false);
  addTextStyle('Body', 'Body', inter('Regular', 14, 22));
  assert.equal(await attempt(text(inter('Regular', 14, 20))), false);
  reset();
  assert.equal(await attempt(text(inter('Regular', 14, 20))), false);
});

test('las fuentes de una tanda se piden una vez cada una y todas a la vez, y la que falle solo para a sus textos', async () => {
  scale();
  const layers = [text(inter('Regular', 14, 20)), text(inter('Semi Bold', 16, 24)), text(inter('Regular', 14, 20)), text(inter('Medium', 14, 20))];
  put(...layers);
  const items = (await run()).map((f) => ({ node: layers.find((layer) => layer.id === f.nodeId), fix: f.fix! }));
  const api = (globalThis as any).figma;
  const load = api.loadFontAsync;
  const asked: string[] = [];
  let release = () => {};
  const loading = new Promise<void>((done) => (release = done));
  api.loadFontAsync = async (font: FontName) => {
    asked.push(font.style);
    await loading;
    if (font.style === 'Medium') throw new Error('No se pudo cargar');
    await load(font);
  };
  try {
    const ctx = await context();
    const ready = loadFonts([...items, { node: null, fix: items[0].fix }], ctx);
    await new Promise((done) => setTimeout(done));
    // Ya están todas pedidas y no ha vuelto ninguna.
    assert.deepEqual(asked, ['Regular', 'Semi Bold', 'Medium']);
    release();
    await ready;
    const done = [];
    for (const { node: layer, fix } of items) done.push(await applyFix(layer, fix, ctx).catch(() => 'falla'));
    assert.deepEqual(done, [true, true, true, 'falla']);
    assert.equal(asked.length, 3);
  } finally {
    api.loadFontAsync = load;
  }
});

test('con la fuente del estilo en una variable, se carga también la del modo del texto', async () => {
  reset();
  useVariables([collection('CM', 'Brand', ['base', 'otra'])], [string('VF', 'title/style', 'CM', { base: 'Semi Bold', otra: 'Bold' }, ['FONT_STYLE'])]);
  addTextStyle('Title', 'Title', inter('Semi Bold', 16, 24, { boundVariables: { fontStyle: alias('VF') } }));
  const layer = text(inter('Regular', 16, 24, { explicitVariableModes: { CM: 'otra' } }));
  put(layer);
  const [found] = await run();
  assert.equal(found.message, 'Inter Regular 16 sin estilo (el más cercano es Title: Bold)');
  const api = (globalThis as any).figma;
  const load = api.loadFontAsync;
  const asked: string[] = [];
  api.loadFontAsync = async (font: FontName) => {
    asked.push(font.style);
    await load(font);
  };
  try {
    assert.equal(await applyFix(layer, found.choices![0].fix, await context()), true);
    assert.deepEqual(asked, ['Regular', 'Semi Bold', 'Bold']);
  } finally {
    api.loadFontAsync = load;
  }
});

test('de un texto que no se parece a ningún estilo solo se leen la fuente y el tamaño', async () => {
  scale();
  const layers = [text(inter('Regular', 40, 48)), text(inter('Regular', 15, 20)), text(inter('Regular', 14, 20))];
  const reads = layers.map((layer) => {
    const seen = new Set<string>();
    for (const key of ['lineHeight', 'letterSpacing', 'paragraphSpacing', 'textWrapStyle']) {
      const value = layer[key];
      Object.defineProperty(layer, key, { get: () => (seen.add(key), value), configurable: true });
    }
    return seen;
  });
  put(...layers);
  await run();
  const all = ['lineHeight', 'letterSpacing', 'paragraphSpacing', 'textWrapStyle'];
  assert.deepEqual(reads.map((seen) => [...seen]), [[], all, all]);
});
