import { describe, expect, it } from 'vitest';
import { ESTADOS, type Estado } from '../../src/domain/types.ts';
import {
  InvalidTransitionError,
  canTransition,
  isFinalState,
  isReservationExpired,
  transition,
} from '../../src/domain/unitState.ts';

/** Las únicas transiciones válidas según R2 (escritas a mano desde el enunciado). */
const PERMITIDAS: Array<[Estado, Estado]> = [
  ['disponible', 'reservada'],
  ['disponible', 'descartada'],
  ['reservada', 'transfundida'],
  ['reservada', 'descartada'],
  ['reservada', 'disponible'], // reserva de 24 h sin usar
];

describe('R2 máquina de estados', () => {
  it('acepta exactamente las transiciones del enunciado y rechaza las demás (16 combinaciones)', () => {
    for (const from of ESTADOS) {
      for (const to of ESTADOS) {
        const esperado = PERMITIDAS.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to), `${from} → ${to}`).toBe(esperado);
      }
    }
  });

  it('transition devuelve el nuevo estado o lanza error', () => {
    expect(transition('disponible', 'reservada')).toBe('reservada');
    expect(() => transition('transfundida', 'disponible')).toThrow(InvalidTransitionError);
    expect(() => transition('descartada', 'reservada')).toThrow('descartada → reservada');
    expect(() => transition('disponible', 'transfundida')).toThrow(InvalidTransitionError);
  });

  it('transfundida y descartada son estados finales', () => {
    expect(isFinalState('transfundida')).toBe(true);
    expect(isFinalState('descartada')).toBe(true);
    expect(isFinalState('disponible')).toBe(false);
    expect(isFinalState('reservada')).toBe(false);
  });

  it('una reserva vence al cumplir 24 horas', () => {
    const reservadaEn = new Date('2026-12-16T10:00:00Z');
    expect(isReservationExpired(reservadaEn, new Date('2026-12-17T09:59:59Z'))).toBe(false);
    expect(isReservationExpired(reservadaEn, new Date('2026-12-17T10:00:00Z'))).toBe(true);
    expect(isReservationExpired(reservadaEn, new Date('2026-12-18T08:00:00Z'))).toBe(true);
  });
});
