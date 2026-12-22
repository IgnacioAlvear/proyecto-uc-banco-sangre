/**
 * Hilo de trabajo para la prueba de concurrencia. Cada hilo abre SU PROPIA
 * conexión a la misma base de datos (como dos servidores distintos), espera la
 * señal de partida y envía una solicitud al mismo tiempo que los demás.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { solicitar, type SolicitudInput } from '../../src/application/requests.ts';
import { FixedClock } from '../../src/clock.ts';
import { openDatabase } from '../../src/infrastructure/db.ts';
import { Store } from '../../src/infrastructure/store.ts';

const { dbFile, input, signal } = workerData as { dbFile: string; input: SolicitudInput; signal: SharedArrayBuffer };

const store = new Store(openDatabase(dbFile));
const partida = new Int32Array(signal);

parentPort!.postMessage({ tipo: 'listo' });
Atomics.wait(partida, 0, 0); // espera hasta que el hilo principal dé la señal

try {
  const respuesta = solicitar({ store, clock: new FixedClock('2026-12-16T10:00') }, input);
  parentPort!.postMessage({ tipo: 'ok', respuesta });
} catch (e) {
  parentPort!.postMessage({ tipo: 'error', error: String(e) });
} finally {
  store.db.close();
}
