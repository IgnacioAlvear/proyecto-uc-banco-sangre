// Solo tipos: el reloj y el repositorio de datos.
import type { Clock } from '../clock.ts';
import type { Store } from '../infrastructure/store.ts';

/** Lo que necesita cada caso de uso: dónde guardar y qué hora es. */
export interface AppContext {
  // Acceso a la base de datos (unidades, solicitudes, reservas, donantes).
  store: Store;
  // Reloj inyectado: en pruebas y demo es fijo; en producción, el del sistema.
  clock: Clock;
}
