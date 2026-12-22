// Funciones de fecha que se usan para calcular vencimientos.
import { addDays, compareDates, daysBetween, type CalendarDate } from './calendarDate.ts';
// Tipos del dominio (solo tipos, no generan código).
import type { Componente, UnidadInventario, UnidadRegistro } from './types.ts';

/**
 * R1 — Vida útil desde la extracción (valores de ejemplo del enunciado).
 * Vencimiento = fecha_extraccion + vida útil.
 */
// Tabla de días de vida útil por componente. Readonly impide modificarla por error.
export const VIDA_UTIL_DIAS: Readonly<Record<Componente, number>> = {
  globulos_rojos: 42,
  plaquetas: 5,
  plasma: 365,
};

/** Fecha de vencimiento de un componente extraído en `fechaExtraccion`. */
export function expiryDate(componente: Componente, fechaExtraccion: CalendarDate): CalendarDate {
  // Se suman a la fecha de extracción los días de vida útil del componente.
  return addDays(fechaExtraccion, VIDA_UTIL_DIAS[componente]);
}

/**
 * Decisión 2 (Ignacio, 19-12-2026): la unidad se puede usar durante todo su día
 * de vencimiento. Los datos no traen hora de vencimiento, así que queda vencida
 * recién al día siguiente: vencida ⇔ hoy > vence.
 */
export function isExpired(vence: CalendarDate, today: CalendarDate): boolean {
  // compareDates > 0 significa que hoy es posterior al día de vencimiento.
  return compareDates(today, vence) > 0;
}

/** Días que faltan para el vencimiento: 0 = vence hoy, negativo = ya vencida. */
export function daysUntilExpiry(vence: CalendarDate, today: CalendarDate): number {
  // Días desde hoy hasta el vencimiento.
  return daysBetween(today, vence);
}

/** Convierte una unidad registrada en una del inventario, con su vencimiento calculado. */
export function withExpiry(unidad: UnidadRegistro): UnidadInventario {
  // Se copian los datos de la unidad y se reemplaza la fecha de extracción por la de vencimiento.
  return {
    unidad_id: unidad.unidad_id,
    grupo: unidad.grupo,
    componente: unidad.componente,
    estado: unidad.estado,
    vence: expiryDate(unidad.componente, unidad.fecha_extraccion),
  };
}
