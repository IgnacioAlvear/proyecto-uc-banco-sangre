/**
 * Fechas de calendario (AAAA-MM-DD), sin hora ni zona horaria.
 *
 * Por qué: si usamos `Date` con hora local, "2026-12-17" puede convertirse en
 * el 16 a las 21:00 en Chile y aparecen errores de un día. Aquí cada fecha es
 * un texto validado y los cálculos se hacen con "número de día" en UTC, donde
 * todos los días duran exactamente 24 horas.
 */

// "Marca" de tipo: un símbolo que solo existe para TypeScript (no genera código).
declare const calendarDateBrand: unique symbol;
// CalendarDate es un string con esa marca: el compilador no deja pasar un string
// cualquiera donde se espera una fecha; primero hay que validarlo con parseCalendarDate.
export type CalendarDate = string & { readonly [calendarDateBrand]: true };

// Milisegundos que tiene un día (24 h × 60 min × 60 s × 1000 ms).
const MS_PER_DAY = 24 * 60 * 60 * 1000;
// Expresión regular para el formato AAAA-MM-DD; captura año, mes y día por separado.
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valida que el texto sea una fecha real (rechaza 2026-02-30, 2026-13-01, etc.). */
export function isCalendarDate(value: string): value is CalendarDate {
  // Primero se revisa la forma (4 dígitos - 2 dígitos - 2 dígitos).
  const match = ISO_DATE.exec(value);
  // Si no calza con el formato, no es fecha.
  if (!match) return false;
  // Se extraen año, mes y día (la posición 0 es el texto completo y se ignora).
  const [, y, m, d] = match;
  // Se construye el instante en UTC; los meses en JavaScript van de 0 a 11, por eso "m - 1".
  const ms = Date.UTC(Number(y), Number(m) - 1, Number(d));
  // JavaScript "corrige" fechas imposibles (30-02 pasa a 02-03). Si al volver a texto
  // no da lo mismo que entró, la fecha no existía.
  return toIso(ms) === value;
}

/** Convierte un texto en CalendarDate o lanza un error con un mensaje claro. */
export function parseCalendarDate(value: string): CalendarDate {
  // Si el texto no es una fecha válida, se detiene todo con un error explicativo.
  if (!isCalendarDate(value)) {
    throw new Error(`Fecha inválida: "${value}" (se espera AAAA-MM-DD)`);
  }
  // Aquí TypeScript ya sabe que `value` es CalendarDate (gracias al "value is CalendarDate").
  return value;
}

/** Número de días desde 1970-01-01. */
function toDayNumber(date: CalendarDate): number {
  // Se separa "2026-12-16" en [2026, 12, 16] y se convierte cada parte a número.
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  // Milisegundos desde 1970 en UTC divididos por los de un día = número de día exacto.
  return Date.UTC(y, m - 1, d) / MS_PER_DAY;
}

/** Convierte milisegundos UTC en texto AAAA-MM-DD. */
function toIso(ms: number): string {
  // toISOString da "2026-12-16T00:00:00.000Z"; los primeros 10 caracteres son la fecha.
  return new Date(ms).toISOString().slice(0, 10);
}

/** Suma (o resta, si es negativo) una cantidad entera de días a una fecha. */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  // Solo se aceptan días enteros: medio día no tiene sentido en una fecha de calendario.
  if (!Number.isInteger(days)) throw new Error(`days debe ser entero: ${days}`);
  // Se pasa a número de día, se suman los días y se vuelve a texto.
  return toIso((toDayNumber(date) + days) * MS_PER_DAY) as CalendarDate;
}

/** Días desde `from` hasta `to` (positivo si `to` es posterior). */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  // Resta simple de números de día: no hay horas ni zonas que molesten.
  return toDayNumber(to) - toDayNumber(from);
}

/** Negativo si a < b, 0 si son iguales, positivo si a > b. Sirve para `sort`. */
export function compareDates(a: CalendarDate, b: CalendarDate): number {
  // daysBetween(b, a) = a − b en días, que es justo lo que espera Array.sort.
  return daysBetween(b, a);
}
