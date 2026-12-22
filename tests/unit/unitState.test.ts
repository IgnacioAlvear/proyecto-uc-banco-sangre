// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Lista de estados y su tipo.
import { ESTADOS, type Estado } from '../../src/domain/types.ts';
// Máquina de estados que se prueba (R2).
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
    // Se prueban los 4 × 4 pares origen → destino.
    for (const from of ESTADOS) {
      for (const to of ESTADOS) {
        // ¿Está este par en la lista escrita a mano?
        const esperado = PERMITIDAS.some(([f, t]) => f === from && t === to);
        // El código debe coincidir; el texto "from → to" aparece si falla.
        expect(canTransition(from, to), `${from} → ${to}`).toBe(esperado);
      }
    }
  });

  it('transition devuelve el nuevo estado o lanza error', () => {
    // Permitido: devuelve el estado nuevo.
    expect(transition('disponible', 'reservada')).toBe('reservada');
    // No permitidos: lanzan InvalidTransitionError (con el par en el mensaje).
    expect(() => transition('transfundida', 'disponible')).toThrow(InvalidTransitionError);
    expect(() => transition('descartada', 'reservada')).toThrow('descartada → reservada');
    // No se puede transfundir sin reservar antes.
    expect(() => transition('disponible', 'transfundida')).toThrow(InvalidTransitionError);
  });

  it('transfundida y descartada son estados finales', () => {
    expect(isFinalState('transfundida')).toBe(true);
    expect(isFinalState('descartada')).toBe(true);
    expect(isFinalState('disponible')).toBe(false);
    expect(isFinalState('reservada')).toBe(false);
  });

  it('una reserva vence al cumplir 24 horas', () => {
    // Reserva hecha el 16-12 a las 10:00.
    const reservadaEn = new Date('2026-12-16T10:00:00Z');
    // Un segundo antes de las 24 h: sigue vigente.
    expect(isReservationExpired(reservadaEn, new Date('2026-12-17T09:59:59Z'))).toBe(false);
    // Justo a las 24 h: vencida.
    expect(isReservationExpired(reservadaEn, new Date('2026-12-17T10:00:00Z'))).toBe(true);
    // Mucho después: vencida.
    expect(isReservationExpired(reservadaEn, new Date('2026-12-18T08:00:00Z'))).toBe(true);
  });
});
