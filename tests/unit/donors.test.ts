// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Caso de uso (renombrado a `convocar` para no confundirlo con la función de dominio).
import { donantesAConvocar as convocar } from '../../src/application/alerts.ts';
import { parseCalendarDate } from '../../src/domain/calendarDate.ts';
// Funciones de dominio que se prueban (R8).
import { donantesAConvocar, esElegible } from '../../src/domain/donors.ts';
// Datos reales de docs/.
import { loadDonantes, loadUmbrales, loadUnidades } from '../../src/infrastructure/loaders/loadDocs.ts';
// Fábricas de contexto y donantes.
import { crearContexto, donante } from '../support.ts';

// Fecha de referencia.
const HOY = parseCalendarDate('2026-12-16');

describe('R8 elegibilidad de donantes', () => {
  it('90 días o más y no diferido (límite exacto de 90 días)', () => {
    expect(esElegible(donante('A', 'O-', '2026-09-17'), HOY)).toBe(true); // 90 días
    expect(esElegible(donante('B', 'O-', '2026-09-18'), HOY)).toBe(false); // 89 días
    expect(esElegible(donante('C', 'O-', '2026-06-01', true), HOY)).toBe(false); // diferido
  });

  it('convoca solo al grupo pedido, primero quien lleva más tiempo sin donar', () => {
    const lista = donantesAConvocar(
      [
        donante('D-2', 'O-', '2026-08-01'),
        donante('D-1', 'O-', '2026-06-01'),
        donante('D-3', 'O+', '2026-05-01'), // otro grupo
        donante('D-4', 'O-', '2026-11-01'), // no elegible (45 días)
        donante('D-10', 'O-', '2026-08-01'), // empata con D-2 → desempate por id
      ],
      'O-',
      HOY,
    );
    // Resultado como "id:días sin donar"; D-2 antes que D-10 por orden numérico.
    expect(lista.map((x) => `${x.donante_id}:${x.dias_sin_donar}`)).toEqual(['D-1:198', 'D-2:137', 'D-10:137']);
  });

  it('datos reales: 5 donantes O- elegibles, en orden', () => {
    expect(donantesAConvocar(loadDonantes(), 'O-', HOY).map((x) => x.donante_id)).toEqual([
      'D-63',
      'D-49',
      'D-57',
      'D-10',
      'D-58',
    ]);
  });
});

describe('donantesAConvocar (caso de uso)', () => {
  // Umbrales oficiales.
  const umbrales = loadUmbrales();

  it('sin grupo: una lista por cada grupo en alerta de stock', () => {
    // Base con las unidades y los donantes reales.
    const ctx = crearContexto(loadUnidades(), '2026-12-16T10:00', loadDonantes());
    const convocatoria = convocar(ctx, umbrales);
    // Un grupo por cada alerta de stock, con la cantidad de donantes a llamar.
    expect(convocatoria.map((c) => `${c.grupo}:${c.donantes.length}`)).toEqual([
      'O-:5',
      'A-:4',
      'B-:3',
      'B+:1',
      'AB-:1',
      'AB+:1',
    ]);
    // Todos esos grupos están en alerta.
    expect(convocatoria.every((c) => c.en_alerta)).toBe(true);
  });

  it('con un grupo que no está en alerta: lo lista e indica en_alerta = false', () => {
    const ctx = crearContexto(loadUnidades(), '2026-12-16T10:00', loadDonantes());
    // Se pide O+, que tiene stock suficiente.
    const [o] = convocar(ctx, umbrales, 'O+');
    expect(o).toMatchObject({ grupo: 'O+', en_alerta: false });
    // Igual se listan sus 19 donantes elegibles.
    expect(o?.donantes).toHaveLength(19);
  });
});
