// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Caso de uso que se prueba.
import { solicitar } from '../../src/application/requests.ts';
// Utilidades de fecha.
import { addDays, parseCalendarDate } from '../../src/domain/calendarDate.ts';
// Fábricas de contexto, unidades y pedidos.
import { crearContexto, gr, pedido } from '../support.ts';
// Casos oficiales.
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
    // Se cargan las unidades del caso en una base nueva.
    const ctx = crearContexto(unidades.map((u) => gr(u.unidad_id, u.grupo, extraidaParaVencer(u.vence))));

    // Se hace la solicitud.
    const r = solicitar(ctx, pedido('REQ-CA3', receptor));

    // "resultado: mensaje" debe empezar con el texto oficial esperado.
    expect(`${r.resultado}: ${r.mensaje}`.startsWith(esperado)).toBe(true);
    expect(r.estado).toBe('en_espera'); // queda en la cola del encargado (decisión 3)
    expect(r.motivo).toBe('sin_unidades_compatibles');
    // No se reservó ninguna unidad.
    expect(ctx.store.listUnits(['reservada'])).toEqual([]);
  });

  it('CA5: la misma solicitud enviada dos veces produce una sola reserva', () => {
    const { request_id, enviada_veces, esperado_reservas } = ejemplos.CA5;
    // Dos unidades O+ disponibles.
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01'), gr('U-2', 'O+', '2026-12-02')]);

    // Se envía la misma solicitud N veces (cambia solo la hora, como un reintento real).
    const respuestas = Array.from({ length: enviada_veces }, (_, i) =>
      solicitar(ctx, pedido(request_id, 'O+', 1, { fecha_hora: `2026-12-16 10:0${i}` })),
    );

    // Una sola reserva, una sola solicitud y una sola unidad reservada.
    expect(ctx.store.reservationsForRequest(request_id)).toHaveLength(esperado_reservas);
    expect(ctx.store.listRequests()).toHaveLength(1);
    expect(ctx.store.listUnits(['reservada'])).toHaveLength(1);
    // La primera es nueva y la segunda se reconoce como repetida.
    expect(respuestas.map((r) => r.repetida)).toEqual([false, true]);
    expect(respuestas[1]?.unidades).toEqual(respuestas[0]?.unidades); // devuelve el resultado original
  });

  it('CA6: intentar reservar una unidad vencida → se rechaza y la unidad queda descartada', () => {
    const { unidad, esperado } = ejemplos.CA6;
    // Base con solo la unidad vencida.
    const ctx = crearContexto([unidad]);

    // Se pide una unidad de su grupo.
    const r = solicitar(ctx, pedido('REQ-CA6', unidad.grupo));

    // Se rechaza sin unidades.
    expect(r.resultado).toBe('rechazada');
    expect(r.unidades).toEqual([]);
    // La unidad quedó descartada.
    expect(ctx.store.getUnit(unidad.unidad_id)?.estado).toBe('descartada');
    // El texto oficial menciona su fecha de vencimiento.
    expect(esperado).toContain('2026-12-13');
    // El último cambio en el historial es disponible → descartada, con el motivo del vencimiento.
    const ultimo = ctx.store.stateLog(unidad.unidad_id).at(-1);
    expect(ultimo).toMatchObject({ estado_anterior: 'disponible', estado_nuevo: 'descartada' });
    expect(ultimo?.motivo).toContain('vencida el 2026-12-13');
  });
});
