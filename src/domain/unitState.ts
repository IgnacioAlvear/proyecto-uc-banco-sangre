import type { Estado } from './types.ts';

/**
 * R2 — Máquina de estados de una unidad.
 *
 *   disponible ──reservar──▶ reservada ──transfundir──▶ transfundida (final)
 *       │  ▲                     │
 *       │  └──24 h sin usar──────┤
 *       ▼                        ▼
 *   descartada (final) ◀─────────┘   (vencida o dada de baja)
 *
 * Cualquier cambio que no esté en esta tabla se rechaza.
 */
export const TRANSICIONES: Readonly<Record<Estado, readonly Estado[]>> = {
  disponible: ['reservada', 'descartada'],
  // 'disponible' desde 'reservada' solo ocurre cuando la reserva cumple 24 h sin usarse.
  reservada: ['transfundida', 'descartada', 'disponible'],
  transfundida: [],
  descartada: [],
};

export function canTransition(from: Estado, to: Estado): boolean {
  return TRANSICIONES[from].includes(to);
}

export class InvalidTransitionError extends Error {
  readonly from: Estado;
  readonly to: Estado;

  constructor(from: Estado, to: Estado) {
    super(`Cambio de estado no permitido: ${from} → ${to}`);
    this.name = 'InvalidTransitionError';
    this.from = from;
    this.to = to;
  }
}

/** Devuelve el nuevo estado o lanza InvalidTransitionError si el cambio no está permitido. */
export function transition(from: Estado, to: Estado): Estado {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
  return to;
}

export function isFinalState(estado: Estado): boolean {
  return TRANSICIONES[estado].length === 0;
}

/** R2 — Una reserva no usada en 24 horas vuelve a disponible. */
export const RESERVA_VIGENCIA_HORAS = 24;

/** Momento en que vence una reserva hecha en `reservadaEn` (24 h después). */
export function reservationDeadline(reservadaEn: Date): Date {
  return new Date(reservadaEn.getTime() + RESERVA_VIGENCIA_HORAS * 60 * 60 * 1000);
}

/** ¿Ya llegó el plazo? Se considera vencida al llegar exactamente al plazo. */
export function isDeadlineReached(venceEn: Date, ahora: Date): boolean {
  return ahora.getTime() >= venceEn.getTime();
}

/**
 * ¿La reserva ya cumplió 24 horas? Se considera vencida al llegar exactamente
 * a las 24 h ("no usada en 24 horas").
 */
export function isReservationExpired(reservadaEn: Date, ahora: Date): boolean {
  return isDeadlineReached(reservationDeadline(reservadaEn), ahora);
}
