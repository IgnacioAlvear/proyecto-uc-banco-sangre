// Constructor de la aplicación Fastify.
import { buildApp } from './api/app.ts';
// Relojes disponibles: fijo (demo) y del sistema.
import { FixedClock, systemClock, type Clock } from './clock.ts';
// Apertura de la base de datos.
import { openDatabase } from './infrastructure/db.ts';
// Carga y validación de docs/.
import { loadAllDocs } from './infrastructure/loaders/loadDocs.ts';
// Carga inicial de unidades y donantes en la base.
import { seedDonors, seedUnits } from './infrastructure/seed.ts';
// Repositorio.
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
// Puerto donde escucha el servidor.
const port = Number(process.env.PORT ?? 3000);
// Se leen y validan todos los archivos de docs/ (si algo está mal, el servidor no arranca).
const data = loadAllDocs();
// Se abre la base (en memoria, o en el archivo indicado por DB_FILE) y se crea el repositorio.
const store = new Store(openDatabase(process.env.DB_FILE ?? ':memory:'));

// Si la base está vacía (primera vez), se cargan las unidades y los donantes de docs/.
if (store.listUnits().length === 0) {
  seedUnits(store, data.unidades);
  seedDonors(store, data.donantes);
}

// ---------------------------------------------------------------------------
// MODO DEMO Y CÓMO CAMBIAR EL RELOJ
//
// Por defecto el servidor parte en modo demo: "hoy" es el 16-12-2026 a las 08:00
// (la fecha de referencia de los datos) y el reloj NO avanza solo.
//
// Hay tres formas de cambiarlo:
//
//  1. Partir en otra fecha u hora: variable de entorno DEMO_INICIO ("AAAA-MM-DDTHH:mm").
//       PowerShell:  $env:DEMO_INICIO = '2026-12-17T09:30'; npm start
//
//  2. Adelantar el reloj con el servidor ya encendido: en Swagger, sección "Demo",
//     POST /demo/reloj con el cuerpo { "avanzar_horas": 24 }.
//     GET /demo/reloj muestra la fecha y hora actuales del reloj.
//     (Solo avanza; para volver atrás hay que reiniciar el servidor.)
//
//  3. Usar la fecha y hora reales del computador (sin rutas de demo):
//       PowerShell:  $env:RELOJ = 'sistema'; npm start
//
// Para volver al modo demo normal en la misma terminal, borrar las variables:
//       Remove-Item Env:RELOJ, Env:DEMO_INICIO -ErrorAction SilentlyContinue
// ---------------------------------------------------------------------------
// Modo demo salvo que se pida explícitamente el reloj del sistema.
const modoDemo = process.env.RELOJ !== 'sistema';
// Reloj de la demo, por defecto el 16-12-2026 a las 08:00 (se cambia con DEMO_INICIO).
const demoClock = new FixedClock(process.env.DEMO_INICIO ?? '2026-12-16T08:00');
// Reloj que usará la aplicación.
const clock: Clock = modoDemo ? demoClock : systemClock;

// Se construye la API con sus dependencias.
const app = await buildApp({
  ctx: { store, clock },
  umbrales: data.umbrales,
  // Demanda observada para la recomendación de pedido.
  solicitudesObservadas: data.solicitudes,
  // Las rutas de demo solo se activan en modo demo.
  demo: modoDemo ? { clock: demoClock, solicitudes: data.solicitudes } : undefined,
});

// Se empieza a escuchar solo en la máquina local (127.0.0.1).
await app.listen({ port, host: '127.0.0.1' });
// Mensajes de bienvenida en la consola.
console.log(`\nBanco de sangre listo (${modoDemo ? `modo demo, hoy = ${clock.today()}` : 'reloj del sistema'})`);
console.log(`  Swagger (probar la API): http://localhost:${port}/docs`);
console.log(`  Unidades: ${data.unidades.length} · Donantes: ${data.donantes.length}\n`);
