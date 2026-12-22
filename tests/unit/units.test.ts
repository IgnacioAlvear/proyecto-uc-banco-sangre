import { describe, expect, it } from 'vitest';
import { BancoError } from '../../src/application/errors.ts';
import { consultarSolicitud, solicitar } from '../../src/application/requests.ts';
import { consultarUnidad, descartar, registrarDonacion, transfundir } from '../../src/application/units.ts';
import { crearContexto, gr, pedido } from '../support.ts';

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
    const u = registrarDonacion(ctx, { unidad_id: 'U-9', grupo: 'A+', componente: 'plaquetas', fecha_extraccion: '2026-12-12' });
    expect(u).toMatchObject({ estado: 'disponible', vence: '2026-12-17' });
    expect(ctx.store.stateLog('U-9')).toMatchObject([{ estado_anterior: null, estado_nuevo: 'disponible', motivo: 'donación registrada' }]);
  });

  it('rechaza fecha futura, fecha inválida, id repetido y unidades ya vencidas', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01')]);
    const base = { unidad_id: 'U-9', grupo: 'A+', componente: 'globulos_rojos', fecha_extraccion: '2026-12-16' } as const;
    expect(codigo(() => registrarDonacion(ctx, { ...base, fecha_extraccion: '2026-12-17' }))).toBe('DATOS_INVALIDOS');
    expect(codigo(() => registrarDonacion(ctx, { ...base, fecha_extraccion: '2026-02-30' }))).toBe('DATOS_INVALIDOS');
    expect(codigo(() => registrarDonacion(ctx, { ...base, unidad_id: 'U-1' }))).toBe('YA_EXISTE');
    expect(codigo(() => registrarDonacion(ctx, { ...base, fecha_extraccion: '2026-11-01' }))).toBe('UNIDAD_VENCIDA');
  });
});

describe('transfundir', () => {
  it('reservada → transfundida; la reserva queda "usada" y la solicitud no expira después', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));
    expect(transfundir(ctx, 'U-1').estado).toBe('transfundida');
    expect(ctx.store.reservationsForRequest('REQ-1')[0]?.estado).toBe('usada');
    ctx.clock.advanceHours(48);
    expect(consultarSolicitud(ctx, 'REQ-1')).toMatchObject({ estado: 'reservada', unidades: ['U-1'] });
  });

  it('una unidad no reservada no se puede transfundir (R2)', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    expect(codigo(() => transfundir(ctx, 'U-1'))).toBe('TRANSICION_INVALIDA');
    expect(codigo(() => transfundir(ctx, 'NO-EXISTE'))).toBe('NO_ENCONTRADA');
  });

  it('si la reserva ya venció (24 h), no se transfunde', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));
    ctx.clock.advanceHours(25);
    expect(codigo(() => transfundir(ctx, 'U-1'))).toBe('RESERVA_VENCIDA');
    expect(ctx.store.getUnit('U-1')?.estado).toBe('disponible');
  });

  it('R5: una unidad reservada que venció no se transfunde; queda descartada', () => {
    // Extraída el 04-11 → vence el 16-12. Se reserva el 16-12 a las 10:00 (aún usable, decisión 2).
    const ctx = crearContexto([gr('U-1', 'O+', '2026-11-04')]);
    expect(solicitar(ctx, pedido('REQ-1', 'O+')).unidades).toEqual(['U-1']);
    ctx.clock.advanceHours(20); // 17-12 06:00: la reserva aún no cumple 24 h, pero la unidad ya venció
    expect(codigo(() => transfundir(ctx, 'U-1'))).toBe('UNIDAD_VENCIDA');
    expect(ctx.store.getUnit('U-1')?.estado).toBe('descartada');
    expect(consultarSolicitud(ctx, 'REQ-1').estado).toBe('expirada');
  });
});

describe('descartar (baja manual)', () => {
  it('desde disponible o reservada; si estaba reservada, cierra su reserva', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10'), gr('U-2', 'O+', '2026-12-11')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));
    expect(descartar(ctx, 'U-1', 'bolsa rota').estado).toBe('descartada');
    expect(ctx.store.reservationsForRequest('REQ-1')[0]?.estado).toBe('descartada');
    expect(descartar(ctx, 'U-2', 'contaminación').estado).toBe('descartada');
    expect(ctx.store.stateLog('U-2').at(-1)?.motivo).toBe('baja: contaminación');
  });

  it('no se puede descartar una unidad transfundida ni volver a descartar', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10'), gr('U-2', 'O+', '2026-12-11')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));
    transfundir(ctx, 'U-1');
    expect(codigo(() => descartar(ctx, 'U-1', 'x'))).toBe('TRANSICION_INVALIDA');
    descartar(ctx, 'U-2', 'x');
    expect(codigo(() => descartar(ctx, 'U-2', 'x'))).toBe('TRANSICION_INVALIDA');
  });

  it('consultar una unidad vencida la descarta (vencimiento lazy)', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-11-01')]);
    expect(consultarUnidad(ctx, 'U-1').estado).toBe('descartada');
  });
});
