import { parseCalendarDate, type CalendarDate } from './domain/calendarDate.ts';

/**
 * Reloj inyectable: la lógica nunca llama a `new Date()` directamente.
 * Así en pruebas y en la demo "hoy" es siempre 2026-12-16.
 *
 * - `today()`: fecha de calendario, para vencimientos, alertas y donantes.
 * - `now()`: instante con hora, solo para la regla de 24 horas de las reservas (R2).
 */
export interface Clock {
  today(): CalendarDate;
  now(): Date;
}

/** Fecha de referencia de los datos (docs/LEEME.txt). */
export const REFERENCE_DATE = parseCalendarDate('2026-12-16');

/** Reloj real del sistema. `today()` usa la fecha local de la máquina. */
export const systemClock: Clock = {
  today() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return parseCalendarDate(`${y}-${m}-${day}`);
  },
  now() {
    return new Date();
  },
};

/**
 * Reloj fijo, para pruebas y demo. Acepta "AAAA-MM-DD" o "AAAA-MM-DDTHH:mm".
 * La hora se interpreta como hora "de pared" (sin zona), igual que `fecha_hora`
 * en solicitudes.jsonl. Se puede avanzar con `advanceHours` para probar la regla de 24 h.
 */
export class FixedClock implements Clock {
  private current: Date;

  constructor(start: string = `${REFERENCE_DATE}T08:00`) {
    const [datePart, timePart = '00:00'] = start.split('T');
    const date = parseCalendarDate(datePart ?? '');
    if (!/^\d{2}:\d{2}$/.test(timePart)) {
      throw new Error(`Hora inválida: "${timePart}" (se espera HH:mm)`);
    }
    this.current = new Date(`${date}T${timePart}:00Z`);
  }

  today(): CalendarDate {
    return parseCalendarDate(this.current.toISOString().slice(0, 10));
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  advanceHours(hours: number): void {
    this.current = new Date(this.current.getTime() + hours * 60 * 60 * 1000);
  }
}
