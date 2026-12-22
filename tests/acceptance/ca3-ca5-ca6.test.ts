import { describe, expect, it } from 'vitest';
import { solicitar } from '../../src/application/requests.ts';
import { addDays, parseCalendarDate } from '../../src/domain/calendarDate.ts';
import { crearContexto, gr, pedido } from '../support.ts';
import { ejemplos } from './helpers.ts';

/**
 * Criterios de aceptación que necesitan la base de datos y los casos de uso:
 * CA3 de punta a punta, CA5 (idempotencia) y CA6 (unidad vencida).
 */

/** Fecha de extracción que da el vencimiento indicado (glóbulos rojos, 42 días). */
const extraidaParaVencer = (vence: string) => addDays(parseCalendarDate(vence), -42);

describe('Criterios de aceptación — reservas', () => {
  it('CA3 (de punta a punta): receptor A- con solo O+ y A+ → "rechazada: sin unidades compatibles"', () => {
    const { receptor, unidades, esperado } = ejemplos.CA3;
    const ctx = crearContexto(unidades.map((u) => gr(u.unidad_id, u.grupo, extraidaParaVencer(u.vence))));

    const r = solicitar(ctx, pedido('REQ-CA3', receptor));

    expect(`${r.resultado}: ${r.mensaje}`.startsWith(esperado)).toBe(true);
    expect(r.estado).toBe('en_espera'); // queda en la cola del encargado (decisión 3)
    expect(r.motivo).toBe('sin_unidades_compatibles');
    expect(ctx.store.listUnits(['reservada'])).toEqual([]);
  });

  it('CA5: la misma solicitud enviada dos veces produce una sola reserva', () => {
    const { request_id, enviada_veces, esperado_reservas } = ejemplos.CA5;
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01'), gr('U-2', 'O+', '2026-12-02')]);

    const respuestas = Array.from({ length: enviada_veces }, (_, i) =>
      solicitar(ctx, pedido(request_id, 'O+', 1, { fecha_hora: `2026-12-16 10:0${i}` })),
    );

    expect(ctx.store.reservationsForRequest(request_id)).toHaveLength(esperado_reservas);
    expect(ctx.store.listRequests()).toHaveLength(1);
    expect(ctx.store.listUnits(['reservada'])).toHaveLength(1);
    expect(respuestas.map((r) => r.repetida)).toEqual([false, true]);
    expect(respuestas[1]?.unidades).toEqual(respuestas[0]?.unidades); // devuelve el resultado original
  });

  it('CA6: intentar reservar una unidad vencida → se rechaza y la unidad queda descartada', () => {
    const { unidad, esperado } = ejemplos.CA6;
    const ctx = crearContexto([unidad]);

    const r = solicitar(ctx, pedido('REQ-CA6', unidad.grupo));

    expect(r.resultado).toBe('rechazada');
    expect(r.unidades).toEqual([]);
    expect(ctx.store.getUnit(unidad.unidad_id)?.estado).toBe('descartada');
    expect(esperado).toContain('2026-12-13');
    const ultimo = ctx.store.stateLog(unidad.unidad_id).at(-1);
    expect(ultimo).toMatchObject({ estado_anterior: 'disponible', estado_nuevo: 'descartada' });
    expect(ultimo?.motivo).toContain('vencida el 2026-12-13');
  });
});
