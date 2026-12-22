import { describe, expect, it } from 'vitest';
import { recomendacionPedido } from '../../src/application/alerts.ts';
import { demandaPorGrupo, recomendarPedido } from '../../src/domain/restock.ts';
import { GRUPOS } from '../../src/domain/types.ts';
import { loadSolicitudes, loadUmbrales, loadUnidades } from '../../src/infrastructure/loaders/loadDocs.ts';
import { crearContexto } from '../support.ts';

const cero = Object.fromEntries(GRUPOS.map((g) => [g, 0])) as Record<(typeof GRUPOS)[number], number>;

describe('Extra: recomendación de pedido', () => {
  it('la demanda cuenta cada request_id una sola vez y solo glóbulos rojos', () => {
    const demanda = demandaPorGrupo([
      { request_id: 'R1', receptor_grupo: 'O-', componente: 'globulos_rojos', cantidad: 2 },
      { request_id: 'R1', receptor_grupo: 'O-', componente: 'globulos_rojos', cantidad: 2 }, // repetida
      { request_id: 'R2', receptor_grupo: 'O-', componente: 'plaquetas', cantidad: 5 },
    ]);
    expect(demanda['O-']).toBe(2);
  });

  it('pedir = máx(0, umbral + demanda − stock): nunca negativo', () => {
    const [r] = recomendarPedido({ ...cero, 'O-': 50 }, { ...cero, 'O-': 10 }, { ...cero, 'O-': 5 });
    expect(r).toMatchObject({ grupo: 'O-', pedir: 0 });
  });

  it('datos reales al 16-12: coincide con el cálculo hecho a mano (total 54)', () => {
    const ctx = crearContexto(loadUnidades());
    const r = recomendacionPedido(ctx, loadUmbrales(), loadSolicitudes());
    // Demanda calculada a mano desde las 35 solicitudes únicas (total 58 unidades).
    expect(r.grupos.map((g) => `${g.grupo} ${g.demanda_observada}`)).toEqual([
      'O- 5', 'O+ 11', 'A- 2', 'A+ 21', 'B- 8', 'B+ 5', 'AB- 1', 'AB+ 5',
    ]);
    expect(r.grupos.map((g) => `${g.grupo} ${g.pedir}`)).toEqual([
      'O- 6', 'O+ 6', 'A- 4', 'A+ 11', 'B- 9', 'B+ 8', 'AB- 3', 'AB+ 7',
    ]);
    expect(r.total_a_pedir).toBe(54);
  });
});
