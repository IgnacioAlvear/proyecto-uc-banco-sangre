import { describe, expect, it } from 'vitest';
import { solicitar } from '../../src/application/requests.ts';
import { consultarUnidad } from '../../src/application/units.ts';
import { FixedClock } from '../../src/clock.ts';
import { withExpiry } from '../../src/domain/expiry.ts';
import { loadSolicitudes, loadUnidades } from '../../src/infrastructure/loaders/loadDocs.ts';
import { CARGA_INICIAL_VENCE_EN } from '../../src/infrastructure/seed.ts';
import { crearContexto, gr } from '../support.ts';

describe('restricciones de la base de datos (segunda línea de defensa)', () => {
  it('el registro de cambios de estado no se puede modificar ni borrar', () => {
    const { store } = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    expect(() => store.db.prepare(`UPDATE unit_state_log SET motivo = 'x'`).run()).toThrow(/solo de agregar/);
    expect(() => store.db.prepare('DELETE FROM unit_state_log').run()).toThrow(/solo de agregar/);
  });

  it('una unidad no puede tener dos reservas activas', () => {
    const { store } = crearContexto([gr('U-1', 'O+', '2026-12-10', 'reservada')]);
    expect(() =>
      store.db
        .prepare(`INSERT INTO requests VALUES ('R','1','P',7,'O+','globulos_rojos',1,'x','reservada',NULL,0,'x','x')`)
        .run(),
    ).not.toThrow();
    expect(() =>
      store.insertReservation({ unidad_id: 'U-1', request_id: 'R', origen: 'solicitud', reservada_en: 'x', vence_en: 'x' }),
    ).toThrow(/UNIQUE/);
  });

  it('solo las reservas de la carga inicial pueden no tener request_id (decisión 8)', () => {
    const { store } = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    expect(() =>
      store.insertReservation({ unidad_id: 'U-1', request_id: null, origen: 'solicitud', reservada_en: 'x', vence_en: 'x' }),
    ).toThrow(/CHECK/);
  });

  it('estado inválido es rechazado por la base de datos', () => {
    const { store } = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    expect(() => store.db.prepare(`UPDATE units SET estado = 'perdida'`).run()).toThrow(/CHECK/);
  });
});

describe('carga inicial con los datos reales de docs/unidades.csv', () => {
  const unidades = loadUnidades();

  it('las 14 unidades "reservada" quedan como reservas de carga inicial, sin request_id', () => {
    const { store } = crearContexto(unidades);
    const activas = store.activeReservations();
    expect(activas).toHaveLength(14);
    expect(activas.every((r) => r.origen === 'carga_inicial' && r.request_id === null)).toBe(true);
    expect(activas.every((r) => r.vence_en === CARGA_INICIAL_VENCE_EN)).toBe(true);
  });

  it('decisión 8: al pasar el 16-12 esas reservas se cancelan y las unidades vuelven a disponible', () => {
    const ctx = crearContexto(unidades, '2026-12-16T23:59');
    consultarUnidad(ctx, 'U-1022');
    expect(ctx.store.activeReservations()).toHaveLength(14);

    ctx.clock.advanceHours(1 / 60); // 17-12 00:00
    expect(consultarUnidad(ctx, 'U-1022').estado).toBe('disponible');
    expect(ctx.store.activeReservations()).toHaveLength(0);
    expect(ctx.store.stateLog('U-1022').at(-1)?.motivo).toContain('decisión 8');
  });

  it('las vencidas marcadas "disponible" se descartan al primer uso (lazy)', () => {
    const ctx = crearContexto(unidades);
    const vencidasEnCsv = unidades
      .map(withExpiry)
      .filter((u) => u.estado === 'disponible' && u.vence < '2026-12-16')
      .map((u) => u.unidad_id);
    expect(vencidasEnCsv.length).toBeGreaterThan(0);
    consultarUnidad(ctx, 'U-1001');
    for (const id of vencidasEnCsv) expect(ctx.store.getUnit(id)?.estado).toBe('descartada');
  });
});

describe('procesar las 40 líneas de docs/solicitudes.jsonl', () => {
  it('35 solicitudes únicas, 5 repetidas sin efecto y ninguna unidad reservada dos veces', () => {
    const ctx = crearContexto(loadUnidades());
    const respuestas = loadSolicitudes().map((s) =>
      solicitar({ store: ctx.store, clock: new FixedClock(s.fecha_hora.replace(' ', 'T')) }, s),
    );

    expect(ctx.store.listRequests()).toHaveLength(35);
    expect(respuestas.filter((r) => r.repetida)).toHaveLength(5);

    const reservadas = respuestas.filter((r) => !r.repetida && r.resultado === 'reservada').flatMap((r) => r.unidades);
    expect(new Set(reservadas).size).toBe(reservadas.length);

    // Cada repetida devuelve lo mismo que la original.
    for (const r of respuestas.filter((x) => x.repetida)) {
      const original = respuestas.find((x) => x.request_id === r.request_id && !x.repetida);
      expect(r.unidades).toEqual(original?.unidades);
    }
    // Toda reserva activa está ligada a una solicitud o es de la carga inicial.
    for (const res of ctx.store.activeReservations()) {
      expect(res.request_id !== null || res.origen === 'carga_inicial').toBe(true);
    }
  });
});
