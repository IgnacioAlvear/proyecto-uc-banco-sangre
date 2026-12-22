// Validador de fechas (para convertir lo que viene de la base en CalendarDate).
import { parseCalendarDate } from '../domain/calendarDate.ts';
// Tipos del dominio.
import type { DonanteInfo } from '../domain/donors.ts';
import type { Estado, Grupo, Componente, UnidadInventario, UnidadRegistro } from '../domain/types.ts';
// Máquina de estados (R2): valida cada cambio antes de escribirlo.
import { transition } from '../domain/unitState.ts';
// Tipo de la conexión a SQLite.
import type { Db } from './db.ts';

/**
 * Repositorio: todo el SQL vive aquí. La capa de aplicación pide cosas
 * ("cambia el estado de esta unidad") sin escribir SQL.
 */

// Estados posibles de una solicitud.
export type EstadoSolicitud =
  // Se reservaron todas las unidades pedidas.
  | 'reservada'
  // El encargado aceptó reservar solo una parte.
  | 'reservada_parcial'
  // No alcanzó; espera decisión del encargado (decisión 3).
  | 'en_espera'
  // El encargado la cerró sin reservar.
  | 'cancelada'
  // Fuera de alcance (plaquetas o plasma).
  | 'rechazada'
  // Sus reservas vencieron sin usarse.
  | 'expirada';

// Motivo por el que una solicitud no se reservó completa.
export type MotivoSolicitud = 'faltan_unidades' | 'sin_unidades_compatibles' | 'componente_no_soportado';

// De dónde viene una reserva.
export type OrigenReserva = 'solicitud' | 'carga_inicial' | 'decision_encargado';
// Estado de una reserva: vigente, liberada (24 h), usada (transfundida) o descartada (unidad vencida o dada de baja).
export type EstadoReserva = 'activa' | 'liberada' | 'usada' | 'descartada';

/** Fila de la tabla units: la unidad del inventario más su fecha de extracción. */
export interface UnitRow extends UnidadInventario {
  fecha_extraccion: string;
}

/** Fila de la tabla requests. */
export interface RequestRow {
  request_id: string;
  establecimiento_deis: number;
  paciente_id: string;
  tipo_identificador: number;
  receptor_grupo: Grupo;
  componente: Componente;
  cantidad: number;
  fecha_hora: string;
  estado: EstadoSolicitud;
  motivo: MotivoSolicitud | null;
  disponibles_compatibles: number;
  // Instante de creación y de la última modificación.
  creada_en: string;
  actualizada_en: string;
}

/** Fila de la tabla reservations. */
export interface ReservationRow {
  id: number;
  unidad_id: string;
  // null solo para las reservas de la carga inicial.
  request_id: string | null;
  origen: OrigenReserva;
  reservada_en: string;
  // Plazo de la reserva (24 h después, o fin del 16-12 para la carga inicial).
  vence_en: string;
  estado: EstadoReserva;
  // Cuándo se cerró (null mientras está activa).
  cerrada_en: string | null;
}

/** Fila del historial de cambios de estado. */
export interface StateLogRow {
  id: number;
  unidad_id: string;
  // null cuando la unidad recién se registra.
  estado_anterior: Estado | null;
  estado_nuevo: Estado;
  motivo: string;
  request_id: string | null;
  ocurrido_en: string;
}

/** Otra operación cambió la unidad entre que la leímos y la quisimos modificar. */
export class ConcurrencyConflictError extends Error {
  constructor(unidadId: string, esperado: Estado) {
    super(`La unidad ${unidadId} ya no está en estado "${esperado}" (otra operación la modificó)`);
    this.name = 'ConcurrencyConflictError';
  }
}

/** Convierte una fila cruda de SQLite en UnitRow, validando la fecha de vencimiento. */
function toUnit(row: Record<string, unknown>): UnitRow {
  // SQLite devuelve un objeto genérico; se le indica a TypeScript su forma.
  const r = row as unknown as UnitRow;
  // Se copian los campos y `vence` se valida como fecha de calendario.
  return { ...r, vence: parseCalendarDate(r.vence) };
}

/** Repositorio con todas las operaciones de base de datos. */
export class Store {
  // Conexión a SQLite (pública para que las pruebas puedan inspeccionarla).
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /**
   * Ejecuta `fn` como una sola transacción "inmediata": toma el candado de
   * escritura al empezar, así dos operaciones nunca se pisan. Si `fn` lanza
   * un error, se deshace todo (no quedan reservas a medias).
   */
  transaction<T>(fn: () => T): T {
    // better-sqlite3 envuelve `fn` en BEGIN IMMEDIATE ... COMMIT (o ROLLBACK si falla).
    return this.db.transaction(fn).immediate();
  }

  // ---------- unidades ----------

  /** Inserta una unidad nueva. */
  insertUnit(u: UnidadRegistro & { vence: string }): void {
    this.db
      // Consulta con parámetros con nombre (@campo): evita inyección SQL.
      .prepare(
        `INSERT INTO units (unidad_id, grupo, componente, fecha_extraccion, vence, estado)
         VALUES (@unidad_id, @grupo, @componente, @fecha_extraccion, @vence, @estado)`,
      )
      // Se ejecuta tomando los valores del objeto `u`.
      .run(u);
  }

  /** Busca una unidad por id (undefined si no existe). */
  getUnit(unidadId: string): UnitRow | undefined {
    // "?" se reemplaza de forma segura por unidadId.
    const row = this.db.prepare('SELECT * FROM units WHERE unidad_id = ?').get(unidadId);
    // Si existe, se convierte; si no, undefined.
    return row ? toUnit(row as Record<string, unknown>) : undefined;
  }

  /**
   * Lista unidades, opcionalmente filtradas por estados, en ORDEN DE REGISTRO.
   * `rowid` es el número interno que SQLite asigna a cada fila al insertarla y
   * siempre crece: ordenar por él = la primera unidad registrada va primero.
   * La selección (R4) usa este orden para desempatar (decisión de Ignacio, 22-12-2026).
   */
  listUnits(estados?: readonly Estado[]): UnitRow[] {
    const rows = estados
      // Con filtro: se arma "IN (?,?,...)" con tantos "?" como estados, y se pasan los estados.
      ? this.db
          .prepare(`SELECT * FROM units WHERE estado IN (${estados.map(() => '?').join(',')}) ORDER BY rowid`)
          .all(...estados)
      // Sin filtro: todas.
      : this.db.prepare('SELECT * FROM units ORDER BY rowid').all();
    // Cada fila se convierte en UnitRow.
    return (rows as Record<string, unknown>[]).map(toUnit);
  }

  /**
   * Cambia el estado de una unidad:
   *  1. valida el cambio con la máquina de estados del dominio (R2);
   *  2. UPDATE condicional: solo cambia si la unidad sigue en el estado esperado;
   *  3. exige que se haya modificado exactamente 1 fila (si no, otra operación ganó);
   *  4. deja el cambio en el registro append-only.
   */
  changeUnitState(
    unidadId: string,
    from: Estado,
    to: Estado,
    motivo: string,
    requestId: string | null,
    at: string,
  ): void {
    // Paso 1: si R2 no permite el cambio, lanza InvalidTransitionError.
    transition(from, to);
    // Paso 2: el "AND estado = ?" hace que solo cambie si sigue en el estado esperado.
    const result = this.db
      .prepare('UPDATE units SET estado = ? WHERE unidad_id = ? AND estado = ?')
      .run(to, unidadId, from);
    // Paso 3: si no cambió exactamente 1 fila, alguien la modificó antes → conflicto.
    if (result.changes !== 1) throw new ConcurrencyConflictError(unidadId, from);
    // Paso 4: se registra el cambio en el historial.
    this.logState(unidadId, from, to, motivo, requestId, at);
  }

  /** Agrega una fila al historial de cambios de estado. */
  logState(
    unidadId: string,
    from: Estado | null,
    to: Estado,
    motivo: string,
    requestId: string | null,
    at: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO unit_state_log (unidad_id, estado_anterior, estado_nuevo, motivo, request_id, ocurrido_en)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      // Los valores reemplazan los "?" en orden.
      .run(unidadId, from, to, motivo, requestId, at);
  }

  /** Historial de una unidad (o de todas si no se indica), en orden de ocurrencia. */
  stateLog(unidadId?: string): StateLogRow[] {
    const rows = unidadId
      ? this.db.prepare('SELECT * FROM unit_state_log WHERE unidad_id = ? ORDER BY id').all(unidadId)
      : this.db.prepare('SELECT * FROM unit_state_log ORDER BY id').all();
    return rows as StateLogRow[];
  }

  // ---------- reservas ----------

  /** Crea una reserva activa (id, estado y cerrada_en los pone la base). */
  insertReservation(r: Omit<ReservationRow, 'id' | 'estado' | 'cerrada_en'>): void {
    this.db
      .prepare(
        `INSERT INTO reservations (unidad_id, request_id, origen, reservada_en, vence_en, estado)
         VALUES (@unidad_id, @request_id, @origen, @reservada_en, @vence_en, 'activa')`,
      )
      // Si la unidad ya tiene una reserva activa, el índice único hace fallar este INSERT.
      .run(r);
  }

  /** Todas las reservas vigentes. */
  activeReservations(): ReservationRow[] {
    return this.db
      .prepare(`SELECT * FROM reservations WHERE estado = 'activa' ORDER BY id`)
      .all() as ReservationRow[];
  }

  /** La reserva vigente de una unidad (como máximo hay una, por el índice único). */
  activeReservationForUnit(unidadId: string): ReservationRow | undefined {
    return this.db
      .prepare(`SELECT * FROM reservations WHERE unidad_id = ? AND estado = 'activa'`)
      .get(unidadId) as ReservationRow | undefined;
  }

  /** La reserva más reciente de una unidad, esté activa o cerrada. */
  lastReservationForUnit(unidadId: string): ReservationRow | undefined {
    return this.db
      // Orden descendente por id y solo la primera = la última creada.
      .prepare('SELECT * FROM reservations WHERE unidad_id = ? ORDER BY id DESC LIMIT 1')
      .get(unidadId) as ReservationRow | undefined;
  }

  /** Todas las reservas que ha tenido una solicitud. */
  reservationsForRequest(requestId: string): ReservationRow[] {
    return this.db
      .prepare('SELECT * FROM reservations WHERE request_id = ? ORDER BY id')
      .all(requestId) as ReservationRow[];
  }

  /** Cierra una reserva activa con el estado indicado (liberada, usada o descartada). */
  closeReservation(id: number, estado: Exclude<EstadoReserva, 'activa'>, at: string): void {
    // Solo cambia si sigue activa (misma idea que el UPDATE condicional de las unidades).
    const result = this.db
      .prepare(`UPDATE reservations SET estado = ?, cerrada_en = ? WHERE id = ? AND estado = 'activa'`)
      .run(estado, at, id);
    // Si no cambió exactamente una fila, algo está mal: se detiene (y la transacción se deshace).
    if (result.changes !== 1) throw new Error(`La reserva ${id} ya no estaba activa`);
  }

  // ---------- donantes ----------

  /** Inserta un donante (diferido se guarda como 1 o 0). */
  insertDonor(d: DonanteInfo): void {
    this.db
      .prepare(
        `INSERT INTO donors (donante_id, grupo, fecha_ultima_donacion, diferido)
         VALUES (?, ?, ?, ?)`,
      )
      .run(d.donante_id, d.grupo, d.fecha_ultima_donacion, d.diferido ? 1 : 0);
  }

  /** Lista donantes, opcionalmente de un solo grupo. */
  listDonors(grupo?: Grupo): DonanteInfo[] {
    // Se consultan las filas crudas (con o sin filtro de grupo).
    const rows = (
      grupo
        ? this.db.prepare('SELECT * FROM donors WHERE grupo = ? ORDER BY donante_id').all(grupo)
        : this.db.prepare('SELECT * FROM donors ORDER BY donante_id').all()
    ) as Array<{ donante_id: string; grupo: Grupo; fecha_ultima_donacion: string; diferido: number }>;
    // Se convierten al formato del dominio: fecha validada y diferido como booleano.
    return rows.map((r) => ({
      donante_id: r.donante_id,
      grupo: r.grupo,
      fecha_ultima_donacion: parseCalendarDate(r.fecha_ultima_donacion),
      diferido: r.diferido === 1,
    }));
  }

  // ---------- solicitudes ----------

  /** Busca una solicitud por request_id. */
  getRequest(requestId: string): RequestRow | undefined {
    return this.db.prepare('SELECT * FROM requests WHERE request_id = ?').get(requestId) as
      | RequestRow
      | undefined;
  }

  /** Inserta una solicitud (falla si el request_id ya existe, por ser PRIMARY KEY). */
  insertRequest(r: RequestRow): void {
    this.db
      .prepare(
        `INSERT INTO requests (request_id, establecimiento_deis, paciente_id, tipo_identificador, receptor_grupo,
           componente, cantidad, fecha_hora, estado, motivo, disponibles_compatibles, creada_en, actualizada_en)
         VALUES (@request_id, @establecimiento_deis, @paciente_id, @tipo_identificador, @receptor_grupo,
           @componente, @cantidad, @fecha_hora, @estado, @motivo, @disponibles_compatibles, @creada_en, @actualizada_en)`,
      )
      .run(r);
  }

  /** Actualiza estado, motivo y (opcionalmente) el conteo de compatibles de una solicitud. */
  updateRequest(
    requestId: string,
    cambios: { estado: EstadoSolicitud; motivo: MotivoSolicitud | null; disponibles_compatibles?: number },
    at: string,
  ): void {
    this.db
      .prepare(
        // COALESCE(@disponibles, ...) deja el valor anterior si no se envió uno nuevo (null).
        `UPDATE requests
            SET estado = @estado, motivo = @motivo,
                disponibles_compatibles = COALESCE(@disponibles, disponibles_compatibles),
                actualizada_en = @at
          WHERE request_id = @requestId`,
      )
      .run({
        estado: cambios.estado,
        motivo: cambios.motivo,
        // Si no vino el conteo, se envía null para que COALESCE conserve el anterior.
        disponibles: cambios.disponibles_compatibles ?? null,
        at,
        requestId,
      });
  }

  /** Lista solicitudes (todas o de un estado), en orden de llegada. */
  listRequests(estado?: EstadoSolicitud): RequestRow[] {
    const rows = estado
      ? this.db.prepare('SELECT * FROM requests WHERE estado = ? ORDER BY creada_en, request_id').all(estado)
      : this.db.prepare('SELECT * FROM requests ORDER BY creada_en, request_id').all();
    return rows as RequestRow[];
  }
}
