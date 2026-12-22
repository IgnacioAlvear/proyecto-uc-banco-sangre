// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Caso de uso y funciones puras de la recomendación de pedido.
import { recomendacionPedido } from '../../src/application/alerts.ts';
import { demandaPorGrupo, recomendarPedido } from '../../src/domain/restock.ts';
import { GRUPOS } from '../../src/domain/types.ts';
// Datos reales de docs/.
import { loadSolicitudes, loadUmbrales, loadUnidades } from '../../src/infrastructure/loaders/loadDocs.ts';
// Fábrica de contexto.
import { crearContexto } from '../support.ts';

// Objeto con 0 para cada grupo; se usa como base para armar datos de prueba.
const cero = Object.fromEntries(GRUPOS.map((g) => [g, 0])) as Record<(typeof GRUPOS)[number], number>;

describe('Extra: recomendación de pedido', () => {
  it('la demanda cuenta cada request_id una sola vez y solo glóbulos rojos', () => {
    const demanda = demandaPorGrupo([
      { request_id: 'R1', receptor_grupo: 'O-', componente: 'globulos_rojos', cantidad: 2 },
      { request_id: 'R1', receptor_grupo: 'O-', componente: 'globulos_rojos', cantidad: 2 }, // repetida
      { request_id: 'R2', receptor_grupo: 'O-', componente: 'plaquetas', cantidad: 5 },
    ]);
    // Solo cuenta la primera R1 (2 unidades); la repetida y las plaquetas no suman.
    expect(demanda['O-']).toBe(2);
  });

  it('pedir = máx(0, umbral + demanda − stock): nunca negativo', () => {
    // Stock 50, umbral 10, demanda 5: 10 + 5 − 50 = −35 → se pide 0.
    const [r] = recomendarPedido({ ...cero, 'O-': 50 }, { ...cero, 'O-': 10 }, { ...cero, 'O-': 5 });
    expect(r).toMatchObject({ grupo: 'O-', pedir: 0 });
  });

  it('datos reales al 16-12: coincide con el cálculo hecho a mano (total 54)', () => {
    // Base con las unidades reales.
    const ctx = crearContexto(loadUnidades());
    const r = recomendacionPedido(ctx, loadUmbrales(), loadSolicitudes());
    // Demanda calculada a mano desde las 35 solicitudes únicas (total 58 unidades).
    expect(r.grupos.map((g) => `${g.grupo} ${g.demanda_observada}`)).toEqual([
      'O- 5', 'O+ 11', 'A- 2', 'A+ 21', 'B- 8', 'B+ 5', 'AB- 1', 'AB+ 5',
    ]);
    // Cantidad a pedir por grupo, también calculada a mano.
    expect(r.grupos.map((g) => `${g.grupo} ${g.pedir}`)).toEqual([
      'O- 6', 'O+ 6', 'A- 4', 'A+ 11', 'B- 9', 'B+ 8', 'AB- 3', 'AB+ 7',
    ]);
    expect(r.total_a_pedir).toBe(54);
  });
});
