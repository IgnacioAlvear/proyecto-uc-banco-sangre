// Lista de grupos y tipos del dominio.
import { GRUPOS, type Componente, type Grupo } from './types.ts';

/**
 * Extra — Recomendación de cuántas unidades de glóbulos rojos pedir esta semana.
 *
 * Fórmula (decidida por Ignacio, opción 1):
 *   pedir = máx(0, umbral + demanda observada − stock disponible)
 *
 * - Cubre que se repita la demanda observada y, además, recupera el umbral.
 * - Solo hay solicitudes de UN día (16-12): no se extrapola a 7 días, para no
 *   inventar datos.
 * - La demanda se mide por el grupo del RECEPTOR. Es una simplificación: un
 *   receptor B- puede terminar consumiendo O- (R4), y eso no se refleja aquí.
 */

/** Lo mínimo que se necesita de cada solicitud para medir la demanda. */
export interface SolicitudObservada {
  request_id: string;
  receptor_grupo: Grupo;
  componente: Componente;
  cantidad: number;
}

/** Recomendación para un grupo, con los números que la explican. */
export interface RecomendacionGrupo {
  grupo: Grupo;
  stock_disponible: number;
  umbral: number;
  demanda_observada: number;
  // Unidades a pedir según la fórmula.
  pedir: number;
}

/** Unidades de glóbulos rojos pedidas por grupo de receptor. Un request_id repetido cuenta una sola vez (R6). */
export function demandaPorGrupo(solicitudes: readonly SolicitudObservada[]): Record<Grupo, number> {
  // Contador en 0 para cada grupo.
  const demanda = Object.fromEntries(GRUPOS.map((g) => [g, 0])) as Record<Grupo, number>;
  // request_id ya contados (para no sumar dos veces una solicitud repetida).
  const vistas = new Set<string>();
  // Se recorre cada solicitud.
  for (const s of solicitudes) {
    // Si ya se contó este request_id, se salta.
    if (vistas.has(s.request_id)) continue;
    // Se marca como contado.
    vistas.add(s.request_id);
    // Solo se suman las de glóbulos rojos, al grupo del receptor.
    if (s.componente === 'globulos_rojos') demanda[s.receptor_grupo] += s.cantidad;
  }
  // Total pedido por grupo.
  return demanda;
}

/** Aplica la fórmula de pedido a cada grupo. */
export function recomendarPedido(
  stock: Readonly<Record<Grupo, number>>,
  umbrales: Readonly<Record<Grupo, number>>,
  demanda: Readonly<Record<Grupo, number>>,
): RecomendacionGrupo[] {
  // Una fila por grupo, en el orden de GRUPOS.
  return GRUPOS.map((g) => ({
    grupo: g,
    stock_disponible: stock[g],
    umbral: umbrales[g],
    demanda_observada: demanda[g],
    // máx(0, ...) evita recomendar cantidades negativas cuando sobra stock.
    pedir: Math.max(0, umbrales[g] + demanda[g] - stock[g]),
  }));
}
