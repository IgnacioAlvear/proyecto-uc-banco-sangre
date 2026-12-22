// Se importa el validador de fechas y el tipo CalendarDate (el "type" indica que solo es un tipo).
import { parseCalendarDate, type CalendarDate } from './domain/calendarDate.ts';

/**
 * Reloj inyectable: la lógica nunca llama a `new Date()` directamente.
 * Así en pruebas y en la demo "hoy" es siempre 2026-12-16.
 *
 * - `today()`: fecha de calendario, para vencimientos, alertas y donantes.
 * - `now()`: instante con hora, solo para la regla de 24 horas de las reservas (R2).
 */
export interface Clock {
  // Devuelve la fecha de hoy (sin hora).
  today(): CalendarDate;
  // Devuelve el instante actual (con hora).
  now(): Date;
}

/** Fecha de referencia de los datos (docs/LEEME.txt). */
export const REFERENCE_DATE = parseCalendarDate('2026-12-16');

/** Reloj real del sistema. `today()` usa la fecha local de la máquina. */
export const systemClock: Clock = {
  today() {
    // Único lugar autorizado para leer la hora real del computador.
    const d = new Date();
    // Año local (4 dígitos).
    const y = d.getFullYear();
    // Mes local: getMonth va de 0 a 11, se suma 1 y se rellena con 0 a la izquierda ("07").
    const m = String(d.getMonth() + 1).padStart(2, '0');
    // Día local, también con 2 dígitos.
    const day = String(d.getDate()).padStart(2, '0');
    // Se arma "AAAA-MM-DD" y se valida.
    return parseCalendarDate(`${y}-${m}-${day}`);
  },
  now() {
    // Instante real actual.
    return new Date();
  },
};

/**
 * Reloj fijo, para pruebas y demo. Acepta "AAAA-MM-DD" o "AAAA-MM-DDTHH:mm".
 * La hora se interpreta como hora "de pared" (sin zona), igual que `fecha_hora`
 * en solicitudes.jsonl. Se puede avanzar con `advanceHours` para probar la regla de 24 h.
 */
export class FixedClock implements Clock {
  // Instante que este reloj considera "ahora". Solo cambia con advanceHours.
  private current: Date;

  // Por defecto parte el 16-12-2026 a las 08:00.
  constructor(start: string = `${REFERENCE_DATE}T08:00`) {
    // Se separa "2026-12-16T08:00" en fecha y hora; si no viene hora, se usa 00:00.
    const [datePart, timePart = '00:00'] = start.split('T');
    // Se valida la parte de la fecha (si falta, se valida "" y falla con mensaje claro).
    const date = parseCalendarDate(datePart ?? '');
    // Se valida que la hora tenga la forma HH:mm.
    if (!/^\d{2}:\d{2}$/.test(timePart)) {
      throw new Error(`Hora inválida: "${timePart}" (se espera HH:mm)`);
    }
    // Se guarda como UTC ("Z") para que la hora de pared no cambie según la zona de la máquina.
    this.current = new Date(`${date}T${timePart}:00Z`);
  }

  today(): CalendarDate {
    // La fecha es la parte AAAA-MM-DD del instante actual (en UTC, coherente con el constructor).
    return parseCalendarDate(this.current.toISOString().slice(0, 10));
  }

  now(): Date {
    // Se devuelve una copia, para que nadie de afuera pueda modificar el reloj por accidente.
    return new Date(this.current.getTime());
  }

  advanceHours(hours: number): void {
    // Se avanza el reloj sumando las horas convertidas a milisegundos.
    this.current = new Date(this.current.getTime() + hours * 60 * 60 * 1000);
  }
}
