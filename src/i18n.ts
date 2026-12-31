// Textos en dos idiomas. Cada cadena lleva sus dos versiones juntas, en el sitio donde se usa:
// el tipo obliga a escribir las dos, así que ningún mensaje se queda sin traducir.

export type Lang = 'en' | 'es';

/** Ajuste de idioma: automático sigue el idioma del sistema (navigator.language de la UI). */
export type LanguageSetting = 'auto' | Lang;

export interface Text {
  en: string;
  es: string;
}

/** «A», «A y B», «A, B y C», «A, B, C y 2 más». */
export function listOf(items: readonly string[]): Text {
  const list = (and: string, more: string) => {
    const shown = items.length > 3 ? [...items.slice(0, 3), `${items.length - 3} ${more}`] : items;
    return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} ${and} ${shown[shown.length - 1]}` : shown[0] ?? '';
  };
  return { es: list('y', 'más'), en: list('and', 'more') };
}

/** Idioma efectivo. En automático y sin idioma del sistema conocido (el sandbox no tiene navigator), inglés. */
export function resolveLang(setting: string | undefined, locale?: string | null): Lang {
  if (setting === 'en' || setting === 'es') return setting;
  return locale && /^es\b/i.test(locale) ? 'es' : 'en';
}
