import { describe, expect, it } from 'vitest';
import { obtenerAlertas } from '../../src/application/alerts.ts';
import { solicitar } from '../../src/application/requests.ts';
import { parseCalendarDate as d } from '../../src/domain/calendarDate.ts';
import { alertasStock, alertasVencimiento, mensajeVencimiento } from '../../src/domain/alerts.ts';
import type { Componente, Estado, Grupo, UnidadInventario } from '../../src/domain/types.ts';
import { loadUmbrales, loadUnidades } from '../../src/infrastructure/loaders/loadDocs.ts';
import { crearContexto, gr, pedido } from '../support.ts';

const HOY = d('2026-12-16');
const umbrales = loadUmbrales();
const DIAS = umbrales.alerta_vencimiento_dias;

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
        u('VEN', 'globulos_rojos', '2026-12-15'),
      ],
      HOY,
      DIAS,
    ).map((a) => a.unidad_id);
    expect(ids).toEqual(['RES']);
  });
});

describe('R7 alertas de stock', () => {
  const umbralesPrueba = { 'O-': 2, 'O+': 1, 'A-': 0, 'A+': 0, 'B-': 0, 'B+': 0, 'AB-': 0, 'AB+': 0 } as const;

  it('alerta solo si el stock disponible es ESTRICTAMENTE menor que el umbral', () => {
    const inv = [u('1', 'globulos_rojos', '2026-12-30', 'disponible', 'O-'), u('2', 'globulos_rojos', '2026-12-30', 'disponible', 'O+')];
    expect(alertasStock(inv, HOY, umbralesPrueba)).toEqual([
      { grupo: 'O-', disponibles: 1, umbral: 2, faltan_para_umbral: 1 }, // O+ tiene 1 de 1: no alerta
    ]);
  });

  it('no cuenta reservadas, vencidas ni otros componentes', () => {
    const inv = [
      u('1', 'globulos_rojos', '2026-12-30', 'reservada', 'O+'),
      u('2', 'globulos_rojos', '2026-12-15', 'disponible', 'O+'),
      u('3', 'plasma', '2026-12-30', 'disponible', 'O+'),
    ];
    expect(alertasStock(inv, HOY, umbralesPrueba).map((a) => a.grupo)).toEqual(['O-', 'O+']);
  });
});

describe('obtenerAlertas (caso de uso)', () => {
  it('con los datos reales al 16-12: 6 grupos bajo umbral y 14 unidades por vencer', () => {
    const ctx = crearContexto(loadUnidades());
    const alertas = obtenerAlertas(ctx, umbrales);
    expect(alertas.stock.map((a) => `${a.grupo} ${a.disponibles}/${a.umbral}`)).toEqual([
      'O- 9/10',
      'A- 6/8',
      'B- 3/4',
      'B+ 7/10',
      'AB- 0/2',
      'AB+ 2/4',
    ]);
    expect(alertas.vencimiento).toHaveLength(14);
    expect(alertas.vencimiento.find((a) => a.unidad_id === 'U-1094')).toMatchObject({ estado: 'reservada', mensaje: 'vence en 1 día' });
  });

  it('extra: cada grupo en alerta muestra la demanda que espera decisión del encargado', () => {
    const ctx = crearContexto([gr('U-1', 'O-', '2026-12-10')]);
    solicitar(ctx, pedido('REQ-30', 'O-', 30));
    const o = obtenerAlertas(ctx, umbrales).stock.find((a) => a.grupo === 'O-');
    expect(o).toMatchObject({ disponibles: 1, umbral: 10, solicitudes_en_espera: 1, unidades_pedidas_en_espera: 30 });
  });
});
