// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Casos de uso y funciones que se prueban.
import { obtenerAlertas } from '../../src/application/alerts.ts';
import { registrarDonacion } from '../../src/application/units.ts';
import { donantesAConvocar } from '../../src/domain/donors.ts';
// Datos reales de docs/.
import { loadDonantes, loadUmbrales } from '../../src/infrastructure/loaders/loadDocs.ts';
// Fábrica de contexto.
import { crearContexto } from '../support.ts';
// Casos oficiales.
import { ejemplos } from './helpers.ts';

/** CA4 completo (alerta real) y CA7, leyendo docs/ejemplos_aceptacion.json. */
describe('Criterios de aceptación — alertas y donantes', () => {
  it('CA4: al registrar las donaciones vencen el 17-12 y las plaquetas generan la alerta "vence en 1 día"', () => {
    const ca4 = ejemplos.CA4;
    // Base vacía con el reloj el 16-12 a las 09:00.
    const ctx = crearContexto([], `${ejemplos.fecha_referencia}T09:00`);

    // Se registran las dos donaciones del caso.
    const gr = registrarDonacion(ctx, { unidad_id: 'GR-CA4', grupo: 'O+', componente: 'globulos_rojos', fecha_extraccion: ca4['glóbulos_rojos_extraidos'] });
    const pq = registrarDonacion(ctx, { unidad_id: 'PQ-CA4', grupo: 'O+', componente: 'plaquetas', fecha_extraccion: ca4.plaquetas_extraidas });
    // Ambas vencen el 17-12.
    expect(gr.vence).toBe(ca4.esperado_vence);
    expect(pq.vence).toBe(ca4.plaquetas_esperado_vence);

    // Se buscan las alertas y se toma la de las plaquetas.
    const alerta = obtenerAlertas(ctx, loadUmbrales()).vencimiento.find((a) => a.unidad_id === 'PQ-CA4');
    // Su mensaje debe ser exactamente el oficial ("vence en 1 día").
    expect(alerta?.mensaje).toBe(ca4.esperado_alerta_plaquetas_en_fecha_referencia);
  });

  it('CA7: de D-10 (última donación 10-09) y D-11 (01-10), solo D-10 es elegible', () => {
    const { donantes, esperado_elegibles } = ejemplos.CA7;
    // La nota del JSON dice que ambos están en donantes.csv (grupo O-): se toman de ahí
    // y se verifica que coincidan. Se usan SOLO estos dos (el CSV tiene más O- elegibles).
    const delCsv = loadDonantes().filter((d) => donantes.some((x) => x.donante_id === d.donante_id));
    // Mismas fechas en el CSV y en el archivo de ejemplos.
    expect(delCsv.map((d) => [d.donante_id, d.fecha_ultima_donacion])).toEqual(
      donantes.map((x) => [x.donante_id, x.ultima_donacion]),
    );
    // Grupo de ambos donantes (O-).
    const grupo = delCsv[0]!.grupo;

    // Se calculan los elegibles al 16-12.
    const elegibles = donantesAConvocar(delCsv, grupo, ejemplos.fecha_referencia);

    // Solo D-10, con 97 días sin donar.
    expect(elegibles.map((x) => x.donante_id)).toEqual(esperado_elegibles);
    expect(elegibles[0]?.dias_sin_donar).toBe(97);
  });
});
