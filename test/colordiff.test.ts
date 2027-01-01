import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deltaE, tintDiff, toLab } from '../src/colordiff';
import type { Lab } from '../src/colordiff';

const hex = (code: string) => toLab({ r: parseInt(code.slice(0, 2), 16) / 255, g: parseInt(code.slice(2, 4), 16) / 255, b: parseInt(code.slice(4), 16) / 255 });

test('la diferencia entre dos colores da lo mismo que los pares de comprobación de CIEDE2000', () => {
  // De los 34 de Sharma, Wu y Dalal (2005), los que pasan por cada rama: azules, grises, tonos opuestos, la vuelta del círculo
  // y colores casi negros. El 31-12-2026 salían los 34.
  const pairs: Array<[Lab, Lab, number]> = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.001], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, -0.001, 2.49], [50, 0.0011, -2.49], 4.7461],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[36.4612, 47.858, 18.3852], [36.2715, 50.5065, 21.2231], 1.4146],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [a, b, expected] of pairs) assert.ok(Math.abs(deltaE(a, b) - expected) < 0.0001, `${a} y ${b}: ${deltaE(a, b)}`);
});

test('de un color sRGB: el blanco y el negro son los extremos, y uno consigo mismo no cambia', () => {
  assert.deepEqual(hex('FFFFFF').map(Math.round).map(Math.abs), [100, 0, 0]);
  assert.deepEqual(hex('000000').map(Math.abs), [0, 0, 0]);
  assert.equal(Math.round(deltaE(hex('000000'), hex('FFFFFF'))), 100);
  assert.equal(deltaE(hex('2A5C9D'), hex('2A5C9D')), 0);
  // El negro se parece más a un casi negro que un rojo a un ámbar, que en OKLab no pasa.
  assert.ok(deltaE(hex('000000'), hex('151515')) < deltaE(hex('E83E3E'), hex('C98D25')));
});

test('dos colores son del mismo tono aunque uno sea mucho más oscuro, y un gris no es de ninguno', () => {
  const tint = (a: string, b: string) => tintDiff(hex(a), hex(b));
  assert.ok(tint('A1A1A1', '000000') < 0.01, 'dos grises');
  assert.ok(tint('B53030', '6B1D1D') < 10, 'dos rojos');
  assert.ok(tint('8FB4E0', '2A5C9D') < 10, 'dos azules');
  assert.ok(tint('A1A1A1', '367C39') > 10, 'un gris y un verde');
  assert.ok(tint('367C39', '2A5C9D') > 10, 'un verde y un azul');
});
