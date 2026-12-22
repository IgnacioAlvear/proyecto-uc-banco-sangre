// Comparación de fechas y su tipo.
import { compareDates, type CalendarDate } from './calendarDate.ts';
// Cálculo de días restantes y de si una unidad está vencida.
import { daysUntilExpiry, isExpired } from './expiry.ts';
// Lista de grupos y tipos del dominio.
import { GRUPOS, type Componente, type Estado, type Grupo, type UnidadInventario } from './types.ts';

/**
 * R7 — Alertas. Funciones puras: reciben el inventario y los umbrales
 * (de docs/umbrales.json) y devuelven qué avisar. No tocan la base de datos.
 */

/** Una alerta de "esta unidad vence pronto". */
export interface AlertaVencimiento {
  unidad_id: string;
  grupo: Grupo;
  componente: Componente;
  estado: Estado;
  vence: CalendarDate;
  // Días que quedan hasta el vencimiento (0 = vence hoy).
  dias_restantes: number;
  // Texto legible, por ejemplo "vence en 1 día".
  mensaje: string;
}

/** Una alerta de "este grupo está bajo su umbral". */
export interface AlertaStock {
  grupo: Grupo;
  // Unidades disponibles hoy.
  disponibles: number;
  // Mínimo deseado (de umbrales.json).
  umbral: number;
  /** Cuántas unidades faltan para llegar al umbral. */
  faltan_para_umbral: number;
}

/** "vence hoy", "vence en 1 día", "vence en 3 días" (mismo texto que CA4). */
export function mensajeVencimiento(dias: number): string {
  // Caso especial: vence hoy.
  if (dias === 0) return 'vence hoy';
  // Singular: "1 día".
  if (dias === 1) return 'vence en 1 día';
  // Plural para el resto.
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
    // Solo unidades que todavía se pueden usar (disponibles o reservadas).
    .filter((u) => u.estado === 'disponible' || u.estado === 'reservada')
    // Se excluyen las ya vencidas.
    .filter((u) => !isExpired(u.vence, today))
    // Se calcula cuántos días le quedan a cada una.
    .map((u) => ({ u, dias: daysUntilExpiry(u.vence, today) }))
    // Se dejan solo las que están dentro del margen de alerta de su componente.
    .filter(({ u, dias }) => dias <= diasAlerta[u.componente])
    // Se ordenan: primero la que vence antes; a igual fecha, por id.
    .sort((a, b) => compareDates(a.u.vence, b.u.vence) || a.u.unidad_id.localeCompare(b.u.unidad_id))
    // Se arma el objeto de alerta con su mensaje.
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
  // Se parte con un contador en 0 para cada uno de los 8 grupos.
  const stock = Object.fromEntries(GRUPOS.map((g) => [g, 0])) as Record<Grupo, number>;
  // Se recorre el inventario.
  for (const u of inventario) {
    // Solo cuentan glóbulos rojos disponibles y no vencidos.
    if (u.componente === 'globulos_rojos' && u.estado === 'disponible' && !isExpired(u.vence, today)) {
      // Se suma 1 al contador del grupo de la unidad.
      stock[u.grupo] += 1;
    }
  }
  // Se devuelve el conteo por grupo.
  return stock;
}

/** Grupos de glóbulos rojos con stock disponible ESTRICTAMENTE bajo su umbral (10 de 10 no alerta). */
export function alertasStock(
  inventario: readonly UnidadInventario[],
  today: CalendarDate,
  umbrales: Readonly<Record<Grupo, number>>,
): AlertaStock[] {
  // Se cuenta el stock disponible por grupo.
  const stock = stockDisponible(inventario, today);
  // Se dejan los grupos con stock menor que el umbral ("<", no "<=") y se arma la alerta de cada uno.
  return GRUPOS.filter((g) => stock[g] < umbrales[g]).map((g) => ({
    grupo: g,
    disponibles: stock[g],
    umbral: umbrales[g],
    faltan_para_umbral: umbrales[g] - stock[g],
  }));
}
