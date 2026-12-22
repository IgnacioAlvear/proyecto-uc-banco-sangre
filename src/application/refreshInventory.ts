import { isExpired } from '../domain/expiry.ts';
import { isDeadlineReached } from '../domain/unitState.ts';
import type { AppContext } from './context.ts';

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
  const today = clock.today();
  const now = clock.now();
  const at = now.toISOString();
  const descartadas: string[] = [];
  const liberadas: string[] = [];
  const solicitudesAfectadas = new Set<string>();

  for (const unit of store.listUnits(['disponible', 'reservada'])) {
    if (!isExpired(unit.vence, today)) continue;
    const reserva = store.activeReservationForUnit(unit.unidad_id);
    if (reserva) {
      store.closeReservation(reserva.id, 'descartada', at);
      if (reserva.request_id) solicitudesAfectadas.add(reserva.request_id);
    }
    store.changeUnitState(
      unit.unidad_id,
      unit.estado,
      'descartada',
      `vencida el ${unit.vence} (R5)`,
      reserva?.request_id ?? null,
      at,
    );
    descartadas.push(unit.unidad_id);
  }

  for (const reserva of store.activeReservations()) {
    if (!isDeadlineReached(new Date(reserva.vence_en), now)) continue;
    store.closeReservation(reserva.id, 'liberada', at);
    const motivo =
      reserva.origen === 'carga_inicial'
        ? 'reserva de la carga inicial cancelada: pasó el día 16-12 (decisión 8)'
        : 'reserva no usada en 24 horas (R2)';
    store.changeUnitState(reserva.unidad_id, 'reservada', 'disponible', motivo, reserva.request_id, at);
    liberadas.push(reserva.unidad_id);
    if (reserva.request_id) solicitudesAfectadas.add(reserva.request_id);
  }

  for (const requestId of solicitudesAfectadas) {
    const sigueViva = store
      .reservationsForRequest(requestId)
      .some((r) => r.estado === 'activa' || r.estado === 'usada');
    if (!sigueViva) store.updateRequest(requestId, { estado: 'expirada', motivo: null }, at);
  }

  return { descartadas, liberadas };
}
