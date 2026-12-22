// Tipo de una unidad del inventario.
import type { UnidadInventario } from '../../src/domain/types.ts';
// Cargador del archivo oficial de criterios de aceptación.
import { loadEjemplosAceptacion } from '../../src/infrastructure/loaders/loadDocs.ts';

/** Casos oficiales de docs/ejemplos_aceptacion.json, validados con Zod. */
export const ejemplos = loadEjemplosAceptacion();

// Tipo de una unidad de ejemplo, deducido del propio archivo (CA1 → unidades → un elemento).
type UnidadEjemplo = (typeof ejemplos)['CA1']['unidades'][number];

/**
 * CA2 y CA3 no indican componente ni estado: el enunciado habla de glóbulos
 * rojos disponibles, así que esos son los valores por defecto.
 */
export function toInventario(e: UnidadEjemplo): UnidadInventario {
  return {
    unidad_id: e.unidad_id,
    grupo: e.grupo,
    // Si no viene componente, se asume glóbulos rojos.
    componente: e.componente ?? 'globulos_rojos',
    // Si no viene estado, se asume disponible.
    estado: e.estado ?? 'disponible',
    vence: e.vence,
  };
}
