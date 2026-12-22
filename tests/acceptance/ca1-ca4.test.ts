import { describe, expect, it } from 'vitest';
import { daysUntilExpiry, expiryDate } from '../../src/domain/expiry.ts';
import { selectUnits } from '../../src/domain/selection.ts';
import { loadUmbrales } from '../../src/infrastructure/loaders/loadDocs.ts';
import { ejemplos, toInventario } from './helpers.ts';

/**
 * Criterios de aceptación CA1–CA4. Los datos y resultados esperados se leen de
 * docs/ejemplos_aceptacion.json: si el archivo oficial cambia, las pruebas lo notan.
 */
const HOY = ejemplos.fecha_referencia; // 2026-12-16

const pedir = (receptor: (typeof ejemplos)['CA1']['receptor']) =>
  ({ receptor, componente: 'globulos_rojos', cantidad: 1 }) as const;

describe('Criterios de aceptación — dominio', () => {
  it('CA1: entre dos O+ se reserva la que vence antes', () => {
    const { receptor, unidades, esperado_reserva } = ejemplos.CA1;
    const sel = selectUnits(pedir(receptor), unidades.map(toInventario), HOY);
    expect(sel.elegidas.map((u) => u.unidad_id)).toEqual([esperado_reserva]); // U-102
  });

  it('CA2: A- y O+ están en el mismo nivel, gana O+ por vencer antes; O- queda al final', () => {
    const { receptor, unidades, esperado_reserva, queda_para_el_final } = ejemplos.CA2;
    const sel = selectUnits(pedir(receptor), unidades.map(toInventario), HOY);
    expect(sel.elegidas.map((u) => u.unidad_id)).toEqual([esperado_reserva]); // U-302
    expect(sel.ranking.at(-1)?.unidad.unidad_id).toBe(queda_para_el_final); // U-303
    expect(sel.ranking.map((c) => `${c.unidad.unidad_id}:${c.nivel}`)).toEqual([
      'U-302:2',
      'U-301:2',
      'U-303:3',
    ]);
  });

  it('CA3: receptor A- con solo O+ y A+ → rechazada por falta de unidades compatibles', () => {
    const { receptor, unidades, esperado } = ejemplos.CA3;
    const sel = selectUnits(pedir(receptor), unidades.map(toInventario), HOY);
    expect(esperado).toMatch(/sin unidades compatibles/);
    expect(sel.resultado).toBe('sin_unidades_compatibles');
    expect(sel.elegidas).toEqual([]);
  });

  it('CA4: GR extraídos 05-11 y plaquetas extraídas 12-12 vencen el 17-12; plaquetas en alerta "vence en 1 día"', () => {
    const ca4 = ejemplos.CA4;
    expect(expiryDate('globulos_rojos', ca4['glóbulos_rojos_extraidos'])).toBe(ca4.esperado_vence);
    const venceplaquetas = expiryDate('plaquetas', ca4.plaquetas_extraidas);
    expect(venceplaquetas).toBe(ca4.plaquetas_esperado_vence);

    // La alerta completa se construye en la etapa 4 (R7). Aquí se verifica su base:
    // faltan N días y N está dentro del umbral de alerta de plaquetas (umbrales.json).
    const diasEsperados = Number(/vence en (\d+) día/.exec(ca4.esperado_alerta_plaquetas_en_fecha_referencia)?.[1]);
    const dias = daysUntilExpiry(venceplaquetas, HOY);
    expect(dias).toBe(diasEsperados); // 1
    expect(dias).toBeLessThanOrEqual(loadUmbrales().alerta_vencimiento_dias.plaquetas);
  });
});
