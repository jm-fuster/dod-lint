# Ficha de Figma Community

Publicada: https://www.figma.com/community/plugin/1687960342520583098. Se envió la noche del 02-10-2026 y el 03-10 ya estaba aprobada, mucho antes del mes largo que se esperaba.

Borrador para enviar a revisión. Cada bloque va en el campo del mismo nombre del formulario de publicación (Figma Desktop → Plugins → Development → Manage plugins → Publish). Los textos de la ficha están en inglés; las notas, en español.

Requisitos del formulario comprobados el 28-09-2026 en el centro de ayuda de Figma: icono de 128 × 128 px, miniatura de 1920 × 1080 px, hasta 9 imágenes o vídeos en el carrusel, hasta 12 etiquetas, contacto de soporte obligatorio, formulario de seguridad de datos opcional (su revisión tarda hasta dos semanas).

## Nombre

```
DoD Lint
```

Es el nombre desde la primera versión. El largo que se pensó antes, `DoD Lint: design system linter for variables, modes & slots`, no se ha usado.

## Tagline

```
Audit hardcoded values, missing states, detached instances and contrast.
```

## Descripción

```
DoD Lint checks your design system against a Definition of Done: the things every component has to meet before it ships. It reads variables, modes and slots the way Figma resolves them, lists each problem on the layer that has it, and fixes the ones with a single right answer. A value that repeats across layers is one line, so you can select, fix or ignore all of them at once. View the list by rule, by component, or by impact, with the problems on the most layers first.

What it checks (18 rules)
• Auto layout at every level: frames and groups with several children and no auto layout.
• Padding, gap and radius use tokens and stay on your scale.
• Text styles and resizing: text without a style or typography variables, with the style that matches or the closest one, and fixed boxes that overflow.
• Colors use tokens: literal fills and strokes, with the variable that matches or the closest one.
• Semantic tokens, not primitives: layers bound straight to a primitive collection.
• Shadows and blurs use styles: effects typed by hand, with the matching effect style when there is one.
• Complete states: buttons missing Hover, Pressed, Focus or Disabled, and fields and selection controls missing Hover, Focus or Disabled.
• Variants that don’t overlap: variants stacked on top of each other in a set, where the one below goes unnoticed.
• Minimum touch target: interactive components under 24 px, the WCAG 2.2 AA minimum (configurable).
• Real content, not placeholders: "Label", "Text" or lorem ipsum left as default content.
• Exposed properties: text and swappable icons without component properties.
• Meaningful names: "Component 1", "Property 1" or "Variant2" left in a component, and layers called "Frame 12" inside it.
• Slots defined and respected: slot properties without a layer, slots without auto layout, default content over its limits and, in instances, slots left empty, filled past their limits or with non-preferred content.
• A description on every component, and a documentation link if you ask for one. Icons are left alone.
• No detached instances: frames detached from their component, which no longer get its changes.
• Broken references: missing variables, styles and main components.
• Text contrast (WCAG): components in every mode at once (light and dark, roles, brands), and screens in the mode they have. Each finding says which mode fails.
• Icon and border contrast (WCAG 1.4.11): icons, and borders of fields, checkboxes, radios and switches, below 3:1.

Built for slots
Content placed in an instance's slots is audited like any other layer, and a slot's default content is checked once, in its component. Figma's own slot limits (minimum, maximum, preferred instances) show up as findings on the slot that breaks them.

Safe fixes
Fixes never invent values. They bind a variable that already has the exact value, from the file or from a library or Figma UI kit it uses, apply a text or effect style with the same values, snap to the nearest step of your scale if you allow it, or remove a reference that no longer resolves. When there are several answers, you choose: variables with the same value, the nearest steps of your scale, the closest colors next to the current one, colors that pass where the contrast falls short, or the closest text styles and what each one would change. Each batch is a single undo step, and you can undo it from the plugin right away. A slot's default content inside an instance is never touched, because editing it would override the whole slot.

Free
Everything is free: selection, page and whole-file audits with all 18 checks, fixes and the Markdown report.

Private by design
DoD Lint runs entirely inside Figma and has no network access. Your language stays in Figma's local plugin storage. The settings and the findings you ignore are saved in the file itself, so the whole team audits with the same Definition of Done, and you can copy the settings to other files.

Languages: the interface is in English and Spanish. Component, state and size names are recognized in English, Spanish, French, German, Portuguese and Italian.

Help, documentation and privacy policy: https://jm-fuster.github.io/dod-lint/
```

Notas:
- El enlace de ayuda de la descripción es la página de GitHub Pages. Funciona en cuanto el repositorio sea público y Pages esté activado (ver «Abrir el repositorio» en `docs/desarrollo.md`).
- La ficha solo describe lo que ya hace el build que se envía. La migración a Slots y el informe para MCP del plan se añaden a la ficha cuando existan: la revisión rechaza plugins que no hacen lo que dicen.
- No se menciona Check designs ni ningún otro producto: la política permite rechazar plugins que "recreen funcionalidad de Figma", y compararse con el linter nativo solo llama la atención sobre eso.

## Categoría

`Design tools`

## Etiquetas (12)

```
design system, linter, design tokens, variables, modes, slots, audit, accessibility, contrast, components, consistency, handoff
```

## Detalles finales

- **Contacto de soporte:** un correo. Al publicar la versión del 30-12-2026, el formulario ya no aceptó la URL de la página de soporte («Support contact must be a valid email address»). La dirección no se apunta aquí; la página de soporte sigue enlazada en la descripción.
- **Acceso a red:** `None`. Coincide con el manifiesto (`allowedDomains: ["none"]`).
- **Comentarios:** activados. Son la primera vía de feedback y dan señal social a la ficha.
- **Seguridad de datos:** rellenarlo con las respuestas de la sección siguiente. Casi todas son «no», salvo la del almacenamiento: los ajustes y los ignorados se guardan en el archivo, con el almacenamiento de Figma.

## Formulario de seguridad de datos

Es opcional. Figma lo revisa en hasta dos semanas, y mientras tanto el plugin se puede publicar y actualizar. Cuando lo aprueba, la ficha enseña las respuestas a quien tenga la sesión iniciada. Las preguntas son las de «Security disclosure principles», en el centro de ayuda de Figma (comprobadas el 02-10-2026), y las respuestas se han contrastado con el código: el manifiesto, `src/settings.ts` y `src/ignore.ts`.

En el formulario (paso 3 de la publicación, visto el 02-10-2026) las preguntas son de opciones, sin texto libre. Las que corresponden a DoD Lint:

1. **Backend:** «No, I do not host a backend service for my plugin/widget.»
2. **Peticiones de red:** solo «My plugin/widget does not make any network requests.» El manifiesto declara `allowedDomains: ["none"]`, y el panel no carga fuentes, scripts ni imágenes de fuera.
3. **Autenticación:** «No, my plugin/widget does not require or use any user authentication.» Tampoco lee quién es el usuario.
4. **Almacenamiento:** solo «Yes, my plugin/widget stores data read/derived from Figma's plugin API locally (eg. localStorage, figma.clientStorage, or node.setPluginData).» Los ajustes que difieren de los valores por defecto y los hallazgos ignorados (regla, capa, valor y fecha) van en el pluginData del archivo, y el idioma en clientStorage. «No» no vale, porque los ajustes guardan identificadores de colecciones y los ignorados, de capas. Nada se guarda fuera de Figma.
5. **Actualizaciones:** «I am a solo developer. I manage and update my plugin/widget myself.»

Hay que dejar marcada «Acepto compartir esta información» para que las respuestas salgan en la ficha.

## Precio

Gratis. Decisión del 02-10-2026: todo gratis desde el primer día, sin acceso anticipado ni plan de pago. Desde el 30-12-2026 está decidido que no se cobrará nunca, tampoco por funciones nuevas, y el código de pago se ha quitado.

- **Por qué:** el plugin es una muestra de los servicios y del contenido propio, no el negocio.
- **Lo que se pierde:** el 28-09-2026, «En tendencia» solo mostraba plugins de pago, y favorecía los recién publicados. Los usuarios tendrán que llegar desde el contenido propio.
- **Punto de control:** a los 90 días, con menos de 1.000 usuarios, pasa a mantenimiento. El 01-01-2027 tenía 12, así que está en mantenimiento desde ese día: se corrigen los fallos que salgan, y la migración a Slots y el informe para MCP se quedan sin empezar. A finales de febrero de 2027 se vuelven a mirar los usuarios.

## Imágenes

Medidas: icono 128 × 128 px; miniatura 1920 × 1080 px. El carrusel admite hasta 9, y bastan 5:

1. **Miniatura:** el logotipo, el lema ("Your design system has lint.") y los resultados, con la regla de espaciado abierta y tres pelusas alrededor del panel.
2. **Slots:** el grupo "Slots defined and respected" abierto, con límites incumplidos y contenido no preferido.
3. **Correcciones:** la regla de color abierta, con la llave inglesa y la variable que enlaza, "Fix all", la fila que une "18 of 36 variants" y un "Choose" abierto con los tres colores más parecidos.
4. **Modos:** el contraste en todos los modos de un componente ("in Dark", "also in Brand B · Dark"), con las variables que llegan al mínimo.
5. **Gratis:** todo es gratis, y todo se queda en Figma, con el informe en Markdown.

Rehechas el 01-01-2027 con el panel de la novena versión y la marca de la pelusa (`docs/brand.md`).

Las capturas de la UI salen del banco de pruebas (la UI compilada con datos simulados de un "Acme Design System" ficticio), en inglés.

Dónde están:
- **En Figma, editables:** un archivo de borradores, sección "DoD Lint · ficha". Contiene el icono en vectores y las cinco imágenes con texto nativo. Las capturas de la UI van como relleno de imagen, con radio de 24 y sombra. Siguen siendo las del 28-09, con el icono y la marca de entonces: valen de archivo, no para publicar.
- **En PNG:** `docs/listing/` (`icon.svg`, `icon-128.png` para el formulario, `icon-1024.png` y `slide-1.png` a `slide-5.png`). `mark.svg` es la marca con las esquinas redondeadas, para todo lo que no es el icono de Community.
- **Para rehacerlos:** `npm run images`. Las fuentes están en `docs/listing/source/`.

## Archivo de prueba

El archivo «Try DoD Lint» (30-12-2026), para el campo «Incluir un archivo de área de pruebas» del formulario. Una página con los pasos, los componentes de una tienda de plantas inventada y una pantalla que los usa, con fallos puestos a propósito.

Con los ajustes por defecto y el código del 31-12-2026, auditar la página da 61 hallazgos de las 18 reglas. 30 se corrigen solos sin que cambie el diseño, y quedan 28. El de iconos y bordes es el de Plant card: el fondo de la planta está escrito a mano y en oscuro el icono pasa a ser de su mismo color. Se va al corregir ese fondo. La sombra de Plant card está escrita a mano y vale lo mismo que el estilo `shadow/card`. Plant row no tiene ninguno. Con la novena versión (01-01-2027) salen los mismos hallazgos y las mismas correcciones, y en 8 de los demás se puede elegir. Si cambia una regla, conviene volver a auditarlo.

## Antes de enviar

- [x] Plugin creado en Figma y su `id` en `manifest.json`: `1687960342520583098` (02-10-2026, generado en el formulario de publicación).
- [ ] Probar el build en Figma Desktop importando el manifiesto: auditoría, selección de hallazgos, correcciones, Cancelar, redimensionar, informe y los dos idiomas.
- [x] Build de lanzamiento gratuito (01-10-2026): sin el permiso `payments` en el manifiesto, archivo, correcciones e informe quedan desbloqueados, sin la insignia Pro ni los candados, y el pie dice «Gratis, y sin conexión a internet: todo se queda en Figma» (desde el 02-10-2026, al pasar a gratis del todo).
- [x] Compilar con `node scripts/build.mjs --prod`. Comprobado el 02-10-2026 (`code.js` 98 KB, `ui.html` 79 KB, sin avisos de depuración); repetirlo justo antes de enviar, ya con el `id` real.
- [ ] Cuenta: doble factor activado.
- [x] Página de soporte publicada en https://jm-fuster.github.io/dod-lint/. La publica `.github/workflows/pages.yml`, que la regenera desde `docs/support.md`, en cuanto el repositorio sea público y Pages esté activado: ver «Abrir el repositorio» en `docs/desarrollo.md`. El contacto son los issues del repositorio.
- [x] Icono, miniatura e imágenes del carrusel con la pelusa: subidos el 30-12-2026 con la tercera versión. Con la sexta se volvieron a subir las cinco imágenes, ya con la lista por secciones. El icono, `docs/listing/icon-128.png`.
- [x] Con la octava versión (31-12-2026): pegada la descripción, que ya cuenta la vista por impacto, y subidas otra vez las imágenes 1 a 4, porque la cabecera de la lista ha cambiado. La 5 es la misma.
- [x] Con la novena versión (01-01-2027): pegada la descripción, que ya cuenta que se puede elegir entre varias correcciones, y subidas otra vez las cinco imágenes.
- [x] Formulario de seguridad de datos, con las respuestas de [su sección](#formulario-de-seguridad-de-datos), rellenado al publicar.
