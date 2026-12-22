// Tipo de los estados posibles de una unidad.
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
// Para cada estado, la lista de estados a los que se puede pasar.
export const TRANSICIONES: Readonly<Record<Estado, readonly Estado[]>> = {
  // Una unidad disponible se puede reservar o descartar.
  disponible: ['reservada', 'descartada'],
  // 'disponible' desde 'reservada' solo ocurre cuando la reserva cumple 24 h sin usarse.
  reservada: ['transfundida', 'descartada', 'disponible'],
  // Estados finales: no salen a ningún lado.
  transfundida: [],
  descartada: [],
};

/** ¿Se permite pasar de `from` a `to`? */
export function canTransition(from: Estado, to: Estado): boolean {
  // Se busca `to` en la lista de destinos permitidos para `from`.
  return TRANSICIONES[from].includes(to);
}

/** Error que se lanza cuando alguien intenta un cambio de estado no permitido. */
export class InvalidTransitionError extends Error {
  // Estado de origen del intento.
  readonly from: Estado;
  // Estado de destino del intento.
  readonly to: Estado;

  constructor(from: Estado, to: Estado) {
    // Mensaje legible, por ejemplo "Cambio de estado no permitido: transfundida → disponible".
    super(`Cambio de estado no permitido: ${from} → ${to}`);
    // Nombre del error (aparece en los registros y facilita reconocerlo).
    this.name = 'InvalidTransitionError';
    // Se guardan origen y destino para que quien capture el error sepa qué pasó.
    this.from = from;
    this.to = to;
  }
}

/** Devuelve el nuevo estado o lanza InvalidTransitionError si el cambio no está permitido. */
export function transition(from: Estado, to: Estado): Estado {
  // Si la tabla no lo permite, se lanza el error.
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
  // Si está permitido, el nuevo estado es `to`.
  return to;
}

/** ¿Es un estado final (sin salida)? */
export function isFinalState(estado: Estado): boolean {
  // Un estado es final si no tiene destinos permitidos.
  return TRANSICIONES[estado].length === 0;
}

/** R2 — Una reserva no usada en 24 horas vuelve a disponible. */
export const RESERVA_VIGENCIA_HORAS = 24;

/** Momento en que vence una reserva hecha en `reservadaEn` (24 h después). */
export function reservationDeadline(reservadaEn: Date): Date {
  // Se suman 24 horas, expresadas en milisegundos, al instante de la reserva.
  return new Date(reservadaEn.getTime() + RESERVA_VIGENCIA_HORAS * 60 * 60 * 1000);
}

/** ¿Ya llegó el plazo? Se considera vencida al llegar exactamente al plazo. */
export function isDeadlineReached(venceEn: Date, ahora: Date): boolean {
  // ">=": al llegar justo al plazo ya cuenta como vencida.
  return ahora.getTime() >= venceEn.getTime();
}

/**
 * ¿La reserva ya cumplió 24 horas? Se considera vencida al llegar exactamente
 * a las 24 h ("no usada en 24 horas").
 */
export function isReservationExpired(reservadaEn: Date, ahora: Date): boolean {
  // Se calcula el plazo y se compara con el instante actual.
  return isDeadlineReached(reservationDeadline(reservadaEn), ahora);
}
