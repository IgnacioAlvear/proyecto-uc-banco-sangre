// Utilidades de fecha.
import { compareDates, isCalendarDate, type CalendarDate } from '../domain/calendarDate.ts';
// Cálculo de vencimiento (R1) y de si ya venció (R5).
import { expiryDate, isExpired } from '../domain/expiry.ts';
// Tipos del dominio.
import type { Componente, Estado, Grupo } from '../domain/types.ts';
// Regla R2: ¿se permite este cambio de estado?
import { canTransition } from '../domain/unitState.ts';
// Tipo de una fila de unidad en la base de datos.
import type { UnitRow } from '../infrastructure/store.ts';
// Tipo del contexto.
import type { AppContext } from './context.ts';
// Error de negocio.
import { BancoError } from './errors.ts';
// Ejecutor de casos de uso en una transacción con mantenimiento lazy.
import { enTransaccion } from './transaction.ts';

/** Datos que se envían al registrar una donación. */
export interface DonacionInput {
  unidad_id: string;
  grupo: Grupo;
  componente: Componente;
  // Llega como texto; se valida aquí.
  fecha_extraccion: string;
}

/**
 * El tecnólogo registra una donación; el sistema calcula su vencimiento (R1).
 * Si la donación ya venció, igual se registra (para que quede constancia), pero
 * queda directamente "descartada" y nunca se puede reservar (decisión de Ignacio, 22-12-2026).
 */
export function registrarDonacion(ctx: AppContext, input: DonacionInput): UnitRow {
  const { store, clock } = ctx;
  // Transacción simple (sin mantenimiento lazy: registrar no depende del resto del inventario).
  return store.transaction(() => {
    // Fecha de hoy.
    const today = clock.today();
    // La fecha de extracción debe ser una fecha real AAAA-MM-DD.
    if (!isCalendarDate(input.fecha_extraccion)) {
      throw new BancoError('DATOS_INVALIDOS', `fecha_extraccion inválida: ${input.fecha_extraccion}`);
    }
    // Ya validada, se trata como CalendarDate.
    const extraccion = input.fecha_extraccion as CalendarDate;
    // No se acepta una extracción con fecha futura.
    if (compareDates(extraccion, today) > 0) {
      throw new BancoError('DATOS_INVALIDOS', `La fecha de extracción ${extraccion} es posterior a hoy (${today})`);
    }
    // No se acepta un id de unidad repetido.
    if (store.getUnit(input.unidad_id)) {
      throw new BancoError('YA_EXISTE', `Ya existe la unidad ${input.unidad_id}`);
    }
    // Se calcula el vencimiento según el componente (R1).
    const vence = expiryDate(input.componente, extraccion);
    // ¿Llegó ya vencida?
    const vencida = isExpired(vence, today);
    // Instante del registro.
    const at = clock.now().toISOString();
    // Se guarda la unidad: disponible si está vigente, descartada si ya venció (R5: nunca se usa).
    store.insertUnit({ ...input, fecha_extraccion: extraccion, vence, estado: vencida ? 'descartada' : 'disponible' });
    // Se anota en el historial (estado anterior null: la unidad recién nace), con el motivo correspondiente.
    if (vencida) {
      store.logState(input.unidad_id, null, 'descartada', `donación registrada ya vencida (venció el ${vence}, R5)`, null, at);
    } else {
      store.logState(input.unidad_id, null, 'disponible', 'donación registrada', null, at);
    }
    // Se devuelve la unidad tal como quedó guardada ("!" indica que seguro existe).
    return store.getUnit(input.unidad_id)!;
  });
}

/** Busca una unidad o lanza NO_ENCONTRADA. */
function exigirUnidad(ctx: AppContext, unidadId: string): UnitRow {
  const unit = ctx.store.getUnit(unidadId);
  if (!unit) throw new BancoError('NO_ENCONTRADA', `No existe la unidad ${unidadId}`);
  return unit;
}

/** Exige que el cambio de estado esté permitido por R2, o lanza TRANSICION_INVALIDA. */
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
    // La unidad debe existir.
    const unit = exigirUnidad(ctx, unidadId);
    // Se mira el estado guardado (no solo lo que hizo el mantenimiento en esta llamada),
    // para que la respuesta sea la misma sin importar cuándo se evaluó el vencimiento.
    if (unit.estado === 'descartada' && isExpired(unit.vence, clock.today())) {
      throw new BancoError('UNIDAD_VENCIDA', `La unidad ${unidadId} venció el ${unit.vence}: se descartó y no se puede transfundir (R5)`);
    }
    // Si está disponible y su última reserva fue liberada, es porque la reserva venció (24 h).
    if (unit.estado === 'disponible' && store.lastReservationForUnit(unidadId)?.estado === 'liberada') {
      throw new BancoError('RESERVA_VENCIDA', `La reserva de ${unidadId} venció sin usarse; la unidad volvió a disponible`);
    }
    // En cualquier otro caso, R2 decide (solo una reservada puede pasar a transfundida).
    exigirTransicion(unit, 'transfundida');
    // Se busca la reserva activa de la unidad.
    const reserva = store.activeReservationForUnit(unidadId);
    const at = clock.now().toISOString();
    // La reserva se cierra como "usada".
    if (reserva) store.closeReservation(reserva.id, 'usada', at);
    // La unidad pasa a transfundida (estado final).
    store.changeUnitState(unidadId, 'reservada', 'transfundida', 'transfusión', reserva?.request_id ?? null, at);
    // Se devuelve la unidad actualizada.
    return store.getUnit(unidadId)!;
  });
}

/** Baja manual de una unidad (rotura, contaminación, etc.). */
export function descartar(ctx: AppContext, unidadId: string, motivo: string): UnitRow {
  const { store, clock } = ctx;
  // Se recibe del mantenimiento la lista de unidades que acaba de descartar.
  return enTransaccion(ctx, ({ descartadas }) => {
    // La unidad debe existir.
    const unit = exigirUnidad(ctx, unidadId);
    // Si el mantenimiento ya la descartó por vencida, no hay nada más que hacer.
    if (descartadas.includes(unidadId)) return unit; // ya quedó descartada por vencimiento
    // R2: solo disponible o reservada pueden pasar a descartada.
    exigirTransicion(unit, 'descartada');
    // Si tenía reserva activa, se cierra como descartada.
    const reserva = store.activeReservationForUnit(unidadId);
    const at = clock.now().toISOString();
    if (reserva) store.closeReservation(reserva.id, 'descartada', at);
    // Cambio de estado con el motivo de la baja en el historial.
    store.changeUnitState(unidadId, unit.estado, 'descartada', `baja: ${motivo}`, reserva?.request_id ?? null, at);
    return store.getUnit(unidadId)!;
  });
}

/** Consulta una unidad (evaluando antes su vencimiento y reserva). */
export function consultarUnidad(ctx: AppContext, unidadId: string): UnitRow {
  return enTransaccion(ctx, () => exigirUnidad(ctx, unidadId));
}

/** Filtros opcionales para listar el inventario. */
export interface FiltrosUnidades {
  estado?: Estado | undefined;
  grupo?: Grupo | undefined;
  componente?: Componente | undefined;
}

/** Lista el inventario (al día: aplica antes el vencimiento lazy). */
export function listarUnidades(ctx: AppContext, filtros: FiltrosUnidades = {}): UnitRow[] {
  return enTransaccion(ctx, () =>
    ctx.store
      // Si hay filtro de estado, se pide solo ese estado a la base; si no, todos.
      .listUnits(filtros.estado ? [filtros.estado] : undefined)
      // Filtro por grupo (si no se indicó, pasan todas).
      .filter((u) => !filtros.grupo || u.grupo === filtros.grupo)
      // Filtro por componente (si no se indicó, pasan todas).
      .filter((u) => !filtros.componente || u.componente === filtros.componente),
  );
}

/** Una unidad con todos sus cambios de estado (registro append-only). */
export function historialUnidad(ctx: AppContext, unidadId: string) {
  return enTransaccion(ctx, () => ({
    // Datos actuales de la unidad.
    unidad: exigirUnidad(ctx, unidadId),
    // Todos sus cambios de estado, en orden.
    historial: ctx.store.stateLog(unidadId),
    // Su reserva activa, si la tiene.
    reserva_activa: ctx.store.activeReservationForUnit(unidadId) ?? null,
  }));
}
