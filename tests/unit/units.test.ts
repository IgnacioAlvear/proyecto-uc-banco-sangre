// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Error de negocio.
import { BancoError } from '../../src/application/errors.ts';
// Casos de uso que se prueban.
import { consultarSolicitud, solicitar } from '../../src/application/requests.ts';
import { consultarUnidad, descartar, registrarDonacion, transfundir } from '../../src/application/units.ts';
// Fábricas de contexto, unidades y pedidos.
import { crearContexto, gr, pedido } from '../support.ts';

/** Ejecuta `fn` y devuelve el código del BancoError que lance (o undefined si no lanza). */
const codigo = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    if (e instanceof BancoError) return e.code;
    throw e;
  }
  return undefined;
};

describe('registrarDonacion', () => {
  it('calcula el vencimiento (R1) y queda disponible, con registro del cambio', () => {
    const ctx = crearContexto();
    // Plaquetas extraídas el 12-12 → vencen el 17-12.
    const u = registrarDonacion(ctx, { unidad_id: 'U-9', grupo: 'A+', componente: 'plaquetas', fecha_extraccion: '2026-12-12' });
    expect(u).toMatchObject({ estado: 'disponible', vence: '2026-12-17' });
    // El historial tiene una sola fila: nace como disponible.
    expect(ctx.store.stateLog('U-9')).toMatchObject([{ estado_anterior: null, estado_nuevo: 'disponible', motivo: 'donación registrada' }]);
  });

  it('rechaza fecha futura, fecha inválida e id repetido', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01')]);
    // Datos base válidos; cada caso cambia un solo campo.
    const base = { unidad_id: 'U-9', grupo: 'A+', componente: 'globulos_rojos', fecha_extraccion: '2026-12-16' } as const;
    // Mañana: fecha futura.
    expect(codigo(() => registrarDonacion(ctx, { ...base, fecha_extraccion: '2026-12-17' }))).toBe('DATOS_INVALIDOS');
    // 30 de febrero: fecha imposible.
    expect(codigo(() => registrarDonacion(ctx, { ...base, fecha_extraccion: '2026-02-30' }))).toBe('DATOS_INVALIDOS');
    // U-1 ya existe.
    expect(codigo(() => registrarDonacion(ctx, { ...base, unidad_id: 'U-1' }))).toBe('YA_EXISTE');
  });

  it('una donación ya vencida se registra, pero queda descartada y nunca se reserva', () => {
    const ctx = crearContexto();
    // Extraída el 01-11: venció el 13-12.
    const u = registrarDonacion(ctx, { unidad_id: 'U-VIEJA', grupo: 'O+', componente: 'globulos_rojos', fecha_extraccion: '2026-11-01' });
    // Queda registrada como descartada, con su vencimiento.
    expect(u).toMatchObject({ estado: 'descartada', vence: '2026-12-13' });
    // El historial explica por qué nació descartada.
    expect(ctx.store.stateLog('U-VIEJA')).toMatchObject([
      { estado_anterior: null, estado_nuevo: 'descartada', motivo: 'donación registrada ya vencida (venció el 2026-12-13, R5)' },
    ]);
    // No se puede reservar: la solicitud queda sin unidades compatibles.
    expect(solicitar(ctx, pedido('REQ-1', 'O+')).motivo).toBe('sin_unidades_compatibles');
  });
});

describe('transfundir', () => {
  it('reservada → transfundida; la reserva queda "usada" y la solicitud no expira después', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));
    // Se transfunde.
    expect(transfundir(ctx, 'U-1').estado).toBe('transfundida');
    // Su reserva quedó como usada.
    expect(ctx.store.reservationsForRequest('REQ-1')[0]?.estado).toBe('usada');
    // Aunque pasen 48 h, la solicitud no expira: su unidad ya se usó.
    ctx.clock.advanceHours(48);
    expect(consultarSolicitud(ctx, 'REQ-1')).toMatchObject({ estado: 'reservada', unidades: ['U-1'] });
  });

  it('una unidad no reservada no se puede transfundir (R2)', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    // Disponible → transfundida no está permitido.
    expect(codigo(() => transfundir(ctx, 'U-1'))).toBe('TRANSICION_INVALIDA');
    // Unidad inexistente.
    expect(codigo(() => transfundir(ctx, 'NO-EXISTE'))).toBe('NO_ENCONTRADA');
  });

  it('si la reserva ya venció (24 h), no se transfunde', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));
    // Pasan 25 h: la reserva se liberó.
    ctx.clock.advanceHours(25);
    expect(codigo(() => transfundir(ctx, 'U-1'))).toBe('RESERVA_VENCIDA');
    // La unidad volvió a disponible.
    expect(ctx.store.getUnit('U-1')?.estado).toBe('disponible');
  });

  it('R5: una unidad reservada que venció no se transfunde; queda descartada', () => {
    // Extraída el 04-11 → vence el 16-12. Se reserva el 16-12 a las 10:00 (aún usable, decisión 2).
    const ctx = crearContexto([gr('U-1', 'O+', '2026-11-04')]);
    expect(solicitar(ctx, pedido('REQ-1', 'O+')).unidades).toEqual(['U-1']);
    ctx.clock.advanceHours(20); // 17-12 06:00: la reserva aún no cumple 24 h, pero la unidad ya venció
    expect(codigo(() => transfundir(ctx, 'U-1'))).toBe('UNIDAD_VENCIDA');
    expect(ctx.store.getUnit('U-1')?.estado).toBe('descartada');
    // La solicitud se quedó sin unidades: expirada.
    expect(consultarSolicitud(ctx, 'REQ-1').estado).toBe('expirada');
  });
});

describe('descartar (baja manual)', () => {
  it('desde disponible o reservada; si estaba reservada, cierra su reserva', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10'), gr('U-2', 'O+', '2026-12-11')]);
    // U-1 queda reservada.
    solicitar(ctx, pedido('REQ-1', 'O+'));
    // Se descarta la reservada: su reserva se cierra como descartada.
    expect(descartar(ctx, 'U-1', 'bolsa rota').estado).toBe('descartada');
    expect(ctx.store.reservationsForRequest('REQ-1')[0]?.estado).toBe('descartada');
    // Se descarta la disponible, y el motivo queda en el historial.
    expect(descartar(ctx, 'U-2', 'contaminación').estado).toBe('descartada');
    expect(ctx.store.stateLog('U-2').at(-1)?.motivo).toBe('baja: contaminación');
  });

  it('no se puede descartar una unidad transfundida ni volver a descartar', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10'), gr('U-2', 'O+', '2026-12-11')]);
    // U-1 se reserva y se transfunde.
    solicitar(ctx, pedido('REQ-1', 'O+'));
    transfundir(ctx, 'U-1');
    // Transfundida es final: no se puede descartar.
    expect(codigo(() => descartar(ctx, 'U-1', 'x'))).toBe('TRANSICION_INVALIDA');
    // U-2 se descarta una vez; la segunda falla.
    descartar(ctx, 'U-2', 'x');
    expect(codigo(() => descartar(ctx, 'U-2', 'x'))).toBe('TRANSICION_INVALIDA');
  });

  it('consultar una unidad vencida la descarta (vencimiento lazy)', () => {
    // Extraída el 01-11: venció el 13-12.
    const ctx = crearContexto([gr('U-1', 'O+', '2026-11-01')]);
    expect(consultarUnidad(ctx, 'U-1').estado).toBe('descartada');
  });
});
