import { buildApp } from './api/app.ts';
import { FixedClock, systemClock, type Clock } from './clock.ts';
import { openDatabase } from './infrastructure/db.ts';
import { loadAllDocs } from './infrastructure/loaders/loadDocs.ts';
import { seedDonors, seedUnits } from './infrastructure/seed.ts';
import { Store } from './infrastructure/store.ts';

/**
 * Levanta la API.
 *
 * Variables de entorno (todas opcionales):
 *  - PORT: puerto (por defecto 3000)
 *  - DB_FILE: archivo SQLite (por defecto en memoria: cada reinicio parte de docs/)
 *  - RELOJ=sistema: usa la fecha real; si no, modo demo con hoy = 16-12-2026
 *  - DEMO_INICIO: inicio del reloj de demo, "AAAA-MM-DDTHH:mm" (por defecto 2026-12-16T08:00)
 */
const port = Number(process.env.PORT ?? 3000);
const data = loadAllDocs();
const store = new Store(openDatabase(process.env.DB_FILE ?? ':memory:'));

if (store.listUnits().length === 0) {
  seedUnits(store, data.unidades);
  seedDonors(store, data.donantes);
}

const modoDemo = process.env.RELOJ !== 'sistema';
const demoClock = new FixedClock(process.env.DEMO_INICIO ?? '2026-12-16T08:00');
const clock: Clock = modoDemo ? demoClock : systemClock;

const app = await buildApp({
  ctx: { store, clock },
  umbrales: data.umbrales,
  solicitudesObservadas: data.solicitudes,
  demo: modoDemo ? { clock: demoClock, solicitudes: data.solicitudes } : undefined,
});

await app.listen({ port, host: '127.0.0.1' });
console.log(`\nBanco de sangre listo (${modoDemo ? `modo demo, hoy = ${clock.today()}` : 'reloj del sistema'})`);
console.log(`  Swagger (probar la API): http://localhost:${port}/docs`);
console.log(`  Unidades: ${data.unidades.length} · Donantes: ${data.donantes.length}\n`);
