import type { Clock } from '../clock.ts';
import type { Store } from '../infrastructure/store.ts';

/** Lo que necesita cada caso de uso: dónde guardar y qué hora es. */
export interface AppContext {
  store: Store;
  clock: Clock;
}
