import { compareDates, type CalendarDate } from './calendarDate.ts';
import { daysUntilExpiry, isExpired } from './expiry.ts';
import { GRUPOS, type Componente, type Estado, type Grupo, type UnidadInventario } from './types.ts';

/**
 * R7 — Alertas. Funciones puras: reciben el inventario y los umbrales
 * (de docs/umbrales.json) y devuelven qué avisar. No tocan la base de datos.
 */

export interface AlertaVencimiento {
  unidad_id: string;
  grupo: Grupo;
  componente: Componente;
  estado: Estado;
  vence: CalendarDate;
  dias_restantes: number;
  mensaje: string;
}

export interface AlertaStock {
  grupo: Grupo;
  disponibles: number;
  umbral: number;
  /** Cuántas unidades faltan para llegar al umbral. */
  faltan_para_umbral: number;
}

/** "vence hoy", "vence en 1 día", "vence en 3 días" (mismo texto que CA4). */
export function mensajeVencimiento(dias: number): string {
  if (dias === 0) return 'vence hoy';
  if (dias === 1) return 'vence en 1 día';
  return `vence en ${dias} días`;
}

/**
 * Unidades que vencen en N días o menos (N por componente: 3, o 1 para plaquetas).
 * Incluye las reservadas: si no se transfunden a tiempo, también se pierden.
 * Las ya vencidas no aparecen: esas se descartan (R5).
 */
export function alertasVencimiento(
  inventario: readonly UnidadInventario[],
  today: CalendarDate,
  diasAlerta: Readonly<Record<Componente, number>>,
): AlertaVencimiento[] {
  return inventario
    .filter((u) => u.estado === 'disponible' || u.estado === 'reservada')
    .filter((u) => !isExpired(u.vence, today))
    .map((u) => ({ u, dias: daysUntilExpiry(u.vence, today) }))
    .filter(({ u, dias }) => dias <= diasAlerta[u.componente])
    .sort((a, b) => compareDates(a.u.vence, b.u.vence) || a.u.unidad_id.localeCompare(b.u.unidad_id))
    .map(({ u, dias }) => ({
      unidad_id: u.unidad_id,
      grupo: u.grupo,
      componente: u.componente,
      estado: u.estado,
      vence: u.vence,
      dias_restantes: dias,
      mensaje: mensajeVencimiento(dias),
    }));
}

/** Glóbulos rojos disponibles (y no vencidos) por grupo. */
export function stockDisponible(
  inventario: readonly UnidadInventario[],
  today: CalendarDate,
): Record<Grupo, number> {
  const stock = Object.fromEntries(GRUPOS.map((g) => [g, 0])) as Record<Grupo, number>;
  for (const u of inventario) {
    if (u.componente === 'globulos_rojos' && u.estado === 'disponible' && !isExpired(u.vence, today)) {
      stock[u.grupo] += 1;
    }
  }
  return stock;
}

/** Grupos de glóbulos rojos con stock disponible ESTRICTAMENTE bajo su umbral (10 de 10 no alerta). */
export function alertasStock(
  inventario: readonly UnidadInventario[],
  today: CalendarDate,
  umbrales: Readonly<Record<Grupo, number>>,
): AlertaStock[] {
  const stock = stockDisponible(inventario, today);
  return GRUPOS.filter((g) => stock[g] < umbrales[g]).map((g) => ({
    grupo: g,
    disponibles: stock[g],
    umbral: umbrales[g],
    faltan_para_umbral: umbrales[g] - stock[g],
  }));
}
