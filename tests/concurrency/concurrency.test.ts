// Utilidades de archivos (la prueba usa un archivo SQLite real en una carpeta temporal).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Hilos de ejecución reales en paralelo.
import { Worker } from 'node:worker_threads';
// Funciones de Vitest.
import { afterEach, describe, expect, it } from 'vitest';
import type { RespuestaSolicitud, SolicitudInput } from '../../src/application/requests.ts';
import { openDatabase } from '../../src/infrastructure/db.ts';
import { seedUnits } from '../../src/infrastructure/seed.ts';
import { ConcurrencyConflictError, Store } from '../../src/infrastructure/store.ts';
// Fábricas de unidades y pedidos.
import { gr, pedido } from '../support.ts';

/**
 * R6 — "dos solicitudes simultáneas no pueden reservar la misma unidad".
 *
 * Dos líneas de protección:
 *  1. Cada solicitud corre en una transacción IMMEDIATE: toma el candado de
 *     escritura al empezar, así que las solicitudes se atienden de a una.
 *  2. La reserva es un UPDATE condicional (`WHERE estado = 'disponible'`) que debe
 *     cambiar exactamente 1 fila; además, un índice único impide dos reservas
 *     activas para la misma unidad.
 */

// Carpeta temporal de la prueba actual.
let dir: string | undefined;
// Conexiones abiertas, para cerrarlas al terminar.
const abiertas: Store[] = [];

/** Crea una carpeta temporal y devuelve la ruta del archivo de base de datos dentro de ella. */
function baseEnArchivo(): string {
  dir = mkdtempSync(join(tmpdir(), 'banco-concurrencia-'));
  return join(dir, 'banco.db');
}

/** Abre una conexión nueva al archivo y la anota para cerrarla después. */
function conectar(file: string): Store {
  const store = new Store(openDatabase(file));
  abiertas.push(store);
  return store;
}

// Después de cada prueba: se cierran las conexiones y se borra la carpeta temporal.
afterEach(() => {
  // splice(0) vacía la lista y devuelve lo que tenía.
  for (const s of abiertas.splice(0)) s.db.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

// Mensajes que manda cada hilo al terminar: su respuesta o su error.
type Mensaje = { tipo: 'ok'; respuesta: RespuestaSolicitud } | { tipo: 'error'; error: string };
// Además, el aviso de "listo" antes de partir.
type MensajeHilo = Mensaje | { tipo: 'listo' };

/** Lanza un hilo por solicitud, espera a que todos estén listos y los suelta a la vez. */
async function enParalelo(dbFile: string, inputs: SolicitudInput[]): Promise<Mensaje[]> {
  // 4 bytes de memoria compartida entre todos los hilos: la "bandera" de partida.
  const signal = new SharedArrayBuffer(4);
  const partida = new Int32Array(signal);
  // Promesas que se cumplen cuando cada hilo avisa "listo".
  const listos: Promise<void>[] = [];
  // Promesas que se cumplen con el resultado de cada hilo.
  const resultados: Promise<Mensaje>[] = [];

  for (const input of inputs) {
    // Se crea un hilo que ejecuta solicitarWorker.ts con sus datos.
    const worker = new Worker(new URL('./solicitarWorker.ts', import.meta.url), {
      workerData: { dbFile, input, signal },
    });
    // Función que marca este hilo como listo (se asigna dentro de la promesa).
    let marcarListo!: () => void;
    listos.push(new Promise((r) => (marcarListo = r)));
    resultados.push(
      new Promise((resolve, reject) => {
        worker.on('message', (m: MensajeHilo) => {
          // El primer mensaje es "listo"; el segundo, el resultado.
          if (m.tipo === 'listo') marcarListo();
          else resolve(m);
        });
        // Si el hilo se cae, la promesa falla.
        worker.on('error', reject);
      }),
    );
  }

  // Se espera a que todos los hilos estén listos.
  await Promise.all(listos);
  // Se levanta la bandera...
  Atomics.store(partida, 0, 1);
  Atomics.notify(partida, 0); // ¡partida!
  // ...y se espera el resultado de todos.
  return Promise.all(resultados);
}

describe('concurrencia (R6)', () => {
  it('dos conexiones ven la misma unidad libre: solo la primera puede reservarla', () => {
    const file = baseEnArchivo();
    // Conexión A carga una unidad.
    const a = conectar(file);
    seedUnits(a, [gr('U-1', 'O-', '2026-12-10')]);
    // Conexión B al mismo archivo.
    const b = conectar(file);

    // Ambas "leen" que la unidad está disponible...
    expect(a.getUnit('U-1')?.estado).toBe('disponible');
    expect(b.getUnit('U-1')?.estado).toBe('disponible');

    // ...A la reserva primero; el UPDATE condicional de B no encuentra la fila en 'disponible'.
    a.changeUnitState('U-1', 'disponible', 'reservada', 'prueba', null, 'x');
    expect(() => b.changeUnitState('U-1', 'disponible', 'reservada', 'prueba', null, 'x')).toThrow(
      ConcurrencyConflictError,
    );
  });

  it('8 solicitudes simultáneas (hilos en paralelo) por 3 unidades: exactamente 3 reservan, sin repetir unidad', async () => {
    const file = baseEnArchivo();
    // Base con 3 unidades O-.
    const seed = conectar(file);
    seedUnits(seed, [gr('U-1', 'O-', '2026-12-10'), gr('U-2', 'O-', '2026-12-11'), gr('U-3', 'O-', '2026-12-12')]);

    // 8 solicitudes distintas de 1 unidad O- (cada una con su paciente).
    const inputs = Array.from({ length: 8 }, (_, i) => pedido(`REQ-C${i}`, 'O-', 1, { paciente_id: `PAC-${i}` }));
    // Se lanzan todas a la vez.
    const mensajes = await enParalelo(file, inputs);

    // Ningún hilo falló (por ejemplo, con "database is locked").
    expect(mensajes.filter((m) => m.tipo === 'error')).toEqual([]);
    // Respuestas de los hilos.
    const respuestas = mensajes.flatMap((m) => (m.tipo === 'ok' ? [m.respuesta] : []));
    // Exactamente 3 reservaron y 5 quedaron en espera.
    const reservadas = respuestas.filter((r) => r.resultado === 'reservada');
    expect(reservadas).toHaveLength(3);
    expect(respuestas.filter((r) => r.estado === 'en_espera')).toHaveLength(5);
    // Las 3 reservadas tomaron las 3 unidades distintas.
    expect(new Set(reservadas.flatMap((r) => r.unidades))).toEqual(new Set(['U-1', 'U-2', 'U-3']));

    // Con una conexión nueva se confirma lo que quedó guardado.
    const check = conectar(file);
    expect(check.activeReservations()).toHaveLength(3);
    expect(check.listUnits(['reservada'])).toHaveLength(3);
  });

  it('el mismo request_id enviado 4 veces a la vez: una sola solicitud y una sola reserva', async () => {
    const file = baseEnArchivo();
    const seed = conectar(file);
    seedUnits(seed, [gr('U-1', 'O+', '2026-12-10'), gr('U-2', 'O+', '2026-12-11')]);

    // 4 hilos envían la MISMA solicitud a la vez.
    const mensajes = await enParalelo(file, Array.from({ length: 4 }, () => pedido('REQ-DUP', 'O+')));

    expect(mensajes.filter((m) => m.tipo === 'error')).toEqual([]);
    const respuestas = mensajes.flatMap((m) => (m.tipo === 'ok' ? [m.respuesta] : []));
    // Una la crea; las otras 3 se reconocen como repetidas.
    expect(respuestas.filter((r) => !r.repetida)).toHaveLength(1);
    expect(respuestas.filter((r) => r.repetida)).toHaveLength(3);

    // En la base: una solicitud, una reserva y una unidad reservada.
    const check = conectar(file);
    expect(check.listRequests()).toHaveLength(1);
    expect(check.reservationsForRequest('REQ-DUP')).toHaveLength(1);
    expect(check.listUnits(['reservada'])).toHaveLength(1);
  });
});
