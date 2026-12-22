// Librería de SQLite para Node (API síncrona: cada consulta termina antes de seguir).
import Database from 'better-sqlite3';

// Alias corto para el tipo de una conexión a la base de datos.
export type Db = Database.Database;

/**
 * Esquema SQLite. Las reglas más importantes también quedan como restricciones
 * de la base de datos, para que ni siquiera un error del código pueda romperlas:
 *  - estados, grupos y componentes válidos (CHECK)
 *  - una unidad no puede tener dos reservas activas a la vez (índice único parcial)
 *  - toda reserva está ligada a una solicitud, salvo las de la carga inicial (decisión 8)
 *  - request_id único (idempotencia, R6)
 *  - el registro de cambios de estado no se puede modificar ni borrar (triggers)
 *
 * Qué hace cada bloque del SQL de abajo (los comentarios van aquí y no dentro
 * del texto SQL, para no alterar el esquema):
 *
 *  units            → una fila por bolsa de sangre. CHECK limita grupo, componente
 *                     y estado a los valores válidos. `vence` se guarda ya calculado (R1).
 *  requests         → una fila por solicitud. request_id es PRIMARY KEY: no puede
 *                     repetirse (R6). cantidad > 0. estado limitado a los 6 valores
 *                     posibles. `motivo` explica por qué quedó en espera o rechazada.
 *  reservations     → historial de reservas. Cada una apunta a una unidad y (salvo la
 *                     carga inicial) a una solicitud. El CHECK final obliga a que
 *                     "origen = carga_inicial" sea verdadero exactamente cuando no hay
 *                     request_id (decisión 8). `vence_en` es el plazo de 24 h.
 *  una_reserva_activa_por_unidad → índice único PARCIAL: solo entre reservas
 *                     'activa', no puede haber dos con la misma unidad. Es la
 *                     última barrera contra la doble reserva (R6).
 *  donors           → donantes; diferido se guarda como 0/1 (SQLite no tiene booleanos).
 *  unit_state_log   → registro de cada cambio de estado (decisión 6).
 *  triggers         → antes de cualquier UPDATE o DELETE sobre unit_state_log se
 *                     aborta con error: el historial solo admite agregar filas.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS units (
  unidad_id        TEXT PRIMARY KEY,
  grupo            TEXT NOT NULL CHECK (grupo IN ('O-','O+','A-','A+','B-','B+','AB-','AB+')),
  componente       TEXT NOT NULL CHECK (componente IN ('globulos_rojos','plaquetas','plasma')),
  fecha_extraccion TEXT NOT NULL,
  vence            TEXT NOT NULL,
  estado           TEXT NOT NULL CHECK (estado IN ('disponible','reservada','transfundida','descartada'))
);

CREATE TABLE IF NOT EXISTS requests (
  request_id              TEXT PRIMARY KEY,
  establecimiento_deis    INTEGER NOT NULL,
  paciente_id             TEXT NOT NULL,
  tipo_identificador      INTEGER NOT NULL,
  receptor_grupo          TEXT NOT NULL,
  componente              TEXT NOT NULL,
  cantidad                INTEGER NOT NULL CHECK (cantidad > 0),
  fecha_hora              TEXT NOT NULL,
  estado                  TEXT NOT NULL CHECK (estado IN
                            ('reservada','reservada_parcial','en_espera','cancelada','rechazada','expirada')),
  motivo                  TEXT,
  disponibles_compatibles INTEGER NOT NULL DEFAULT 0,
  creada_en               TEXT NOT NULL,
  actualizada_en          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reservations (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  unidad_id    TEXT NOT NULL REFERENCES units(unidad_id),
  request_id   TEXT REFERENCES requests(request_id),
  origen       TEXT NOT NULL CHECK (origen IN ('solicitud','carga_inicial','decision_encargado')),
  reservada_en TEXT NOT NULL,
  vence_en     TEXT NOT NULL,
  estado       TEXT NOT NULL CHECK (estado IN ('activa','liberada','usada','descartada')),
  cerrada_en   TEXT,
  CHECK ((origen = 'carga_inicial') = (request_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS una_reserva_activa_por_unidad
  ON reservations(unidad_id) WHERE estado = 'activa';

CREATE TABLE IF NOT EXISTS donors (
  donante_id            TEXT PRIMARY KEY,
  grupo                 TEXT NOT NULL CHECK (grupo IN ('O-','O+','A-','A+','B-','B+','AB-','AB+')),
  fecha_ultima_donacion TEXT NOT NULL,
  diferido              INTEGER NOT NULL CHECK (diferido IN (0, 1))
);

CREATE TABLE IF NOT EXISTS unit_state_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  unidad_id       TEXT NOT NULL REFERENCES units(unidad_id),
  estado_anterior TEXT,
  estado_nuevo    TEXT NOT NULL,
  motivo          TEXT NOT NULL,
  request_id      TEXT,
  ocurrido_en     TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS unit_state_log_sin_update
  BEFORE UPDATE ON unit_state_log
  BEGIN SELECT RAISE(ABORT, 'unit_state_log es solo de agregar'); END;

CREATE TRIGGER IF NOT EXISTS unit_state_log_sin_delete
  BEFORE DELETE ON unit_state_log
  BEGIN SELECT RAISE(ABORT, 'unit_state_log es solo de agregar'); END;
`;

/**
 * Abre (o crea) la base de datos. Por defecto en memoria, ideal para pruebas.
 * - WAL: permite leer mientras otro escribe.
 * - busy_timeout: si otra conexión tiene el candado, espera hasta 5 s en vez de fallar.
 */
export function openDatabase(file = ':memory:'): Db {
  // Abre el archivo (o crea una base temporal en memoria si es ':memory:').
  const db = new Database(file);
  // Modo WAL: lecturas y escritura pueden convivir.
  db.pragma('journal_mode = WAL');
  // Si la base está ocupada por otra conexión, espera hasta 5000 ms antes de dar error.
  db.pragma('busy_timeout = 5000');
  // Activa la verificación de claves foráneas (SQLite la trae apagada por defecto).
  db.pragma('foreign_keys = ON');
  // Crea las tablas, índices y triggers si no existen.
  db.exec(SCHEMA);
  // Devuelve la conexión lista para usar.
  return db;
}
