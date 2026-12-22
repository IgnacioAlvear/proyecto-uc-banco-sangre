import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/api/app.ts';
import { FixedClock } from '../../src/clock.ts';
import { openDatabase } from '../../src/infrastructure/db.ts';
import { loadAllDocs } from '../../src/infrastructure/loaders/loadDocs.ts';
import { seedDonors, seedUnits } from '../../src/infrastructure/seed.ts';
import { Store } from '../../src/infrastructure/store.ts';
import { pedido } from '../support.ts';

/** Pruebas de la API HTTP con los datos reales de docs/, sin abrir un puerto (app.inject). */
const data = loadAllDocs();
let app: FastifyInstance;
let clock: FixedClock;

beforeEach(async () => {
  const store = new Store(openDatabase());
  seedUnits(store, data.unidades);
  seedDonors(store, data.donantes);
  clock = new FixedClock('2026-12-16T08:00');
  app = await buildApp({
    ctx: { store, clock },
    umbrales: data.umbrales,
    solicitudesObservadas: data.solicitudes,
    demo: { clock, solicitudes: data.solicitudes },
  });
});

afterEach(async () => {
  await app.close();
});

describe('API', () => {
  it('Swagger publica la documentación de todas las rutas', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    const paths = Object.keys(res.json().paths);
    for (const p of ['/solicitudes', '/donaciones', '/unidades/{id}/transfundir', '/alertas', '/donantes/convocar', '/demo/reloj']) {
      expect(paths).toContain(p);
    }
    expect((await app.inject({ method: 'GET', url: '/docs' })).statusCode).toBe(200);
  });

  it('POST /solicitudes: 201 al crear, 200 al repetir (R6), 409 con otros datos', async () => {
    const body = pedido('REQ-API', 'O+', 2);
    const r1 = await app.inject({ method: 'POST', url: '/solicitudes', payload: body });
    expect(r1.statusCode).toBe(201);
    expect(r1.json()).toMatchObject({ resultado: 'reservada', repetida: false });

    const r2 = await app.inject({ method: 'POST', url: '/solicitudes', payload: body });
    expect(r2.statusCode).toBe(200);
    expect(r2.json()).toMatchObject({ repetida: true, unidades: r1.json().unidades });

    const r3 = await app.inject({ method: 'POST', url: '/solicitudes', payload: { ...body, cantidad: 3 } });
    expect(r3.statusCode).toBe(409);
    expect(r3.json().error).toBe('CONFLICTO_REQUEST_ID');
  });

  it('pedido de 30 O-: rechazada con motivo y en la cola del encargado; aceptar parcial reserva lo que hay', async () => {
    const r = await app.inject({ method: 'POST', url: '/solicitudes', payload: pedido('REQ-30', 'O-', 30) });
    expect(r.json()).toMatchObject({ resultado: 'rechazada', estado: 'en_espera', motivo: 'faltan_unidades', disponibles_compatibles: 9, faltan: 21 });

    const cola = await app.inject({ method: 'GET', url: '/solicitudes/en-espera' });
    expect(cola.json().map((s: { request_id: string }) => s.request_id)).toEqual(['REQ-30']);

    const parcial = await app.inject({ method: 'POST', url: '/solicitudes/REQ-30/aceptar-parcial' });
    expect(parcial.json()).toMatchObject({ estado: 'reservada_parcial', faltan: 21 });
    expect(parcial.json().unidades).toHaveLength(9);
  });

  it('valida la entrada con Zod: 400 con el detalle de cada campo', async () => {
    const res = await app.inject({ method: 'POST', url: '/solicitudes', payload: { ...pedido('X', 'O+'), receptor_grupo: 'Z+', cantidad: 0 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().detalles.map((d: { campo: string }) => d.campo).sort()).toEqual(['cantidad', 'receptor_grupo']);
  });

  it('fecha_hora es opcional: se toma del reloj', async () => {
    const { fecha_hora: _f, ...sinFecha } = pedido('REQ-SF', 'A+');
    const res = await app.inject({ method: 'POST', url: '/solicitudes', payload: sinFecha });
    expect(res.statusCode).toBe(201);
  });

  it('donación → solicitud → transfusión, con historial de estados', async () => {
    const don = await app.inject({
      method: 'POST',
      url: '/donaciones',
      payload: { unidad_id: 'U-NUEVA', grupo: 'AB-', componente: 'globulos_rojos', fecha_extraccion: '2026-12-16' },
    });
    expect(don.statusCode).toBe(201);
    expect(don.json()).toMatchObject({ vence: '2027-01-27', estado: 'disponible' });

    const sol = await app.inject({ method: 'POST', url: '/solicitudes', payload: pedido('REQ-AB', 'AB-') });
    expect(sol.json().unidades).toEqual(['U-NUEVA']); // grupo idéntico primero (R4)

    const tr = await app.inject({ method: 'POST', url: '/unidades/U-NUEVA/transfundir' });
    expect(tr.json().estado).toBe('transfundida');

    const hist = await app.inject({ method: 'GET', url: '/unidades/U-NUEVA' });
    expect(hist.json().historial.map((h: { estado_nuevo: string }) => h.estado_nuevo)).toEqual(['disponible', 'reservada', 'transfundida']);
  });

  it('errores de negocio → código HTTP: 404, 409 y 422 (R5)', async () => {
    expect((await app.inject({ method: 'GET', url: '/unidades/NO-EXISTE' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/unidades/U-1001/transfundir' })).statusCode).toBe(409); // disponible, no reservada

    // R5: unidad AB- que vence hoy (extraída 04-11). Se reserva hoy (decisión 2) y mañana ya venció.
    await app.inject({
      method: 'POST',
      url: '/donaciones',
      payload: { unidad_id: 'U-HOY', grupo: 'AB-', componente: 'globulos_rojos', fecha_extraccion: '2026-11-04' },
    });
    const sol = await app.inject({ method: 'POST', url: '/solicitudes', payload: pedido('REQ-HOY', 'AB-') });
    expect(sol.json().unidades).toEqual(['U-HOY']);
    await app.inject({ method: 'POST', url: '/demo/reloj', payload: { avanzar_horas: 20 } }); // 17-12 04:00

    const tr = await app.inject({ method: 'POST', url: '/unidades/U-HOY/transfundir' });
    expect(tr.statusCode).toBe(422);
    expect(tr.json().error).toBe('UNIDAD_VENCIDA');
    expect((await app.inject({ method: 'GET', url: '/unidades/U-HOY' })).json().unidad.estado).toBe('descartada');

    // U-1094 venía reservada en el CSV (carga inicial): pasado el 16-12 la reserva se canceló.
    const tr2 = await app.inject({ method: 'POST', url: '/unidades/U-1094/transfundir' });
    expect(tr2.statusCode).toBe(422);
    expect(tr2.json().error).toBe('RESERVA_VENCIDA');
  });

  it('GET /unidades filtra, y acepta "O+" escrito a mano en la URL (el + llega como espacio)', async () => {
    const res = await app.inject({ method: 'GET', url: '/unidades?estado=disponible&grupo=O+' });
    expect(res.statusCode).toBe(200);
    const unidades = res.json() as Array<{ grupo: string; estado: string }>;
    expect(unidades.length).toBeGreaterThan(0);
    expect(unidades.every((u) => u.grupo === 'O+' && u.estado === 'disponible')).toBe(true);
  });

  it('GET /alertas y GET /donantes/convocar con los datos reales (R7, R8)', async () => {
    const alertas = (await app.inject({ method: 'GET', url: '/alertas' })).json();
    expect(alertas.stock.map((a: { grupo: string }) => a.grupo)).toEqual(['O-', 'A-', 'B-', 'B+', 'AB-', 'AB+']);
    expect(alertas.vencimiento).toHaveLength(14);

    const conv = (await app.inject({ method: 'GET', url: '/donantes/convocar?grupo=O-' })).json();
    expect(conv[0].donantes.map((d: { donante_id: string }) => d.donante_id)).toEqual(['D-63', 'D-49', 'D-57', 'D-10', 'D-58']);
  });

  it('GET /recomendacion-pedido: total 54 unidades al 16-12', async () => {
    const res = await app.inject({ method: 'GET', url: '/recomendacion-pedido' });
    expect(res.statusCode).toBe(200);
    expect(res.json().total_a_pedir).toBe(54);
  });

  it('demo: adelantar el reloj libera las reservas de la carga inicial (decisión 8)', async () => {
    const res = await app.inject({ method: 'POST', url: '/demo/reloj', payload: { avanzar_horas: 16 } });
    expect(res.json().ahora).toBe('2026-12-17T00:00:00.000Z');
    expect((await app.inject({ method: 'GET', url: '/unidades/U-1022' })).json().unidad.estado).toBe('disponible');
  });

  it('demo: cargar las 40 solicitudes de docs/ (5 repetidas)', async () => {
    const res = await app.inject({ method: 'POST', url: '/demo/cargar-solicitudes' });
    const filas = res.json() as Array<{ repetida?: boolean }>;
    expect(filas).toHaveLength(40);
    expect(filas.filter((f) => f.repetida)).toHaveLength(5);
  });
});
