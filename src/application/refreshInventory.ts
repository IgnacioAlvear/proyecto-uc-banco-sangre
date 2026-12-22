// Regla R5: ¿la unidad ya venció?
import { isExpired } from '../domain/expiry.ts';
// Regla R2: ¿ya llegó el plazo de la reserva?
import { isDeadlineReached } from '../domain/unitState.ts';
// Tipo del contexto (store + reloj).
import type { AppContext } from './context.ts';

/** Qué hizo el mantenimiento (sirve para informarlo en las respuestas). */
export interface RefreshResult {
  /** Unidades descartadas por vencimiento (R5). */
  descartadas: string[];
  /** Unidades que volvieron a disponible porque su reserva venció (R2). */
  liberadas: string[];
}

/**
 * Decisión 1 — vencimiento "lazy": en vez de un proceso programado, cada caso
 * de uso llama a esta función al empezar (dentro de su misma transacción).
 * Así el inventario siempre se evalúa "al día" justo antes de decidir algo.
 *
 * Orden:
 *  1. Unidades vencidas (disponibles o reservadas) → descartada. Si estaba
 *     reservada, su reserva se cierra como "descartada".
 *  2. Reservas cuyo plazo llegó (24 h, o fin del 16-12 para la carga inicial)
 *     → la unidad vuelve a disponible.
 *  3. Si una solicitud afectada se queda sin ninguna unidad reservada ni
 *     usada, pasa a "expirada".
 *
 * Debe llamarse dentro de una transacción.
 */
export function refreshInventory({ store, clock }: AppContext): RefreshResult {
  // Fecha de hoy (para vencimientos).
  const today = clock.today();
  // Instante actual (para el plazo de 24 h de las reservas).
  const now = clock.now();
  // El mismo instante en texto ISO, para guardarlo en la base de datos.
  const at = now.toISOString();
  // Listas de lo que se va haciendo.
  const descartadas: string[] = [];
  const liberadas: string[] = [];
  // Solicitudes cuyas reservas cambiaron; se revisan al final (paso 3).
  const solicitudesAfectadas = new Set<string>();

  // Paso 1: descartar las unidades vencidas que aún figuran como disponibles o reservadas.
  for (const unit of store.listUnits(['disponible', 'reservada'])) {
    // Si no está vencida, no hay nada que hacer con ella.
    if (!isExpired(unit.vence, today)) continue;
    // Se busca si tenía una reserva activa.
    const reserva = store.activeReservationForUnit(unit.unidad_id);
    if (reserva) {
      // Se cierra la reserva marcándola como "descartada".
      store.closeReservation(reserva.id, 'descartada', at);
      // Se anota la solicitud dueña de la reserva (las de carga inicial no tienen solicitud).
      if (reserva.request_id) solicitudesAfectadas.add(reserva.request_id);
    }
    // Se cambia el estado de la unidad a "descartada" (queda registrado en el historial).
    store.changeUnitState(
      unit.unidad_id,
      // Estado esperado actual (si otro proceso lo cambió, falla por concurrencia).
      unit.estado,
      'descartada',
      // Motivo que queda en el historial.
      `vencida el ${unit.vence} (R5)`,
      // Solicitud relacionada, si la había ("??" usa null cuando no hay reserva).
      reserva?.request_id ?? null,
      at,
    );
    // Se anota como descartada.
    descartadas.push(unit.unidad_id);
  }

  // Paso 2: liberar las reservas cuyo plazo ya se cumplió.
  for (const reserva of store.activeReservations()) {
    // Si todavía no llega el plazo, se deja como está.
    if (!isDeadlineReached(new Date(reserva.vence_en), now)) continue;
    // Se cierra la reserva como "liberada".
    store.closeReservation(reserva.id, 'liberada', at);
    // El motivo depende de si la reserva venía del CSV o de una solicitud real.
    const motivo =
      reserva.origen === 'carga_inicial'
        ? 'reserva de la carga inicial cancelada: pasó el día 16-12 (decisión 8)'
        : 'reserva no usada en 24 horas (R2)';
    // La unidad vuelve de "reservada" a "disponible".
    store.changeUnitState(reserva.unidad_id, 'reservada', 'disponible', motivo, reserva.request_id, at);
    // Se anota como liberada.
    liberadas.push(reserva.unidad_id);
    // Se anota la solicitud afectada (si tenía).
    if (reserva.request_id) solicitudesAfectadas.add(reserva.request_id);
  }

  // Paso 3: revisar cada solicitud afectada.
  for (const requestId of solicitudesAfectadas) {
    // ¿Le queda alguna reserva activa o alguna unidad ya transfundida?
    const sigueViva = store
      .reservationsForRequest(requestId)
      .some((r) => r.estado === 'activa' || r.estado === 'usada');
    // Si no le queda nada, la solicitud pasa a "expirada".
    if (!sigueViva) store.updateRequest(requestId, { estado: 'expirada', motivo: null }, at);
  }

  // Se informa qué se hizo.
  return { descartadas, liberadas };
}
