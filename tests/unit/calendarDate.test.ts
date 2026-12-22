import { describe, expect, it } from 'vitest';
import {
  addDays,
  compareDates,
  daysBetween,
  isCalendarDate,
  parseCalendarDate,
} from '../../src/domain/calendarDate.ts';

const d = parseCalendarDate;

describe('calendarDate', () => {
  it('valida fechas reales y rechaza las imposibles', () => {
    expect(isCalendarDate('2026-12-16')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true); // año bisiesto
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('16-12-2026')).toBe(false);
    expect(isCalendarDate('2026-12-16T08:00')).toBe(false);
    expect(() => parseCalendarDate('2026-11-31')).toThrow(/Fecha inválida/);
  });

  it('suma días cruzando mes y año', () => {
    // Datos de CA4 y CA6
    expect(addDays(d('2026-11-05'), 42)).toBe('2026-12-17');
    expect(addDays(d('2026-12-12'), 5)).toBe('2026-12-17');
    expect(addDays(d('2026-11-01'), 42)).toBe('2026-12-13');
    // Plasma: 365 días cruza el año
    expect(addDays(d('2026-12-16'), 365)).toBe('2027-12-16');
    expect(addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(d('2026-03-01'), -1)).toBe('2026-02-28');
  });

  it('cuenta días entre fechas (CA7: 97 y 76 días)', () => {
    expect(daysBetween(d('2026-09-10'), d('2026-12-16'))).toBe(97);
    expect(daysBetween(d('2026-10-01'), d('2026-12-16'))).toBe(76);
    expect(daysBetween(d('2026-12-16'), d('2026-12-17'))).toBe(1);
    expect(daysBetween(d('2026-12-17'), d('2026-12-16'))).toBe(-1);
  });

  it('no se corre un día en el cambio de horario de verano', () => {
    // En Chile el horario cambia en abril y septiembre; con aritmética UTC no afecta.
    expect(addDays(d('2026-04-04'), 1)).toBe('2026-04-05');
    expect(daysBetween(d('2026-09-05'), d('2026-09-07'))).toBe(2);
  });

  it('ordena fechas con compareDates', () => {
    const fechas = [d('2026-12-20'), d('2026-12-18'), d('2026-12-25')];
    expect([...fechas].sort(compareDates)).toEqual(['2026-12-18', '2026-12-20', '2026-12-25']);
  });
});
