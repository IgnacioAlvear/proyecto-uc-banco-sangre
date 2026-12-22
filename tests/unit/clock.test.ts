// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Relojes que se prueban.
import { FixedClock, REFERENCE_DATE, systemClock } from '../../src/clock.ts';
// Validador de fechas.
import { isCalendarDate } from '../../src/domain/calendarDate.ts';

describe('reloj', () => {
  it('el reloj fijo por defecto está en la fecha de referencia 2026-12-16', () => {
    // Sin argumentos parte el 16-12-2026.
    const clock = new FixedClock();
    expect(REFERENCE_DATE).toBe('2026-12-16');
    expect(clock.today()).toBe('2026-12-16');
  });

  it('avanzar 24 horas cambia el día y la hora', () => {
    const clock = new FixedClock('2026-12-16T10:00');
    // Instante inicial en milisegundos.
    const antes = clock.now().getTime();
    // 23 horas después ya es 17-12 (09:00).
    clock.advanceHours(23);
    expect(clock.today()).toBe('2026-12-17');
    // Una hora más: en total pasaron exactamente 24 horas.
    clock.advanceHours(1);
    expect(clock.now().getTime() - antes).toBe(24 * 60 * 60 * 1000);
  });

  it('now() devuelve una copia: modificarla no cambia el reloj', () => {
    const clock = new FixedClock('2026-12-16T10:00');
    // Se modifica el objeto devuelto...
    clock.now().setFullYear(2000);
    // ...y el reloj sigue igual.
    expect(clock.today()).toBe('2026-12-16');
  });

  it('rechaza entradas inválidas', () => {
    // Día 32 no existe.
    expect(() => new FixedClock('2026-12-32')).toThrow(/Fecha inválida/);
    // La hora debe ser HH:mm.
    expect(() => new FixedClock('2026-12-16T8')).toThrow(/Hora inválida/);
  });

  it('el reloj del sistema entrega una fecha de calendario válida', () => {
    // No se puede saber qué día es hoy de verdad, pero sí que tenga el formato correcto.
    expect(isCalendarDate(systemClock.today())).toBe(true);
  });
});
