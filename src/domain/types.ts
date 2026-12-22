// Solo se importa el tipo de fecha (no genera código en tiempo de ejecución).
import type { CalendarDate } from './calendarDate.ts';

/**
 * Tipos base del dominio. Viven aquí (y no en la capa de infraestructura)
 * para que la lógica de negocio no dependa de cómo se leen los archivos.
 */

// Los 8 grupos sanguíneos. "as const" hace que TypeScript conozca cada valor exacto.
export const GRUPOS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
// Los 3 componentes de una donación.
export const COMPONENTES = ['globulos_rojos', 'plaquetas', 'plasma'] as const;
// Los 4 estados posibles de una unidad (R2).
export const ESTADOS = ['disponible', 'reservada', 'transfundida', 'descartada'] as const;

// Tipos derivados de las listas: por ejemplo Grupo = 'O-' | 'O+' | ... | 'AB+'.
// Así la lista y el tipo nunca se desincronizan.
export type Grupo = (typeof GRUPOS)[number];
export type Componente = (typeof COMPONENTES)[number];
export type Estado = (typeof ESTADOS)[number];

/** Una unidad tal como se registra: con su fecha de extracción. */
export interface UnidadRegistro {
  // Identificador único, por ejemplo "U-1021".
  unidad_id: string;
  // Grupo sanguíneo de la unidad.
  grupo: Grupo;
  // Qué componente es (glóbulos rojos, plaquetas o plasma).
  componente: Componente;
  // Día en que se extrajo la sangre; desde ahí se calcula el vencimiento (R1).
  fecha_extraccion: CalendarDate;
  // Estado actual de la unidad.
  estado: Estado;
}

/** Una unidad del inventario con su vencimiento ya calculado (R1). */
export interface UnidadInventario {
  unidad_id: string;
  grupo: Grupo;
  componente: Componente;
  estado: Estado;
  // Fecha de vencimiento = fecha_extraccion + vida útil del componente.
  vence: CalendarDate;
}
