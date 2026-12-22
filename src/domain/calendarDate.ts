/**
 * Fechas de calendario (AAAA-MM-DD), sin hora ni zona horaria.
 *
 * Por qué: si usamos `Date` con hora local, "2026-12-17" puede convertirse en
 * el 16 a las 21:00 en Chile y aparecen errores de un día. Aquí cada fecha es
 * un texto validado y los cálculos se hacen con "número de día" en UTC, donde
 * todos los días duran exactamente 24 horas.
 */

declare const calendarDateBrand: unique symbol;
export type CalendarDate = string & { readonly [calendarDateBrand]: true };

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valida que el texto sea una fecha real (rechaza 2026-02-30, 2026-13-01, etc.). */
export function isCalendarDate(value: string): value is CalendarDate {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const ms = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return toIso(ms) === value;
}

export function parseCalendarDate(value: string): CalendarDate {
  if (!isCalendarDate(value)) {
    throw new Error(`Fecha inválida: "${value}" (se espera AAAA-MM-DD)`);
  }
  return value;
}

/** Número de días desde 1970-01-01. */
function toDayNumber(date: CalendarDate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / MS_PER_DAY;
}

function toIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  if (!Number.isInteger(days)) throw new Error(`days debe ser entero: ${days}`);
  return toIso((toDayNumber(date) + days) * MS_PER_DAY) as CalendarDate;
}

/** Días desde `from` hasta `to` (positivo si `to` es posterior). */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** Negativo si a < b, 0 si son iguales, positivo si a > b. Sirve para `sort`. */
export function compareDates(a: CalendarDate, b: CalendarDate): number {
  return daysBetween(b, a);
}
