import { selectUnits } from '../domain/selection.ts';
import type { Componente, Grupo } from '../domain/types.ts';
import { reservationDeadline } from '../domain/unitState.ts';
import type {
  EstadoSolicitud,
  MotivoSolicitud,
  OrigenReserva,
  RequestRow,
  Store,
} from '../infrastructure/store.ts';
import type { AppContext } from './context.ts';
import { BancoError } from './errors.ts';
import { enTransaccion } from './transaction.ts';

/** Lo que envía el médico (mismos campos que solicitudes.jsonl). */
export interface SolicitudInput {
  request_id: string;
  establecimiento_deis: number;
  paciente_id: string;
  tipo_identificador: number;
  receptor_grupo: Grupo;
  componente: Componente;
  cantidad: number;
  fecha_hora: string;
}

export type ResultadoSolicitud = 'reservada' | 'rechazada' | 'cancelada' | 'expirada';

export interface RespuestaSolicitud {
  request_id: string;
  /** Lo que ve el médico: ¿se reservó o no? */
  resultado: ResultadoSolicitud;
  /** Estado interno de la solicitud (p. ej. "en_espera" en la cola del encargado). */
  estado: EstadoSolicitud;
  motivo: MotivoSolicitud | null;
  mensaje: string;
  pedidas: number;
  disponibles_compatibles: number;
  faltan: number;
  /** Unidades reservadas (o ya transfundidas) para esta solicitud. */
  unidades: string[];
  /** true si el request_id ya existía: no se reservó nada nuevo (R6). */
  repetida: boolean;
}

// ---------------------------------------------------------------------------

/**
 * Campos que deben coincidir para considerar que dos envíos son "la misma solicitud".
 * `fecha_hora` NO se compara: es la hora del envío, y un reintento natural la cambia
 * (en solicitudes.jsonl las repetidas difieren solo en eso, p. ej. 08:48 y 08:50).
 */
const CAMPOS_IDENTIDAD = [
  'establecimiento_deis',
  'paciente_id',
  'tipo_identificador',
  'receptor_grupo',
  'componente',
  'cantidad',
] as const;

function camposDistintos(guardada: RequestRow, nueva: SolicitudInput): string[] {
  return CAMPOS_IDENTIDAD.filter((campo) => guardada[campo] !== nueva[campo]);
}

function unidadesDeSolicitud(store: Store, requestId: string): string[] {
  return store
    .reservationsForRequest(requestId)
    .filter((r) => r.estado === 'activa' || r.estado === 'usada')
    .map((r) => r.unidad_id);
}

function resultadoDe(estado: EstadoSolicitud): ResultadoSolicitud {
  switch (estado) {
    case 'reservada':
    case 'reservada_parcial':
      return 'reservada';
    case 'en_espera':
    case 'rechazada':
      return 'rechazada';
    case 'cancelada':
      return 'cancelada';
    case 'expirada':
      return 'expirada';
  }
}

function mensajeDe(req: RequestRow, unidades: string[], faltan: number): string {
  switch (req.estado) {
    case 'reservada':
      return `reservadas ${unidades.length} unidad(es): ${unidades.join(', ')}`;
    case 'reservada_parcial':
      return `reserva parcial autorizada por el encargado: ${unidades.length} de ${req.cantidad} (${unidades.join(', ')})`;
    case 'en_espera':
      return req.motivo === 'sin_unidades_compatibles'
        ? 'sin unidades compatibles; en espera de decisión del encargado'
        : `faltan ${faltan} de ${req.cantidad} unidades compatibles (hay ${req.disponibles_compatibles}); en espera de decisión del encargado`;
    case 'rechazada':
      return `componente "${req.componente}" fuera de alcance: solo se reservan glóbulos rojos`;
    case 'cancelada':
      return 'solicitud cancelada por el encargado';
    case 'expirada':
      return 'la reserva venció sin usarse y las unidades volvieron a disponible';
  }
}

function respuesta(store: Store, requestId: string, repetida: boolean): RespuestaSolicitud {
  const req = store.getRequest(requestId);
  if (!req) throw new BancoError('NO_ENCONTRADA', `No existe la solicitud ${requestId}`);
  const unidades = unidadesDeSolicitud(store, requestId);
  const faltan =
    req.estado === 'en_espera'
      ? Math.max(0, req.cantidad - req.disponibles_compatibles)
      : req.estado === 'reservada_parcial'
        ? req.cantidad - unidades.length
        : 0;
  return {
    request_id: req.request_id,
    resultado: resultadoDe(req.estado),
    estado: req.estado,
    motivo: req.motivo,
    mensaje: mensajeDe(req, unidades, faltan),
    pedidas: req.cantidad,
    disponibles_compatibles: req.disponibles_compatibles,
    faltan,
    unidades,
    repetida,
  };
}

/** Reserva una unidad para una solicitud: cambia su estado y crea la reserva con plazo de 24 h. */
function reservarUnidad(store: Store, unidadId: string, requestId: string, origen: OrigenReserva, now: Date): void {
  const at = now.toISOString();
  store.changeUnitState(unidadId, 'disponible', 'reservada', `reserva (${origen})`, requestId, at);
  store.insertReservation({
    unidad_id: unidadId,
    request_id: requestId,
    origen,
    reservada_en: at,
    vence_en: reservationDeadline(now).toISOString(),
  });
}

function seleccionar(ctx: AppContext, req: Pick<RequestRow, 'receptor_grupo' | 'componente' | 'cantidad'>) {
  return selectUnits(
    { receptor: req.receptor_grupo, componente: req.componente, cantidad: req.cantidad },
    ctx.store.listUnits(['disponible']),
    ctx.clock.today(),
  );
}

function exigirEnEspera(store: Store, requestId: string): RequestRow {
  const req = store.getRequest(requestId);
  if (!req) throw new BancoError('NO_ENCONTRADA', `No existe la solicitud ${requestId}`);
  if (req.estado !== 'en_espera') {
    throw new BancoError('SOLICITUD_NO_EN_ESPERA', `La solicitud ${requestId} está "${req.estado}", no en espera`);
  }
  return req;
}

// ---------------------------------------------------------------------------
// Casos de uso
// ---------------------------------------------------------------------------

/**
 * El médico solicita glóbulos rojos.
 *
 * Todo ocurre en UNA transacción (ver enTransaccion):
 *  1. Evalúa vencimientos y reservas vencidas (lazy).
 *  2. Si el request_id ya existe: con los mismos datos devuelve el estado actual
 *     sin reservar nada (R6); con datos distintos, error de conflicto (decisión 4).
 *  3. Elige unidades según R3/R4.
 *  4. Decisión 3: si alcanzan, reserva TODAS; si no, no reserva NINGUNA y la
 *     solicitud queda "en_espera" con el motivo, para que decida el encargado.
 */
export function solicitar(ctx: AppContext, input: SolicitudInput): RespuestaSolicitud {
  const { store, clock } = ctx;
  return enTransaccion(ctx, () => {
    const now = clock.now();
    const at = now.toISOString();

    const existente = store.getRequest(input.request_id);
    if (existente) {
      const distintos = camposDistintos(existente, input);
      if (distintos.length > 0) {
        throw new BancoError(
          'CONFLICTO_REQUEST_ID',
          `El request_id ${input.request_id} ya existe con otros datos (${distintos.join(', ')})`,
        );
      }
      return respuesta(store, input.request_id, true);
    }

    if (!Number.isInteger(input.cantidad) || input.cantidad < 1) {
      throw new BancoError('DATOS_INVALIDOS', 'La cantidad debe ser un entero mayor que 0');
    }

    const base: RequestRow = {
      ...input,
      estado: 'en_espera',
      motivo: null,
      disponibles_compatibles: 0,
      creada_en: at,
      actualizada_en: at,
    };

    if (input.componente !== 'globulos_rojos') {
      store.insertRequest({ ...base, estado: 'rechazada', motivo: 'componente_no_soportado' });
      return respuesta(store, input.request_id, false);
    }

    const sel = seleccionar(ctx, input);
    if (sel.resultado === 'completa') {
      store.insertRequest({ ...base, estado: 'reservada', disponibles_compatibles: sel.ranking.length });
      for (const unidad of sel.elegidas) reservarUnidad(store, unidad.unidad_id, input.request_id, 'solicitud', now);
    } else {
      store.insertRequest({
        ...base,
        estado: 'en_espera',
        motivo: sel.resultado === 'parcial' ? 'faltan_unidades' : 'sin_unidades_compatibles',
        disponibles_compatibles: sel.ranking.length,
      });
    }
    return respuesta(store, input.request_id, false);
  });
}

/** Encargado: vuelve a evaluar una solicitud en espera (p. ej. tras nuevas donaciones). */
export function reintentar(ctx: AppContext, requestId: string): RespuestaSolicitud {
  const { store, clock } = ctx;
  return enTransaccion(ctx, () => {
    const req = exigirEnEspera(store, requestId);
    const now = clock.now();
    const at = now.toISOString();
    const sel = seleccionar(ctx, req);
    if (sel.resultado === 'completa') {
      for (const unidad of sel.elegidas) reservarUnidad(store, unidad.unidad_id, requestId, 'solicitud', now);
      store.updateRequest(requestId, { estado: 'reservada', motivo: null, disponibles_compatibles: sel.ranking.length }, at);
    } else {
      store.updateRequest(
        requestId,
        {
          estado: 'en_espera',
          motivo: sel.resultado === 'parcial' ? 'faltan_unidades' : 'sin_unidades_compatibles',
          disponibles_compatibles: sel.ranking.length,
        },
        at,
      );
    }
    return respuesta(store, requestId, false);
  });
}

/**
 * Encargado: autoriza reservar lo que hay. Es la ÚNICA forma de una reserva
 * parcial, y siempre por decisión humana (decisión 3).
 */
export function aceptarParcial(ctx: AppContext, requestId: string): RespuestaSolicitud {
  const { store, clock } = ctx;
  return enTransaccion(ctx, () => {
    const req = exigirEnEspera(store, requestId);
    const now = clock.now();
    const sel = seleccionar(ctx, req);
    if (sel.elegidas.length === 0) {
      throw new BancoError('SIN_UNIDADES', `No hay unidades compatibles para la solicitud ${requestId}`);
    }
    for (const unidad of sel.elegidas) {
      reservarUnidad(store, unidad.unidad_id, requestId, 'decision_encargado', now);
    }
    const estado: EstadoSolicitud = sel.faltan > 0 ? 'reservada_parcial' : 'reservada';
    store.updateRequest(
      requestId,
      { estado, motivo: sel.faltan > 0 ? 'faltan_unidades' : null, disponibles_compatibles: sel.ranking.length },
      now.toISOString(),
    );
    return respuesta(store, requestId, false);
  });
}

/** Encargado: cierra una solicitud en espera sin reservar. */
export function cancelar(ctx: AppContext, requestId: string): RespuestaSolicitud {
  const { store, clock } = ctx;
  return enTransaccion(ctx, () => {
    const req = exigirEnEspera(store, requestId);
    store.updateRequest(requestId, { estado: 'cancelada', motivo: req.motivo }, clock.now().toISOString());
    return respuesta(store, requestId, false);
  });
}

/** Consulta el estado actual de una solicitud (también evalúa vencimientos). */
export function consultarSolicitud(ctx: AppContext, requestId: string): RespuestaSolicitud {
  return enTransaccion(ctx, () => respuesta(ctx.store, requestId, false));
}

/** Todas las solicitudes (o las de un estado), con su situación actual. */
export function listarSolicitudes(ctx: AppContext, estado?: EstadoSolicitud): RespuestaSolicitud[] {
  return enTransaccion(ctx, () =>
    ctx.store.listRequests(estado).map((r) => respuesta(ctx.store, r.request_id, false)),
  );
}

/** Cola del encargado: solicitudes en espera de decisión. */
export function solicitudesEnEspera(ctx: AppContext): RespuestaSolicitud[] {
  return enTransaccion(ctx, () => {
    return ctx.store.listRequests('en_espera').map((r) => respuesta(ctx.store, r.request_id, false));
  });
}
