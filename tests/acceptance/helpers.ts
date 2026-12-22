import type { UnidadInventario } from '../../src/domain/types.ts';
import { loadEjemplosAceptacion } from '../../src/infrastructure/loaders/loadDocs.ts';

/** Casos oficiales de docs/ejemplos_aceptacion.json, validados con Zod. */
export const ejemplos = loadEjemplosAceptacion();

type UnidadEjemplo = (typeof ejemplos)['CA1']['unidades'][number];

/**
 * CA2 y CA3 no indican componente ni estado: el enunciado habla de glóbulos
 * rojos disponibles, así que esos son los valores por defecto.
 */
export function toInventario(e: UnidadEjemplo): UnidadInventario {
  return {
    unidad_id: e.unidad_id,
    grupo: e.grupo,
    componente: e.componente ?? 'globulos_rojos',
    estado: e.estado ?? 'disponible',
    vence: e.vence,
  };
}
