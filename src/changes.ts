// Qué cambios del archivo dejan vieja la lista: los que Figma avisa, sin los del propio plugin, y los de los
// componentes, de los que no avisa.

interface Change {
  id: string;
  origin: 'LOCAL' | 'REMOTE';
  /** Las propiedades que han cambiado, si no es una capa nueva o borrada. */
  properties?: readonly string[];
}

/** Lo que cambia en una capa cuando otra le hace sitio. */
const GEOMETRY = new Set(['x', 'y', 'width', 'height', 'relativeTransform']);
const onlyMoved = (c: Change) => !!c.properties && c.properties.every((p) => GEOMETRY.has(p));

/**
 * Lo que el plugin acaba de cambiar. Figma junta los cambios y avisa cuando puede, sin plazo: con la ventana tapada,
 * una vez por minuto (medido el 30-12-2026). El aviso de una corrección llegaba tarde, pasaba por un cambio de otra
 * persona y retiraba «Deshacer». Por eso se reconoce por las capas que trae, además de por el tiempo.
 */
export class OwnChanges {
  private pending = new Set<string>();

  /** El plugin ha cambiado estas capas: el aviso que traiga alguna es el suyo. */
  expect(...ids: string[]): void {
    for (const id of ids) this.pending.add(id);
  }

  /** Lo siguiente que llegue cuenta, también en esas capas. */
  forget(): void {
    this.pending.clear();
  }

  /** Lo que cuenta de un aviso, sin lo del plugin: las capas corregidas y las que se mueven de rebote. */
  others<T extends Change>(changes: readonly T[]): readonly T[] {
    const { pending } = this;
    // Figma avisa a la vez de todo lo pendiente: lo que no venga en este ya no va a venir.
    this.pending = new Set();
    if (!changes.some((c) => pending.has(c.id))) return changes;
    return changes.filter((c) => c.origin === 'REMOTE' || (!pending.has(c.id) && !onlyMoved(c)));
  }
}

type Component = ComponentNode | ComponentSetNode;

/** Cuántos se miran: al cambiar varios a la vez cambian todos, y con unos pocos se nota. */
const MAX_COMPONENTS = 10;

/** Lo propio de un componente que miran las reglas. */
const COMPONENT_FIELDS = [
  'name', 'description', 'documentationLinks', 'componentPropertyDefinitions', 'visible', 'locked', 'opacity', 'x', 'y', 'width', 'height',
  'layoutMode', 'layoutWrap', 'primaryAxisAlignItems', 'counterAxisAlignContent', 'itemSpacing', 'counterAxisSpacing',
  'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius',
  'strokeWeight', 'fills', 'strokes', 'effects', 'fillStyleId', 'strokeStyleId', 'effectStyleId', 'gridStyleId',
  'boundVariables', 'explicitVariableModes',
];

function stateOf(node: Component): string {
  const own = COMPONENT_FIELDS.map((field) => {
    try {
      return (node as unknown as Record<string, unknown>)[field];
    } catch {
      // Una variante no deja leer las propiedades de componente: las lleva su set.
      return null;
    }
  });
  const variants = node.type === 'COMPONENT_SET' ? node.children.map((c) => [c.id, c.name]) : [];
  return JSON.stringify([own, variants]);
}

/**
 * Los componentes y sets seleccionados, y cómo estaban. `nodechange` avisa de lo que llevan dentro, pero no de sus
 * propiedades: cambiar a mano el padding de un componente no llegaba (medido el 30-12-2026; `documentchange` sí lo
 * dice, pero obliga a cargar todas las páginas). Para cambiar uno a mano hay que seleccionarlo, y basta con mirar si
 * los seleccionados siguen igual.
 */
export class SelectedComponents {
  private seen: Array<{ node: Component; state: string }> = [];

  /** Apunta cómo están ahora los seleccionados. */
  take(selection: readonly SceneNode[]): void {
    this.seen = [];
    for (const node of selection) {
      if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET') continue;
      this.seen.push({ node, state: stateOf(node) });
      if (this.seen.length === MAX_COMPONENTS) return;
    }
  }

  /** ¿Ha cambiado alguno, o ya no está? */
  changed(): boolean {
    return this.seen.some(({ node, state }) => node.removed || stateOf(node) !== state);
  }
}
