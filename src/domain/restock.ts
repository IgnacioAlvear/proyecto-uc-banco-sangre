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

export interface SolicitudObservada {
  request_id: string;
  receptor_grupo: Grupo;
  componente: Componente;
  cantidad: number;
}

export interface RecomendacionGrupo {
  grupo: Grupo;
  stock_disponible: number;
  umbral: number;
  demanda_observada: number;
  pedir: number;
}

/** Unidades de glóbulos rojos pedidas por grupo de receptor. Un request_id repetido cuenta una sola vez (R6). */
export function demandaPorGrupo(solicitudes: readonly SolicitudObservada[]): Record<Grupo, number> {
  const demanda = Object.fromEntries(GRUPOS.map((g) => [g, 0])) as Record<Grupo, number>;
  const vistas = new Set<string>();
  for (const s of solicitudes) {
    if (vistas.has(s.request_id)) continue;
    vistas.add(s.request_id);
    if (s.componente === 'globulos_rojos') demanda[s.receptor_grupo] += s.cantidad;
  }
  return demanda;
}

export function recomendarPedido(
  stock: Readonly<Record<Grupo, number>>,
  umbrales: Readonly<Record<Grupo, number>>,
  demanda: Readonly<Record<Grupo, number>>,
): RecomendacionGrupo[] {
  return GRUPOS.map((g) => ({
    grupo: g,
    stock_disponible: stock[g],
    umbral: umbrales[g],
    demanda_observada: demanda[g],
    pedir: Math.max(0, umbrales[g] + demanda[g] - stock[g]),
  }));
}
