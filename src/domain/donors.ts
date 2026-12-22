import { compareDates, daysBetween, type CalendarDate } from './calendarDate.ts';
import type { Grupo } from './types.ts';

/**
 * R8 — Donantes. Elegible si su última donación fue hace 90 días o más y no
 * está diferido. Para convocar: elegibles del grupo en alerta, primero quien
 * lleva más tiempo sin donar.
 */

export const DIAS_MINIMOS_ENTRE_DONACIONES = 90;

export interface DonanteInfo {
  donante_id: string;
  grupo: Grupo;
  fecha_ultima_donacion: CalendarDate;
  diferido: boolean;
}

export interface DonanteAConvocar extends DonanteInfo {
  dias_sin_donar: number;
}

export function diasSinDonar(donante: DonanteInfo, today: CalendarDate): number {
  return daysBetween(donante.fecha_ultima_donacion, today);
}

export function esElegible(donante: DonanteInfo, today: CalendarDate): boolean {
  return !donante.diferido && diasSinDonar(donante, today) >= DIAS_MINIMOS_ENTRE_DONACIONES;
}

/** Elegibles del grupo indicado (solo ese grupo), ordenados por quién lleva más tiempo sin donar. */
export function donantesAConvocar(
  donantes: readonly DonanteInfo[],
  grupo: Grupo,
  today: CalendarDate,
): DonanteAConvocar[] {
  return donantes
    .filter((d) => d.grupo === grupo && esElegible(d, today))
    .sort(
      (a, b) =>
        compareDates(a.fecha_ultima_donacion, b.fecha_ultima_donacion) ||
        a.donante_id.localeCompare(b.donante_id, 'es', { numeric: true }),
    )
    .map((d) => ({ ...d, dias_sin_donar: diasSinDonar(d, today) }));
}
