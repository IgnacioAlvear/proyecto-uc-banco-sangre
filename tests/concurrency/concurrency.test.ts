import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import type { RespuestaSolicitud, SolicitudInput } from '../../src/application/requests.ts';
import { openDatabase } from '../../src/infrastructure/db.ts';
import { seedUnits } from '../../src/infrastructure/seed.ts';
import { ConcurrencyConflictError, Store } from '../../src/infrastructure/store.ts';
import { gr, pedido } from '../support.ts';

/**
 * R6 — "dos solicitudes simultáneas no pueden reservar la misma unidad".
 *
 * Dos líneas de defensa:
 *  1. Cada solicitud corre en una transacción IMMEDIATE: toma el candado de
 *     escritura al empezar, así que las solicitudes se atienden de a una.
 *  2. La reserva es un UPDATE condicional (`WHERE estado = 'disponible'`) que debe
 *     cambiar exactamente 1 fila; además, un índice único impide dos reservas
 *     activas para la misma unidad.
 */

let dir: string | undefined;
const abiertas: Store[] = [];

function baseEnArchivo(): string {
  dir = mkdtempSync(join(tmpdir(), 'banco-concurrencia-'));
  return join(dir, 'banco.db');
}

function conectar(file: string): Store {
  const store = new Store(openDatabase(file));
  abiertas.push(store);
  return store;
}

afterEach(() => {
  for (const s of abiertas.splice(0)) s.db.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

type Mensaje = { tipo: 'ok'; respuesta: RespuestaSolicitud } | { tipo: 'error'; error: string };
type MensajeHilo = Mensaje | { tipo: 'listo' };

/** Lanza un hilo por solicitud, espera a que todos estén listos y los suelta a la vez. */
async function enParalelo(dbFile: string, inputs: SolicitudInput[]): Promise<Mensaje[]> {
  const signal = new SharedArrayBuffer(4);
  const partida = new Int32Array(signal);
  const listos: Promise<void>[] = [];
  const resultados: Promise<Mensaje>[] = [];

  for (const input of inputs) {
    const worker = new Worker(new URL('./solicitarWorker.ts', import.meta.url), {
      workerData: { dbFile, input, signal },
    });
    let marcarListo!: () => void;
    listos.push(new Promise((r) => (marcarListo = r)));
    resultados.push(
      new Promise((resolve, reject) => {
        worker.on('message', (m: MensajeHilo) => {
          if (m.tipo === 'listo') marcarListo();
          else resolve(m);
        });
        worker.on('error', reject);
      }),
    );
  }

  await Promise.all(listos);
  Atomics.store(partida, 0, 1);
  Atomics.notify(partida, 0); // ¡partida!
  return Promise.all(resultados);
}

describe('concurrencia (R6)', () => {
  it('dos conexiones ven la misma unidad libre: solo la primera puede reservarla', () => {
    const file = baseEnArchivo();
    const a = conectar(file);
    seedUnits(a, [gr('U-1', 'O-', '2026-12-10')]);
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
    const seed = conectar(file);
    seedUnits(seed, [gr('U-1', 'O-', '2026-12-10'), gr('U-2', 'O-', '2026-12-11'), gr('U-3', 'O-', '2026-12-12')]);

    const inputs = Array.from({ length: 8 }, (_, i) => pedido(`REQ-C${i}`, 'O-', 1, { paciente_id: `PAC-${i}` }));
    const mensajes = await enParalelo(file, inputs);

    expect(mensajes.filter((m) => m.tipo === 'error')).toEqual([]);
    const respuestas = mensajes.flatMap((m) => (m.tipo === 'ok' ? [m.respuesta] : []));
    const reservadas = respuestas.filter((r) => r.resultado === 'reservada');
    expect(reservadas).toHaveLength(3);
    expect(respuestas.filter((r) => r.estado === 'en_espera')).toHaveLength(5);
    expect(new Set(reservadas.flatMap((r) => r.unidades))).toEqual(new Set(['U-1', 'U-2', 'U-3']));

    const check = conectar(file);
    expect(check.activeReservations()).toHaveLength(3);
    expect(check.listUnits(['reservada'])).toHaveLength(3);
  });

  it('el mismo request_id enviado 4 veces a la vez: una sola solicitud y una sola reserva', async () => {
    const file = baseEnArchivo();
    const seed = conectar(file);
    seedUnits(seed, [gr('U-1', 'O+', '2026-12-10'), gr('U-2', 'O+', '2026-12-11')]);

    const mensajes = await enParalelo(file, Array.from({ length: 4 }, () => pedido('REQ-DUP', 'O+')));

    expect(mensajes.filter((m) => m.tipo === 'error')).toEqual([]);
    const respuestas = mensajes.flatMap((m) => (m.tipo === 'ok' ? [m.respuesta] : []));
    expect(respuestas.filter((r) => !r.repetida)).toHaveLength(1);
    expect(respuestas.filter((r) => r.repetida)).toHaveLength(3);

    const check = conectar(file);
    expect(check.listRequests()).toHaveLength(1);
    expect(check.reservationsForRequest('REQ-DUP')).toHaveLength(1);
    expect(check.listUnits(['reservada'])).toHaveLength(1);
  });
});
