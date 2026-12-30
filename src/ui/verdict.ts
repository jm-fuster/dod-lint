// Qué se puede afirmar cuando una auditoría no deja nada por corregir en la lista.
import type { CheckId, CodeToUI } from '../types';

type Results = Extract<CodeToUI, { type: 'results' }>;

/**
 * Solo «meets» es un aprobado. Una lista vacía también sale de una auditoría cancelada, de una página sin capas, de
 * una regla que falló o de una que se cortó en su tope, y decir entonces que se cumple es afirmar lo que no se sabe.
 */
export type Verdict = 'meets' | 'cancelled' | 'nothing' | 'incomplete' | 'truncated';

export function verdictOf(r: Pick<Results, 'cancelled' | 'scanned' | 'failed' | 'unread' | 'truncated' | 'missingLibraries'>): Verdict {
  if (r.cancelled) return 'cancelled';
  if (!r.scanned) return 'nothing';
  if (r.unread || r.missingLibraries?.length || Object.values(r.failed ?? {}).some(Boolean)) return 'incomplete';
  if (r.truncated.length) return 'truncated';
  return 'meets';
}

/** Los fallos de la auditoría con los de revisar de nuevo unas capas, que pueden ser las mismas: se queda el mayor. */
export function mergeFailed(a: Partial<Record<CheckId, number>> = {}, b: Partial<Record<CheckId, number>> = {}): Partial<Record<CheckId, number>> {
  const out = { ...a };
  for (const [id, n] of Object.entries(b) as Array<[CheckId, number]>) out[id] = Math.max(out[id] ?? 0, n);
  return out;
}
