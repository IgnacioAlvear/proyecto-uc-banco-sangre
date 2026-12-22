import { solicitar, solicitudesEnEspera } from './application/requests.ts';
import { FixedClock } from './clock.ts';
import { openDatabase } from './infrastructure/db.ts';
import { loadAllDocs } from './infrastructure/loaders/loadDocs.ts';
import { seedUnits } from './infrastructure/seed.ts';
import { Store } from './infrastructure/store.ts';

/**
 * Demo provisional (etapa 3): carga docs/, procesa las 40 líneas de
 * solicitudes.jsonl en orden, cada una a su hora, y muestra qué pasó.
 * En la etapa 5 se reemplaza por el servidor Fastify.
 */
const data = loadAllDocs();
const store = new Store(openDatabase());
seedUnits(store, data.unidades);

console.log(`Datos: ${data.unidades.length} unidades, ${data.donantes.length} donantes, ${data.solicitudes.length} líneas de solicitudes\n`);

for (const s of data.solicitudes) {
  const clock = new FixedClock(s.fecha_hora.replace(' ', 'T'));
  const r = solicitar({ store, clock }, s);
  const marca = r.repetida ? '↺ repetida' : r.resultado === 'reservada' ? '✔ reservada' : '✖ rechazada';
  console.log(
    `${s.fecha_hora}  ${s.request_id}  ${s.receptor_grupo.padEnd(3)} x${s.cantidad}  ${marca.padEnd(12)} ${r.mensaje}`,
  );
}

const ctx = { store, clock: new FixedClock('2026-12-16T15:30') };
const enEspera = solicitudesEnEspera(ctx);
const descartadas = store.stateLog().filter((l) => l.estado_nuevo === 'descartada' && l.estado_anterior !== null);

console.log('\nResumen');
console.log(`  Solicitudes únicas: ${store.listRequests().length}`);
console.log(`  Reservadas: ${store.listRequests('reservada').length}`);
console.log(`  En espera del encargado: ${enEspera.length} (${enEspera.map((r) => r.request_id).join(', ')})`);
console.log(`  Unidades vencidas descartadas al evaluarlas: ${descartadas.length}`);
console.log(`  Reservas activas: ${store.activeReservations().length}`);
