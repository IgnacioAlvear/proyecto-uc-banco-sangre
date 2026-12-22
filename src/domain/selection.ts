import { compareDates, type CalendarDate } from './calendarDate.ts';
import { isCompatible } from './compatibility.ts';
import { isExpired } from './expiry.ts';
import type { Componente, Grupo, UnidadInventario } from './types.ts';

/**
 * R4 — Orden de preferencia al reservar glóbulos rojos:
 *   nivel 1: grupo idéntico al del receptor
 *   nivel 2: compatibles que no sean O negativo
 *   nivel 3: O negativo (el donante universal se cuida para quien no tiene otra opción)
 * A igual nivel, primero la unidad que vence antes.
 *
 * Esta función es pura: no reserva nada ni toca la base de datos. Solo dice
 * qué unidades conviene usar; la reserva real (transacción) es la etapa 3.
 */

export type NivelPreferencia = 1 | 2 | 3;

/** Nivel de preferencia de un donante para un receptor, o null si no es compatible. */
export function preferenceLevel(receptor: Grupo, donante: Grupo): NivelPreferencia | null {
  if (!isCompatible(receptor, donante)) return null;
  if (donante === receptor) return 1;
  if (donante !== 'O-') return 2;
  return 3;
}

export interface PedidoSeleccion {
  receptor: Grupo;
  componente: Componente;
  cantidad: number;
}

export interface Candidata {
  unidad: UnidadInventario;
  nivel: NivelPreferencia;
}

export type ResultadoSeleccion = 'completa' | 'parcial' | 'sin_unidades_compatibles';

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

export class UnsupportedComponentError extends Error {
  constructor(componente: Componente) {
    super(`La selección por compatibilidad solo aplica a glóbulos rojos (recibido: ${componente})`);
    this.name = 'UnsupportedComponentError';
  }
}

function compareCandidatas(a: Candidata, b: Candidata): number {
  return (
    a.nivel - b.nivel ||
    compareDates(a.unidad.vence, b.unidad.vence) ||
    // Desempate final por id, para que el resultado sea siempre el mismo.
    a.unidad.unidad_id.localeCompare(b.unidad.unidad_id)
  );
}

export function selectUnits(
  pedido: PedidoSeleccion,
  inventario: readonly UnidadInventario[],
  today: CalendarDate,
): Seleccion {
  if (pedido.componente !== 'globulos_rojos') {
    throw new UnsupportedComponentError(pedido.componente);
  }
  if (!Number.isInteger(pedido.cantidad) || pedido.cantidad < 1) {
    throw new Error(`La cantidad debe ser un entero mayor que 0 (recibido: ${pedido.cantidad})`);
  }

  const ranking: Candidata[] = [];
  const vencidas: UnidadInventario[] = [];

  for (const unidad of inventario) {
    if (unidad.componente !== pedido.componente || unidad.estado !== 'disponible') continue;
    const nivel = preferenceLevel(pedido.receptor, unidad.grupo);
    if (nivel === null) continue;
    if (isExpired(unidad.vence, today)) {
      vencidas.push(unidad); // R5: nunca se reserva; se descarta al evaluarla.
      continue;
    }
    ranking.push({ unidad, nivel });
  }

  ranking.sort(compareCandidatas);
  const elegidas = ranking.slice(0, pedido.cantidad).map((c) => c.unidad);
  const faltan = pedido.cantidad - elegidas.length;

  const resultado: ResultadoSeleccion =
    elegidas.length === 0 ? 'sin_unidades_compatibles' : faltan > 0 ? 'parcial' : 'completa';

  return { resultado, elegidas, faltan, ranking, vencidas };
}
