// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Casos de uso que se usan en las pruebas.
import { obtenerAlertas } from '../../src/application/alerts.ts';
import { solicitar } from '../../src/application/requests.ts';
// Atajo d('AAAA-MM-DD').
import { parseCalendarDate as d } from '../../src/domain/calendarDate.ts';
// Funciones puras de alertas que se prueban (R7).
import { alertasStock, alertasVencimiento, mensajeVencimiento } from '../../src/domain/alerts.ts';
import type { Componente, Estado, Grupo, UnidadInventario } from '../../src/domain/types.ts';
// Datos reales de docs/.
import { loadUmbrales, loadUnidades } from '../../src/infrastructure/loaders/loadDocs.ts';
// Fábricas de contexto, unidades y pedidos.
import { crearContexto, gr, pedido } from '../support.ts';

// Fecha de referencia, umbrales oficiales y días de alerta por componente.
const HOY = d('2026-12-16');
const umbrales = loadUmbrales();
const DIAS = umbrales.alerta_vencimiento_dias;

/** Unidad de prueba: por defecto disponible y del grupo O+. */
function u(id: string, componente: Componente, vence: string, estado: Estado = 'disponible', grupo: Grupo = 'O+'): UnidadInventario {
  return { unidad_id: id, grupo, componente, estado, vence: d(vence) };
}

describe('R7 alertas de vencimiento', () => {
  it('mensajes: vence hoy / vence en 1 día / vence en N días', () => {
    expect(mensajeVencimiento(0)).toBe('vence hoy');
    expect(mensajeVencimiento(1)).toBe('vence en 1 día');
    expect(mensajeVencimiento(3)).toBe('vence en 3 días');
  });

  it('límites: glóbulos rojos y plasma a 3 días, plaquetas a 1 día (inclusive)', () => {
    // Se calculan las alertas y se quedan solo los ids.
    const ids = alertasVencimiento(
      [
        u('GR-3', 'globulos_rojos', '2026-12-19'), // 3 días → alerta
        u('GR-4', 'globulos_rojos', '2026-12-20'), // 4 días → no
        u('PL-3', 'plasma', '2026-12-19'), // 3 días → alerta
        u('PQ-1', 'plaquetas', '2026-12-17'), // 1 día → alerta
        u('PQ-2', 'plaquetas', '2026-12-18'), // 2 días → no
        u('HOY', 'globulos_rojos', '2026-12-16'), // vence hoy → alerta (decisión 2)
      ],
      HOY,
      DIAS,
    ).map((a) => a.unidad_id);
    expect(ids).toEqual(['HOY', 'PQ-1', 'GR-3', 'PL-3']); // ordenadas por vencimiento
  });

  it('incluye reservadas; excluye vencidas, transfundidas y descartadas', () => {
    const ids = alertasVencimiento(
      [
        u('RES', 'globulos_rojos', '2026-12-17', 'reservada'),
        u('TRA', 'globulos_rojos', '2026-12-17', 'transfundida'),
        u('DES', 'globulos_rojos', '2026-12-17', 'descartada'),
        // Venció ayer.
        u('VEN', 'globulos_rojos', '2026-12-15'),
      ],
      HOY,
      DIAS,
    ).map((a) => a.unidad_id);
    // Solo la reservada genera alerta.
    expect(ids).toEqual(['RES']);
  });
});

describe('R7 alertas de stock', () => {
  // Umbrales inventados para la prueba: O- necesita 2, O+ necesita 1, el resto 0.
  const umbralesPrueba = { 'O-': 2, 'O+': 1, 'A-': 0, 'A+': 0, 'B-': 0, 'B+': 0, 'AB-': 0, 'AB+': 0 } as const;

  it('alerta solo si el stock disponible es ESTRICTAMENTE menor que el umbral', () => {
    // Una O- y una O+ disponibles.
    const inv = [u('1', 'globulos_rojos', '2026-12-30', 'disponible', 'O-'), u('2', 'globulos_rojos', '2026-12-30', 'disponible', 'O+')];
    expect(alertasStock(inv, HOY, umbralesPrueba)).toEqual([
      { grupo: 'O-', disponibles: 1, umbral: 2, faltan_para_umbral: 1 }, // O+ tiene 1 de 1: no alerta
    ]);
  });

  it('no cuenta reservadas, vencidas ni otros componentes', () => {
    // Ninguna de estas tres cuenta como stock O+.
    const inv = [
      u('1', 'globulos_rojos', '2026-12-30', 'reservada', 'O+'),
      u('2', 'globulos_rojos', '2026-12-15', 'disponible', 'O+'),
      u('3', 'plasma', '2026-12-30', 'disponible', 'O+'),
    ];
    // Por eso O+ queda en 0 y alerta, igual que O-.
    expect(alertasStock(inv, HOY, umbralesPrueba).map((a) => a.grupo)).toEqual(['O-', 'O+']);
  });
});

describe('obtenerAlertas (caso de uso)', () => {
  it('con los datos reales al 16-12: 6 grupos bajo umbral y 14 unidades por vencer', () => {
    // Base con las 200 unidades reales.
    const ctx = crearContexto(loadUnidades());
    const alertas = obtenerAlertas(ctx, umbrales);
    // Grupos bajo umbral, como "grupo disponibles/umbral".
    expect(alertas.stock.map((a) => `${a.grupo} ${a.disponibles}/${a.umbral}`)).toEqual([
      'O- 9/10',
      'A- 6/8',
      'B- 3/4',
      'B+ 7/10',
      'AB- 0/2',
      'AB+ 2/4',
    ]);
    // 14 unidades por vencer.
    expect(alertas.vencimiento).toHaveLength(14);
    // Ejemplo: una reservada que vence mañana también avisa.
    expect(alertas.vencimiento.find((a) => a.unidad_id === 'U-1094')).toMatchObject({ estado: 'reservada', mensaje: 'vence en 1 día' });
  });

  it('extra: cada grupo en alerta muestra la demanda que espera decisión del encargado', () => {
    // Una sola O- disponible.
    const ctx = crearContexto([gr('U-1', 'O-', '2026-12-10')]);
    // Se piden 30 O-: no alcanza y queda en espera.
    solicitar(ctx, pedido('REQ-30', 'O-', 30));
    // La alerta de O- muestra esa solicitud y sus 30 unidades.
    const o = obtenerAlertas(ctx, umbrales).stock.find((a) => a.grupo === 'O-');
    expect(o).toMatchObject({ disponibles: 1, umbral: 10, solicitudes_en_espera: 1, unidades_pedidas_en_espera: 30 });
  });
});
