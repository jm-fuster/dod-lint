import type { CheckMeta, Finding } from '../types';
import type { AuditContext, PlacedType } from '../context';
import { autoLayoutCheck, spacingCheck } from './layout';
import { colorCheck, primitiveCheck } from './color';
import { contrastCheck } from './contrast';
import { effectsCheck } from './effects';
import { graphicsCheck } from './graphics';
import { textCheck, placeholderCheck } from './text';
import { statesCheck, stackedCheck, touchCheck, propsCheck, namesCheck, descriptionCheck, detachedCheck } from './components';
import { slotsCheck } from './slots';
import { brokenCheck } from './refs';

export interface Check {
  meta: CheckMeta;
  /**
   * Recibe también los slots de las instancias aunque no se entre en ellas. El resto de reglas
   * solo ve el contenido que se puso en esos slots.
   */
  instanceSlots?: boolean;
  /**
   * Capas de dentro de una instancia que recibe aunque no se entre en ella, porque su resultado depende de dónde está
   * colocada y en qué modo: el contraste. `types` es lo que hay que buscar en las instancias y `layers`, cuáles de
   * esas capas (o de sus contenedores) hay que revisar.
   */
  placed?: {
    types: readonly PlacedType[];
    layers(instance: InstanceNode, found: readonly SceneNode[], ctx: AuditContext): readonly SceneNode[];
  };
  /**
   * Campos que mira en las capas de dentro de una instancia que esta sobrescribe. Recibe esas capas aunque no
   * se entre en la instancia, y en ellas solo debe mirar lo sobrescrito (`ctx.overridesOf`).
   */
  overrides?: readonly string[];
  run(node: SceneNode, ctx: AuditContext, page: PageNode): Promise<Finding[] | null> | Finding[] | null;
  /** Revisa la propia página, una vez, al auditar una página o el archivo (no una selección). */
  runPage?(page: PageNode, ctx: AuditContext): Promise<Finding[] | null> | Finding[] | null;
}

/** Orden de ejecución. La interfaz las agrupa por categoría y, dentro de cada una, respeta este orden. */
export const CHECKS: Check[] = [
  autoLayoutCheck,
  spacingCheck,
  textCheck,
  colorCheck,
  primitiveCheck,
  effectsCheck,
  statesCheck,
  stackedCheck,
  touchCheck,
  placeholderCheck,
  propsCheck,
  namesCheck,
  slotsCheck,
  descriptionCheck,
  detachedCheck,
  brokenCheck,
  contrastCheck,
  graphicsCheck,
];

export const CHECK_METAS: CheckMeta[] = CHECKS.map((c) => c.meta);
