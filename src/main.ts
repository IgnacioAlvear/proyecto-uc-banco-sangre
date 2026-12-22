// Casos de uso que se usan en la demo.
import { solicitar, solicitudesEnEspera } from './application/requests.ts';
// Reloj fijo.
import { FixedClock } from './clock.ts';
// Base de datos, carga de docs/ y repositorio.
import { openDatabase } from './infrastructure/db.ts';
import { loadAllDocs } from './infrastructure/loaders/loadDocs.ts';
import { seedUnits } from './infrastructure/seed.ts';
import { Store } from './infrastructure/store.ts';

/**
 * Demo provisional (etapa 3): carga docs/, procesa las 40 líneas de
 * solicitudes.jsonl en orden, cada una a su hora, y muestra qué pasó.
 * En la etapa 5 se reemplaza por el servidor Fastify.
 * (Se mantiene como demo en consola: `npm run demo:consola`.)
 */
// Se leen y validan los archivos de docs/.
const data = loadAllDocs();
// Base de datos en memoria y su repositorio.
const store = new Store(openDatabase());
// Se cargan las unidades.
seedUnits(store, data.unidades);

// Resumen de lo cargado.
console.log(`Datos: ${data.unidades.length} unidades, ${data.donantes.length} donantes, ${data.solicitudes.length} líneas de solicitudes\n`);

// Se procesa cada solicitud en el orden del archivo.
for (const s of data.solicitudes) {
  // Reloj fijo a la hora de la solicitud ("2026-12-16 08:12" → "2026-12-16T08:12").
  const clock = new FixedClock(s.fecha_hora.replace(' ', 'T'));
  // Se ejecuta la solicitud.
  const r = solicitar({ store, clock }, s);
  // Marca visual según el resultado.
  const marca = r.repetida ? '↺ repetida' : r.resultado === 'reservada' ? '✔ reservada' : '✖ rechazada';
  // Una línea por solicitud; padEnd rellena con espacios para alinear columnas.
  console.log(
    `${s.fecha_hora}  ${s.request_id}  ${s.receptor_grupo.padEnd(3)} x${s.cantidad}  ${marca.padEnd(12)} ${r.mensaje}`,
  );
}

// Contexto al final del día de solicitudes, para el resumen.
const ctx = { store, clock: new FixedClock('2026-12-16T15:30') };
// Solicitudes que quedaron esperando al encargado.
const enEspera = solicitudesEnEspera(ctx);
// Cambios a "descartada" en el historial (se excluye la carga inicial, que tiene estado_anterior null).
const descartadas = store.stateLog().filter((l) => l.estado_nuevo === 'descartada' && l.estado_anterior !== null);

// Resumen final.
console.log('\nResumen');
console.log(`  Solicitudes únicas: ${store.listRequests().length}`);
console.log(`  Reservadas: ${store.listRequests('reservada').length}`);
console.log(`  En espera del encargado: ${enEspera.length} (${enEspera.map((r) => r.request_id).join(', ')})`);
console.log(`  Unidades vencidas descartadas al evaluarlas: ${descartadas.length}`);
console.log(`  Reservas activas: ${store.activeReservations().length}`);
