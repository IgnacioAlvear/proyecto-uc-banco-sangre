import { addDays, compareDates, daysBetween, type CalendarDate } from './calendarDate.ts';
import type { Componente, UnidadInventario, UnidadRegistro } from './types.ts';

/**
 * R1 — Vida útil desde la extracción (valores de ejemplo del enunciado).
 * Vencimiento = fecha_extraccion + vida útil.
 */
export const VIDA_UTIL_DIAS: Readonly<Record<Componente, number>> = {
  globulos_rojos: 42,
  plaquetas: 5,
  plasma: 365,
};

export function expiryDate(componente: Componente, fechaExtraccion: CalendarDate): CalendarDate {
  return addDays(fechaExtraccion, VIDA_UTIL_DIAS[componente]);
}

/**
 * Decisión 2 (Ignacio, 19-12-2026): la unidad se puede usar durante todo su día
 * de vencimiento. Los datos no traen hora de vencimiento, así que queda vencida
 * recién al día siguiente: vencida ⇔ hoy > vence.
 */
export function isExpired(vence: CalendarDate, today: CalendarDate): boolean {
  return compareDates(today, vence) > 0;
}

/** Días que faltan para el vencimiento: 0 = vence hoy, negativo = ya vencida. */
export function daysUntilExpiry(vence: CalendarDate, today: CalendarDate): number {
  return daysBetween(today, vence);
}

/** Convierte una unidad registrada en una del inventario, con su vencimiento calculado. */
export function withExpiry(unidad: UnidadRegistro): UnidadInventario {
  return {
    unidad_id: unidad.unidad_id,
    grupo: unidad.grupo,
    componente: unidad.componente,
    estado: unidad.estado,
    vence: expiryDate(unidad.componente, unidad.fecha_extraccion),
  };
}
