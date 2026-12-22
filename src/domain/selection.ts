// Comparación de fechas (para ordenar por vencimiento) y el tipo de fecha.
import { compareDates, type CalendarDate } from './calendarDate.ts';
// Regla R3: ¿el receptor puede recibir de este grupo?
import { isCompatible } from './compatibility.ts';
// Regla R5: ¿la unidad ya venció?
import { isExpired } from './expiry.ts';
// Tipos del dominio.
import type { Componente, Grupo, UnidadInventario } from './types.ts';

/**
 * R4 — Orden de preferencia al reservar glóbulos rojos:
 *   nivel 1: grupo idéntico al del receptor
 *   nivel 2: compatibles que no sean O negativo
 *   nivel 3: O negativo (el donante universal se cuida para quien no tiene otra opción)
 * A igual nivel, primero la unidad que vence antes.
 * Si también vencen el mismo día, primero la que se registró antes (decisión de
 * Ignacio, 22-12-2026). El inventario debe llegar en orden de registro, como lo
 * entrega Store.listUnits.
 *
 * Esta función es pura: no reserva nada ni toca la base de datos. Solo dice
 * qué unidades conviene usar; la reserva real (transacción) es la etapa 3.
 */

// Los tres niveles posibles (1 = el mejor).
export type NivelPreferencia = 1 | 2 | 3;

/** Nivel de preferencia de un donante para un receptor, o null si no es compatible. */
export function preferenceLevel(receptor: Grupo, donante: Grupo): NivelPreferencia | null {
  // Si no es compatible (R3), la unidad no sirve: no tiene nivel.
  if (!isCompatible(receptor, donante)) return null;
  // Nivel 1: mismo grupo exacto.
  if (donante === receptor) return 1;
  // Nivel 2: compatible, pero no O- (se usa antes que el O-).
  if (donante !== 'O-') return 2;
  // Nivel 3: solo queda O- (el último recurso).
  return 3;
}

/** Lo que se pide: grupo del receptor, componente y cuántas unidades. */
export interface PedidoSeleccion {
  receptor: Grupo;
  componente: Componente;
  cantidad: number;
}

/** Una unidad que sirve, junto con su nivel de preferencia. */
export interface Candidata {
  unidad: UnidadInventario;
  nivel: NivelPreferencia;
}

// Resultado de la selección: alcanzó todo, alcanzó parte, o no hay ninguna compatible.
export type ResultadoSeleccion = 'completa' | 'parcial' | 'sin_unidades_compatibles';

/** Respuesta completa de la selección. */
export interface Seleccion {
  resultado: ResultadoSeleccion;
  /** Las unidades a reservar, en orden de preferencia (como máximo `cantidad`). */
  elegidas: UnidadInventario[];
  /** Cuántas unidades faltaron para completar el pedido. */
  faltan: number;
  /** Todas las candidatas usables en orden de preferencia (sirve para explicar la decisión). */
  ranking: Candidata[];
  /** Candidatas compatibles que estaban "disponibles" pero ya vencieron: hay que descartarlas (R5). */
  vencidas: UnidadInventario[];
}

/** Error para pedidos de plaquetas o plasma (la compatibilidad solo cubre glóbulos rojos). */
export class UnsupportedComponentError extends Error {
  constructor(componente: Componente) {
    // Mensaje que explica por qué se rechaza.
    super(`La selección por compatibilidad solo aplica a glóbulos rojos (recibido: ${componente})`);
    // Nombre del error, para reconocerlo al capturarlo.
    this.name = 'UnsupportedComponentError';
  }
}

/** Criterio de orden entre dos candidatas (negativo = `a` va primero). */
function compareCandidatas(a: Candidata, b: Candidata): number {
  // El operador || pasa al siguiente criterio solo si el anterior empata (da 0).
  return (
    // 1º: menor nivel primero (1 antes que 2, 2 antes que 3).
    a.nivel - b.nivel ||
    // 2º: a igual nivel, la que vence antes.
    compareDates(a.unidad.vence, b.unidad.vence)
  );
  // 3º: si todo empata, la comparación da 0 y `sort` (que en JavaScript es estable)
  // mantiene el orden en que llegaron: el orden de registro.
}

/** Elige qué unidades reservar para un pedido, según R3, R4 y R5. */
export function selectUnits(
  pedido: PedidoSeleccion,
  inventario: readonly UnidadInventario[],
  today: CalendarDate,
): Seleccion {
  // Solo se aceptan pedidos de glóbulos rojos.
  if (pedido.componente !== 'globulos_rojos') {
    throw new UnsupportedComponentError(pedido.componente);
  }
  // La cantidad debe ser un entero positivo.
  if (!Number.isInteger(pedido.cantidad) || pedido.cantidad < 1) {
    throw new Error(`La cantidad debe ser un entero mayor que 0 (recibido: ${pedido.cantidad})`);
  }

  // Unidades usables, con su nivel (se ordenan después).
  const ranking: Candidata[] = [];
  // Unidades compatibles que ya vencieron (para descartarlas).
  const vencidas: UnidadInventario[] = [];

  // Se revisa cada unidad del inventario.
  for (const unidad of inventario) {
    // Se ignoran las de otro componente y las que no están disponibles.
    if (unidad.componente !== pedido.componente || unidad.estado !== 'disponible') continue;
    // Se calcula el nivel de preferencia según el grupo.
    const nivel = preferenceLevel(pedido.receptor, unidad.grupo);
    // Si no es compatible, se ignora.
    if (nivel === null) continue;
    // Si está vencida, se separa para descartarla y no se considera.
    if (isExpired(unidad.vence, today)) {
      vencidas.push(unidad); // R5: nunca se reserva; se descarta al evaluarla.
      continue;
    }
    // Si pasó todos los filtros, es candidata.
    ranking.push({ unidad, nivel });
  }

  // Se ordenan las candidatas por nivel y vencimiento (los empates conservan el orden de registro).
  ranking.sort(compareCandidatas);
  // Se toman las primeras N (N = cantidad pedida) y se quedan solo las unidades.
  const elegidas = ranking.slice(0, pedido.cantidad).map((c) => c.unidad);
  // Cuántas faltaron para completar el pedido (0 si alcanzó).
  const faltan = pedido.cantidad - elegidas.length;

  // Se clasifica el resultado: ninguna, algunas (parcial) o todas (completa).
  const resultado: ResultadoSeleccion =
    elegidas.length === 0 ? 'sin_unidades_compatibles' : faltan > 0 ? 'parcial' : 'completa';

  // Se devuelve todo: quien llama decide qué hacer (por la decisión 3, una parcial no reserva nada).
  return { resultado, elegidas, faltan, ranking, vencidas };
}
