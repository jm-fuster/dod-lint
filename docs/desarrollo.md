# DoD Lint · notas de desarrollo

Cómo está hecho el plugin, por qué y cuánto tarda. Lo que ve quien lo usa está en el [README](../README.es.md) y en la [ayuda](support.md), en inglés.

## Las reglas, en detalle

En el panel, cada regla tiene una descripción corta. Lo que no cabe en ella, y sirve para entender un hallazgo:

- **Espaciado y radio.** Los lados de un padding con el mismo valor y sin variable salen en un solo aviso, igual que las esquinas de un radio, y su corrección los enlaza todos; si uno ha cambiado desde la auditoría, no se toca ninguno. Hasta la octava versión, de las esquinas se corregía solo la primera: en diez páginas de Material 3 pasaba en 1.178 avisos. Un radio que ya hace una píldora (la mitad del lado corto o más) se enlaza al paso mayor de la escala, que la sigue haciendo a cualquier tamaño. Ajustar a la escala nunca propone un paso que cambie la forma: ni que deje de ser una píldora ni que lo convierta en una. Tampoco propone un paso negativo para una medida positiva. Un gap negativo solapa a propósito: solo se avisa si hay una variable con ese valor. El gap de un contenedor con un solo hijo en el flujo (sin contar los ocultos ni los de posición absoluta) no separa nada y no se avisa, salvo en un slot, que lo rellena quien usa el componente.
- **Color.** Si varias variables semánticas valen lo mismo, gana la que tiene ámbito explícito para ese uso. Una con todos los ámbitos solo gana si ninguna otra coincidencia tiene ámbito propio o si su nombre dice que es para ese uso; sin ningún ámbito no se propone nunca. El nombre cuenta porque el ámbito no lo dice todo: «Stroke» vale para el borde de un frame y para un icono de línea, y «Shape», para un icono y para un fondo. Si hay variables que se llaman de iconos, una que se llama de fondos (color/bg/inverse) no se pone sola a un icono: sale la última para elegir, con «mismo color». Un nombre que no dice para qué es (brand/primary) no descarta nada. Medido en FlySplit el 31-12-2026, 73 de las 102 correcciones de color que se aplicaban solas ponían color/bg/inverse a un icono, habiendo un color/icon/default. Es de un icono el color de un trazado de 64 px o menos, el de un texto con una fuente de iconos y, dentro de un icono, el trazo de las demás formas, como la lente de una lupa. El trazo de un frame, de un rectángulo suelto o del recuadro de una casilla es un borde. De un rectángulo relleno no se sabe si es un fondo, una línea o un adorno, ni de un frame de 2 px o menos, y ahí el nombre no se mira. Si ninguna vale lo mismo, el aviso dice la más parecida («el más cercano es text/primary: #2E2E2E») y [se elige](#cuando-hay-varias-respuestas) entre las que más se acercan. De una máscara y de las formas de una operación booleana solo se ve la silueta: su color no se mira, y una máscara tampoco hace de fondo de un texto.
- **Primitivas.** Si la primitiva llega a través de una capa intermedia que la semántica elige según el modo (brand/light y brand/dark), se propone la semántica que la elige. Una variable de esa capa no se propone nunca, tampoco para un color escrito a mano: dejaría fijo el claro o el oscuro. Una muestra de paleta se reconoce porque ella o uno de sus tres ancestros acaba con el nombre de la variable.
- **Sombras y desenfoques.** Cada capa da un solo aviso con todos sus efectos escritos a mano, porque un estilo los cubre todos. Con una variable en cualquier campo, el efecto ya no se avisa, como un texto con variables tipográficas: los estilos de FlySplit solo enlazan el color. Se propone un estilo si es el único del archivo que deja la capa igual: los mismos efectos, en el mismo orden, también los ocultos, con las variables del estilo resueltas en el modo de la capa. En una capa opaca no cuenta si la sombra se pinta también detrás de ella: Figma no lo hace en las dibujadas a mano y sí en las que crea un plugin, y no se ve. Si hay dos iguales (Light/3 y Dark/3 en Material 3), [se elige uno](#cuando-hay-varias-respuestas). Los estilos de una biblioteca no se pueden listar desde un plugin, así que no se proponen. No se miran el ruido, la textura ni el cristal, que no admiten variables, ni lo que no se ve: efectos ocultos, sombras transparentes, máscaras. Medido el 30-12-2026: 5 avisos en FlySplit (dispositivos de la portada y dos bocetos), 7 en Material 3 (la barra de Chrome de sus ejemplos) y ninguno en Simple Design System. La corrección está probada en «Try DoD Lint». En los demás, sin escribir, se quitó en memoria el estilo a las 768 capas que lo llevan en los tres archivos: 445 encuentran el suyo y las otras 323 dicen que hay varios iguales.
- **Textos sin estilo.** El aviso dice la tipografía («Inter Semi Bold 16 sin estilo») y, si un solo estilo del archivo vale lo mismo, se ofrece aplicarlo. Tienen que coincidir la fuente, el tamaño, el interlineado, el espaciado entre letras, las mayúsculas y el subrayado, y también lo que un estilo cambia sin que se vea a primera vista: espaciado entre párrafos, sangría, listas, recorte vertical, forma de partir las líneas y puntuación colgante. El interlineado y el espaciado se comparan en px (el 150 % de 16 son 24) y las variables del estilo, en el modo de la capa. Si ninguno coincide, se dice el más cercano y qué cambiaría: de la misma familia y con un tamaño a menos de un 15 %. Gana el de tamaño más parecido, después el de peso más parecido, el que menos cosas cambie, el mayor y el que menos px cambie. Si hay estilos repetidos (en Material 3, title/small y label/large valen lo mismo), se dicen todos; si empatan dos que cambiarían cosas distintas, no se dice ninguno. No se ofrece si falta la fuente, si el texto mezcla tipografías o si tiene funciones OpenType activadas: un estilo no dice las suyas (medido el 31-12-2026), y aplicarlo podría quitarlas. Si las tiene el estilo, el plugin no puede saberlo y al aplicarlo podrían añadirse. Con una fuente variable, Figma da a veces por mezclada (`figma.mixed`) una que es la misma en todo el texto, y solo se ve mirándolo por partes: en Material 3 pasaba en 322 de los 742 textos sin estilo que están fuera de las instancias. Los estilos de una biblioteca no se pueden listar, como los de efecto. La corrección está probada en «Try DoD Lint» el 31-12-2026: con capas sueltas, un componente y una instancia que sobrescribe el texto, el dibujo queda igual píxel a píxel y «Deshacer» lo devuelve todo. También en Material 3, con uno de esos textos que Figma da por mezclados: solo cambia esa capa y, al deshacer, vuelven todos sus datos; en el dibujo, parte de dos líneas se mueve 0,03 px, que no se ven, y se queda así. Medido ese mismo día en los otros tres archivos, solo leyendo: de 750 textos sin estilo de Material 3, 74 se pueden corregir, 7 coinciden con dos estilos y 258 tienen uno cercano (los otros 411 mezclan fuentes o son de una familia sin estilos); de 263 de FlySplit, 244 tienen uno cercano, y en Simple Design System hay 3 y ninguno se parece. De 10.873 textos que ya llevan un estilo, al quitárselo en memoria la regla encuentra el suyo en 10.867, en 395 de ellos junto a otro igual; los 6 que faltan llevan otra fuente encima o mezclan varias.
- **El modo de cada capa.** Un color, una medida o una tipografía se comparan con lo que valen las variables en el modo de esa capa. Figma dice el de las colecciones que usan la capa o lo que lleva dentro (`resolvedVariableModes`), y de una escrita a mano no dice ninguno, aunque su pantalla esté en oscuro (medido el 01-01-2027). Se saca entonces de la propia capa o del ancestro más cercano que lo fije, la página incluida (`explicitVariableModes`); las capas de una instancia ya traen el que fija su componente. Hasta la octava versión, lo que estaba escrito a mano con el mismo valor en una pantalla clara y en otra oscura compartía la propuesta de la primera que se miraba. Visto con ella en «Try DoD Lint»: un texto #586055 de una pantalla oscura pasaba a #BAC1B5 al corregirlo junto a los de la clara.
- **Estados.** Se reconocen con sus sinónimos (Enabled = Default, Active = Pressed) y en femenino (Inactiva, Pulsada, Deshabilitada). Manda el eje llamado State, Estado, État, Zustand o Stato que tenga algún estado de interacción; si no lo hay, cualquier eje con dos o más (Hover, Pressed, Focus, Disabled), se llame como se llame. Un eje Status sin ningún estado de interacción (Success, Error…) no cuenta como eje de estado, salvo en un componente con nombre de control. Un eje State sin ninguno (Sent y Read en una burbuja de chat, Open en una cabecera) no dice si el componente se pulsa: si tampoco lo dicen su nombre, otro eje ni un valor Selected, solo informa (01-01-2027; así quedan dos componentes de FlySplit, cuatro de Simple Design System y ninguno de Material 3). Un acordeón con Open y Closed también se queda en información; para que avise, se añade su nombre al patrón de ajustes. Los iconos no cuentan aunque su nombre suene a control. Un eje propio con valor verdadero (Disabled=True/False, Is hovered) también es tener el estado, menos Active, que suele ser la pestaña seleccionada. Además de los estados que le faltan al eje, se miran las combinaciones: si State está completo pero Size=sm solo tiene Default, sale un aviso con cuántas combinaciones están así y un ejemplo. No cuentan las que ya excluyen a los demás estados (deshabilitada, cargando, con error, de solo lectura).
- **Objetivo táctil.** Los tamaños pequeños son las variantes Size=xs, xxs, sm, s, small, compact, dense, mini o tiny, también en los otros idiomas (Tamaño=Pequeño, Taille=Petit, Größe=Klein). Cada set se avisa una sola vez, y los iconos no cuentan.
- **Nombres.** Controles, estados, deshabilitado, tamaños pequeños, iconos, textos de relleno, variables de espaciado y de radio y para qué es una de color se reconocen en inglés, español, francés, alemán, portugués e italiano, sin distinguir mayúsculas ni acentos. El texto de una variante deshabilitada, en cualquier eje (Type=Disabled, Zustand=Deaktiviert), solo informa del contraste, y sus iconos y bordes no se miden. En otro idioma, el eje de estado se reconoce por sus valores si tiene dos estados de interacción conocidos, y los nombres de control se añaden al patrón de ajustes, en cualquier alfabeto (ボタン, кнопка). «TODO» es relleno solo en mayúsculas: «Todo» es contenido en español. Las palabras pegadas se separan (IconButton, TextField, CTAButton) y manda la última: ButtonIcon es un icono. Los nombres de control valen también en plural (Tabs, Botones).
- **Nombres genéricos.** Son el tipo y un número: «Frame 12», «Component 4», «Property 1», «Variant2», y sus traducciones: Figma en español pone «Propiedad 1=Predeterminada» (visto el 30-12-2026). «Option 1» o «Step 2» dicen algo y no se avisan, y tampoco un eje «Variant» sin número, que es de los más usados. Del nombre de un componente cuenta lo que va después de la última barra. Las capas se miran solo dentro de los componentes, solo frames y grupos, y solo si tienen dentro algún texto, instancia o slot: los grupos de un dibujo no hay que encontrarlos. La misma capa en todas las variantes es una sola fila, aunque su número cambie. En un archivo que ya usaba DoD Lint, la regla sale activada.
- **Auto layout.** Los slots tienen su propia regla, tengan los hijos que tengan. Un dibujo no cuenta, tampoco si sus trazos vienen en grupos: en FlySplit salían el logo de PayPal y tres maquetas de móvil de la portada (01-01-2027).
- **Referencias rotas.** Al borrar una variable del archivo, Figma la sigue devolviendo por id, con `remote` a false, pero ya no está entre las locales ni en su colección (medido el 30-12-2026, recién borrada y también en un archivo reabierto mucho después). Se avisa solo si se cumplen las tres cosas, con el nombre que tenía, y se puede desenlazar. En FlySplit salen 34 capas con una variable de una colección borrada, y ningún otro hallazgo cambia.
- **Bibliotecas.** Las variables de color y numéricas de las bibliotecas activadas en el archivo cuentan como las propias: con ellas se proponen correcciones, se saca la escala y se reconocen las primitivas que una biblioteca publica. Un archivo de producto casi no tiene variables propias, y sin ellas el plugin no proponía nada. Hay que importarlas: se importan al abrir el plugin, en segundo plano, y se guardan para la sesión; si se audita antes de que acabe, la auditoría la espera. Con FlySplit publicada como biblioteca (122 variables), la primera auditoría sin nada importado tardó 4,5 s la primera vez en el archivo y 1,6 s la siguiente, y con lo importado, 0,24 s. Importar no cambia el archivo. Si Figma le devolviera al archivo que publica una biblioteca sus propias colecciones (no está documentado ni medido), no se importan: una variable repetida empataría consigo misma y no se propondría. Una colección de biblioteca nunca cuenta como oculta: en el archivo que la usa Figma la da por oculta (visto el 02-10-2026 con FlySplit), pero está publicada, y si no, una biblioteca de colores sin alias, como Material 3, pasaría por primitiva. Para las primitivas de una biblioteca cuentan su nombre y que no tengan alias. Con la pestaña del archivo en segundo plano, Figma puede no contestar hasta volver a ella. La auditoría espera mientras las variables vayan llegando y, a los 15 s sin avanzar, sigue sin las bibliotecas que falten (`Patience`, en `src/library.ts`). Entonces lo dice arriba, al final de la lista y en el informe, no da el veredicto de cumplido, deja la regla de primitivas «sin comprobar» en cada componente y no usa los kits, que propondrían colores de otro sistema. También se puede cancelar mientras espera. Lo que no llegó sigue importándose y vale para la auditoría siguiente. Necesita el permiso `teamlibrary`.
- **Kits de Figma.** Los kits que Figma da a todo el mundo (Material 3, Simple Design System…) no salen entre las bibliotecas activadas, pero sus colecciones se listan e importan igual por su clave. Se descubren por las colecciones que dicen usar las capas de primer nivel (`resolvedVariableModes`): en las 30 páginas de FlySplit, 126 capas en 0,4 s. Sus variables quedan de reserva, por tipo: colores, espaciado y radio solo cuentan si el archivo y sus bibliotecas no tienen ninguna de ese tipo, y si no hacen falta no se importan. Así, un componente suelto de Material 3 en un boceto de FlySplit no cambia nada; antes de esta regla, sus blancos empataban con los de FlySplit y se proponían colores de Material 3 en sus pantallas. La primera vez en un archivo, las 196 de «M3» tardan 9,9 s (1,9 s otro día), y mientras tanto el panel dice cuántas lleva. En una pestaña de fondo la importación puede quedarse esperando: vale el mismo límite.

## Correcciones y deshacer

Lo básico (qué corrige y qué no) está en el [README](../README.es.md#correcciones-seguras). Esto es cómo funciona el deshacer.

Al corregir, un aviso abajo del panel ofrece «Deshacer» durante unos segundos, y no se va mientras tengas el ratón encima. Quita la tanda entera con el deshacer de Figma (`triggerUndo`), que deshace el último paso del historial. Por eso solo se ofrece mientras la tanda sea ese paso, y cualquier otro cambio tuyo en el archivo lo retira. Los cambios de otras personas no entran en tu historial y no cuentan. Antes de deshacer, el sandbox comprueba que las correcciones siguen puestas; después, que se han quitado. Si Figma ha deshecho otra cosa, el plugin lo dice y cómo rehacerla. Lo ignorado también se deshace desde ese aviso.

Con el foco en el plugin, Figma no recibe sus atajos. Ctrl+Z (Cmd+Z en Mac) hace lo que ofrezca ese aviso y, si no ofrece nada, se lo pasa a Figma con `triggerUndo`, como si se pulsara en el lienzo. En la búsqueda y en los campos de ajustes deshace lo escrito.

### Cuando hay varias respuestas

Un hallazgo sin una sola corrección puede llevar varias (`Finding.choices`). Su botón es entonces «Elegir», que las abre debajo (31-12-2026). Se ofrecen:

- **Las variables que valen lo mismo**, en espaciado, radio, color y primitivas. Enlazar una u otra no cambia el dibujo. De las de color, las que sirven para ese uso por su ámbito y por su nombre.
- **Los pasos de la escala a los dos lados** de un valor que está fuera, o que solo da una variable en otro modo, con el más cercano primero. De un radio, solo los que no cambian la forma. «Ajustar a la escala al corregir» sigue igual: aplica el más cercano sin preguntar, si solo hay una variable.
- **Las cuatro variables de color más parecidas**, cuando ninguna vale lo mismo que un color escrito a mano o ninguna semántica apunta a la primitiva. Salen más si valen lo mismo que la cuarta. Tienen que servir para ese uso, tener la misma transparencia y parecerse en el modo de la capa. El parecido es la diferencia de color CIEDE2000 (`src/colordiff.ts`), con 20 como máximo, que del negro llega a #333333, y sin pasar en más de 10 a la más cercana. Con OKLab, más sencillo, el negro queda más lejos de #151515 que un rojo de un ámbar. Cada opción enseña el color que hay junto al que quedaría, y antes de aplicarla se comprueba que los dos siguen siendo esos.
- **Las variables con las que el contraste sí llega**, para un texto o el borde de un campo: las más parecidas al color que tiene. Tienen que llegar en todos los modos en los que se mide, y cada una enseña el color y la razón que daría en el que falla, que es del que habla el aviso: con los del modo de la capa, a un texto sobre #1E1E1E le salía «#1C1C1C, 14.63:1». Antes de aplicarla se comprueba que en ese modo sigue dando ese color. Un modo en el que tampoco se puede medir el color de ahora no cuenta. Solo si el color es de la capa, uno y opaco: el de un estilo se cambia en el estilo, y el de una instancia, en su componente. Un icono no las lleva, porque su color está en el trazado, que es otra capa. Van primero las del mismo tono, y las demás solo si no llega ninguna: sin eso, al borde gris de un campo de FlySplit le salían también border/success y border/warning. El tono es la misma diferencia sin contar la claridad, por debajo de 10: en los colores que fallan en FlySplit y en Simple Design System, las del mismo tono no pasan de 5 y las otras empiezan en 11. Cada variable se prueba primero en el modo que falla, que descarta casi todas, y lo que hay detrás se busca una vez por modo.
- **Los cuatro estilos de texto más parecidos**, o más si empatan. Cada uno dice todo lo que cambiaría, también los detalles que el mensaje calla, como otro espaciado entre párrafos. Antes de aplicarlo se comprueba que cambiaría justo eso (`changes`, sin idioma).
- **Los estilos de texto o de sombra que valen lo mismo**, si son varios.

En una línea con muchas capas se juntan las opciones de todas (`src/ui/choices.ts`), primero la que sirve en más. Si no sirve en todas, lo dice («en 141 de 148»): son rellenos blancos de frames y de textos, y cada uno tiene las suyas. Las capas que quedan siguen en la lista. «Corregir las N» no cuenta estos hallazgos ni los toca, y «Solo corregibles» los enseña.

### El repaso después de corregir

Con otro color, otra medida u otro estilo, la capa ya no es la que se auditó, así que el plugin la vuelve a mirar solo. También al corregir en bloque, porque dos colores iguales en claro pueden ser distintos en oscuro. En FlySplit, pasar 33 textos de #A1A1A1 a text/tertiary quita también sus 33 avisos de contraste.

- **Qué mira** (`targetsAfterFix`, en `src/recheck.ts`): las capas corregidas, los avisos de contraste en los que entra su color, también en las instancias (`Finding.uses`), y el objetivo táctil del componente si han podido cambiar de tamaño. De un radio no depende ninguna otra regla, y una medida o un estilo que valen lo mismo no cambian nada: eso no se repasa.
- **Qué no ve.** Un texto que llegaba y deja de llegar porque ha cambiado el fondo que tiene debajo no estaba en la lista. Sale al volver a auditar.
- **Cuánto tarda.** Entre 0,1 y 0,2 s con una capa, y unos 2 s con las tandas más grandes: 208 capas en FlySplit y 183 en Simple Design System (01-01-2027). Mientras tanto la lista funciona igual. Otra corrección espera a que acabe, y el aviso de abajo lo dice. Deshacer lo cancela.
- **Probado dentro de Figma** el 01-01-2027, en «Try DoD Lint»: con cada opción de siete hallazgos y con las correcciones en bloque de cuatro reglas, la lista queda como la de una auditoría nueva, y al deshacer, el archivo como estaba.

| Archivo (01-01-2027) | Hallazgos | Se corrigen solos | Eligiendo |
|---|---:|---:|---:|
| FlySplit | 3.426 | 703 | 2.099 |
| Simple Design System | 1.029 | 233 | 112 |
| Material 3 (10 páginas) | 9.743 | 4.641 | 406 |

Los hallazgos son los mismos que con la octava versión, y la auditoría tarda lo mismo, midiéndolos de uno en uno: 35, 23 y 67 s, frente a 34, 23 y 67. Comparar lo escrito a mano en el modo de su pantalla no cambia ninguna propuesta en estos tres archivos. Figma confirma, con `resolveForConsumer`, que las 5.333 correcciones automáticas y las 5.164 opciones que enlazan una variable dan en su capa el valor que dicen. En FlySplit se corregían solos 73 más, los iconos a los que se les ponía un color de fondo. De sus 457 colores sin una variable que valga lo mismo y sirva para ese uso, 381 tienen alguna parecida: al negro y al #1C1C1C de sus textos les sale text/primary. De los otros 76, 69 son bordes casi negros, y ninguna variable de borde es tan oscura; los 7 que quedan son translúcidos o no se parecen a ninguna.

> [!NOTE]
> Rehacer no se puede desde el plugin: la API no tiene `triggerRedo`.

## Cómo funciona

```mermaid
flowchart LR
  UI["Panel<br/>src/ui"] -- "auditar · corregir · ignorar" --> CODE["Sandbox<br/>src/code.ts"]
  CODE -- "hallazgos · progreso" --> UI
  CODE --> AUD["Recorrido<br/>src/audit.ts"]
  AUD --> CHK["18 reglas<br/>src/checks"]
  CHK --> CTX["Variables, modos y escala<br/>src/context.ts"]
  LIB["Bibliotecas y kits<br/>src/library.ts"] --> CTX
  CODE --> FIX["Correcciones y deshacer<br/>src/fixes.ts · src/undo.ts"]
  FIX --> FILE[("Archivo de Figma")]
  CODE -- "ajustes e ignorados" --> FILE
  style CHK fill:#ffa3cf,stroke:#7a0b2e,color:#26030e
```

| Archivo | Qué hace |
|---|---|
| `manifest.json` | Manifiesto (dynamic-page, sin red, permiso de bibliotecas) |
| `src/code.ts` | Sandbox: mensajes de la UI, auditoría, correcciones |
| `src/audit.ts` | Recorrido iterativo del alcance (con los slots de las instancias) y ejecución de comprobaciones |
| `src/context.ts` | Variables, colecciones primitivas, escala, resolución de modos, slots, cachés |
| `src/library.ts` | Variables de las bibliotecas activadas y de los kits que usa el archivo, importadas una vez por sesión |
| `src/colordiff.ts` | Cuánto se distinguen dos colores a la vista (CIEDE2000), para dar los más parecidos |
| `src/typography.ts` | Un texto escrito a mano, comparado con los estilos de texto del archivo: el que vale lo mismo o el más cercano |
| `src/checks/*.ts` | Las dieciocho comprobaciones (una función por regla). `contrast.ts` lleva la medida del contraste, que usan el texto y los iconos y bordes (`graphics.ts`); `icons.ts` dice qué es un icono, y `paints.ts` lee las pinturas de una capa |
| `src/recheck.ts` | Qué capas se vuelven a mirar, después de corregir o al actualizar la lista, y cómo encaja lo nuevo en ella |
| `src/fixes.ts` | Correcciones seguras |
| `src/undo.ts` | Deshacer la última tanda de correcciones desde el plugin |
| `src/changes.ts` | Qué cambios dejan vieja la lista: los que no son del plugin y los de los componentes, de los que Figma no avisa |
| `src/nodes.ts` | Búsqueda de capas por id, también dentro de instancias |
| `src/i18n.ts` | Idiomas: tipo `Text { en, es }`, resolución del idioma efectivo y listas de nombres («A, B, C y 2 más») |
| `src/settings.ts` | Ajustes por defecto, fusión, y dónde se guarda cada uno (archivo o usuario) |
| `src/components.ts` | Los hallazgos de cada componente y qué reglas le faltan |
| `src/ignore.ts` | Hallazgos ignorados, guardados en el archivo |
| `src/pelusa.ts` | El dibujo de la marca, para el panel, las imágenes y la página de soporte |
| `src/ui/` | Interfaz (HTML + CSS + TS, sin framework) |
| `src/panel.ts` | El tamaño de la ventana y cómo cambia con el teclado |
| `src/standalone.ts` | Bundle sin UI para probar las reglas desde una consola |
| `scripts/build.mjs` | Build con esbuild |
| `scripts/support-page.mjs` | La página de soporte con la marca (`docs/site/index.html`), a partir de `docs/support.md` |
| `scripts/images.mjs` | El icono, las imágenes de la ficha y las de los README (`npm run images`), con el panel actual |
| `.github/workflows/pages.yml` | Publica la página de soporte en GitHub Pages, solo con el repositorio público |
| `scripts/test.mjs` | Empaqueta las pruebas y las pasa por el runner de Node |
| `test/` | Pruebas con un Figma simulado (`test/figma.ts`) |
| `docs/` | Ficha de Community, página de soporte, marca (`docs/brand.md`), estas notas e imágenes de los README |

Cada texto visible lleva sus dos versiones juntas, en el sitio donde se usa: `ctx.tx({ es: '…', en: '…' })` en las reglas y `tx({ … })` en la UI. El tipo `Text` obliga a escribir las dos, así que un mensaje nuevo sin traducir no compila. Los mensajes de los hallazgos los escribe el sandbox al auditar, en el idioma que le pasa la UI.

## En el panel

### Ajustes

Los ajustes son la Definición de hecho del archivo. Se guardan en él (`pluginData` de la raíz, clave `dodlint.settings.v1`), y quien lo abra con DoD Lint audita con los mismos. Solo el idioma se guarda para cada persona (`clientStorage`).

- **Reglas activas.** Las que se pasan al auditar.
- **Colecciones primitivas.** Con la detección automática se consideran primitivas las colecciones ocultas de publicación o con nombre de primitiva que no contienen alias; si todas lo parecen, ninguna lo es. Con la detección desactivada, la lista marcada es literal.
- **Tamaño mínimo de un control, estados de botones y de campos, patrón de nombres interactivos, longitud mínima de descripción, pedir enlace de documentación (desactivado por defecto), prefijos ignorados.**
- **Recorrido.** Incluir capas ocultas, saltarse las capas bloqueadas, entrar en instancias, exigir auto layout a frames de primer nivel, espaciado y radio solo dentro de componentes, y ajustar a la escala al corregir. Todos vienen desactivados. «Solo dentro de componentes» es para archivos de biblioteca: en FlySplit, unos 1.950 de sus 1.960 avisos de espaciado y radio estaban en la documentación, los bocetos y Playground. Un archivo de producto lo deja desactivado, porque sus pantallas son lo que hay que revisar. Hay otras dos formas de apartar la documentación: ponerle a sus marcos un prefijo ignorado (en FlySplit, «Doc» deja el caso de estudio de 543 avisos en 9), o bloquearlos y saltarse [las capas bloqueadas](#limitaciones-conocidas).

En el archivo solo se guarda lo que difiere de los valores por defecto, así que lo que nadie ha cambiado sigue a la versión del plugin. Cada auditoría vuelve a leer los ajustes del archivo antes de empezar, por si otra persona los ha cambiado con el plugin abierto. Al guardar se escribe solo lo que has cambiado tú, encima de lo que haya en ese momento. Cambiar solo el idioma no escribe en el archivo. Si no se puede escribir en él, el plugin lo dice y sigue con los ajustes que había.

Para llevarlos a otro archivo, «Copiar ajustes» deja en el portapapeles un JSON con lo mismo que se guarda, y al pegarlo en el otro archivo queda en el borrador, sin guardar (`settingsToText` y `settingsFromText`, en `src/settings.ts`). El idioma no viaja. Las primitivas elegidas a mano van por su nombre, porque los ids son de cada archivo; si en el otro no hay ninguna con ese nombre, se quedan las suyas y se dice. Como en el informe, Figma suele negar la API del portapapeles, así que se copia con `execCommand`; si tampoco puede, el texto queda a la vista y seleccionado.

### La lista

Se ve de tres maneras, que se eligen en «Ver por», encima de los filtros: por reglas, que es como empieza, [por impacto](#por-impacto) o [por componentes](#por-componente). Lo ignorado se ve siempre por reglas.

La lista por reglas tiene tres niveles, cada uno con su forma (30-12-2026):

- **La regla** es una franja: su nombre, cuántos hallazgos tiene de cada gravedad y «Corregir las N». Los recuentos van en columnas que casan de una franja a otra. Las categorías dan el orden, pero su rótulo solo sale en los ajustes y en el informe.
- **El problema** es la única línea con marca de gravedad. Arriba dice lo que pasa («Padding 10 fuera de escala») y debajo, la capa y dónde está. Si se puede corregir, el botón dice qué variable o estilo pone; si hay [varias respuestas](#cuando-hay-varias-respuestas), es «Elegir». Lo que explica por qué no («3 variables coinciden») va en una línea aparte. «override», «en N instancias» y «en su instancia» son etiquetas, con la explicación al pasar el ratón. El mensaje entero sigue en el informe y en la búsqueda.
- **Las capas** de un valor que se repite cuelgan de él, solo con su nombre y dónde están.

Al bajar, los títulos de lo abierto se quedan fijos bajo los filtros, primero el de la regla y después el del valor. Así se ve de qué es cada capa, y se puede cerrar, corregir o ignorar sin volver arriba. `measureTitles` (en `src/ui/ui.ts`) mide lo que ocupa cada uno y se lo pasa a `ui.css`. Al redibujar, lo que se recorría se queda en su sitio y, si desaparece, sube lo siguiente (`keepPinned`).

Con la ventana a 400 px o menos no caben las columnas: cada título lleva solo sus números, el botón se queda en la llave inglesa y cuántas corrige, y el nombre que no cabe pasa a otra línea.

Errores, avisos e información se encienden y se apagan por separado, y la información empieza apagada: en la página Buttons de Material 3 eran 2.013 de 3.185 hallazgos, y tapaban los 144 errores y los 1.028 avisos. Si solo queda información, la lista dice que se cumple la Definición de hecho y cuántos hallazgos de información hay.

Los botones de una fila van a la derecha de su primera línea, y solo el título les deja sitio: la capa y dónde está, y la explicación, llegan hasta el borde de la ventana (31-12-2026). Antes se quedaban en la columna del título, con un hueco debajo del botón de corregir. A 440 px de ancho y con las reglas abiertas, en FlySplit, Simple Design System y Material 3 las rutas cortadas bajan de 528 a 429, de 943, y las explicaciones cortadas, de 15 a ninguna. Las listas son entre un 1 y un 4 % más altas.

Lo que aun así no cabe se recorta por partes: primero la carpeta del set o el principio de la ruta (por el principio, «…ented button»), después el nombre del set y lo último la capa. El sitio entero sale al pasar el ratón.

Una fila une dos cosas: los iguales de una misma capa (×N) y el mismo hallazgo de la misma capa en varias variantes de un set ("18 de 36 variantes · Button / Label"). Pulsar la fila selecciona todas sus capas en el lienzo, su botón de corregir las corrige todas y el ojo las ignora todas. Por debajo siguen siendo hallazgos sueltos: los recuentos y «Actualizar la lista» los cuentan uno a uno.

El mismo valor en tres filas o más va en una línea, con cuántas capas son al lado: «Radio 6 fuera de escala», 392. Se despliega en sus capas, sin repetir el mensaje, y se corrige, se ignora o se selecciona entero (`src/ui/values.ts`). En FlySplit, las 1.776 filas de espaciado quedan en 87 líneas y las 644 de color en 43, y redibujar la lista baja de 58 a 24 ms (30-12-2026).

- Se juntan por lo que dice el mensaje, sin las etiquetas de cada capa. En los hallazgos medidos en FlySplit, las capas de un mismo valor tienen todas la misma gravedad y la misma corrección.
- Solo en las reglas en las que el mismo mensaje pide el mismo arreglo: colores, primitivas, espaciado, sombras, texto, relleno, contraste, referencias rotas y desvinculadas. «Sin descripción» o «Frame con 2 hijos sin auto layout» se resuelven capa a capa.
- Primero los que más se repiten, y después las filas sueltas. Un valor conserva su sitio, y si está abierto sigue siendo una línea, aunque se corrijan sus capas de una en una. Con otros filtros se vuelve a ordenar.
- Ignorar un valor se lleva solo ese valor: en FlySplit, «Padding 16» son 81 hallazgos, y otros 87 de las mismas capas siguen en la lista (ver [Ignorar un hallazgo](#ignorar-un-hallazgo)).
- Figma solo deja seleccionar en una página: la que se ve si tiene alguna de las capas y, si no, la de la primera. El aviso dice cuántas hay en otras.
- En la vista por componente solo se juntan las capas de fuera de los componentes. Dentro de uno interesa qué capas son.

Las reglas activas se eligen en ajustes, arriba del todo. Antes de la primera auditoría, un enlace en la vista vacía lleva a ellas.

### El informe

El detalle agrupa como la lista por reglas (`src/ui/report.ts`): un valor en tres filas o más es una línea, con cuántas capas son y en qué páginas, y las filas sueltas van por página. De cada valor se nombran cinco sitios como mucho: sus primeras capas o, si sale en varias páginas, las que más tienen, con cuántas y un ejemplo. El de FlySplit pasa de 455 kB y 3.211 líneas a 85 kB y 874, con los mismos 3.224 hallazgos (31-12-2026). Los ignorados van al final, agrupados igual.

### Por impacto

Con miles de hallazgos, la lista por reglas no dice por dónde empezar: para comparar un radio que está en 392 capas con un relleno que está en 151 hay que abrir las dos reglas. Esta vista pone los problemas de todas en una sola lista, de los que están en más capas a los que están en menos, con el recuento delante. Arriba dice cuántos son y qué parte de los hallazgos reúnen los 10 primeros. Las cuentas están en `src/ui/impact.ts`.

- **Un problema** reúne los casos de una misma causa, con la misma gravedad: el mismo valor, la misma variable borrada, los componentes sin descripción. Si el mensaje cambia de una capa a otra, la regla da aparte lo que tienen en común («Faltan estados») y lo propio de cada una («State: Hover, Focus»), que va en su fila (`Finding.problem`). El contraste junta los mismos dos colores aunque cambien el modo o la capa del fondo.
- **El recuento es de capas**, no de hallazgos: las cuatro esquinas de un marco enlazadas a la misma variable borrada son una. Cuenta también las capas de otras instancias con el mismo resultado. Si la regla se cortó en su tope, lleva un «+».
- **El orden.** Con las mismas capas, primero lo más grave y, después, lo que se corrige solo y lo que se corrige eligiendo. Un problema conserva su sitio aunque se corrijan sus capas de una en una, hasta que cambian los filtros o la vista, o se actualiza la lista.
- **Un problema de una sola fila** es un hallazgo como los demás, con su recuento delante: se pulsa y lleva a su capa.

| Archivo entero (31-12-2026) | Errores y avisos | Problemas | Los 10 primeros reúnen |
|---|--:|--:|--:|
| FlySplit | 3.258 | 177 | 44 % |
| Simple Design System | 639 | 79 | 62 % |
| Material 3 | 9.722 | 142 | 72 % |

Juntarlos cuesta 14, 3 y 33 ms, y cambiar a esta vista con los hallazgos de Material 3, 55 ms. La auditoría da los mismos hallazgos que antes en los tres.

### Por componente

La Definición de hecho es de cada componente, así que la lista también se puede agrupar por ellos: cuántos cumplen y, de los demás, cuántas reglas cumplen y cuáles les faltan. Aquí la franja es el componente, y sus reglas van de la más grave a la menos. Las cuentas están en `src/components.ts`, fuera del panel, para poder probarlas.

- La auditoría apunta cada componente que recorre entero, suelto o set, y cada hallazgo lleva el suyo (`componentId`). Una variante o una capa seleccionadas sueltas no son el componente: van a «Fuera de los componentes».
- Cumplir es lo mismo que en el veredicto de toda la lista: ni errores ni avisos vigentes, y haberlo mirado todo. Una regla que falla o que se corta en su tope queda «sin comprobar» solo en los componentes a los que afecta. Al cancelar, el que estaba a medias dice que no se ha revisado entero, y no da la cuenta de reglas.
- Una regla que no se aplica a un componente cuenta como cumplida: saber cuáles se aplican pediría que cada regla lo dijera.
- Un texto de instancia que se repite es una fila en la lista por reglas, pero les falta a todos los componentes en los que sale. El hallazgo lleva el primero de cada uno en `elsewhere`.
- «Actualizar la lista» quita los componentes que ya no existen o que una auditoría de ahora se saltaría, y pone el nombre de ahora.
- En FlySplit cumplen 35 de 47, y la auditoría da los mismos 3.303 hallazgos que antes y tarda lo mismo (30-12-2026).

### Accesibilidad

El panel tiene que pasar lo que el plugin pide: 4,5:1 en texto, 3:1 en marcas y bordes, y 24 px en lo que se pulsa. Revisado el 31-12-2026 en Chrome, con los colores del tema de Figma, en 80 estados del panel, en los dos idiomas y en claro y oscuro: axe-core (WCAG 2.2 A y AA, y buenas prácticas) solo señala el tamaño de los botones que un título fijo tapa a medias mientras se baja por la lista. Con la vista por impacto y las filas de ahora, que son posteriores, da lo mismo en otros diez estados. Dentro de Figma, en oscuro, no encuentra nada. Falta probarlo con un lector de pantalla.

- **Colores.** Los fondos y el texto principal son los de Figma. Los demás se definen en `ui.css`, porque los suyos no llegan: el botón «Auditar» se quedaba en 3:1, el texto secundario en 4:1 y el punto de aviso en 1,5:1.
- **Gravedad.** Cada una tiene su forma además de su color: disco, triángulo, aro y, si cumple, una marca. El lector dice «Error», «Aviso» o «Info».
- **Foco al redibujar.** El DOM se rehace entero en cada cambio. El elemento con el foco se busca otra vez por todos sus `data-*` (`src/ui/focus.ts`), así que lo que se repite en cada fila tiene que llevar su `data-key`: sin ella, corregir una fila mandaba el foco y la lista a la primera. Si la fila ya no está, el foco va a la siguiente, a su botón principal y no a «Corregir», para que otro Intro no cambie nada. Al deshacer, vuelve a la que se corrigió o se ignoró. Al abrir una vista va a su título, y al volver, al botón que la abrió. Al auditar, va a «Cancelar» y después a «Auditar», pero solo con el teclado: con el ratón, la barra espaciadora, que en Figma mueve el lienzo, cancelaría la auditoría. Cada vista guarda su scroll.
- **Flechas.** ↑ y ↓ van por los títulos de los grupos, los valores que se repiten, los hallazgos y «Mostrar más», también desde la búsqueda y los filtros, y cada hallazgo se selecciona en el lienzo. Con la tecla pulsada, el lienzo espera 120 ms y solo va al último; si llegan varias selecciones seguidas, el sandbox deja la última (`selecting`, en `src/code.ts`).
- **Títulos fijos y aviso de abajo.** Lo que recibe el foco nunca queda debajo de ellos (WCAG 2.4.11), ni con las flechas ni con el tabulador. Comprobado con los 3.224 hallazgos de FlySplit, a 440 y a 360 px de ancho. Hasta la octava versión, el aviso tapaba alguna fila al bajar con el tabulador.
- **Anuncios.** El progreso cambia unas diez veces por segundo en pantalla, y el lector lo dice cada 10 s.
- **Tamaño de la ventana.** La esquina se arrastra, responde a las flechas (con Mayús, de 80 en 80 px) y, al pulsarla, cambia entre 440 × 700 y 640 × 860. Figma la recorta si no cabe en la suya, así que el lector dice lo que mide y no lo que se ha pedido.
- **Alto contraste de Windows.** Los iconos se pintan con el fondo, que ese modo quita, así que se vuelven a pintar con los colores del sistema. Probado en Chrome; que Figma lo aplique no está comprobado.

### Ignorar un hallazgo

El ojo tachado de cada fila, a la izquierda de su botón de corregir, ignora ese hallazgo y deja los demás de la capa. Lo ignorado deja de contar, no se corrige y sale aparte en el informe. En un texto de instancia, que se lista una vez aunque se repita, ignora ese texto del componente en todas sus instancias. El filtro "Ignorados" los enseña, y el ojo los recupera. Justo después, el aviso de abajo también lo deshace.

La clave es la regla, la capa y lo que dice el hallazgo, sin idioma: `spacing|12:34|padding=16` (`src/ignore.ts`). Si el padding cambia a 20, sale otra vez. Las reglas que dan un solo hallazgo por capa (contraste, auto layout, objetivo táctil…) no llevan la tercera parte, así que lo ignorado se queda ignorado aunque cambie. Hasta la sexta versión ninguna la llevaba, y las claves de entonces siguen valiendo para toda la regla en esa capa: al recuperar uno, el ojo dice cuántos más vuelven.

Se guardan en el propio archivo (`pluginData` de la raíz, clave `dodlint.ignored.v1`; lo que no cabe, en `dodlint.ignored.v1.1`, `.2`…, porque Figma no guarda más de 100 kB por entrada), así que los ve igual quien lo abra con DoD Lint. Con los ajustes, es lo único que el plugin escribe en el archivo sin pulsar Corregir.

### Actualizar la lista

Si la página o un estilo cambian después de auditar, también por otra persona, sale una franja encima de los resultados con «Actualizar la lista». Vuelve a pasar las reglas solo por las capas que tienen hallazgos, sin bajar a sus hijos, y sustituye sus hallazgos en la lista sin reordenarla. También revisa las que se corrigieron desde la auditoría, por si alguna corrección se deshizo. Lo que cambia el propio plugin (corregir, ignorar, guardar ajustes) no cuenta como cambio. Un texto, un icono o un borde de una instancia se revisa solo por contraste, y con las demás instancias que daban su mismo resultado. Una capa que una instancia sobrescribe se revisa solo por lo sobrescrito, y si ya no lo está, sus hallazgos desaparecen. Lo que se dice de un slot se mira en su componente (`Finding.checkedOn`). Un hallazgo de página se revisa con su regla de página. Lo que aparezca en capas que no tenían hallazgos solo sale al volver a auditar. Si lo que ha cambiado son los ajustes, la franja ofrece «Auditar de nuevo»: otra Definición de hecho puede afectar a cualquier capa. El informe sigue usando los ajustes con los que se auditó.

Lo que una auditoría de ahora se saltaría sale de la lista: las capas que se han ocultado, que empiezan por un prefijo ignorado o que están bloqueadas (con «Saltarse las capas bloqueadas»), ellas o algo que las contiene (`stopFor`, en `src/context.ts`). Si se auditó una selección, lo que la contiene sigue sin contar. Hasta la octava versión no se miraba, y con algo oculto dentro de una instancia fallaba: al apagar el icono de un botón que tenía un hallazgo, «Actualizar la lista» decía que no se había podido revisar, y así hasta volver a auditar. Mientras la auditoría se salta lo oculto de las instancias, Figma da esas capas por borradas y leerlas da error (comprobado en Simple Design System el 31-12-2026).

Los cambios llegan con el evento `nodechange` de la página, que tiene dos huecos (medido el 30-12-2026). Los cubre `src/changes.ts`:

- **Llega cuando Figma puede.** Junta los cambios y los manda sin plazo; con la ventana tapada, una vez por minuto. Los del plugin se reconocen por las capas que trae el aviso: las que acaba de corregir o deshacer y las que solo se han movido de rebote. Con un margen de tiempo no bastaba: si Figma tardaba más, salía la franja y se retiraba «Deshacer».
- **No dice nada de las propiedades de un componente o de un set**, como su padding o su relleno; solo de lo que llevan dentro. `documentchange` sí, pero obliga a cargar todas las páginas. Para cambiar un componente a mano hay que seleccionarlo, así que los seleccionados se comparan con cómo estaban, cada segundo y al cambiar de selección. Si lo cambia otra persona no se nota hasta volver a auditar.

## Desarrollo

```bash
npm install
npm run build        # dist/code.js, dist/ui.html, dist/standalone.js
npm run typecheck    # tsc --noEmit, del plugin y de las pruebas
npm test             # las pruebas de test/, sin Figma
npm run watch        # recompila el sandbox al guardar
npm run support-page # docs/site/index.html a partir de docs/support.md
```

Cargar en Figma Desktop: **Plugins → Development → Import plugin from manifest…** y elegir `manifest.json`. Cada `npm run build` se refleja al volver a ejecutar el plugin.

### Probar las reglas sin la interfaz

`dist/standalone.js` define `__dodlint.run(scope, overrides, maxPerCheck, pageName)` y `__dodlint.runNodes(ids, overrides, maxPerCheck)`, y se puede pegar en cualquier consola con acceso al objeto `figma` (por ejemplo, en `figma_execute` de figma-console). `runNodes` audita capas concretas por id sin tocar la selección, también capas dentro de una instancia. Los dos devuelven recuentos por comprobación y una muestra de hallazgos sin tocar el archivo.

### Pruebas

`npm test` empaqueta cada `test/*.test.ts` con esbuild (`scripts/test.mjs`) y las pasa por el runner de Node, sin Figma. `npm test -- fixes` pasa solo los archivos cuyo nombre contiene "fixes".

`test/dom.ts` simula lo justo del DOM, y `test/ui.ts` monta encima el panel y el sandbox de verdad, que se hablan como en el plugin. `test/figma.ts` simula lo justo de la API: variables que resuelven siguiendo los alias, en los modos que fijan la capa y sus ancestros, estilos, capas con `findAll`, `findAllWithCriteria` y `findOne` que se encuentran por id, una página de pruebas con otra de biblioteca para los componentes principales, y bibliotecas activadas (`addLibrary`) que se leen con `figma.teamLibrary` y se importan por su clave. Como Figma, no da lo de dentro de una instancia que no se ve, o de una página sin abrir, hasta que algo busca en ella, y da error al leer una capa oculta de una instancia mientras se saltan. También trae los constructores (`node`, `collection`, `color`, `float`, `solid`, `place`) y los atajos `context()` y `audit()`.

| Archivo | Qué cubre |
|---|---|
| `basics` | Color, contraste WCAG, ajustes, idioma, listas de nombres y cómo se separa el contenido propio y heredado de un slot |
| `states` | La regla de estados y sus ejes (State, Estado, Status) |
| `names` | Lo que se reconoce por el nombre en los seis idiomas y sin acentos, también para qué es una variable de color, y el eje de estado por sus valores |
| `tokens` | Color con ámbitos, primitivas en sistemas encadenados, espaciado y escala con alias, lo escrito a mano cuando no se usan variables de espaciado o de radio, y el espaciado solo dentro de componentes |
| `library` | Las variables de una biblioteca activada en correcciones, escala y primitivas publicadas, que se importen una vez por sesión, que lo que ya es del archivo no cuente dos veces, que una colección de biblioteca no cuente como oculta, que sin el permiso no cuenten, los kits que usan las capas (de reserva y sin importar lo que no hace falta) y el aviso de cuántas lleva; y, cuando Figma no contesta, que se siga a los 15 s sin avanzar, que se pueda cancelar y que lo que llega tarde sirva después |
| `fixes` | Cada corrección, y que se omita si la capa o la variable cambiaron desde la auditoría |
| `choices` | Las correcciones entre las que elegir: qué se ofrece en cada regla y en qué orden, que el nombre de una variable de color también cuente, con cuáles llega un contraste en todos sus modos y que sean del mismo tono, que un estilo o un color parecido no se aplique si ya no quedaría como se dijo, qué capas se vuelven a mirar después, y cómo las junta el panel |
| `colordiff` | La diferencia entre dos colores, con los pares de comprobación que publicaron los autores de CIEDE2000, y si son del mismo tono |
| `effects` | Sombras y desenfoques sin estilo, qué estilo se propone (también con variables y modos), que se omita si la capa o el estilo cambiaron, y lo sobrescrito en instancias |
| `typography` | Qué estilo de texto vale lo mismo (también con variables, modos, porcentajes y fuentes variables que Figma da por mezcladas), cuál es el más cercano y qué cambiaría, que no se aplique si el texto o el estilo cambiaron, y que las fuentes de una tanda se pidan una vez y a la vez |
| `undo` | «Deshacer» solo llama al deshacer de Figma si la tanda sigue puesta, y avisa si Figma ha deshecho otra cosa |
| `sandbox` | El sandbox entero, contestando al panel: que lo corregido se vuelva a mirar solo, y qué pasa si algo se pide, se cancela o cambia mientras hace otra cosa |
| `ui` | El panel y el sandbox juntos: que después de cada corrección, de deshacer o de actualizar, la lista diga lo que diría una auditoría nueva |
| `walk` | Lo mismo con acciones al azar sobre un archivo con un poco de todo, también una parte en oscuro, y que lo que se corrige solo se siga viendo igual. Con más vueltas: `SEEDS=20 STEPS=20 npm test -- walk` |
| `changes` | Que lo que hace el plugin no deje vieja la lista aunque Figma avise tarde, y que lo que cambias tú sí, también en un componente |
| `nodes` | Buscar muchas capas de dentro de una instancia con un solo recorrido de esa instancia |
| `refs` | Referencias rotas en instancias, según de dónde venga su componente, las variables borradas del archivo y las lecturas que se ahorra |
| `traversal` | Instancias y slots (contenido propio y heredado, capas sueltas tras deshacer), capas ocultas y lo de dentro de las instancias que no se ven y pueden aparecer, y capas bloqueadas, sueltas, en un componente, en sus instancias y en un slot |
| `overrides` | Lo que una instancia sobrescribe en sus capas, también dentro de las anidadas y en lo que su componente tiene oculto, junto al contraste, los slots, las capas ignoradas y «Actualizar la lista» |
| `components` | Objetivo táctil, variantes apiladas o solapadas, instancias desvinculadas, iconos, enlace de documentación y contenido de relleno en propiedades |
| `reads` | Que la auditoría lea una sola vez cada propiedad cara de una capa o de una variable, y que, recorriendo la página entera, busque los textos una vez en cada instancia exterior |
| `settings` | La Definición de hecho guardada en el archivo y el idioma por usuario, guardar sin pisar lo que otra persona cambió, ajustes de otras versiones, y copiarlos a otro archivo |
| `contrast` | El contraste en todos los modos, con dos ejes encadenados, los modos fijados y las variables que no se saben resolver a mano |
| `graphics` | Qué es un icono y qué delimita un campo o un control de selección, contra qué se miden, en qué modos, y cómo se agrupan y se vuelven a revisar en las instancias |
| `componentview` | Qué le falta a cada componente: sets, textos repetidos en varios, reglas que fallan o se cortan, auditoría cancelada y «Actualizar la lista» |
| `report` | El detalle del informe: los valores repetidos, en cuántas capas y páginas, y sus topes |
| `focus` | A qué elemento vuelve el foco al redibujar, y por dónde sigue si ya no está |
| `panel` | Cambiar el tamaño de la ventana con las flechas o al pulsar la esquina |
| `verdict` | Cuándo se puede decir que se cumple: fallos contados, cancelada, sin capas o cortada, y si los ajustes han cambiado desde la auditoría |
| `impact` | La vista por impacto: qué separa un problema de otro, cuántas capas cuenta, el orden y que se conserve al corregir, y lo que dice cada regla de su problema |
| `recheck` | «Actualizar la lista»: qué se vuelve a mirar y con qué reglas, y que salga lo que desde la auditoría se ha ocultado, renombrado o bloqueado |
| `layermodes` | Que lo escrito a mano se compare en el modo de su pantalla (color, primitivas, espaciado, estilos de texto y contraste), y que al corregir varias capas a la vez ninguna cambie de color |
| `ignore`, `modes`, `rows`, `values` | Ignorar hallazgos, modos huérfanos y la agrupación de la lista, por variantes y por valor |
| `pause` | Ceder el hilo por tiempo, con la ida y vuelta a la UI, y Cancelar al volver |

Lo que depende de cómo responde Figma de verdad (ids de slots, `limitViolations`, la resolución de modos) se mide en Figma y luego se lleva al simulado.

### Comparar dos versiones en un archivo real

Sin escribir en él:

1. Compilar cada versión con `npx esbuild src/standalone.ts --bundle --format=iife --global-name=__dodlint --define:__DEV__=false --minify`.
2. Servir las dos con `docs/listing/source/serve.mjs`.
3. En `figma_execute` (con `fileKey`, para no cambiar el archivo activo), cargar cada una con `fetch` + `new Function` y pasar `run('page', { language: 'es' }, 1000, página)`.
4. Comparar los hallazgos por regla, capa, mensaje y corrección.

Si las dos no caben en los 30 s de una llamada, la primera guarda lo suyo en `globalThis` y la segunda lo lee.

`run` y `runNodes` devuelven también `timings`: los milisegundos de cada regla y de cada tramo del recorrido (`init`, `descend`, `compare`, `slots` y el resto en `walk`). El bundle no cede el hilo, porque con Figma tapado por otra ventana los `setTimeout` no se disparan: una llamada que no cabe en los 30 s del puente sigue en el sandbox, y las siguientes no responden hasta que acaba. Una página así se puede auditar por tandas con `runNodes`, pasando sus secciones de primer nivel.

### Rendimiento

| Medida | Antes | Ahora | Notas |
|---|---:|---:|---|
| Material 3 · Buttons, en el plugin | 39,6 s | 16,3 s | 02-10-2026, con los mismos 3.185 hallazgos |
| FlySplit · prototipo (2.868 capas) | 7,6 s | 6,4 s | Referencias rotas, de 1,4 a 0,8 s |
| FlySplit entero · contraste | 9,5 s | 7,1 s | Los mismos hallazgos |
| Simple Design System · contraste | 7,7 s | 6,0 s | Los mismos hallazgos |
| Material 3 · Lists · contraste (32 modos) | 6,2 s | 2,1 s | 869 textos, 27 situaciones |
| FlySplit · prototipo, con la regla de iconos y bordes | 3,7 s | 4,8 s | 30-12-2026: 700 iconos y campos más |

<details>
<summary><b>De dónde sale cada cifra</b></summary>

<br>

Casi todo el tiempo se va en leer propiedades, porque cada lectura cruza al hilo de Figma: 255 µs los rellenos de una capa, 130 µs sus variables enlazadas o sus modos, 35-65 µs cada campo de una variable (medido en septiembre de 2026). Por eso la auditoría lee cada propiedad una vez (`ctx.prop`, `ctx.parentOf`, `infoOf`) y las reglas la comparten; `test/reads.test.ts` lo comprueba. También lee así lo que compara de una instancia con su componente, porque la capa del componente es la misma en todas sus instancias.

Medido en octubre de 2026 con Figma Desktop: unos 3 ms por capa recorrida. Material 3 Buttons (20.530 capas recorridas) tardaba 51 s y Sliders (5.156), 14 s. En Buttons, lo que más tardaba era la regla de referencias rotas (12 s): leía de cada instancia lo que hereda de su componente, unas ocho lecturas por instancia, aunque el componente ya se revisa donde está. Ahora solo lo hace si el componente es de una biblioteca o se ha eliminado. En el prototipo de FlySplit (2.868 capas), la regla pasa de 1,4 a 0,8 s y la auditoría de 7,6 a 6,4 s, sin cambiar ningún aviso. Después vienen entrar en las instancias (8 s en Buttons) y el contraste (7,5 s).

El contraste lee el contenido, el tamaño y el peso de un texto solo si hacen falta para decidir (casi todos los textos pasan de 4,5:1), y la caja del texto solo si alguna capa hermana con relleno lo puede tapar; de cada hermana mira primero si queda debajo del texto, antes de leer sus rellenos. En FlySplit entero, el contraste pasa de 9,5 a 7,1 s, y en Simple Design System de 7,7 a 6,0 s, con los mismos hallazgos. Los slots y los textos de las instancias se buscan una vez, en cada instancia exterior de la página, y no en cada una de las anidadas.

Esa búsqueda no se puede hacer desde la página: en una que no se ha abierto desde que se cargó el archivo, Figma no ha montado las capas de dentro de las instancias, y `page.findAllWithCriteria` se las deja sin avisar. En el prototipo del piloto de FlySplit daba 184 textos de 1.276, y la primera auditoría del archivo perdía 23 avisos de contraste (medido el 30-12-2026). Buscar en la instancia exterior las monta todas, también las anidadas: 1,5 s la primera vez en la página más cargada, y unos 0,1 ms por instancia después. Para medir algo así hay que reabrir el archivo, porque lo montado se queda.

Las instancias que no se ven se abren aparte. Mientras la auditoría se salta lo oculto de las instancias (`skipInvisibleInstanceChildren`), Figma da sin hijos una que está oculta, o que está dentro de algo oculto, aunque una propiedad la pueda mostrar, y sus iconos y textos no se miraban. Ahora la auditoría la abre al llegar a ella (`openHidden`): busca dentro una vez sin ese ajuste, y desde entonces Figma la da entera hasta que se cierra el archivo. Medido el 31-12-2026 con los archivos recién abiertos: en la página Actions de FlySplit se miran 973 capas, y antes 832; en nueve páginas de Material 3, 34.298, y antes 31.212. Los hallazgos no cambian en FlySplit, en Simple Design System ni en Material 3. Abrir una instancia cuesta unos 2,6 ms la primera vez y 0,3 ms después. En la primera auditoría son 0,4 s en FlySplit, 0,2 s en Simple Design System y 5,4 s en Material 3, un 5 % de lo que tarda ese archivo.

En el plugin, con Figma delante, Buttons de Material 3 tardaba 39,6 s por la mañana del 02-10-2026 y 16,3 s por la tarde, tras los cambios de ese día (referencias rotas, contraste con muchos modos, textos de las instancias), con los mismos 3.185 hallazgos. El banco del puente da tiempos más altos, y sirve para comparar versiones, no para dar la cifra.

La regla de iconos y bordes cuesta por icono lo mismo que el contraste por texto, alrededor de 1,4 ms: los rellenos del trazado y los de su instancia son dos de las lecturas más caras. En el prototipo del piloto de FlySplit revisa 700 capas más y la auditoría pasa de 3,7 a 4,8 s, sin cambiar los hallazgos de las demás reglas (30-12-2026). En Simple Design System, la página Sections pasa de 3,0 a 4,0 s y las demás apenas cambian. En Material 3, con 32 modos, Navigation pasa de 7,8 a 9,6 s, y Buttons, la peor, con 5.300 iconos, de 55 a 70 s. Lo exento (deshabilitados, logos) se descarta en cuanto no llega en su propio modo, sin medirlo en los demás. Para no leer de más, un marco se descarta como icono por el tipo de sus hijos, una instancia por su tamaño, y el trazo solo se lee si el relleno no llega a 3:1.

La regla de sombras lee los efectos de cada capa, unos 28 µs, lo mismo que costaba leer su estilo de efecto; referencias rotas ya no lee ese estilo si la capa no tiene efectos, así que se compensa. FlySplit entero pasa de 28,1 a 28,6 s y Simple Design System de 19,7 a 20,8 s, dentro de lo que varía de una vez a otra (30-12-2026).

Buscar el estilo de un texto cuesta unos 0,6 ms en FlySplit y 2 ms en Material 3, donde muchos hay que mirarlos por partes: en sus 32 páginas, la regla de texto pasa de 2,8 a 4,5 s (31-12-2026). Los estilos se leen una vez por auditoría y se resuelven una vez por combinación de modos: resolver los 30 de Material 3 en cada texto eran otros 2,7 ms.

</details>

## Limitaciones conocidas

- **Contraste.** Se evalúa en el modo de cada texto y, dentro de un componente principal (también en los componentes anidados en él), en cada modo de las colecciones de las que dependen el color del texto y el de su fondo, siguiendo los alias en todos los modos: claro y oscuro, roles, marcas. Un componente tiene que verse bien en todos los modos; una pantalla o una página de documentación, en el suyo. Así una pantalla clara y su copia oscura no repiten avisos, y la documentación que solo se ve en claro no se revisa en oscuro. Con dos ejes encadenados, como rol y tema, se prueban las combinaciones, y con más de 16 se cambia un eje cada vez. Con cuatro modos o más por revisar, un texto que repite la situación de otro que ya pasó en todos (las mismas capas debajo, con las mismas pinturas, opacidades y modos) no se vuelve a medir: en Lists de Material 3, con 32 modos, 869 textos son 27 situaciones, y el contraste pasa de 6,2 a 2,1 s con los mismos hallazgos. Un texto que no pasa se mide entero, para que el aviso diga su fondo y sus modos. Un modo que fija la capa o un ancestro (la página incluida) se respeta. El modo de la capa lo resuelve Figma; los demás se resuelven a mano, y solo si, para esa variable y esa capa, la resolución a mano da lo mismo que Figma en el modo de la capa. Si no (una colección extendida, por ejemplo), esos modos no se revisan. El aviso dice el modo que peor sale y los demás que fallan. Los textos de las instancias se miran donde están colocadas, así que una pantalla en oscuro revisa también los componentes que contiene. Si el mismo texto de un componente da el mismo resultado en varias instancias, sale una vez con la cuenta.
- **Iconos y bordes.** La regla `graphics` mide lo que pide WCAG 1.4.11, 3:1 en lo que hace falta ver, y solo donde se puede saber qué es cada cosa:
  - **Icono** es una instancia, un componente, un marco o un grupo de 6 a 64 px que solo tiene formas, con algún trazado. Un trazado suelto solo cuenta si su nombre lo dice: puede ser el pico de un globo o un tramo de una gráfica. Con varias formas basta con que se distinga una. Los logos, avatares e ilustraciones se reconocen por el nombre, el suyo o el de lo que los contiene, y no cuentan.
  - **Un icono que acompaña a un texto** está exento si solo adorna, y eso no se puede saber desde el archivo. Sale como aviso y se puede ignorar.
  - **Campos, casillas, radios e interruptores** se reconocen por el nombre de la instancia o del componente (`isBoxedControl`). Se mide la primera capa con relleno o trazo bajando desde el control: el borde y el relleno contra lo de fuera, y el borde contra el relleno. Vale lo que más se distinga. Si no llega, cuentan también la línea de abajo de un campo o lo que lleva dentro una casilla o un interruptor. A los botones, las tarjetas y los steppers no se les pide borde: los identifica lo que llevan dentro. Tampoco a un interruptor o una casilla con texto dentro de su recuadro, como «Tag Toggle» de Simple Design System; si dentro hay además una casilla dibujada, se mide esa. Los deslizadores no se miran: se reconocen por el tirador.
  - **En un componente transparente** no se sabe qué habrá detrás. El borde de un campo se mide contra su propio relleno, porque un campo blanco casi siempre va sobre blanco, y los iconos, donde se colocan las instancias. Si el recuadro es el propio componente, lo que tiene alrededor en su página es documentación, y tampoco cuenta.
  - **Un icono del mismo color que su fondo** es un error. Suele ser un fondo escrito a mano que no cambia con el modo. En Material 3 (diciembre de 2026) salen 276 por una sola variable: `State Layers/On Secondary Container/Opacity-10` es opaca en Orange LT, y en los demás modos va al 10 %.
  - **Lo que tiene opacidad 0** no se ve y no se mide, tampoco el texto. Material 3 superpone en sus botones el icono de cada estado y deja a 0 el que no toca.
- **Capas ocultas.** Se saltan, salvo las que puede mostrar una propiedad booleana del componente o una variable: esas se auditan igual, con lo que llevan dentro, porque aparecen en cuanto se activan. Lo que una instancia tiene oculto por dentro no se mira en ella: se revisa en su componente.
- **Capas bloqueadas.** Se revisan como las demás, salvo con «Saltarse las capas bloqueadas»: cada una se salta con todo lo que contiene, y los resultados y el informe dicen cuántas han sido.
  - Viene desactivado porque un candado no siempre quiere decir «no lo mires»: Material 3 tiene 2.206 capas bloqueadas dentro de sus componentes, sobre todo iconos.
  - **El candado que una instancia trae de su componente no cuenta.** Es de quien hizo el componente, y sirve para no mover la capa sin querer. En Material 3, 29 de las 146 instancias que hay fuera de los componentes (sin la página Examples) traen así algún icono, y se dejaría de medir su contraste donde se usan.
  - Una capa bloqueada sigue siendo un hijo más para el auto layout de la que la contiene, y un fondo para el contraste de lo que tiene encima.
  - Medido el 31-12-2026: FlySplit pasa de 3.426 hallazgos a 3.377 (se salta 344 capas: rótulos, rejillas e instancias de muestra de la documentación, y las barras del sistema de los prototipos), y las cinco páginas de Material 3 con capas bloqueadas, de 9.507 a 9.459. Simple Design System no tiene ninguna. Con el ajuste desactivado salen los mismos hallazgos que antes en los dos primeros archivos y en diez páginas de Material 3, y la auditoría tarda lo mismo.
- **Rótulos del lienzo.** Un texto suelto en la página o en una sección, fuera de cualquier frame, es un rótulo del lienzo: color, primitivas, estilo de texto, contenido de relleno y contraste no lo miran. Sí se revisan sus referencias rotas.
- **Fondos.** Los fondos con imagen o degradado no se evalúan; se cuentan como "no evaluables".
- **Sin variables de espaciado o de radio.** Si el archivo no tiene variables de espaciado (o de radio) y ninguna capa auditada está enlazada a una, lo escrito a mano de ese tipo no se avisa capa a capa: no hay ningún token al que enlazarlo. Una nota en los resultados y en el informe dice cuántos valores son. Basta una capa enlazada, también a una variable de biblioteca o por lo que una instancia hereda de su componente, para que se avisen. «Actualizar la lista» decide como la auditoría.
- **Instancias.** De una instancia se revisa lo que sobrescribe, en ella o en cualquier capa de dentro (rellenos, trazos, padding, gap, radio, tipografía, el contenido de un texto, sus referencias y sus modos), su componente principal y el contraste de sus textos, iconos y bordes, salvo que se active "entrar en las instancias". Figma marca como sobrescrito el modo puesto en una instancia (los 16 que cambiaban el de su componente en FlySplit y Simple Design System, octubre de 2026); el que hereda se revisa en el componente. Si su componente es de una biblioteca o se ha eliminado, sus referencias rotas se revisan enteras, porque lo que hereda roto solo se ve en ella. Lo que sobrescribe dentro de una instancia anidada también cuenta. El resto de cada capa viene del componente y se revisa en él.
- **Contenido de los slots.** El contenido que se pone en los slots de una instancia se audita siempre, como cualquier otra capa. El contenido por defecto de un slot se revisa una vez, en el componente. Con "entrar en las instancias" ese contenido por defecto también se recorre dentro de cada instancia, sin ofrecer correcciones: en Figma, tocar una sola capa de un slot sobrescribe el slot entero y deja de recibir los cambios del componente.
- **Límites de los slots.** Los límites (mínimo, máximo, solo instancias preferidas) los calcula Figma (`limitViolations`). Un slot vacío con mínimo se avisa en cada instancia que no lo rellena; en el componente es el patrón de slot obligatorio y no se avisa.
- **Tope.** Cada comprobación se corta a 1.000 hallazgos dentro de los componentes y otros 1.000 fuera, y lo indica. Van aparte para que las pantallas de un archivo no dejen sin comprobar los componentes: en FlySplit gastaban el tope de espaciado antes de llegar al primero. Los ignorados no cuentan.
- **Lo que no se pudo comprobar.** Si una regla falla en una capa, o no se puede leer lo que hay dentro de una, la auditoría sigue y lo cuenta. El panel lo dice en las notas y en el informe, y sin hallazgos no afirma que se cumpla. Tampoco lo afirma con una auditoría cancelada, sin capas o cortada en el tope (`src/ui/verdict.ts`).
- **Ceder el hilo.** La auditoría cede el hilo cada 100 ms de trabajo, para que Figma y el panel respondan, y lo hace con una ida y vuelta a la UI: con Figma tapado por otra ventana los `setTimeout` no se disparan, y una auditoría que cedía con ellos se quedaba parada hasta volver a Figma. Con la ida y vuelta sigue (probado en Material 3, Buttons, el 02-10-2026). Un paso suelto puede tardar más: en los sets más grandes de Material 3, hasta 0,46 s.
- **Cargar fuentes.** Figma pide las fuentes cargadas para cambiar la tipografía de un texto. Las de una tanda se piden antes de empezar, cada una una vez y todas a la vez (`loadFonts`). Con dos cargas por texto, una detrás de otra, y Figma tapado, la séptima no volvía en más de un minuto: al corregir cinco textos el plugin se quedaba en «Corrigiendo 5…» (medido el 31-12-2026). Pedidas a la vez, doce tardan 11 ms. Aplicar un estilo y buscar una capa no se frenan.

## Publicar

Publicado en Figma Community el 03-10-2026: https://www.figma.com/community/plugin/1687960342520583098

### Publicar una versión nueva

1. `npm run typecheck` y `npm test`.
2. `node scripts/build.mjs --prod`.
3. Probarlo en Figma Desktop: el plugin importado desde `manifest.json` ejecuta lo que hay en `dist/`.
4. En Figma Desktop: **Plugins → Manage plugins**, «…» junto a DoD Lint y **Publish new version**, con las notas de la versión en inglés. El contacto de soporte tiene que ser un correo: desde diciembre de 2026 el formulario no acepta una URL.

Última versión publicada: la novena, del 01-01-2027 (`ae20c0f`). El 31-12-2026 salieron la séptima (`1fe3a7f`) y la octava (`d00c2e5`), y el 30-12-2026, la segunda (`27e140f`), la tercera (`a4d1de7`), la cuarta (`f097b6f`), la quinta (`0e4650f`) y la sexta (`51d8abe`).

Las versiones nuevas no pasan revisión: llegan a todos los usuarios al momento, y nadie puede volver a una anterior por su cuenta. Si una sale mal, se vuelve a publicar la anterior. El `id` del manifiesto (`1687960342520583098`) no se toca nunca: es el que une cada versión con la ficha. Despublicarlo (en la ficha, **Manage resource → Unpublish**) lo quita de Community y deja a sus usuarios sin él, y un plugin publicado desde un perfil personal no se puede transferir a otra cuenta.

### Cómo se publicó

Decisión del 02-10-2026: se publica gratis, todo y desde el primer día, y desde el 30-12-2026 está decidido que no se cobrará nunca. Los textos, las etiquetas, las imágenes y la lista de comprobación están en [`docs/community-listing.md`](community-listing.md), y la página de soporte, enlazada en la descripción, en [`docs/support.md`](support.md).

1. Crear el plugin en Figma (**Plugins → Development → New plugin**) para obtener un `id` real y copiarlo a `manifest.json`.
2. Compilar con `node scripts/build.mjs --prod`.
3. Publicar como plugin gratuito desde el perfil personal, no desde un equipo.

Reglas de revisión que este plugin respeta: no ofrece chat de IA ni servidor MCP, no accede a la red (`allowedDomains: ["none"]`) y hace exactamente lo que describe.

### Abrir el repositorio

Se abrió el 02-10-2026, con estos pasos, que sirven también para otro repositorio. Va sin licencia (decisión del 02-10-2026): todos los derechos reservados, como explican los README. Se puede pasar a MIT más adelante; al revés no, porque lo publicado con MIT se queda con MIT.

1. Pasarlo a público: `gh repo edit jm-fuster/dod-lint --visibility public --accept-visibility-change-consequences`.
2. Activar Pages con GitHub Actions como origen: `gh api -X POST repos/jm-fuster/dod-lint/pages -f build_type=workflow`. En el plan gratuito no se puede antes, con el repositorio privado.
3. Publicar la página de soporte: `gh workflow run pages.yml`. Queda en https://jm-fuster.github.io/dod-lint/, y desde entonces se vuelve a publicar sola con cada cambio de `docs/support.md`, `docs/site/`, `src/pelusa.ts` o `scripts/support-page.mjs` en `main`. Mientras el repositorio era privado, el flujo se saltaba sin hacer nada.
4. Ponerla como web del repositorio: `gh repo edit jm-fuster/dod-lint --homepage https://jm-fuster.github.io/dod-lint/`. Desde el 03-10-2026, con el plugin publicado, la web del repositorio es su ficha de Community, y la página de soporte se enlaza desde los README.
5. A mano, en GitHub: el banner (`docs/readme/en/banner.png`) como vista previa social, en Settings del repositorio, y «Keep my email addresses private» en la cuenta.

### Ficha de Community

<table>
  <tr>
    <td align="center"><img src="listing/slide-1.png" alt="Miniatura de la ficha" width="380"><br><sub>Miniatura</sub></td>
    <td align="center"><img src="listing/slide-2.png" alt="Slots, revisados en componentes e instancias" width="380"><br><sub>Slots</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="listing/slide-3.png" alt="Correcciones con una única respuesta correcta" width="380"><br><sub>Correcciones</sub></td>
    <td align="center"><img src="listing/slide-4.png" alt="Todos los modos en una auditoría" width="380"><br><sub>Modos</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="listing/slide-5.png" alt="Todo es gratis" width="380"><br><sub>Gratis</sub></td>
    <td align="center"><img src="listing/icon-128.png" alt="Icono del plugin" width="128"><br><sub>Icono, 128 px</sub></td>
  </tr>
</table>

## Documentación

| Archivo | Qué hay |
|---|---|
| [`docs/support.md`](support.md) | Ayuda y política de privacidad, en inglés: la fuente de la página de soporte |
| [`docs/site/index.html`](site/index.html) | La página de soporte con la marca, generada con `npm run support-page` |
| [`docs/community-listing.md`](community-listing.md) | Textos, etiquetas, imágenes y lista de comprobación de la ficha de Community |
| [`docs/brand.md`](brand.md) | La marca: la pelusa, sus expresiones, colores con su contraste y tipografía |
| [`docs/listing/source/`](listing/source/) | Cómo se rehacen las imágenes de la ficha y las de los README |
