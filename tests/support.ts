import { FixedClock } from '../src/clock.ts';
import type { AppContext } from '../src/application/context.ts';
import type { SolicitudInput } from '../src/application/requests.ts';
import { parseCalendarDate } from '../src/domain/calendarDate.ts';
import type { Estado, Grupo, UnidadRegistro } from '../src/domain/types.ts';
import { openDatabase } from '../src/infrastructure/db.ts';
import type { DonanteInfo } from '../src/domain/donors.ts';
import { seedDonors, seedUnits } from '../src/infrastructure/seed.ts';
import { Store } from '../src/infrastructure/store.ts';

/** Crea un contexto con base de datos en memoria y reloj fijo (por defecto 16-12 a las 10:00). */
export function crearContexto(
  unidades: readonly UnidadRegistro[] = [],
  inicio = '2026-12-16T10:00',
  donantes: readonly DonanteInfo[] = [],
): AppContext & { clock: FixedClock } {
  const store = new Store(openDatabase());
  seedUnits(store, unidades);
  seedDonors(store, donantes);
  return { store, clock: new FixedClock(inicio) };
}

/** Donante para pruebas. */
export function donante(donante_id: string, grupo: Grupo, fecha: string, diferido = false): DonanteInfo {
  return { donante_id, grupo, fecha_ultima_donacion: parseCalendarDate(fecha), diferido };
}

/** Unidad de glóbulos rojos para pruebas. */
export function gr(
  unidad_id: string,
  grupo: Grupo,
  fecha_extraccion: string,
  estado: Estado = 'disponible',
): UnidadRegistro {
  return { unidad_id, grupo, componente: 'globulos_rojos', fecha_extraccion: parseCalendarDate(fecha_extraccion), estado };
}

/** Solicitud de glóbulos rojos para pruebas. */
export function pedido(request_id: string, receptor_grupo: Grupo, cantidad = 1, extra: Partial<SolicitudInput> = {}): SolicitudInput {
  return {
    request_id,
    establecimiento_deis: 999003,
    paciente_id: 'PAC-1',
    tipo_identificador: 7,
    receptor_grupo,
    componente: 'globulos_rojos',
    cantidad,
    fecha_hora: '2026-12-16 10:00',
    ...extra,
  };
}
