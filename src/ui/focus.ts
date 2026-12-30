// Dónde queda el foco al redibujar. El DOM se reconstruye entero en cada cambio, así que el elemento que lo tenía se
// busca otra vez por sus data-* y, si ya no está (una fila corregida, un aviso cerrado), el foco va a lo más cercano.
// Sin esto, el teclado y el lector de pantalla vuelven al principio de la página.

/** Un valor entre comillas en un selector de atributo. */
const quoted = (value: string) => `"${value.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ')}"`;

/**
 * El selector de un elemento por todos sus data-*, que juntos lo distinguen: dos filas llevan la misma acción y solo
 * cambia la clave. undefined si no lleva ninguno.
 */
export function selectorOf(data: Record<string, string | undefined>): string | undefined {
  const parts = Object.entries(data).map(([name, value]) => `[data-${name}=${quoted(value ?? '')}]`);
  return parts.length ? parts.join('') : undefined;
}

/** De una lista en la que falta `at`, por dónde seguir: primero lo de después y, si no queda nada, lo de antes. */
export function neighbours<T>(items: readonly T[], at: number): T[] {
  if (at < 0) return [];
  return [...items.slice(at + 1), ...items.slice(0, at).reverse()];
}
