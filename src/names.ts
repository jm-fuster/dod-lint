/**
 * Lo que el plugin reconoce por el nombre: de un componente, de un eje de variantes y de sus valores, de un texto o
 * de una variable. Entiende inglés, español, francés, alemán, portugués e italiano, y compara sin mayúsculas ni
 * acentos (`fold`), así que las listas van sin acentos: «Désactivé» es «desactive», y «Botão», «botao».
 */

/** Sin acentos y sin tocar las mayúsculas, para un patrón: en minúsculas, `\W` pasaría a ser `\w`. */
export function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
}

/** Un nombre sin mayúsculas ni acentos. La ß y las letras de otros alfabetos se quedan como están. */
export function fold(name: string): string {
  return stripAccents(name).toLowerCase();
}

/** Separa las palabras pegadas: «IconButton» es «Icon Button», y «CTAButton», «CTA Button». */
export function splitWords(name: string): string {
  return name.replace(/(\p{Ll}|\d)(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2');
}

/** ¿Casa el patrón con este nombre, tal como está o con las palabras separadas? «CheckBox» solo casa sin separar. */
export function named(re: RegExp, name: string): boolean {
  return re.test(fold(name)) || re.test(fold(splitWords(name)));
}

/**
 * Busca palabras enteras en un nombre pasado por `fold`. El `\b` de JavaScript solo conoce las letras ASCII: una
 * palabra que acabara en acento no casaba nunca, ni una japonesa en ningún nombre. Aquí es borde lo que no es una
 * letra latina ni un número, también el guion bajo («btn_primary» es un botón), y en los alfabetos que no separan
 * las palabras basta con que la palabra aparezca. Con `plural` vale también en plural: «Tabs», «Botones».
 */
export function wordsRe(alternatives: string, plural = false): RegExp {
  return new RegExp(`(?:^|[^a-z0-9])(?:${alternatives})${plural ? '(?:e?s)?' : ''}(?![a-z0-9])`, 'i');
}

/**
 * Nombres de control, por idioma: lo que se pulsa, se escribe o se elige. Es el valor por defecto del ajuste de
 * nombres interactivos. En alemán, las palabras compuestas acaban en lo que son (Eingabefeld, Kippschalter).
 * «Scheda» (italiano) y «Chave» (portugués) se quedan fuera: también son una tarjeta y una llave.
 */
export const INTERACTIVE_PATTERN = [
  'button|btn|fab|input|field|text\\s?area|select|selector|drop\\s?down|combo\\s?box|check\\s?box|radio|switch|toggle|tab|chip|stepper|slider|segment',
  'boton|campo|casilla|interruptor|conmutador|pestana|desplegable|deslizador',
  'bouton|champ|saisie|case a cocher|interrupteur|bascule|onglet|selecteur|deroulante?',
  'schaltflache|\\w*knopf|\\w*feld|\\w*eingabe\\w*|\\w*kastchen|\\w*schalter|\\w*reiter|registerkarte|\\w*auswahl\\w*|schieberegler',
  'botao|caixa de (selecao|texto)|aba|seletor',
  'pulsante|bottone|casella|interruttore|selettore|tendina',
].join('|');

/** Lo que se pulsa: si el nombre lo dice, manda aunque diga también otra cosa («Toggle button», «Search button»). */
export const PRESSABLE_NAME = wordsRe('button|btn|fab|chip|tab|boton|pestana|bouton|onglet|schaltflache|\\w*knopf|\\w*reiter|registerkarte|botao|aba|pulsante|bottone', true);

/** Campos y controles de selección: no se pulsan como un botón, así que no piden Pressed. */
export const FIELD_NAME = wordsRe(
  [
    'input|field|text\\s?area|select|selector|drop\\s?down|combo(\\s?box)?|search|check\\s?box|radio|switch|toggle|stepper|slider',
    'campo|buscador|busqueda|casilla|interruptor|conmutador|desplegable|deslizador',
    'champ|saisie|recherche|case a cocher|interrupteur|bascule|selecteur|deroulante?',
    '\\w*feld|\\w*eingabe\\w*|suche|\\w*kastchen|\\w*schalter|\\w*auswahl\\w*|schieberegler',
    'caixa de (selecao|texto)|busca|pesquisa|seletor',
    'casella|ricerca|interruttore|selettore|tendina',
  ].join('|'),
  true,
);

/** Lo que, al final de un nombre, dice que no es el control sino una parte suya («Button/Label», «Bouton/Icône»). */
export const NOT_A_CONTROL = wordsRe(
  [
    'icon|symbol|badge|tag|link|caption|label|divider',
    'icono|enlace|leyenda|etiqueta|separador',
    'icone|lien|legende|etiquette|libelle|separateur',
    'beschriftung|trenner|trennlinie',
    'rotulo|legenda|divisor',
    'icona|collegamento|didascalia|etichetta|divisore|separatore',
  ].join('|'),
);

/** Nombres del eje de estado. */
export const STATE_AXIS = /^(state|estado|status|etat|statut|zustand|stato)$/;
/** Un eje Status suele ser de negocio (Success, Published…): solo es de estado si tiene alguno de interacción. */
export const BUSINESS_AXIS = /^(status|statut)$/;

/**
 * Nombres de cada estado, también en femenino: en un sistema de pruebas, las pestañas van con Estado=Activa/Inactiva, y
 * «Inactiva» es su reposo, igual que «Inactive». «Activado» y sus parientes no son el reposo de nada: en un
 * interruptor, Activado y Desactivado son encendido y apagado.
 */
export const STATE_SYNONYMS: Record<string, string[]> = {
  default: [
    'default', 'enabled', 'rest', 'resting', 'normal', 'idle', 'inactive',
    'por defecto', 'predeterminado', 'predeterminada', 'reposo', 'habilitado', 'habilitada', 'inactivo', 'inactiva',
    'defaut', 'par defaut', 'repos', 'inactif',
    'standard', 'inaktiv',
    'padrao', 'repouso', 'inativo', 'inativa',
    'predefinito', 'predefinita', 'normale', 'abilitato', 'abilitata', 'riposo', 'inattivo', 'inattiva',
  ],
  hover: ['hover', 'hovered', 'hovering', 'mouseover', 'mouse over', 'survol', 'survole', 'survolee'],
  pressed: [
    'pressed', 'active', 'press', 'clicked',
    'pulsado', 'pulsada', 'presionado', 'presionada', 'clicado', 'clicada',
    'presse', 'pressee', 'appuye', 'appuyee', 'enfonce', 'enfoncee',
    'gedruckt', 'geklickt',
    'pressionado', 'pressionada',
    'premuto', 'premuta', 'cliccato', 'cliccata',
  ],
  focus: [
    'focus', 'focused', 'focus-visible', 'focus visible',
    'foco', 'enfocado', 'enfocada',
    'focalise', 'focalisee',
    'fokus', 'fokussiert',
    'focado', 'focada', 'em foco',
    'focalizzato', 'focalizzata',
  ],
  disabled: [
    'disabled',
    'deshabilitado', 'deshabilitada', 'desactivado', 'desactivada', 'inhabilitado', 'inhabilitada',
    'desactive', 'desactivee',
    'deaktiviert', 'gesperrt',
    'desabilitado', 'desabilitada', 'desativado', 'desativada',
    'disabilitato', 'disabilitata', 'disattivato', 'disattivata',
  ],
  loading: ['loading', 'busy', 'cargando', 'chargement', 'en chargement', 'laden', 'ladt', 'wird geladen', 'carregando', 'caricamento', 'in caricamento'],
  error: ['error', 'invalid', 'invalido', 'invalida', 'erreur', 'invalide', 'fehler', 'ungultig', 'erro', 'errore', 'non valido', 'non valida'],
  selected: ['selected', 'seleccionado', 'seleccionada', 'selectionne', 'selectionnee', 'ausgewahlt', 'selecionado', 'selecionada', 'selezionato', 'selezionata'],
};

/** Los nombres de un estado, en cualquier idioma: «Désactivé» trae los de Disabled. Si no es ninguno conocido, él solo. */
export function synonymsOf(state: string): string[] {
  const key = fold(state.trim());
  return STATE_SYNONYMS[key] ?? Object.values(STATE_SYNONYMS).find((list) => list.includes(key)) ?? [key];
}

/**
 * Valores que solo pueden ser un estado de interacción, por grupo. «Active», «Desactivado» y sus parientes no
 * cuentan: también son estados de negocio (Status=Active/Inactive, Activo/Desactivado, Gesperrt), igual que
 * Success o Error.
 */
const AMBIGUOUS = new Set(['active', 'desactivado', 'desactivada', 'desactive', 'desactivee', 'deaktiviert', 'gesperrt', 'desativado', 'desativada', 'disattivato', 'disattivata']);
const INTERACTION_GROUPS = (['hover', 'pressed', 'focus', 'disabled'] as const).map((g) => new Set(STATE_SYNONYMS[g].filter((s) => !AMBIGUOUS.has(s))));

/** Cuántos estados de interacción distintos (Hover, Pressed, Focus, Disabled) hay entre unos valores ya pasados por `fold`. */
export function interactionStates(options: string[]): number {
  return INTERACTION_GROUPS.filter((group) => options.some((o) => group.has(o))).length;
}

const TRUE = 'true|yes|on|si|oui|vrai|ja|wahr|sim|vero';
const TRUE_VALUE = new RegExp(`^(?:${TRUE})$`);

/** El nombre de un eje sin el verbo: «isDisabled» y «Está deshabilitado» son «disabled» y «deshabilitado». */
const axisName = (axis: string) => fold(splitWords(axis)).trim().replace(/^(?:is|has|esta|es|est|ist|e)\s+/, '');

/**
 * ¿Es este eje un estado por sí solo? Disabled=True/False es otra forma de tener el estado, igual que «Is hovered».
 * «Active» no cuenta: en una pestaña es la seleccionada, y no lo que se ve al pulsar.
 */
export function axisIsState(axis: string, options: string[], synonyms: string[]): boolean {
  const name = axisName(axis);
  return name !== 'active' && synonyms.includes(name) && options.some((o) => TRUE_VALUE.test(o) || synonyms.includes(o));
}

const LIMITING = new Set([
  ...['hover', 'pressed', 'focus', 'disabled', 'loading', 'error'].flatMap((g) => STATE_SYNONYMS[g]),
  'read only', 'readonly', 'read-only', 'solo lectura', 'lecture seule', 'schreibgeschutzt', 'somente leitura', 'sola lettura', 'skeleton',
]);
// La pestaña seleccionada (Active=True) sí tiene los demás estados.
LIMITING.delete('active');

/**
 * ¿Deja este valor de otro eje a la variante sin los demás estados? Un control deshabilitado, cargando o con error no
 * tiene por qué tener Hover: State=Disabled, Loading=True, Status=Error.
 */
export function limitsStates(axis: string, value: string): boolean {
  const v = fold(value.trim());
  if (LIMITING.has(v)) return true;
  return TRUE_VALUE.test(v) && LIMITING.has(axisName(axis));
}

const DISABLED = STATE_SYNONYMS.disabled.join('|');
/** Una variante deshabilitada por su nombre: un eje cualquiera con un valor de deshabilitado, o Disabled=True. */
export const DISABLED_VARIANT = new RegExp(`(?:^|,)\\s*[^=,]+=\\s*(?:${DISABLED})(?![a-z0-9])|(?:^|[,\\s])(?:${DISABLED})\\s*=\\s*(?:${TRUE})(?![a-z0-9])`);
/** Un valor de variante, o el nombre de una propiedad booleana, que dice deshabilitado («Is disabled», «Disabled hover»). */
export const DISABLED_WORD = new RegExp(DISABLED);

/** Variantes de tamaño pequeño, a las que basta el mínimo de WCAG AA aunque se pida más. */
export const SMALL_SIZE = new RegExp(
  '(?:size|tamano|tamanho|taille|groe?(?:ss|ß)e|dimensione|taglia)\\s*=\\s*' +
    '(?:x*s|sm|small|compact|dense|mini|tiny|pequen[oa]|compact[oa]|dens[oa]|petite?|compacte|klein|kompakt|piccol[oa]|compatt[oa])(?![a-z0-9])',
);

/**
 * Contenido genérico de un texto de componente. «TODO» no está: en español, «Todo» es un filtro de verdad; como
 * marca de algo pendiente se escribe en mayúsculas (ver `isPlaceholder`).
 */
const PLACEHOLDERS = new Set([
  'text', 'label', 'button', 'title', 'heading', 'subtitle', 'body', 'caption', 'placeholder', 'description', 'link', 'item', 'value', 'name',
  'texto', 'etiqueta', 'boton', 'titulo', 'encabezado', 'subtitulo', 'cuerpo', 'leyenda', 'descripcion', 'enlace', 'elemento', 'valor', 'nombre',
  'texte', 'libelle', 'etiquette', 'bouton', 'titre', 'sous-titre', 'legende', 'lien', 'element', 'valeur', 'nom',
  'beschriftung', 'schaltflache', 'titel', 'uberschrift', 'untertitel', 'beschreibung', 'wert',
  'rotulo', 'botao', 'corpo', 'legenda', 'descricao', 'nome',
  'testo', 'etichetta', 'pulsante', 'bottone', 'titolo', 'sottotitolo', 'didascalia', 'descrizione', 'collegamento', 'valore',
  'lorem', 'lorem ipsum', 'tbd', 'xxx',
]);

export function isPlaceholder(text: string): boolean {
  const t = text.trim();
  return PLACEHOLDERS.has(fold(t)) || t === 'TODO';
}

/**
 * Nombres que no dicen qué es nada: el tipo y un número, como los que pone Figma al crear («Frame 12», «Property 1»,
 * «Variant2»). Los traduce con la interfaz: en español, «Propiedad 1=Predeterminada» (visto el 30-12-2026; los demás
 * idiomas no están comprobados). «Option 1», «Step 2» o «Row 3» sí dicen algo, y un eje «Variant» sin número es de los más usados.
 */
const GENERIC_LAYER = /^(?:frame|group|component|marco|grupo|componente|cadre|groupe|composant|rahmen|gruppe|komponente|quadro|gruppo|フレーム|グループ|コンポーネント)\s?\d+$/;
const GENERIC_PROPERTY = /^(?:property|propiedad|propriete|eigenschaft|propriedade|proprieta|プロパティ)\s?\d+$/;
const GENERIC_VALUE = /^(?:variante?|バリアント)\s?\d+$/;

export const isGenericLayer = (name: string): boolean => GENERIC_LAYER.test(fold(name.trim()));
export const isGenericProperty = (name: string): boolean => GENERIC_PROPERTY.test(fold(name.trim()));
/** Al combinar componentes sin nombre como variantes, cada uno deja el suyo de valor: «Property 1=Frame 12». */
export const isGenericValue = (value: string): boolean => GENERIC_VALUE.test(fold(value.trim())) || isGenericLayer(value);

/** Iconos, ilustraciones, logos y mapas: varias formas sueltas en un frame pequeño no son un problema de layout. */
export const ART_NAME = wordsRe('icon|icono|icone|icona|glyph|symbol|illustration|ilustracion|ilustracao|illustrazione|logo|logotipo|canvas|lienzo|map|mapa|mappa');

/** Una instancia de icono (dentro de un nombre, como en «Leading icon» o «Icône gauche»). */
export const ICON_LAYER = /icon|glyph|symbol/;

/** Glifos estructurales, cuya visibilidad ya la gobierna la variante (check, chevron, caret…). */
export const STRUCTURAL_GLYPH = wordsRe(
  [
    'check|chevron|caret|arrow|close|clear|indicator|dot|handle',
    'flecha|cerrar|indicador|punto',
    'fleche|fermer|coche|indicateur|poignee',
    'pfeil|schliessen|haken|indikator|punkt|griff',
    'seta|fechar|ponto',
    'freccia|chiudi|spunta|indicatore|maniglia',
  ].join('|'),
);

/**
 * Lo que se reconoce por su recuadro: un campo, una casilla, un radio o un interruptor. Un botón se reconoce por su
 * texto, y un campo sin borde es solo un texto.
 */
export const SELECTION_NAME = wordsRe(
  'check\\s?box|radio|switch|toggle|casilla|interruptor|conmutador|case a cocher|interrupteur|bascule|\\w*kastchen|\\w*schalter|caixa de selecao|casella|interruttore',
  true,
);
const BOXED_NAME = wordsRe(
  [
    'input|field|text\\s?area|text\\s?box|search\\s?(?:bar|box)|select|drop\\s?down|combo\\s?box',
    'campo|buscador|desplegable',
    'champ|saisie|deroulante?',
    '\\w*feld|\\w*eingabe',
    'caixa de texto|seletor',
    'selettore|tendina',
  ].join('|'),
  true,
);
/** Lo que, al final de un nombre, dice que es una parte del control, un grupo de ellos u otra cosa. */
const NOT_BOXED = wordsRe(
  'stepper|button|btn|chip|tab|segment(?:ed)?|menu|list|item|option|opcion|group|gruppe|row|form|label|helper|hint|message|text|header|title|icon|glyph|' +
    'knob|thumb|handle|track|dot|check|mark|card|boton|bouton|schaltflache|botao|pulsante|bottone',
  true,
);
/** Lo mismo al principio, donde lo ponen las lenguas romances: «Grupo de casillas». */
const PART_FIRST = wordsRe('grupo|groupe|gruppo|etiqueta|etiquette|etichetta|icono|icone|icona|mensaje|message|messaggio');

/** A un deslizador se le reconoce por el tirador, no por un recuadro, aunque se llame «Slider Field». */
const SLIDER = wordsRe('slider|deslizador|curseur|\\w*regler|controle deslizante|cursore', true);

/** «Radio button» es el nombre de un radio, no el de un botón. */
const RADIO_BUTTON = wordsRe('radio\\s?(?:button|btn)', true);

/** ¿Se reconoce por su recuadro lo que tiene este nombre? «Input/Label» e «Input/Stepper» no. */
export function isBoxedControl(name: string): boolean {
  if (named(RADIO_BUTTON, name)) return true;
  if (named(SLIDER, name) || (!named(SELECTION_NAME, name) && !named(BOXED_NAME, name))) return false;
  const last = name.split('/').pop()!.trim();
  const words = fold(splitWords(last)).split(/[^\p{L}\d]+/u).filter(Boolean);
  return !NOT_BOXED.test(words[words.length - 1] ?? '') && !PART_FIRST.test(words[0] ?? '');
}

/** Nombres de lo que no es un icono: los logos están exentos, una ilustración adorna y el tirador de un área de texto lo pone el navegador. */
export const NOT_AN_ICON = wordsRe('logo|logotipo|logotype|isotipo|brand|marca|marque|marke|avatar|skeleton|resizer?|illustration|ilustracion|ilustracao|illustrazione');
/** Dentro de algo con uno de estos nombres tampoco hay iconos. «Brand» no está: es también un valor de variante («Tone=Brand»). */
export const ARTWORK = wordsRe('logo|logotipo|logotype|isotipo|avatar|skeleton|illustration|ilustracion|ilustracao|illustrazione');

/** Colecciones con nombre de primitiva. */
export const PRIMITIVE_NAME = /primitiv|^0?1\b|\bcore\b|\bbase\b|\bbasis\b|\bkern\b|\bnucleo\b|\bnoyau\b|palette|paleta|tavolozza|raw|global/;

export type FloatKind = 'spacing' | 'radius';

/** Nombres de variable de espaciado y de radio. */
export const KIND_NAME: Record<FloatKind, RegExp> = {
  spacing: /space|spacing|gap|padding|inset|espac|margin|marge|gutter|abstand|spazi/,
  radius: /radius|radio|corner|round|esquina|rayon|arrondi|raio|raggio|arredond|arrotond|rundung/,
};

/** Qué se pinta con un color. */
export type ColorPart = 'text' | 'icon' | 'border' | 'surface';

/** Lo que dice para qué es una variable de color. Faltan a propósito palabras que valen para varias cosas: «fill», «label», «layer». */
const PART_NAME: Record<ColorPart, RegExp> = {
  text: wordsRe('text|texto|texte|testo', true),
  icon: wordsRe('icon|glyph|icono|icone|icona', true),
  border: wordsRe(
    'border|stroke|outline|divider|separator|borde|trazo|contorno|separador|bordure|contour|separateur|rahmen|kontur|trennlinie|borda|bordo|separatore',
    true,
  ),
  surface: wordsRe('bg|background|surface|canvas|container|state[\\s_-]?layer|fondo|superficie|fond|hintergrund|flache|fundo|sfondo', true),
};
/** Lo que va encima de un fondo, sea texto o icono. */
const FOREGROUND = wordsRe('fg|foreground|content|contenido');
/** «On Surface», «On Primary Container», «sobre-fondo»: para lo que va encima de ese fondo, no para el fondo. En «switch/on/bg» es un estado. */
const ON = /(?:^|[^a-z0-9])(?:on|sobre|sur|auf|su)[\s_-]+[a-z0-9]+(?:[\s_-]+container)?/g;
/** «icon-button/bg» es de un botón, y «text field/border», de un campo. */
const CONTROL = /(?:^|[^a-z0-9])(?:icon|text)[\s_-]*(?:button|btn|field|area|input|box|link)(?![a-z0-9])/g;

/** Para qué es una variable de color según su nombre: nada si no lo dice, como «brand/primary». */
export function partsOf(name: string): ReadonlySet<ColorPart> {
  // También con el número pegado: «colorNeutralStroke1», «bg2».
  const plain = fold(splitWords(name)).replace(/([a-z])(?=\d)/g, '$1 ').replace(CONTROL, ' ');
  const rest = plain.replace(ON, ' ');
  const parts = (Object.keys(PART_NAME) as ColorPart[]).filter((part) => PART_NAME[part].test(rest));
  return new Set(parts.length || (rest === plain && !FOREGROUND.test(rest)) ? parts : ['text', 'icon']);
}

const NOT_SIZE =
  'font|fuente|police|schrift|caratter|tipo|typo|text|testo|letter|letra|lettre|paragraph|parrafo|paragrafo|absatz|opac|deckkraft|' +
  'weight|peso|graisse|gewicht|durat|durac|duree|dauer|z-?index|elevation|elevac|elevaz|icon|stroke|trazo|tratto|line|linha|ligne|linie|zeile';
/** Nombres que nunca son espaciado ni radio aunque la variable no restrinja ámbitos. Un borde puede tener radio. */
export const NON_SPATIAL: Record<FloatKind, RegExp> = {
  spacing: new RegExp(`${NOT_SIZE}|border|borde|bordure|borda|bordo|rahmen`),
  radius: new RegExp(NOT_SIZE),
};
