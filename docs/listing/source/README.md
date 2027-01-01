# Fuentes de las imágenes de la ficha y del README

`npm run images` rehace el icono, las cinco imágenes de la ficha y las de los README con el panel tal como está en `src/`. Tarda unos 25 segundos y necesita Chrome (si no está en su sitio de siempre, su ruta va en `CHROME_PATH`). Trabaja en `dist/images` y solo copia a `docs/` si han salido todas.

| Archivo | Para qué |
|---|---|
| `mock.js` | Datos simulados de un "Acme Design System" ficticio. Parámetros: `lang=en\|es`, `view=main\|results\|settings\|report\|done` (`done`: sin hallazgos, con el veredicto), `open=<ids de regla>` (o de componente, `set:Card`), `by=impact\|component` (la lista por impacto o por componente), `focus=<id>`, que sube ese grupo hasta justo debajo de la cabecera, y `choose=<texto>`, que abre las opciones de la primera fila que lo contenga |
| `frame.html` | Mete la UI en un iframe de 440 × 700 con `zoom: 2`. Chrome sin interfaz no admite ventanas tan estrechas y, sin él, la captura sale cortada |
| `listing.html` | Las cinco imágenes de 1920 × 1080 (`?slide=1…5`) |
| `banner.html` | El banner de los README, 1280 × 640 al doble (`?lang=en\|es`) |
| `button.html` | El botón de los README, 128 px de alto, ya al doble (`?lang=en\|es`). El ancho de cada idioma está en `scripts/images.mjs` |
| `readme.html` | Las tarjetas de los README y el antes y después de las correcciones (`?piece=…&lang=en\|es`). Los pasos animados (`docs/readme/pelusa-*.svg`) los escribe `scripts/images.mjs` |
| `icon.html` | El icono, a 1024 px o al tamaño de `?size=` (128 para el formulario) |
| `serve.mjs` | Servidor local para todo lo anterior |
| `build-slide.js`, `bg.html` | Montaban en Figma un borrador editable de la ficha. Siguen con la marca anterior: hay que rehacerlos antes de volver a usarlos |

Las capturas que usa cada imagen, y con qué parámetros, están en `scripts/images.mjs`. Después de cambiar `listing.html`, comprobar que ninguna pelusa tapa texto ni botones de la captura.
