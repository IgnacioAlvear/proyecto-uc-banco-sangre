// Selección de unidades según R3/R4/R5 (lógica pura).
import { selectUnits } from '../domain/selection.ts';
// Tipos del dominio.
import type { Componente, Grupo } from '../domain/types.ts';
// Cálculo del plazo de 24 h de una reserva (R2).
import { reservationDeadline } from '../domain/unitState.ts';
// Tipos de la capa de datos (solo tipos).
import type {
  EstadoSolicitud,
  MotivoSolicitud,
  OrigenReserva,
  RequestRow,
  Store,
} from '../infrastructure/store.ts';
// Tipo del contexto (store + reloj).
import type { AppContext } from './context.ts';
// Error de negocio.
import { BancoError } from './errors.ts';
// Ejecutor de casos de uso en una transacción con mantenimiento lazy.
import { enTransaccion } from './transaction.ts';

/** Lo que envía el médico (mismos campos que solicitudes.jsonl). */
export interface SolicitudInput {
  // Identificador único de la solicitud (clave de idempotencia, R6).
  request_id: string;
  // Código DEIS del establecimiento que pide.
  establecimiento_deis: number;
  // Identificador del paciente.
  paciente_id: string;
  // Tipo de identificador del paciente (código de la Norma 231).
  tipo_identificador: number;
  // Grupo sanguíneo del receptor.
  receptor_grupo: Grupo;
  // Componente pedido.
  componente: Componente;
  // Cuántas unidades se piden.
  cantidad: number;
  // Hora del envío.
  fecha_hora: string;
}

// Lo que ve el médico como resultado final.
export type ResultadoSolicitud = 'reservada' | 'rechazada' | 'cancelada' | 'expirada';

/** Respuesta que se devuelve para cualquier operación sobre una solicitud. */
export interface RespuestaSolicitud {
  request_id: string;
  /** Lo que ve el médico: ¿se reservó o no? */
  resultado: ResultadoSolicitud;
  /** Estado interno de la solicitud (p. ej. "en_espera" en la cola del encargado). */
  estado: EstadoSolicitud;
  // Por qué quedó así (o null si no aplica).
  motivo: MotivoSolicitud | null;
  // Explicación en texto.
  mensaje: string;
  // Unidades pedidas.
  pedidas: number;
  // Unidades compatibles que había al evaluar.
  disponibles_compatibles: number;
  // Unidades que faltaron.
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

/** Lista los campos en que difieren la solicitud guardada y la recién llegada. */
function camposDistintos(guardada: RequestRow, nueva: SolicitudInput): string[] {
  // Se quedan los campos cuyo valor no es igual en ambas.
  return CAMPOS_IDENTIDAD.filter((campo) => guardada[campo] !== nueva[campo]);
}

/** Unidades ligadas a una solicitud (reservas activas o ya usadas). */
function unidadesDeSolicitud(store: Store, requestId: string): string[] {
  return store
    // Todas las reservas que ha tenido la solicitud.
    .reservationsForRequest(requestId)
    // Solo las vigentes o ya transfundidas (se omiten las liberadas o descartadas).
    .filter((r) => r.estado === 'activa' || r.estado === 'usada')
    // Solo el id de la unidad.
    .map((r) => r.unidad_id);
}

/** Traduce el estado interno a lo que ve el médico. */
function resultadoDe(estado: EstadoSolicitud): ResultadoSolicitud {
  switch (estado) {
    // Completa o parcial autorizada: para el médico, se reservó.
    case 'reservada':
    case 'reservada_parcial':
      return 'reservada';
    // En espera (decisión 3) o fuera de alcance: para el médico, se rechazó.
    case 'en_espera':
    case 'rechazada':
      return 'rechazada';
    // El encargado la cerró.
    case 'cancelada':
      return 'cancelada';
    // Sus reservas vencieron sin usarse.
    case 'expirada':
      return 'expirada';
  }
}

/** Arma el mensaje legible según el estado de la solicitud. */
function mensajeDe(req: RequestRow, unidades: string[], faltan: number): string {
  switch (req.estado) {
    // Se reservó todo: se listan las unidades.
    case 'reservada':
      return `reservadas ${unidades.length} unidad(es): ${unidades.join(', ')}`;
    // El encargado aceptó una parte.
    case 'reservada_parcial':
      return `reserva parcial autorizada por el encargado: ${unidades.length} de ${req.cantidad} (${unidades.join(', ')})`;
    // No alcanzó: se explica si no hay ninguna compatible o cuántas faltan.
    case 'en_espera':
      return req.motivo === 'sin_unidades_compatibles'
        ? 'sin unidades compatibles; en espera de decisión del encargado'
        : `faltan ${faltan} de ${req.cantidad} unidades compatibles (hay ${req.disponibles_compatibles}); en espera de decisión del encargado`;
    // Plaquetas o plasma: fuera de alcance.
    case 'rechazada':
      return `componente "${req.componente}" fuera de alcance: solo se reservan glóbulos rojos`;
    case 'cancelada':
      return 'solicitud cancelada por el encargado';
    case 'expirada':
      return 'la reserva venció sin usarse y las unidades volvieron a disponible';
  }
}

/** Construye la respuesta completa de una solicitud leyendo su estado actual. */
function respuesta(store: Store, requestId: string, repetida: boolean): RespuestaSolicitud {
  // Se busca la solicitud.
  const req = store.getRequest(requestId);
  // Si no existe, error 404.
  if (!req) throw new BancoError('NO_ENCONTRADA', `No existe la solicitud ${requestId}`);
  // Unidades que tiene ligadas.
  const unidades = unidadesDeSolicitud(store, requestId);
  // Cuántas faltan, según el estado:
  const faltan =
    // en espera: pedidas menos las compatibles que había (nunca negativo);
    req.estado === 'en_espera'
      ? Math.max(0, req.cantidad - req.disponibles_compatibles)
      // parcial: pedidas menos las que se reservaron;
      : req.estado === 'reservada_parcial'
        ? req.cantidad - unidades.length
        // en los demás casos no aplica.
        : 0;
  // Se arma el objeto de respuesta.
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
  // Instante actual en texto ISO.
  const at = now.toISOString();
  // La unidad pasa de disponible a reservada. Si otro proceso la tomó antes, esto falla (concurrencia).
  store.changeUnitState(unidadId, 'disponible', 'reservada', `reserva (${origen})`, requestId, at);
  // Se crea el registro de la reserva, con su vencimiento 24 h después.
  store.insertReservation({
    unidad_id: unidadId,
    request_id: requestId,
    origen,
    reservada_en: at,
    vence_en: reservationDeadline(now).toISOString(),
  });
}

/** Ejecuta la selección de unidades para una solicitud con el inventario actual. */
function seleccionar(ctx: AppContext, req: Pick<RequestRow, 'receptor_grupo' | 'componente' | 'cantidad'>) {
  return selectUnits(
    // Datos del pedido.
    { receptor: req.receptor_grupo, componente: req.componente, cantidad: req.cantidad },
    // Solo las unidades disponibles.
    ctx.store.listUnits(['disponible']),
    // Fecha de hoy.
    ctx.clock.today(),
  );
}

/** Busca la solicitud y exige que esté en espera (las decisiones del encargado solo aplican ahí). */
function exigirEnEspera(store: Store, requestId: string): RequestRow {
  const req = store.getRequest(requestId);
  // No existe → 404.
  if (!req) throw new BancoError('NO_ENCONTRADA', `No existe la solicitud ${requestId}`);
  // Existe pero no está en espera → conflicto.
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
  // Se sacan store y reloj del contexto.
  const { store, clock } = ctx;
  return enTransaccion(ctx, () => {
    // Instante actual y su versión en texto.
    const now = clock.now();
    const at = now.toISOString();

    // Idempotencia (R6): ¿ya existe una solicitud con este request_id?
    const existente = store.getRequest(input.request_id);
    if (existente) {
      // Se comparan los datos importantes.
      const distintos = camposDistintos(existente, input);
      // Si algo difiere, es un conflicto: mismo id para dos pedidos distintos.
      if (distintos.length > 0) {
        throw new BancoError(
          'CONFLICTO_REQUEST_ID',
          `El request_id ${input.request_id} ya existe con otros datos (${distintos.join(', ')})`,
        );
      }
      // Si es igual, es un reenvío: se devuelve el estado actual sin reservar nada nuevo.
      return respuesta(store, input.request_id, true);
    }

    // La cantidad debe ser un entero positivo.
    if (!Number.isInteger(input.cantidad) || input.cantidad < 1) {
      throw new BancoError('DATOS_INVALIDOS', 'La cantidad debe ser un entero mayor que 0');
    }

    // Fila base de la solicitud (los campos de entrada más los de control).
    const base: RequestRow = {
      ...input,
      estado: 'en_espera',
      motivo: null,
      disponibles_compatibles: 0,
      creada_en: at,
      actualizada_en: at,
    };

    // Plaquetas o plasma: se guarda como rechazada (fuera de alcance) y se responde.
    if (input.componente !== 'globulos_rojos') {
      store.insertRequest({ ...base, estado: 'rechazada', motivo: 'componente_no_soportado' });
      return respuesta(store, input.request_id, false);
    }

    // Se eligen las unidades según compatibilidad y preferencia.
    const sel = seleccionar(ctx, input);
    if (sel.resultado === 'completa') {
      // Alcanzan todas: se guarda la solicitud como reservada...
      store.insertRequest({ ...base, estado: 'reservada', disponibles_compatibles: sel.ranking.length });
      // ...y se reserva cada unidad elegida.
      for (const unidad of sel.elegidas) reservarUnidad(store, unidad.unidad_id, input.request_id, 'solicitud', now);
    } else {
      // No alcanzan (decisión 3): no se reserva nada y queda en espera con el motivo.
      store.insertRequest({
        ...base,
        estado: 'en_espera',
        motivo: sel.resultado === 'parcial' ? 'faltan_unidades' : 'sin_unidades_compatibles',
        disponibles_compatibles: sel.ranking.length,
      });
    }
    // Se devuelve la situación final de la solicitud.
    return respuesta(store, input.request_id, false);
  });
}

/** Encargado: vuelve a evaluar una solicitud en espera (p. ej. tras nuevas donaciones). */
export function reintentar(ctx: AppContext, requestId: string): RespuestaSolicitud {
  const { store, clock } = ctx;
  return enTransaccion(ctx, () => {
    // Debe existir y estar en espera.
    const req = exigirEnEspera(store, requestId);
    const now = clock.now();
    const at = now.toISOString();
    // Se vuelve a seleccionar con el inventario de ahora.
    const sel = seleccionar(ctx, req);
    if (sel.resultado === 'completa') {
      // Ahora sí alcanzan: se reservan todas y la solicitud pasa a reservada.
      for (const unidad of sel.elegidas) reservarUnidad(store, unidad.unidad_id, requestId, 'solicitud', now);
      store.updateRequest(requestId, { estado: 'reservada', motivo: null, disponibles_compatibles: sel.ranking.length }, at);
    } else {
      // Siguen sin alcanzar: se actualizan el motivo y el conteo, y sigue en espera.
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
    // Debe existir y estar en espera.
    const req = exigirEnEspera(store, requestId);
    const now = clock.now();
    // Se seleccionan las unidades que haya.
    const sel = seleccionar(ctx, req);
    // Si no hay ninguna, no hay nada que aceptar.
    if (sel.elegidas.length === 0) {
      throw new BancoError('SIN_UNIDADES', `No hay unidades compatibles para la solicitud ${requestId}`);
    }
    // Se reservan las que hay, marcadas como decisión del encargado.
    for (const unidad of sel.elegidas) {
      reservarUnidad(store, unidad.unidad_id, requestId, 'decision_encargado', now);
    }
    // Si faltaron, queda "reservada_parcial"; si justo alcanzaron, "reservada".
    const estado: EstadoSolicitud = sel.faltan > 0 ? 'reservada_parcial' : 'reservada';
    // Se guarda el nuevo estado de la solicitud.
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
    // Debe existir y estar en espera.
    const req = exigirEnEspera(store, requestId);
    // Pasa a cancelada; se conserva el motivo por el que estaba en espera.
    store.updateRequest(requestId, { estado: 'cancelada', motivo: req.motivo }, clock.now().toISOString());
    return respuesta(store, requestId, false);
  });
}

/** Consulta el estado actual de una solicitud (también evalúa vencimientos). */
export function consultarSolicitud(ctx: AppContext, requestId: string): RespuestaSolicitud {
  // Se usa enTransaccion para que el mantenimiento lazy corra antes de responder.
  return enTransaccion(ctx, () => respuesta(ctx.store, requestId, false));
}

/** Todas las solicitudes (o las de un estado), con su situación actual. */
export function listarSolicitudes(ctx: AppContext, estado?: EstadoSolicitud): RespuestaSolicitud[] {
  return enTransaccion(ctx, () =>
    // Se listan las filas y se arma la respuesta completa de cada una.
    ctx.store.listRequests(estado).map((r) => respuesta(ctx.store, r.request_id, false)),
  );
}

/** Cola del encargado: solicitudes en espera de decisión. */
export function solicitudesEnEspera(ctx: AppContext): RespuestaSolicitud[] {
  return enTransaccion(ctx, () => {
    // Solo las que están en espera, con su respuesta completa.
    return ctx.store.listRequests('en_espera').map((r) => respuesta(ctx.store, r.request_id, false));
  });
}
