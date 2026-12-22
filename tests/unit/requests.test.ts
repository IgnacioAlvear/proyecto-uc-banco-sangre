// Funciones de Vitest (vi permite espiar y reemplazar funciones).
import { describe, expect, it, vi } from 'vitest';
// Error de negocio.
import { BancoError } from '../../src/application/errors.ts';
// Casos de uso de solicitudes que se prueban.
import {
  aceptarParcial,
  cancelar,
  consultarSolicitud,
  reintentar,
  solicitar,
  solicitudesEnEspera,
} from '../../src/application/requests.ts';
import { registrarDonacion } from '../../src/application/units.ts';
// Fábricas de contexto, unidades y pedidos.
import { crearContexto, gr, pedido } from '../support.ts';

/** Ejecuta `fn` y devuelve el código del BancoError que lance (o undefined si no lanza). */
const codigo = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    // Si es un error de negocio, se devuelve su código.
    if (e instanceof BancoError) return e.code;
    // Cualquier otro error se relanza (haría fallar la prueba).
    throw e;
  }
  // No lanzó nada.
  return undefined;
};

describe('solicitar', () => {
  it('reserva todas las unidades cuando alcanzan, en orden de preferencia (R4)', () => {
    // Una O- y dos A+.
    const ctx = crearContexto([
      gr('U-O-', 'O-', '2026-11-20'),
      gr('U-A1', 'A+', '2026-12-01'),
      gr('U-A2', 'A+', '2026-11-25'),
    ]);
    // Receptor A+ pide 2.
    const r = solicitar(ctx, pedido('REQ-1', 'A+', 2));
    expect(r).toMatchObject({ resultado: 'reservada', estado: 'reservada', faltan: 0, repetida: false });
    expect(r.unidades).toEqual(['U-A2', 'U-A1']); // idénticas primero, la que vence antes primero; O- se cuida
    // La O- sigue disponible.
    expect(ctx.store.getUnit('U-O-')?.estado).toBe('disponible');
    // Se crearon dos reservas de origen "solicitud".
    const reservas = ctx.store.reservationsForRequest('REQ-1');
    expect(reservas.map((x) => x.origen)).toEqual(['solicitud', 'solicitud']);
    expect(reservas[0]?.vence_en).toBe('2026-12-17T10:00:00.000Z'); // 24 h después
  });

  it('desempate por orden de registro: con igual grupo y vencimiento, se reserva la registrada primero', () => {
    // Dos O+ que vencen el mismo día; se registra primero U-B y después U-A.
    const ctx = crearContexto([gr('U-B', 'O+', '2026-12-01'), gr('U-A', 'O+', '2026-12-01')]);
    // Gana U-B (llegó antes), aunque por id U-A iría primero.
    expect(solicitar(ctx, pedido('REQ-1', 'O+')).unidades).toEqual(['U-B']);
  });

  it('decisión 3: si no alcanzan, NO reserva ninguna y queda en espera con el motivo', () => {
    // Solo dos O-.
    const ctx = crearContexto([gr('U-1', 'O-', '2026-12-01'), gr('U-2', 'O-', '2026-12-02')]);
    // Se piden 30.
    const r = solicitar(ctx, pedido('REQ-30', 'O-', 30));
    expect(r).toMatchObject({
      resultado: 'rechazada',
      estado: 'en_espera',
      motivo: 'faltan_unidades',
      pedidas: 30,
      disponibles_compatibles: 2,
      faltan: 28,
      unidades: [],
    });
    // Mensaje exacto que ve el médico.
    expect(r.mensaje).toBe('faltan 28 de 30 unidades compatibles (hay 2); en espera de decisión del encargado');
    // No se reservó nada.
    expect(ctx.store.listUnits(['reservada'])).toEqual([]);
    // Aparece en la cola del encargado.
    expect(solicitudesEnEspera(ctx).map((s) => s.request_id)).toEqual(['REQ-30']);
  });

  it('decisión 4: mismo request_id con datos distintos → conflicto y no cambia nada', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01'), gr('U-2', 'O+', '2026-12-02')]);
    // Primera solicitud: 1 unidad.
    solicitar(ctx, pedido('REQ-1', 'O+', 1));
    // Mismo id con otra cantidad: conflicto.
    expect(codigo(() => solicitar(ctx, pedido('REQ-1', 'O+', 2)))).toBe('CONFLICTO_REQUEST_ID');
    // Mismo id con otro grupo: el mensaje nombra el campo distinto.
    expect(() => solicitar(ctx, pedido('REQ-1', 'A+', 1))).toThrow(/receptor_grupo/);
    // Sigue habiendo una sola unidad reservada.
    expect(ctx.store.listUnits(['reservada'])).toHaveLength(1);
  });

  it('un reintento con otra fecha_hora se considera la misma solicitud (como en solicitudes.jsonl)', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01')]);
    // Mismo pedido a las 08:48 y a las 08:50.
    solicitar(ctx, pedido('REQ-1', 'O+', 1, { fecha_hora: '2026-12-16 08:48' }));
    const r = solicitar(ctx, pedido('REQ-1', 'O+', 1, { fecha_hora: '2026-12-16 08:50' }));
    expect(r.repetida).toBe(true);
  });

  it('componente fuera de alcance → rechazada con motivo, sin quedar en espera', () => {
    const ctx = crearContexto();
    // Pedido de plaquetas.
    const r = solicitar(ctx, pedido('REQ-P', 'O+', 1, { componente: 'plaquetas' }));
    expect(r).toMatchObject({ resultado: 'rechazada', estado: 'rechazada', motivo: 'componente_no_soportado' });
    // No entra a la cola del encargado.
    expect(solicitudesEnEspera(ctx)).toEqual([]);
  });

  it('todo o nada: si algo falla a mitad de la reserva, se deshace todo', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01'), gr('U-2', 'O+', '2026-12-02')]);
    // Se guarda la función real para poder llamarla desde el reemplazo.
    const original = ctx.store.insertReservation.bind(ctx.store);
    let llamadas = 0;
    // Se reemplaza insertReservation: la 1ª llamada funciona y la 2ª falla a propósito.
    vi.spyOn(ctx.store, 'insertReservation').mockImplementation((r) => {
      if (++llamadas === 2) throw new Error('falla simulada al reservar la 2ª unidad');
      original(r);
    });
    // La solicitud de 2 unidades falla.
    expect(() => solicitar(ctx, pedido('REQ-1', 'O+', 2))).toThrow('falla simulada');
    // Y no quedó nada a medias: ni unidades reservadas, ni solicitud, ni reservas.
    expect(ctx.store.listUnits(['reservada'])).toEqual([]);
    expect(ctx.store.getRequest('REQ-1')).toBeUndefined();
    expect(ctx.store.activeReservations()).toEqual([]);
  });
});

describe('acciones del encargado sobre solicitudes en espera', () => {
  it('reintentar: tras registrar donaciones, la solicitud se reserva completa', () => {
    // Una sola B-; se piden 2 → queda en espera.
    const ctx = crearContexto([gr('U-1', 'B-', '2026-12-01')]);
    solicitar(ctx, pedido('REQ-1', 'B-', 2));
    // Llega una donación O- (compatible con B-).
    registrarDonacion(ctx, { unidad_id: 'U-NUEVA', grupo: 'O-', componente: 'globulos_rojos', fecha_extraccion: '2026-12-16' });
    // Al reintentar, ahora alcanza.
    const r = reintentar(ctx, 'REQ-1');
    expect(r).toMatchObject({ resultado: 'reservada', estado: 'reservada', motivo: null });
    // Primero la B- (nivel 1) y luego la O- (nivel 3).
    expect(r.unidades).toEqual(['U-1', 'U-NUEVA']);
  });

  it('reintentar sin cambios: sigue en espera con el motivo actualizado', () => {
    const ctx = crearContexto([gr('U-1', 'B-', '2026-12-01')]);
    // Se piden 3 y hay 1.
    solicitar(ctx, pedido('REQ-1', 'B-', 3));
    expect(reintentar(ctx, 'REQ-1')).toMatchObject({ estado: 'en_espera', faltan: 2 });
  });

  it('aceptar parcial: reserva lo que hay, con origen "decisión del encargado"', () => {
    const ctx = crearContexto([gr('U-1', 'O-', '2026-12-01'), gr('U-2', 'O-', '2026-12-02')]);
    solicitar(ctx, pedido('REQ-30', 'O-', 30));
    // El encargado acepta las 2 que hay.
    const r = aceptarParcial(ctx, 'REQ-30');
    expect(r).toMatchObject({ resultado: 'reservada', estado: 'reservada_parcial', faltan: 28 });
    expect(r.unidades).toEqual(['U-1', 'U-2']);
    // Las reservas quedan marcadas como decisión del encargado.
    expect(ctx.store.reservationsForRequest('REQ-30').every((x) => x.origen === 'decision_encargado')).toBe(true);
  });

  it('aceptar parcial sin ninguna unidad compatible → error y sigue en espera', () => {
    // Solo O+; el receptor es O-.
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01')]);
    solicitar(ctx, pedido('REQ-1', 'O-', 1));
    expect(codigo(() => aceptarParcial(ctx, 'REQ-1'))).toBe('SIN_UNIDADES');
    expect(consultarSolicitud(ctx, 'REQ-1').estado).toBe('en_espera');
  });

  it('cancelar: cierra la solicitud; las acciones solo valen para solicitudes en espera', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-01')]);
    solicitar(ctx, pedido('REQ-1', 'O-', 1));
    // Se cancela.
    expect(cancelar(ctx, 'REQ-1')).toMatchObject({ resultado: 'cancelada', estado: 'cancelada' });
    // Ya no está en espera: no se puede cancelar ni reintentar otra vez.
    expect(codigo(() => cancelar(ctx, 'REQ-1'))).toBe('SOLICITUD_NO_EN_ESPERA');
    expect(codigo(() => reintentar(ctx, 'REQ-1'))).toBe('SOLICITUD_NO_EN_ESPERA');
    // Una solicitud inexistente da NO_ENCONTRADA.
    expect(codigo(() => reintentar(ctx, 'NO-EXISTE'))).toBe('NO_ENCONTRADA');
  });
});

describe('R2: reservas que no se usan en 24 horas', () => {
  it('a las 23 h sigue reservada; a las 24 h vuelve a disponible y la solicitud expira', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));

    // 23 horas después: sigue reservada.
    ctx.clock.advanceHours(23);
    expect(consultarSolicitud(ctx, 'REQ-1').estado).toBe('reservada');

    // Al cumplir 24 h: la solicitud expira y la unidad vuelve a disponible.
    ctx.clock.advanceHours(1);
    expect(consultarSolicitud(ctx, 'REQ-1')).toMatchObject({ resultado: 'expirada', unidades: [] });
    expect(ctx.store.getUnit('U-1')?.estado).toBe('disponible');
    // El historial registra el motivo.
    expect(ctx.store.stateLog('U-1').at(-1)?.motivo).toBe('reserva no usada en 24 horas (R2)');
  });

  it('una unidad liberada puede reservarse de nuevo para otra solicitud', () => {
    const ctx = crearContexto([gr('U-1', 'O+', '2026-12-10')]);
    solicitar(ctx, pedido('REQ-1', 'O+'));
    // Pasan 24 h: se libera.
    ctx.clock.advanceHours(24);
    // Otra solicitud la puede tomar.
    expect(solicitar(ctx, pedido('REQ-2', 'O+')).unidades).toEqual(['U-1']);
  });
});
