import { REFERENCE_DATE } from '../clock.ts';
import { addDays } from '../domain/calendarDate.ts';
import { expiryDate } from '../domain/expiry.ts';
import type { DonanteInfo } from '../domain/donors.ts';
import type { UnidadRegistro } from '../domain/types.ts';
import type { Store } from './store.ts';

/** Carga los donantes de docs/donantes.csv. */
export function seedDonors(store: Store, donantes: readonly DonanteInfo[]): void {
  store.transaction(() => {
    for (const d of donantes) store.insertDonor(d);
  });
}

/** Inicio y fin del día de referencia (16-12-2026), como instantes. */
export const CARGA_INICIAL_EN = `${REFERENCE_DATE}T00:00:00.000Z`;
export const CARGA_INICIAL_VENCE_EN = `${addDays(REFERENCE_DATE, 1)}T00:00:00.000Z`;

/**
 * Carga las unidades de docs/unidades.csv en la base de datos, tal como vienen.
 *
 * - Las vencidas marcadas "disponible" NO se corrigen aquí: se descartan cuando
 *   el sistema las evalúa (vencimiento lazy, R5), igual que pasaría en la vida real.
 * - Decisión 8: las unidades "reservada" no traen ID de solicitud ni hora, así que
 *   se registran como reservas de origen "carga_inicial" del 16-12, que se
 *   cancelan al pasar ese día.
 */
export function seedUnits(store: Store, unidades: readonly UnidadRegistro[]): void {
  store.transaction(() => {
    for (const u of unidades) {
      store.insertUnit({ ...u, vence: expiryDate(u.componente, u.fecha_extraccion) });
      store.logState(u.unidad_id, null, u.estado, 'carga inicial desde docs/unidades.csv', null, CARGA_INICIAL_EN);
      if (u.estado === 'reservada') {
        store.insertReservation({
          unidad_id: u.unidad_id,
          request_id: null,
          origen: 'carga_inicial',
          reservada_en: CARGA_INICIAL_EN,
          vence_en: CARGA_INICIAL_VENCE_EN,
        });
      }
    }
  });
}
