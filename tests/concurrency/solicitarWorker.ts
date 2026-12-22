/**
 * Hilo de trabajo para la prueba de concurrencia. Cada hilo abre SU PROPIA
 * conexión a la misma base de datos (como dos servidores distintos), espera la
 * señal de partida y envía una solicitud al mismo tiempo que los demás.
 */
// parentPort: canal para hablar con el hilo principal. workerData: datos que el principal le pasó.
import { parentPort, workerData } from 'node:worker_threads';
// Caso de uso que se ejecuta en paralelo.
import { solicitar, type SolicitudInput } from '../../src/application/requests.ts';
import { FixedClock } from '../../src/clock.ts';
import { openDatabase } from '../../src/infrastructure/db.ts';
import { Store } from '../../src/infrastructure/store.ts';

// Ruta del archivo SQLite, solicitud a enviar y memoria compartida para la señal de partida.
const { dbFile, input, signal } = workerData as { dbFile: string; input: SolicitudInput; signal: SharedArrayBuffer };

// Conexión propia de este hilo al mismo archivo.
const store = new Store(openDatabase(dbFile));
// Vista numérica de la memoria compartida (posición 0 = 0 mientras no haya partida).
const partida = new Int32Array(signal);

// Avisa al hilo principal que este hilo está listo.
parentPort!.postMessage({ tipo: 'listo' });
Atomics.wait(partida, 0, 0); // espera hasta que el hilo principal dé la señal

try {
  // Envía la solicitud (todos los hilos usan la misma hora).
  const respuesta = solicitar({ store, clock: new FixedClock('2026-12-16T10:00') }, input);
  // Devuelve la respuesta al hilo principal.
  parentPort!.postMessage({ tipo: 'ok', respuesta });
} catch (e) {
  // Si algo falló, se informa el error como texto.
  parentPort!.postMessage({ tipo: 'error', error: String(e) });
} finally {
  // Siempre se cierra la conexión.
  store.db.close();
}
