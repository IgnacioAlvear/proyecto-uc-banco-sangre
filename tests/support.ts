// Reloj fijo, para que "hoy" sea siempre el mismo en las pruebas.
import { FixedClock } from '../src/clock.ts';
// Tipos que se usan en las fábricas de datos de prueba.
import type { AppContext } from '../src/application/context.ts';
import type { SolicitudInput } from '../src/application/requests.ts';
// Validador de fechas.
import { parseCalendarDate } from '../src/domain/calendarDate.ts';
import type { Estado, Grupo, UnidadRegistro } from '../src/domain/types.ts';
// Base de datos y carga inicial.
import { openDatabase } from '../src/infrastructure/db.ts';
import type { DonanteInfo } from '../src/domain/donors.ts';
import { seedDonors, seedUnits } from '../src/infrastructure/seed.ts';
import { Store } from '../src/infrastructure/store.ts';

/** Crea un contexto con base de datos en memoria y reloj fijo (por defecto 16-12 a las 10:00). */
export function crearContexto(
  // Unidades con que parte la base (por defecto ninguna).
  unidades: readonly UnidadRegistro[] = [],
  // Fecha y hora iniciales del reloj.
  inicio = '2026-12-16T10:00',
  // Donantes con que parte la base (por defecto ninguno).
  donantes: readonly DonanteInfo[] = [],
): AppContext & { clock: FixedClock } {
  // Base nueva en memoria: cada prueba parte limpia y no afecta a las demás.
  const store = new Store(openDatabase());
  // Se cargan las unidades y los donantes indicados.
  seedUnits(store, unidades);
  seedDonors(store, donantes);
  // Se devuelve el contexto; el reloj es FixedClock para poder adelantarlo en la prueba.
  return { store, clock: new FixedClock(inicio) };
}

/** Donante para pruebas. */
export function donante(donante_id: string, grupo: Grupo, fecha: string, diferido = false): DonanteInfo {
  // Arma el objeto validando la fecha de la última donación.
  return { donante_id, grupo, fecha_ultima_donacion: parseCalendarDate(fecha), diferido };
}

/** Unidad de glóbulos rojos para pruebas. */
export function gr(
  unidad_id: string,
  grupo: Grupo,
  fecha_extraccion: string,
  // Por defecto, disponible.
  estado: Estado = 'disponible',
): UnidadRegistro {
  // Arma la unidad (siempre de glóbulos rojos) validando la fecha de extracción.
  return { unidad_id, grupo, componente: 'globulos_rojos', fecha_extraccion: parseCalendarDate(fecha_extraccion), estado };
}

/** Solicitud de glóbulos rojos para pruebas. */
export function pedido(request_id: string, receptor_grupo: Grupo, cantidad = 1, extra: Partial<SolicitudInput> = {}): SolicitudInput {
  return {
    request_id,
    // Valores fijos de un establecimiento y paciente de ejemplo.
    establecimiento_deis: 999003,
    paciente_id: 'PAC-1',
    tipo_identificador: 7,
    receptor_grupo,
    componente: 'globulos_rojos',
    cantidad,
    fecha_hora: '2026-12-16 10:00',
    // `extra` permite reemplazar cualquier campo (por ejemplo, componente o fecha_hora).
    ...extra,
  };
}
