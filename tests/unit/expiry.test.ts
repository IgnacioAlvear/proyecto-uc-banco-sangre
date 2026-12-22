// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Atajo d('AAAA-MM-DD') para fechas validadas.
import { parseCalendarDate as d } from '../../src/domain/calendarDate.ts';
// Funciones de vencimiento que se prueban (R1).
import {
  VIDA_UTIL_DIAS,
  daysUntilExpiry,
  expiryDate,
  isExpired,
  withExpiry,
} from '../../src/domain/expiry.ts';

describe('R1 vida útil y vencimiento', () => {
  it('vida útil por componente según el enunciado', () => {
    // 42, 5 y 365 días.
    expect(VIDA_UTIL_DIAS).toEqual({ globulos_rojos: 42, plaquetas: 5, plasma: 365 });
  });

  it('vencimiento = extracción + vida útil', () => {
    // Un caso por componente.
    expect(expiryDate('globulos_rojos', d('2026-11-05'))).toBe('2026-12-17');
    expect(expiryDate('plaquetas', d('2026-12-12'))).toBe('2026-12-17');
    expect(expiryDate('plasma', d('2026-10-12'))).toBe('2027-10-12');
  });

  it('decisión 2: usable todo el día del vencimiento, vencida desde el día siguiente', () => {
    const hoy = d('2026-12-16');
    expect(isExpired(d('2026-12-17'), hoy)).toBe(false); // vence mañana
    expect(isExpired(d('2026-12-16'), hoy)).toBe(false); // vence HOY → todavía usable
    expect(isExpired(d('2026-12-15'), hoy)).toBe(true); // venció ayer
    expect(isExpired(d('2026-12-13'), hoy)).toBe(true); // CA6
  });

  it('días hasta el vencimiento: 0 = hoy, negativo = vencida', () => {
    const hoy = d('2026-12-16');
    expect(daysUntilExpiry(d('2026-12-17'), hoy)).toBe(1);
    expect(daysUntilExpiry(d('2026-12-16'), hoy)).toBe(0);
    expect(daysUntilExpiry(d('2026-12-13'), hoy)).toBe(-3);
  });

  it('withExpiry calcula el vencimiento de una unidad registrada', () => {
    // Entra una unidad con fecha de extracción...
    expect(
      withExpiry({
        unidad_id: 'U-501',
        grupo: 'O+',
        componente: 'globulos_rojos',
        fecha_extraccion: d('2026-11-01'),
        estado: 'disponible',
      }),
    // ...y sale con su fecha de vencimiento (01-11 + 42 = 13-12).
    ).toEqual({
      unidad_id: 'U-501',
      grupo: 'O+',
      componente: 'globulos_rojos',
      estado: 'disponible',
      vence: '2026-12-13',
    });
  });
});
