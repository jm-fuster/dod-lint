# Marca de DoD Lint

La pelusa, elegida el 30-12-2026. *Lint* es la pelusa de la ropa: eso que se queda pegado sin que nadie lo ponga ahí, igual que un color escrito a mano en un sistema de diseño. Sustituye a la marca «Token» (tinta y lima, con una palomita), que se parecía a la de cualquier otra herramienta.

Lema: *Your design system has lint.* En español, «Tu sistema de diseño tiene pelusas.»

## La pelusa

Se dibuja con código, en `src/pelusa.ts`, y de ahí sale para todo. La misma semilla da siempre la misma pelusa; con otra, sale otra.

Lo que la hace reconocible, y no cambia: los ojos desiguales (el grande, a su derecha), el hilo rizado de arriba y las hebras de extremos redondos. Las puntas la convertirían en un erizo.

| Expresión | Cuándo |
|---|---|
| `curious`, curiosa | La de siempre: el icono, el logotipo y el panel al abrirlo |
| `searching`, buscando | Mientras audita. Entorna el ojo grande y mira a los lados |
| `caught`, pillada | Solo en las imágenes: se eriza junto a un hallazgo |
| `happy`, feliz | Cuando todo cumple |

- **Tamaño:** desde 64 px, `pelusa()`. Por debajo, `pelusaSmall()`, con menos mechones y los ojos más grandes, que se reconoce a 16 px.
- **Movimiento:** parpadea, y al buscar mueve los ojos. Con las animaciones reducidas en el sistema, se queda quieta.
- **Fondo oscuro:** pasa a rosa (`TONES_DARK`), porque el burdeos se pierde.
- No tapa texto ni botones, tampoco en las capturas.

## Colores

| Nombre | Hex | Para qué |
|---|---|---|
| Rosa | `#FFA3CF` | Fondo del icono, de la cabecera de la página de soporte, de los banners y de las imágenes |
| Burdeos | `#7A0B2E` | La pelusa, el logotipo, las píldoras y el otro fondo de las imágenes |
| Ciruela | `#26030E` | Texto sobre rosa y sobre blanco, y las pupilas |
| Leche | `#FFE9F3` | Texto sobre burdeos |

La pelusa lleva además tres tonos alrededor del burdeos: `#4A0418`, `#9E1D48` y `#CB4674`. En rosa: `#C4508B`, `#FF8AC2`, `#FFA9D3` y `#FFD3E8`.

Contraste: ciruela sobre rosa 10,3:1, leche sobre burdeos 9,5:1, burdeos sobre rosa 5,9:1 y sobre blanco 11:1. El rosa sobre blanco se queda en 1,8:1, así que en un fondo claro nunca va de texto.

## Tipografía

- **Logotipo:** letras propias, de trazo gordo y redondo, con la pelusa en la o. `logo()` lo da en una línea o en dos.
- **Titulares:** Bricolage Grotesque, en 700.
- **Texto:** Geist, y Geist Mono para el código.

Las tres fuentes tienen licencia OFL: gratis, también para uso comercial y para ir incrustadas. En texto, el nombre se escribe «DoD Lint».

## Dónde se aplica

- **Panel del plugin:** los colores y los controles son los de Figma, en claro y en oscuro. La pelusa sale solo donde no hay lista: al abrir, mientras audita y encima de «Cumple la Definición de hecho» (104 px). Entre los hallazgos no, porque ahí el rojo, el naranja y el verde ya significan algo.
- **Icono de Community** (`docs/listing/icon.svg`, `icon-128.png` para el formulario, `icon-1024.png`): a sangre, sin radio, para que no se sumen dos si Figma redondea el suyo.
- **Marca con radio** (`docs/listing/mark.svg`): el dibujo sencillo, para usarla pequeña. Es también el favicon.
- **Imágenes de la ficha y de los README:** fondos rosa y burdeos alternos, y una pelusa asomada al borde del panel. Se rehacen con `npm run images`. En los README, los tres pasos (`docs/readme/pelusa-*.svg`) son SVG animados, con su propio fondo para que se vean con el tema claro y con el oscuro de GitHub.
- **Página de soporte** (`docs/site/index.html`, que genera `npm run support-page` a partir de `docs/support.md`): cabecera en rosa, y el resto en claro o en oscuro según el sistema de quien la lee. Las fuentes no se cargan de Google Fonts, porque una página alojada en la UE que las pide a Google le pasa la IP de cada visitante. Van con la página, en `docs/site/fonts/`: Geist y Geist Mono, del paquete `geist` 1.7.2 (`OFL.txt`), y Bricolage Grotesque, de `@fontsource-variable/bricolage-grotesque` 6.0.2 (`OFL-BricolageGrotesque.txt`). Si faltaran, el script dejaría las del sistema.
