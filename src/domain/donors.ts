// Funciones de fecha para contar días y ordenar.
import { compareDates, daysBetween, type CalendarDate } from './calendarDate.ts';
// Tipo de grupo sanguíneo.
import type { Grupo } from './types.ts';

/**
 * R8 — Donantes. Elegible si su última donación fue hace 90 días o más y no
 * está diferido. Para convocar: elegibles del grupo en alerta, primero quien
 * lleva más tiempo sin donar.
 */

// Días mínimos que deben pasar entre dos donaciones.
export const DIAS_MINIMOS_ENTRE_DONACIONES = 90;

/** Datos de un donante que importan para decidir si se le puede llamar. */
export interface DonanteInfo {
  donante_id: string;
  grupo: Grupo;
  fecha_ultima_donacion: CalendarDate;
  // true si el donante está temporalmente impedido de donar.
  diferido: boolean;
}

/** Donante a convocar: los mismos datos más los días que lleva sin donar. */
export interface DonanteAConvocar extends DonanteInfo {
  dias_sin_donar: number;
}

/** Días desde la última donación hasta hoy. */
export function diasSinDonar(donante: DonanteInfo, today: CalendarDate): number {
  return daysBetween(donante.fecha_ultima_donacion, today);
}

/** ¿El donante puede donar hoy? */
export function esElegible(donante: DonanteInfo, today: CalendarDate): boolean {
  // No debe estar diferido y deben haber pasado al menos 90 días.
  return !donante.diferido && diasSinDonar(donante, today) >= DIAS_MINIMOS_ENTRE_DONACIONES;
}

/** Elegibles del grupo indicado (solo ese grupo), ordenados por quién lleva más tiempo sin donar. */
export function donantesAConvocar(
  donantes: readonly DonanteInfo[],
  grupo: Grupo,
  today: CalendarDate,
): DonanteAConvocar[] {
  return donantes
    // Solo los del mismo grupo y que sean elegibles.
    .filter((d) => d.grupo === grupo && esElegible(d, today))
    .sort(
      (a, b) =>
        // Primero la última donación más antigua (lleva más tiempo sin donar).
        compareDates(a.fecha_ultima_donacion, b.fecha_ultima_donacion) ||
        // Empate: por id con orden numérico ("D-9" antes que "D-10").
        a.donante_id.localeCompare(b.donante_id, 'es', { numeric: true }),
    )
    // Se agregan los días sin donar a cada donante (el "..." copia los demás campos).
    .map((d) => ({ ...d, dias_sin_donar: diasSinDonar(d, today) }));
}
