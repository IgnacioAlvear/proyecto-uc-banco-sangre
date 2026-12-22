import { compareDates, isCalendarDate, type CalendarDate } from '../domain/calendarDate.ts';
import { expiryDate, isExpired } from '../domain/expiry.ts';
import type { Componente, Estado, Grupo } from '../domain/types.ts';
import { canTransition } from '../domain/unitState.ts';
import type { UnitRow } from '../infrastructure/store.ts';
import type { AppContext } from './context.ts';
import { BancoError } from './errors.ts';
import { enTransaccion } from './transaction.ts';

export interface DonacionInput {
  unidad_id: string;
  grupo: Grupo;
  componente: Componente;
  fecha_extraccion: string;
}

/** El tecnólogo registra una donación; el sistema calcula su vencimiento (R1). */
export function registrarDonacion(ctx: AppContext, input: DonacionInput): UnitRow {
  const { store, clock } = ctx;
  return store.transaction(() => {
    const today = clock.today();
    if (!isCalendarDate(input.fecha_extraccion)) {
      throw new BancoError('DATOS_INVALIDOS', `fecha_extraccion inválida: ${input.fecha_extraccion}`);
    }
    const extraccion = input.fecha_extraccion as CalendarDate;
    if (compareDates(extraccion, today) > 0) {
      throw new BancoError('DATOS_INVALIDOS', `La fecha de extracción ${extraccion} es posterior a hoy (${today})`);
    }
    if (store.getUnit(input.unidad_id)) {
      throw new BancoError('YA_EXISTE', `Ya existe la unidad ${input.unidad_id}`);
    }
    const vence = expiryDate(input.componente, extraccion);
    if (isExpired(vence, today)) {
      throw new BancoError('UNIDAD_VENCIDA', `La unidad ya venció el ${vence}; no se registra como disponible`);
    }
    const at = clock.now().toISOString();
    store.insertUnit({ ...input, fecha_extraccion: extraccion, vence, estado: 'disponible' });
    store.logState(input.unidad_id, null, 'disponible', 'donación registrada', null, at);
    return store.getUnit(input.unidad_id)!;
  });
}

function exigirUnidad(ctx: AppContext, unidadId: string): UnitRow {
  const unit = ctx.store.getUnit(unidadId);
  if (!unit) throw new BancoError('NO_ENCONTRADA', `No existe la unidad ${unidadId}`);
  return unit;
}

function exigirTransicion(unit: UnitRow, to: Estado): void {
  if (!canTransition(unit.estado, to)) {
    throw new BancoError(
      'TRANSICION_INVALIDA',
      `La unidad ${unit.unidad_id} está "${unit.estado}" y no puede pasar a "${to}"`,
    );
  }
}

/**
 * Se transfunde una unidad reservada. R5: si venció, no se transfunde; queda
 * descartada (lo hace refreshInventory) y se informa el motivo.
 */
export function transfundir(ctx: AppContext, unidadId: string): UnitRow {
  const { store, clock } = ctx;
  return enTransaccion(ctx, () => {
    const unit = exigirUnidad(ctx, unidadId);
    // Se mira el estado guardado (no solo lo que hizo el mantenimiento en esta llamada),
    // para que la respuesta sea la misma sin importar cuándo se evaluó el vencimiento.
    if (unit.estado === 'descartada' && isExpired(unit.vence, clock.today())) {
      throw new BancoError('UNIDAD_VENCIDA', `La unidad ${unidadId} venció el ${unit.vence}: se descartó y no se puede transfundir (R5)`);
    }
    if (unit.estado === 'disponible' && store.lastReservationForUnit(unidadId)?.estado === 'liberada') {
      throw new BancoError('RESERVA_VENCIDA', `La reserva de ${unidadId} venció sin usarse; la unidad volvió a disponible`);
    }
    exigirTransicion(unit, 'transfundida');
    const reserva = store.activeReservationForUnit(unidadId);
    const at = clock.now().toISOString();
    if (reserva) store.closeReservation(reserva.id, 'usada', at);
    store.changeUnitState(unidadId, 'reservada', 'transfundida', 'transfusión', reserva?.request_id ?? null, at);
    return store.getUnit(unidadId)!;
  });
}

/** Baja manual de una unidad (rotura, contaminación, etc.). */
export function descartar(ctx: AppContext, unidadId: string, motivo: string): UnitRow {
  const { store, clock } = ctx;
  return enTransaccion(ctx, ({ descartadas }) => {
    const unit = exigirUnidad(ctx, unidadId);
    if (descartadas.includes(unidadId)) return unit; // ya quedó descartada por vencimiento
    exigirTransicion(unit, 'descartada');
    const reserva = store.activeReservationForUnit(unidadId);
    const at = clock.now().toISOString();
    if (reserva) store.closeReservation(reserva.id, 'descartada', at);
    store.changeUnitState(unidadId, unit.estado, 'descartada', `baja: ${motivo}`, reserva?.request_id ?? null, at);
    return store.getUnit(unidadId)!;
  });
}

/** Consulta una unidad (evaluando antes su vencimiento y reserva). */
export function consultarUnidad(ctx: AppContext, unidadId: string): UnitRow {
  return enTransaccion(ctx, () => exigirUnidad(ctx, unidadId));
}

export interface FiltrosUnidades {
  estado?: Estado | undefined;
  grupo?: Grupo | undefined;
  componente?: Componente | undefined;
}

/** Lista el inventario (al día: aplica antes el vencimiento lazy). */
export function listarUnidades(ctx: AppContext, filtros: FiltrosUnidades = {}): UnitRow[] {
  return enTransaccion(ctx, () =>
    ctx.store
      .listUnits(filtros.estado ? [filtros.estado] : undefined)
      .filter((u) => !filtros.grupo || u.grupo === filtros.grupo)
      .filter((u) => !filtros.componente || u.componente === filtros.componente),
  );
}

/** Una unidad con todos sus cambios de estado (registro append-only). */
export function historialUnidad(ctx: AppContext, unidadId: string) {
  return enTransaccion(ctx, () => ({
    unidad: exigirUnidad(ctx, unidadId),
    historial: ctx.store.stateLog(unidadId),
    reserva_activa: ctx.store.activeReservationForUnit(unidadId) ?? null,
  }));
}
