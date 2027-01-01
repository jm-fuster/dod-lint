<p align="center">
  <img src="docs/readme/es/banner.png" alt="DoD Lint: tu sistema de diseño tiene pelusas. 18 reglas; variables, modos y slots; correcciones seguras; gratis" width="100%">
</p>

<p align="center">
  <a href="https://www.figma.com/community/plugin/1687960342520583098"><img src="docs/readme/es/button.png" width="392" alt="Consíguelo en Figma Community"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>Español</b><br>
  <sub>Gratis · El plugin habla los dos · Sin acceso a la red</sub>
</p>

Plugin de Figma que comprueba si una página, una selección o un archivo entero cumple una **Definición de hecho** de sistema de diseño: dieciocho comprobaciones que van desde el auto layout y los tokens hasta los estados, el objetivo táctil, los slots, las instancias desvinculadas, la documentación y el contraste. Devuelve una lista navegable de hallazgos, un informe en Markdown y correcciones seguras para los casos en los que ya existe la variable correcta.

Es gratis, todo: auditar la selección, la página o el archivo entero, aplicar correcciones y exportar el informe. La interfaz y los hallazgos están en inglés y en español. En automático sigue el idioma del sistema, y se puede fijar en los ajustes.

<p align="center">
  <a href="#las-dieciocho-reglas">Reglas</a> ·
  <a href="#correcciones-seguras">Correcciones</a> ·
  <a href="#cómo-se-usa">Cómo se usa</a> ·
  <a href="#privacidad">Privacidad</a> ·
  <a href="#ayuda">Ayuda</a> ·
  <a href="#desarrollo">Desarrollo</a>
</p>

<p align="center">
  <img src="docs/readme/pelusa-searching.svg" alt="La pelusa busca, con un ojo entornado" width="33.3%"><img src="docs/readme/pelusa-caught.svg" alt="La pelusa, pillada, se eriza" width="33.3%"><img src="docs/readme/pelusa-happy.svg" alt="La pelusa, feliz" width="33.3%">
</p>

<p align="center">
  <b>Audita</b> la selección, la página o el archivo entero. <b>Revisa</b> cada hallazgo en su capa.<br><b>Corrígelo</b> con el token que ya tienes.
</p>

## Así se ve

<p align="center">
  <img src="docs/readme/es/findings.png" alt="Cada hallazgo, en su capa: la lista con la regla de espaciado abierta y el token que enlaza cada corrección" width="50%"><img src="docs/readme/es/components.png" alt="Qué le falta a cada componente: cuántos cumplen y las reglas pendientes de los demás" width="50%">
</p>

<p align="center">
  <img src="docs/readme/es/impact.png" alt="Por dónde empezar: los problemas de todas las reglas en una lista, de los que están en más capas a los que están en menos" width="100%">
</p>

<p align="center">
  <img src="docs/readme/es/contrast.png" alt="El contraste, en cada modo: los avisos dicen en qué modo falla cada texto" width="50%"><img src="docs/readme/es/slots.png" alt="Slots, por los dos lados: límites, contenido no preferido y slots vacíos" width="50%">
</p>

<p align="center">
  <img src="docs/readme/es/settings.png" alt="Tu Definición de hecho: los ajustes, con las dieciocho reglas por categoría" width="50%"><img src="docs/readme/es/report.png" alt="Un informe para compartir: la auditoría entera en Markdown" width="50%">
</p>

<sub>Capturas del panel con los datos de ejemplo de <code>docs/listing/source/mock.js</code>.</sub>

## Las dieciocho reglas

| | Regla | Qué marca | Severidad | Corrige |
|---|---|---|:---:|:---:|
| **Layout** | Auto layout en todos los niveles<br>`auto-layout` | Frames y grupos con dos o más hijos sin auto layout | 🟠 | |
| | Padding, gap y radio con token<br>`spacing` | Padding, gap y radio sin variable; fuera de escala si el archivo tiene variables de espaciado o de radio. Si no se usa ninguna de un tipo, una nota en vez de un aviso por capa | 🔴 🟠 | ✓ |
| **Tokens** | Colores con token<br>`color` | Rellenos y trazos con color literal. Si una variable semántica vale lo mismo, el aviso la nombra, y si no, la más cercana. No cuenta el marco de los sets de variantes, que ninguna instancia hereda | 🔴 | ✓ |
| | Semántica, no primitivas<br>`primitive` | Color enlazado a una primitiva en vez de a la capa semántica; no las muestras de una paleta, que llevan su nombre | 🟠 | ✓ |
| | Sombras y desenfoques con estilo<br>`effects` | Sombras y desenfoques escritos a mano, sin estilo de efecto ni variables. Si un estilo del archivo tiene justo los mismos valores, el aviso lo nombra | 🟠 | ✓ |
| **Texto** | Texto con estilo y tamaño correcto<br>`text` | Texto sin estilo ni variables tipográficas. Si un estilo del archivo vale justo lo mismo, el aviso lo nombra, y si no, el más cercano. También cajas fijas sin truncado | 🟠 ⚪ | ✓ |
| | Contenido real, no de relleno<br>`placeholder` | Texto de relleno dentro de componentes (información si es el valor por defecto de una propiedad de texto); lorem ipsum en cualquier sitio | 🟠 ⚪ | |
| **Componentes** | Estados completos<br>`states` | Sets con el eje de estado incompleto (a campos y controles de selección no se les pide Pressed); combinaciones a las que les falta un estado que el resto del set tiene; interactivos sin eje de estado | 🟠 ⚪ | |
| | Variantes sin solapar<br>`stacked` | Variantes de un set que se solapan en el lienzo: apiladas si una cubre la mitad o más de otra | 🟠 ⚪ | |
| | Objetivo táctil mínimo<br>`touch` | Controles cuyo lado más corto no llega al mínimo (24 px por defecto, el de WCAG 2.2 AA) | 🟠 | |
| | Propiedades expuestas<br>`props` | Componentes sin propiedad de texto, instance swap o booleano (el contenido de los slots no cuenta) | ⚪ | |
| | Nombres con significado<br>`names` | Componentes, propiedades y valores de variante con un nombre genérico («Component 1», «Property 1», «Variant2»); las capas de dentro («Frame 12», «Group 3») salen como información, salvo si solo tienen formas | 🟠 ⚪ | |
| | Descripción y documentación<br>`description` | Descripción vacía o corta; sin enlace de documentación, si se pide en ajustes. Los iconos no cuentan | 🟠 ⚪ | |
| | Sin instancias desvinculadas<br>`detached` | Frames desvinculados de su componente, con su nombre si es local; información si el componente se eliminó | 🟠 ⚪ | |
| **Slots** | Slots definidos y respetados<br>`slots` | En componentes: propiedad de slot sin capa, slot sin auto layout, contenido por defecto fuera de límites, "solo instancias preferidas" con la lista vacía, slot sin descripción. En instancias: slot por debajo del mínimo, por encima del máximo o con contenido no preferido | 🔴 🟠 ⚪ | |
| **Referencias** | Referencias rotas<br>`broken` | Variables, estilos o componentes principales que ya no resuelven, y modos puestos en capas o páginas para colecciones que ya no existen | 🔴 🟠 | ✓ |
| **Accesibilidad** | Contraste de texto<br>`contrast` | Contraste WCAG del texto contra su primer fondo sólido, en su modo y, dentro de los componentes, en cada modo de las colecciones de las que dependen sus colores (salvo los que fija un ancestro); también el de los textos de las instancias, donde están colocadas | 🔴 🟠 | |
| | Contraste de iconos y bordes<br>`graphics` | Iconos y bordes de campos, casillas, radios e interruptores que no llegan a 3:1 con lo que tienen al lado (WCAG 1.4.11), en los mismos modos que el texto. No cuentan los estados deshabilitados, los logos ni las ilustraciones, y a un botón con texto no se le pide borde | 🔴 🟠 | |

<sub>🔴 error · 🟠 aviso · ⚪ información · ✓ con corrección segura. Los detalles de cada regla están en <a href="docs/desarrollo.md#las-reglas-en-detalle">las notas de desarrollo</a>.</sub>

## Correcciones seguras

<p align="center">
  <img src="docs/readme/es/fixes.png" alt="El relleno #1A1A1A pasa a text/primary, el padding 16 a space/4 y el radio 8 a radius/md" width="100%">
</p>

- **Nunca inventan valores.** Solo enlazan una variable que ya existe y vale exactamente lo mismo, aplican un estilo de texto o de efecto con los mismos valores, ajustan al paso de escala más cercano si se activa en ajustes (viene desactivado, porque cambia la medida), o quitan una referencia que ya no resuelve.
- **Eliges tú cuando hay varias respuestas.** Si varias variables valen lo mismo, un valor está fuera de tu escala, un color no es el de ninguna variable, a un texto o a un borde le falta contraste o ningún estilo de texto coincide del todo, la fila lleva un botón «Elegir». Abre las variables que coinciden o lo que más se acerca: los pasos de los dos lados, los colores más parecidos junto al que hay, los que sí llegan al contraste, con el que dan, o los estilos de texto, con lo que cambiaría cada uno. Después, el plugin vuelve a mirar lo que ha cambiado: otro color puede arreglar también un contraste, o estropearlo.
- **Comprueban antes de tocar.** Antes de aplicar cada una comprueban que la capa y la variable o el estilo siguen como en la auditoría; si algo ha cambiado, la omiten.
- **Por regla o por fila.** «Corregir las N», en la cabecera de cada regla, aplica las de esa regla que deja ver el filtro. El botón de cada fila, con la llave inglesa y la variable o el estilo que usa («space/sm», «12 · space/3»), aplica solo las de esa fila. Si un valor se repite en varias capas («Gap 8 sin token», 137 capas), va en una sola línea y se corrige entero.
- **Un paso de deshacer por tanda.** Cada tanda queda en un único paso de deshacer, y un aviso abajo del panel ofrece «Deshacer» durante unos segundos. Con el foco en el plugin, Ctrl+Z (Cmd+Z en Mac) también la deshace.

## Cómo se usa

1. Consigue DoD Lint en [Figma Community](https://www.figma.com/community/plugin/1687960342520583098), abre un archivo de diseño y ejecuta **Plugins → DoD Lint**.
2. Elige qué auditar: **Selección**, **Página** o **Archivo** (todas las páginas).
3. Pulsa **Auditar**. Las reglas que se pasan están en **Ajustes** (el icono de los deslizadores) y se guardan en el archivo, así que quien lo abra con DoD Lint audita con la misma Definición de hecho. Al final de los ajustes puedes copiarlos a otro archivo.
4. Pulsa un hallazgo para seleccionar su capa en el lienzo.
5. Corrige con «Corregir las N» o con el botón de una fila («Elegir», si hay varias opciones), o ignora el hallazgo con el ojo tachado. Lo que se repite en tres filas o más va en una línea, que se abre para ver sus capas.
6. Cambia la lista de **Reglas** a **Impacto** para empezar por los problemas que están en más capas, o a **Componentes** para ver cuántos cumplen la Definición de hecho y qué le falta a cada uno.
7. **Informe** te da la auditoría en Markdown, para copiarla o descargarla.

## Privacidad

DoD Lint no recoge, guarda ni envía datos personales ni contenido de los archivos. No tiene acceso a la red (lo declara su manifiesto), ni analítica, ni servicios de terceros. Lee las variables de las bibliotecas activadas en el archivo a través de Figma, para proponerlas en las correcciones.

Solo guarda tu idioma, en el almacenamiento local de plugins de Figma, y los ajustes y los hallazgos que ignores, en los datos de plugin del propio archivo. La [política de privacidad completa](docs/support.md#privacy-policy) está en inglés.

## Ayuda

La [página de ayuda](docs/support.md), en inglés, explica cada regla, los ajustes y las preguntas más frecuentes. Para un fallo o una duda, [abre un issue](https://github.com/jm-fuster/dod-lint/issues): cuenta qué esperabas, qué pasó y qué regla salió. No adjuntes archivos confidenciales.

## Desarrollo

```bash
npm install
npm run build    # dist/code.js, dist/ui.html, dist/standalone.js
npm test         # las pruebas de test/, con un Figma simulado
```

Para cargarlo en Figma Desktop: **Plugins → Development → Import plugin from manifest…** y elegir `manifest.json`.

Cómo está hecho, las decisiones, las pruebas y las medidas de rendimiento están en las [notas de desarrollo](docs/desarrollo.md).

## Licencia

DoD Lint no tiene licencia de código abierto: todos los derechos reservados. El código es público para que puedas leerlo, aprender de él y abrir issues, pero no para reutilizarlo en otros proyectos ni publicarlo como tu propio plugin.

<p align="center"><br><img src="docs/readme/pelusa-happy.svg" alt="" width="180"></p>
