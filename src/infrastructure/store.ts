import { parseCalendarDate } from '../domain/calendarDate.ts';
import type { DonanteInfo } from '../domain/donors.ts';
import type { Estado, Grupo, Componente, UnidadInventario, UnidadRegistro } from '../domain/types.ts';
import { transition } from '../domain/unitState.ts';
import type { Db } from './db.ts';

/**
 * Repositorio: todo el SQL vive aquí. La capa de aplicación pide cosas
 * ("cambia el estado de esta unidad") sin escribir SQL.
 */

export type EstadoSolicitud =
  | 'reservada'
  | 'reservada_parcial'
  | 'en_espera'
  | 'cancelada'
  | 'rechazada'
  | 'expirada';

export type MotivoSolicitud = 'faltan_unidades' | 'sin_unidades_compatibles' | 'componente_no_soportado';

export type OrigenReserva = 'solicitud' | 'carga_inicial' | 'decision_encargado';
export type EstadoReserva = 'activa' | 'liberada' | 'usada' | 'descartada';

export interface UnitRow extends UnidadInventario {
  fecha_extraccion: string;
}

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
  creada_en: string;
  actualizada_en: string;
}

export interface ReservationRow {
  id: number;
  unidad_id: string;
  request_id: string | null;
  origen: OrigenReserva;
  reservada_en: string;
  vence_en: string;
  estado: EstadoReserva;
  cerrada_en: string | null;
}

export interface StateLogRow {
  id: number;
  unidad_id: string;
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

function toUnit(row: Record<string, unknown>): UnitRow {
  const r = row as unknown as UnitRow;
  return { ...r, vence: parseCalendarDate(r.vence) };
}

export class Store {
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
    return this.db.transaction(fn).immediate();
  }

  // ---------- unidades ----------

  insertUnit(u: UnidadRegistro & { vence: string }): void {
    this.db
      .prepare(
        `INSERT INTO units (unidad_id, grupo, componente, fecha_extraccion, vence, estado)
         VALUES (@unidad_id, @grupo, @componente, @fecha_extraccion, @vence, @estado)`,
      )
      .run(u);
  }

  getUnit(unidadId: string): UnitRow | undefined {
    const row = this.db.prepare('SELECT * FROM units WHERE unidad_id = ?').get(unidadId);
    return row ? toUnit(row as Record<string, unknown>) : undefined;
  }

  listUnits(estados?: readonly Estado[]): UnitRow[] {
    const rows = estados
      ? this.db
          .prepare(`SELECT * FROM units WHERE estado IN (${estados.map(() => '?').join(',')}) ORDER BY unidad_id`)
          .all(...estados)
      : this.db.prepare('SELECT * FROM units ORDER BY unidad_id').all();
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
    transition(from, to);
    const result = this.db
      .prepare('UPDATE units SET estado = ? WHERE unidad_id = ? AND estado = ?')
      .run(to, unidadId, from);
    if (result.changes !== 1) throw new ConcurrencyConflictError(unidadId, from);
    this.logState(unidadId, from, to, motivo, requestId, at);
  }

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
      .run(unidadId, from, to, motivo, requestId, at);
  }

  stateLog(unidadId?: string): StateLogRow[] {
    const rows = unidadId
      ? this.db.prepare('SELECT * FROM unit_state_log WHERE unidad_id = ? ORDER BY id').all(unidadId)
      : this.db.prepare('SELECT * FROM unit_state_log ORDER BY id').all();
    return rows as StateLogRow[];
  }

  // ---------- reservas ----------

  insertReservation(r: Omit<ReservationRow, 'id' | 'estado' | 'cerrada_en'>): void {
    this.db
      .prepare(
        `INSERT INTO reservations (unidad_id, request_id, origen, reservada_en, vence_en, estado)
         VALUES (@unidad_id, @request_id, @origen, @reservada_en, @vence_en, 'activa')`,
      )
      .run(r);
  }

  activeReservations(): ReservationRow[] {
    return this.db
      .prepare(`SELECT * FROM reservations WHERE estado = 'activa' ORDER BY id`)
      .all() as ReservationRow[];
  }

  activeReservationForUnit(unidadId: string): ReservationRow | undefined {
    return this.db
      .prepare(`SELECT * FROM reservations WHERE unidad_id = ? AND estado = 'activa'`)
      .get(unidadId) as ReservationRow | undefined;
  }

  lastReservationForUnit(unidadId: string): ReservationRow | undefined {
    return this.db
      .prepare('SELECT * FROM reservations WHERE unidad_id = ? ORDER BY id DESC LIMIT 1')
      .get(unidadId) as ReservationRow | undefined;
  }

  reservationsForRequest(requestId: string): ReservationRow[] {
    return this.db
      .prepare('SELECT * FROM reservations WHERE request_id = ? ORDER BY id')
      .all(requestId) as ReservationRow[];
  }

  closeReservation(id: number, estado: Exclude<EstadoReserva, 'activa'>, at: string): void {
    const result = this.db
      .prepare(`UPDATE reservations SET estado = ?, cerrada_en = ? WHERE id = ? AND estado = 'activa'`)
      .run(estado, at, id);
    if (result.changes !== 1) throw new Error(`La reserva ${id} ya no estaba activa`);
  }

  // ---------- donantes ----------

  insertDonor(d: DonanteInfo): void {
    this.db
      .prepare(
        `INSERT INTO donors (donante_id, grupo, fecha_ultima_donacion, diferido)
         VALUES (?, ?, ?, ?)`,
      )
      .run(d.donante_id, d.grupo, d.fecha_ultima_donacion, d.diferido ? 1 : 0);
  }

  listDonors(grupo?: Grupo): DonanteInfo[] {
    const rows = (
      grupo
        ? this.db.prepare('SELECT * FROM donors WHERE grupo = ? ORDER BY donante_id').all(grupo)
        : this.db.prepare('SELECT * FROM donors ORDER BY donante_id').all()
    ) as Array<{ donante_id: string; grupo: Grupo; fecha_ultima_donacion: string; diferido: number }>;
    return rows.map((r) => ({
      donante_id: r.donante_id,
      grupo: r.grupo,
      fecha_ultima_donacion: parseCalendarDate(r.fecha_ultima_donacion),
      diferido: r.diferido === 1,
    }));
  }

  // ---------- solicitudes ----------

  getRequest(requestId: string): RequestRow | undefined {
    return this.db.prepare('SELECT * FROM requests WHERE request_id = ?').get(requestId) as
      | RequestRow
      | undefined;
  }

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

  updateRequest(
    requestId: string,
    cambios: { estado: EstadoSolicitud; motivo: MotivoSolicitud | null; disponibles_compatibles?: number },
    at: string,
  ): void {
    this.db
      .prepare(
        `UPDATE requests
            SET estado = @estado, motivo = @motivo,
                disponibles_compatibles = COALESCE(@disponibles, disponibles_compatibles),
                actualizada_en = @at
          WHERE request_id = @requestId`,
      )
      .run({
        estado: cambios.estado,
        motivo: cambios.motivo,
        disponibles: cambios.disponibles_compatibles ?? null,
        at,
        requestId,
      });
  }

  listRequests(estado?: EstadoSolicitud): RequestRow[] {
    const rows = estado
      ? this.db.prepare('SELECT * FROM requests WHERE estado = ? ORDER BY creada_en, request_id').all(estado)
      : this.db.prepare('SELECT * FROM requests ORDER BY creada_en, request_id').all();
    return rows as RequestRow[];
  }
}
