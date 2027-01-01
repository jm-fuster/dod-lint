// Datos simulados para ver la UI de DoD Lint fuera de Figma (revisión y capturas de la ficha).
// Parámetros: ?lang=en|es&view=main|results|settings|report|done&open=slots,color&by=impact|component&choose=Badge
(() => {
  const q = new URLSearchParams(location.search);
  const lang = q.get('lang') === 'es' ? 'es' : 'en';
  const view = q.get('view') || 'results';
  const open = (q.get('open') || '').split(',').filter(Boolean);
  const checks = __dodlint.checks;

  const settings = {
    enabled: Object.fromEntries(checks.map((c) => [c.id, true])),
    language: lang,
    primitiveAuto: true,
    primitiveCollectionIds: [],
    touchMin: 24,
    includeHidden: false,
    skipLocked: false,
    includeInstanceInternals: false,
    includeTopLevelFrames: false,
    spacingComponentsOnly: false,
    ignorePrefixes: ['_', '.'],
    snapToScale: false,
    requiredStates: ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled'],
    fieldStates: ['Default', 'Hover', 'Focus', 'Disabled'],
    interactivePattern:
      'button|btn|fab|input|field|text\\s?area|select|selector|drop\\s?down|combo\\s?box|check\\s?box|radio|switch|toggle|tab|chip|stepper|slider|segment|boton|campo|casilla|interruptor|conmutador|pestana|desplegable|deslizador|bouton|champ|saisie|case a cocher|interrupteur|bascule|onglet|selecteur|deroulante?|schaltflache|\\w*knopf|\\w*feld|\\w*eingabe\\w*|\\w*kastchen|\\w*schalter|\\w*reiter|registerkarte|\\w*auswahl\\w*|schieberegler|botao|caixa de (selecao|texto)|aba|seletor|pulsante|bottone|casella|interruttore|selettore|tendina',
    minDescriptionLength: 20,
    requireDocLinks: false,
  };

  let seq = 0;
  /** Un hallazgo. `extra`: fix, fixTo (lo que enseña la llave inglesa), variantOf, overridden y problem (ver `P`). */
  const F = (checkId, nodeName, nodeType, path, severity, en, es, extra = {}) => {
    const nodeId = '1:' + ++seq;
    return { checkId, nodeId, nodeName, nodeType, path, pageId: '0:1', pageName: 'Components', message: lang === 'es' ? es : en, severity, ignoreKey: `${checkId}|${nodeId}`, ...extra };
  };
  /** El mismo hallazgo en `n` variantes de un set de `of`: el panel lo une en una fila («18 of 36 variants»). */
  const V = (n, of, set, layerPath, checkId, nodeName, nodeType, severity, en, es, extra = {}) =>
    Array.from({ length: n }, (_, i) =>
      F(checkId, nodeName, nodeType, `${set} / Variant ${i + 1}${layerPath ? ' / ' + layerPath : ''}`, severity, en, es, {
        ...extra,
        variantOf: { setId: 'set:' + set, setName: set, variantId: 'v:' + set + i, variants: of, layerPath },
      }),
    );
  /** El mismo valor en capas sueltas, «capa · ruta»: el panel lo junta en una línea que se despliega. */
  const M = (places, checkId, nodeType, severity, en, es, extra) =>
    places.map((place) => {
      const [nodeName, path] = place.split(' · ');
      return F(checkId, nodeName, nodeType, path, severity, en, es, extra);
    });
  /** Lo que tienen en común los casos de un problema, y lo propio de este: para la vista por impacto. Y entre qué se elige, si se puede. */
  const P = (en, es, enDetail = '', esDetail = enDetail, choices) => ({ problem: lang === 'es' ? { title: es, detail: esDetail } : { title: en, detail: enDetail }, choices });
  const bindColor = (target = 'fills') => ({ kind: 'bind-color', target, index: 0, variableId: 'VariableID:1:1' });
  const applyStyle = { kind: 'apply-style', field: 'effectStyleId', styleId: 'S:1' };
  const bindFloat = (field) => ({ kind: 'bind-float', field, fields: [field], variableId: 'VariableID:1:2' });
  /** Un paso de la escala, con lo que vale, y un estilo de texto, con lo que cambiaría: opciones de un hallazgo con varias salidas. */
  const step = (n, value) => ({ fix: { ...bindFloat('paddingLeft'), variableId: 'space/' + n, snapTo: value }, to: 'space/' + n });
  const style = (name, en, es) => ({ fix: { kind: 'apply-style', field: 'textStyleId', styleId: name }, to: name, changes: lang === 'es' ? es : en });
  /** Otro color, junto al que hay, y, si es por contraste, a cuánto llegaría. */
  const rgb = (hex) => ({ r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5), 16) / 255, a: 1 });
  const shade = (name, from, to, ...says) => ({ fix: { ...bindColor(), variableId: name, from: { color: rgb(from) }, to: rgb(to) }, to: name, changes: [to, ...says] });

  const findings = [
    // Tokens: lo escrito a mano que vale lo mismo que una variable se corrige con la llave inglesa.
    ...V(18, 36, 'Button', 'Label', 'color', 'Label', 'TEXT', 'error', 'Fill #1A1A1A is hard-coded (matches color/text/primary)', 'Relleno #1A1A1A sin token (coincide con color/text/primary)', { fix: bindColor(), fixTo: 'text/primary' }),
    F('color', 'Container', 'FRAME', 'Card / Variant=Elevated', 'error', 'Stroke #E6E6E6 is hard-coded (matches color/border/default)', 'Trazo #E6E6E6 sin token (coincide con color/border/default)', { fix: bindColor('strokes'), fixTo: 'border/default' }),
    F('color', 'Badge', 'INSTANCE', 'Checkout / Order summary', 'error', 'Fill #FFE8CC is hard-coded (closest is surface/warning: #FFF1DB) (instance override)', 'Relleno #FFE8CC sin token (el más cercano es surface/warning: #FFF1DB) (override en instancia)',
      { overridden: true, choices: [shade('surface/warning', '#FFE8CC', '#FFF1DB'), shade('surface/accent', '#FFE8CC', '#FDE3D3'), shade('surface/muted', '#FFE8CC', '#F6E9E4')] }),
    ...M(
      ['Subtitle · Checkout / Header', 'Delivery date · Checkout / Order summary', 'Item count · Checkout / Order summary', 'Address · Checkout / Shipping', 'Empty state · Cart / Content', 'Tax note · Cart / Totals', 'Member since · Profile / Header'],
      'color', 'TEXT', 'error', 'Fill #6B6B6B is hard-coded (matches color/text/secondary)', 'Relleno #6B6B6B sin token (coincide con color/text/secondary)', { fix: bindColor(), fixTo: 'text/secondary' },
    ),
    F('effects', 'Variant=Elevated', 'COMPONENT', 'Card', 'warning', 'Shadow 0 4 12 #000000 12% is hard-coded (matches elevation/md)', 'Sombra 0 4 12 #000000 12% sin estilo (coincide con elevation/md)', { fix: applyStyle, fixTo: 'elevation/md' }),
    ...V(12, 24, 'Input', '', 'spacing', 'Input', 'COMPONENT', 'warning', 'Padding 16 is hard-coded (matches space/4)', 'Padding 16 sin token (existe space/4)', { fix: bindFloat('paddingLeft'), fixTo: 'space/4' }),
    F('spacing', 'Actions', 'FRAME', 'Card / Variant=Elevated', 'warning', 'Gap 8 is hard-coded (matches space/2)', 'Gap 8 sin token (existe space/2)', { fix: bindFloat('itemSpacing'), fixTo: 'space/2' }),
    F('spacing', 'Chip', 'COMPONENT', 'Chip / Size=md', 'warning', 'Radius 100 is hard-coded: it’s already a pill (matches radius/full)', 'Radio 100 sin token: ya es una píldora (existe radius/full)', { fix: { ...bindFloat('cornerRadius'), snapTo: 999 }, fixTo: 'radius/full' }),
    F('spacing', 'Variant=Elevated', 'COMPONENT', 'Card', 'error', 'Padding 10 is off the scale (nearest step: 8, space/2)', 'Padding 10 fuera de escala (paso más cercano: 8, space/2)', { choices: [step(2, 8), step(3, 12)] }),
    F('text', 'Price', 'TEXT', 'Checkout / Order summary / Card / Content', 'warning', 'Inter Semi Bold 16 has no style (closest is Heading/Small: size 18, line height 24)', 'Inter Semi Bold 16 sin estilo (el más cercano es Heading/Small: tamaño 18, interlineado 24)',
      { choices: [style('Heading/Small', ['size 18', 'line height 24'], ['tamaño 18', 'interlineado 24']), style('Body/Small', ['Regular', 'size 14', 'line height 20'], ['Regular', 'tamaño 14', 'interlineado 20'])] }),
    // Contraste: dentro de un componente, en cada modo del que dependen sus colores.
    F('contrast', 'Label', 'TEXT', 'Tag / Tone=Brand', 'error', 'Contrast 2.91:1 in Dark, minimum 4.5:1 for 14 px text on Tag (#2A2A3A) (also in Brand B · Dark)', 'Contraste 2.91:1 en Oscuro, mínimo 4.5:1 para 14 px sobre Tag (#2A2A3A) (también en Marca B · Oscuro)',
      P('Contrast 2.91:1, minimum 4.5:1 on #2A2A3A', 'Contraste 2.91:1, mínimo 4.5:1 sobre #2A2A3A', '14 px on Tag in Dark (also in Brand B · Dark)', '14 px sobre Tag en Oscuro (también en Marca B · Oscuro)', [shade('text/brand', '#7666B5', '#A297DB', '5.36:1'), shade('text/brand-strong', '#7666B5', '#B9AFEA', '6.97:1')])),
    F('contrast', 'Helper text', 'TEXT', 'Input / State=Default', 'warning', 'Contrast 3.92:1 in Light, minimum 4.5:1 for 12 px text on Field (#FFFFFF)', 'Contraste 3.92:1 en Claro, mínimo 4.5:1 para 12 px sobre Field (#FFFFFF)',
      P('Contrast 3.92:1, minimum 4.5:1 on #FFFFFF', 'Contraste 3.92:1, mínimo 4.5:1 sobre #FFFFFF', '12 px on Field in Light', '12 px sobre Field en Claro', [shade('text/secondary', '#7E8088', '#6B6B6B', '5.33:1')])),
    F('contrast', 'Caption', 'TEXT', 'Card / Variant=Outlined', 'warning', 'Contrast 4.12:1 in Brand B · Light, minimum 4.5:1 for 12 px text on Card (#F4F1FA)', 'Contraste 4.12:1 en Marca B · Claro, mínimo 4.5:1 para 12 px sobre Card (#F4F1FA)',
      P('Contrast 4.12:1, minimum 4.5:1 on #F4F1FA', 'Contraste 4.12:1, mínimo 4.5:1 sobre #F4F1FA', '12 px on Card in Brand B · Light', '12 px sobre Card en Marca B · Claro', [shade('text/secondary', '#787289', '#6B6B6B', '4.77:1')])),
    ...V(12, 24, 'Input', 'Field', 'graphics', 'Field', 'FRAME', 'warning', 'Border contrast 1.42:1 in Light, minimum 3:1 on Field (#FFFFFF) (also in Dark)', 'Contraste del borde 1.42:1 en Claro, mínimo 3:1 sobre Field (#FFFFFF) (también en Oscuro)',
      P('Border contrast 1.42:1, minimum 3:1 on #FFFFFF', 'Contraste del borde 1.42:1, mínimo 3:1 sobre #FFFFFF', 'on Field in Light (also in Dark)', 'sobre Field en Claro (también en Oscuro)', [shade('border/strong', '#D8D8DE', '#8A8A94', '3.42:1')])),
    F('graphics', 'Icon', 'INSTANCE', 'Toolbar / Size=md', 'warning', 'Icon contrast 2.91:1 in Dark, minimum 3:1 on Toolbar (#242424)', 'Contraste del icono 2.91:1 en Oscuro, mínimo 3:1 sobre Toolbar (#242424)',
      P('Icon contrast 2.91:1, minimum 3:1 on #242424', 'Contraste del icono 2.91:1, mínimo 3:1 sobre #242424', 'on Toolbar in Dark', 'sobre Toolbar en Oscuro')),
    // Componentes y slots.
    F('states', 'Button', 'COMPONENT_SET', '', 'warning', 'Missing states in State: Focus', 'Faltan estados en State: Focus', P('Missing states', 'Faltan estados', 'State: Focus')),
    F('touch', 'Chip', 'COMPONENT_SET', '', 'warning', '1 of 6 variants below 24 px (smallest: 64 × 20 px)', '1 de 6 variantes por debajo de 24 px (la más pequeña, 64 × 20 px)',
      P('Control below 24 px', 'Control por debajo de 24 px', '1 of 6 variants; smallest: 64 × 20 px', '1 de 6 variantes; la más pequeña, 64 × 20 px')),
    F('slots', 'Content', 'SLOT', 'Checkout / Order summary / Card', 'warning', 'Slot "Content" has 4 items: it takes at most 2', 'Slot "Content" con 4 elementos: admite como máximo 2',
      P('Slot with more content than it takes', 'Slot con más contenido del que admite', 'Content: 4 items (maximum 2)', 'Content: 4 elementos (máximo 2)')),
    F('slots', 'Content', 'SLOT', 'Checkout / Order summary / Card', 'warning', 'Slot "Content" has content outside its preferred instances: "Promo banner"', 'Slot "Content" con contenido fuera de sus instancias preferidas: "Promo banner"',
      P('Slot with content outside its preferred instances', 'Slot con contenido fuera de sus instancias preferidas', 'Content: "Promo banner"')),
    F('slots', 'Actions', 'SLOT', 'Checkout / Header', 'warning', 'Slot "Actions" is empty: it needs at least 1 item', 'Slot "Actions" vacío: pide al menos 1 elemento',
      P('Empty slot that needs content', 'Slot vacío que pide contenido', 'Actions (minimum 1)', 'Actions (mínimo 1)')),
    F('slots', 'Actions', 'SLOT', 'Toolbar / Size=md', 'warning', 'Slot "Actions" has no auto layout: inserted content won’t arrange itself (in 2 of 2 variants)', 'Slot "Actions" sin auto layout: lo que se inserte no se ordena solo (en 2 de 2 variantes)',
      P('Slot without auto layout: inserted content won’t arrange itself', 'Slot sin auto layout: lo que se inserte no se ordena solo', 'Actions (in 2 of 2 variants)', 'Actions (en 2 de 2 variantes)')),
    F('slots', 'Card', 'COMPONENT_SET', '', 'info', 'Slot "Content" has no description: explain what content it takes', 'Slot "Content" sin descripción: explica qué contenido admite',
      P('Slot without a description: explain what content it takes', 'Slot sin descripción: explica qué contenido admite', 'Content')),
    F('names', 'Card', 'COMPONENT_SET', '', 'warning', 'Property with a generic name: Property 1', 'Propiedad con un nombre genérico: Property 1',
      P('Property with a generic name', 'Propiedad con un nombre genérico', 'Property 1')),
    ...V(4, 4, 'Card', 'Frame', 'names', 'Frame 12', 'FRAME', 'info', 'Layer with a generic name', 'Capa con un nombre genérico'),
    F('description', 'Toolbar', 'COMPONENT_SET', '', 'warning', 'No description', 'Sin descripción'),
    F('detached', 'Header', 'FRAME', 'Checkout', 'warning', 'Detached from "Top bar": it no longer gets the component’s changes', 'Desvinculado de «Top bar»: ya no recibe los cambios del componente'),
    F('broken', 'Icon', 'INSTANCE', 'Card / Variant=Outlined', 'error', 'Main component deleted (it can be restored from the instance)', 'Componente principal eliminado (restaurable desde la instancia)'),
  ];

  // Los componentes auditados: los que salen en los hallazgos y otros que ya cumplen. `open` también admite su id.
  const variants = { Button: 36, Input: 24, Card: 4, Chip: 6, Tag: 5, Toolbar: 2, Avatar: 6, Breadcrumb: 2, Divider: 2, 'Forms/Switch': 8, 'Overlays/Tooltip': 4 };
  const components = Object.entries(variants).map(([name, n]) => ({ id: 'set:' + name, name, path: '', pageName: 'Components', variants: n }));
  for (const f of findings) {
    const root = f.path.split(' / ')[0] || f.nodeName;
    if (root in variants) f.componentId = 'set:' + root;
  }

  const send = (msg) => window.postMessage({ pluginMessage: msg }, '*');
  send({
    type: 'ready',
    fileName: 'Acme Design System',
    collections: [
      { id: 'c1', name: 'Primitives', hidden: true, colorCount: 64, floatCount: 18, modeNames: ['Value'], isPrimitive: true },
      { id: 'c2', name: 'Semantic', hidden: false, colorCount: 42, floatCount: 0, modeNames: ['Light', 'Dark'], isPrimitive: false },
      { id: 'c3', name: 'Scale', hidden: false, colorCount: 0, floatCount: 24, modeNames: ['Value'], isPrimitive: false, library: 'Acme Core' },
    ],
    settings,
    selectionCount: 3,
    checks,
  });
  if (view === 'results' || view === 'report') {
    send({ type: 'results', findings, scope: 'page', scanned: 1284, pages: 1, durationMs: 1400, truncated: [], skippedContrast: 3, skippedGraphics: 2, untokenized: {}, failed: {}, unread: 0, components, settings });
  }
  // Sin hallazgos: el veredicto «Cumple la Definición de hecho».
  if (view === 'done') send({ type: 'results', findings: [], scope: 'page', scanned: 1284, pages: 1, durationMs: 1400, truncated: [], skippedContrast: 0, skippedGraphics: 0, untokenized: {}, failed: {}, unread: 0, settings });
  setTimeout(() => {
    if (q.get('by')) document.querySelector(`[data-action="group-by"][data-view="${q.get('by')}"]`)?.click();
    for (const id of open) {
      const head = document.querySelector(`[data-action="toggle-group"][data-id="${id}"]`);
      const expanded = head && head.getAttribute('aria-expanded') === 'true';
      if (head && !expanded) head.click();
    }
    if (view === 'settings') document.querySelector('[data-action="view"][data-view="settings"]')?.click();
    if (view === 'report') document.querySelector('[data-action="view"][data-view="report"]')?.click();
    // `choose` abre las opciones de la primera fila con ese texto que las tenga.
    const row = q.get('choose') && [...document.querySelectorAll('.finding-row, .value-head')].find((el) => el.textContent.includes(q.get('choose')) && el.querySelector('.row-choose'));
    if (row) row.querySelector('.row-choose').click();
    // `focus` sube el grupo hasta debajo de la cabecera fija. El hueco del final deja subir también el último, que si no se
    // quedaba a medias con una fila cortada arriba.
    const focus = q.get('focus');
    const group = focus && document.querySelector(`[data-action="toggle-group"][data-id="${focus}"]`)?.closest('.group');
    if (group) {
      const body = document.querySelector('.body');
      body.insertAdjacentHTML('beforeend', `<div style="height:${body.clientHeight}px"></div>`);
      // La cabecera ya la descuenta el panel con su `scroll-padding-top`.
      group.scrollIntoView({ block: 'start' });
    }
    document.body.dataset.ready = '1';
  }, 50);
})();
