import { describe, expect, it } from 'vitest';
import { FixedClock, REFERENCE_DATE, systemClock } from '../../src/clock.ts';
import { isCalendarDate } from '../../src/domain/calendarDate.ts';

describe('reloj', () => {
  it('el reloj fijo por defecto está en la fecha de referencia 2026-12-16', () => {
    const clock = new FixedClock();
    expect(REFERENCE_DATE).toBe('2026-12-16');
    expect(clock.today()).toBe('2026-12-16');
  });

  it('avanzar 24 horas cambia el día y la hora', () => {
    const clock = new FixedClock('2026-12-16T10:00');
    const antes = clock.now().getTime();
    clock.advanceHours(23);
    expect(clock.today()).toBe('2026-12-17');
    clock.advanceHours(1);
    expect(clock.now().getTime() - antes).toBe(24 * 60 * 60 * 1000);
  });

  it('now() devuelve una copia: modificarla no cambia el reloj', () => {
    const clock = new FixedClock('2026-12-16T10:00');
    clock.now().setFullYear(2000);
    expect(clock.today()).toBe('2026-12-16');
  });

  it('rechaza entradas inválidas', () => {
    expect(() => new FixedClock('2026-12-32')).toThrow(/Fecha inválida/);
    expect(() => new FixedClock('2026-12-16T8')).toThrow(/Hora inválida/);
  });

  it('el reloj del sistema entrega una fecha de calendario válida', () => {
    expect(isCalendarDate(systemClock.today())).toBe(true);
  });
});
