// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Compatibilidad que se prueba (R3).
import { compatibleDonorGroups, isCompatible } from '../../src/domain/compatibility.ts';
// Lista de grupos y su tipo.
import { GRUPOS, type Grupo } from '../../src/domain/types.ts';

/**
 * Tabla completa receptor × donante escrita A MANO desde R3 (no generada con el código),
 * para que la prueba verifique la implementación de forma independiente.
 * Columnas (donante): O-  O+  A-  A+  B-  B+  AB- AB+
 */
// Cada fila es un receptor; 1 = compatible, 0 = no compatible.
const TABLA: Record<Grupo, string> = {
  'O-':  '1 0 0 0 0 0 0 0',
  'O+':  '1 1 0 0 0 0 0 0',
  'A-':  '1 0 1 0 0 0 0 0',
  'A+':  '1 1 1 1 0 0 0 0',
  'B-':  '1 0 0 0 1 0 0 0',
  'B+':  '1 1 0 0 1 1 0 0',
  'AB-': '1 0 1 0 1 0 1 0',
  'AB+': '1 1 1 1 1 1 1 1',
};

describe('R3 compatibilidad de glóbulos rojos', () => {
  it('coincide con la tabla completa de 64 combinaciones', () => {
    // Para cada receptor...
    for (const receptor of GRUPOS) {
      // ...se separa su fila en 8 valores...
      const fila = TABLA[receptor].split(' ');
      // ...y se compara cada donante con el valor de su columna.
      GRUPOS.forEach((donante, j) => {
        expect(isCompatible(receptor, donante), `${receptor} recibe ${donante}`).toBe(fila[j] === '1');
      });
    }
  });

  it('casos del enunciado y de los criterios de aceptación', () => {
    expect(compatibleDonorGroups('A-')).toEqual(['O-', 'A-']); // CA3: no recibe O+ ni A+
    // O- solo recibe O-.
    expect(compatibleDonorGroups('O-')).toEqual(['O-']);
    // AB+ recibe de todos.
    expect(compatibleDonorGroups('AB+')).toEqual([...GRUPOS]);
    expect(isCompatible('A+', 'A-')).toBe(true); // CA2
    expect(isCompatible('A+', 'O+')).toBe(true); // CA2
  });
});
