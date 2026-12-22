import type { CalendarDate } from './calendarDate.ts';

/**
 * Tipos base del dominio. Viven aquí (y no en la capa de infraestructura)
 * para que la lógica de negocio no dependa de cómo se leen los archivos.
 */

export const GRUPOS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export const COMPONENTES = ['globulos_rojos', 'plaquetas', 'plasma'] as const;
export const ESTADOS = ['disponible', 'reservada', 'transfundida', 'descartada'] as const;

export type Grupo = (typeof GRUPOS)[number];
export type Componente = (typeof COMPONENTES)[number];
export type Estado = (typeof ESTADOS)[number];

/** Una unidad tal como se registra: con su fecha de extracción. */
export interface UnidadRegistro {
  unidad_id: string;
  grupo: Grupo;
  componente: Componente;
  fecha_extraccion: CalendarDate;
  estado: Estado;
}

/** Una unidad del inventario con su vencimiento ya calculado (R1). */
export interface UnidadInventario {
  unidad_id: string;
  grupo: Grupo;
  componente: Componente;
  estado: Estado;
  vence: CalendarDate;
}
