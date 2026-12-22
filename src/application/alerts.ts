import {
  alertasStock,
  alertasVencimiento,
  stockDisponible,
  type AlertaStock,
  type AlertaVencimiento,
} from '../domain/alerts.ts';
import {
  demandaPorGrupo,
  recomendarPedido,
  type RecomendacionGrupo,
  type SolicitudObservada,
} from '../domain/restock.ts';
import { donantesAConvocar as donantesDelGrupo, type DonanteAConvocar } from '../domain/donors.ts';
import type { Componente, Grupo } from '../domain/types.ts';
import type { AppContext } from './context.ts';
import { enTransaccion } from './transaction.ts';

/** Lo que se necesita de docs/umbrales.json. */
export interface UmbralesConfig {
  umbral_stock_disponible_por_grupo: Readonly<Record<Grupo, number>>;
  alerta_vencimiento_dias: Readonly<Record<Componente, number>>;
}

export interface AlertaStockConDemanda extends AlertaStock {
  /** Solicitudes de este grupo de receptor que esperan decisión del encargado. */
  solicitudes_en_espera: number;
  /** Unidades que piden en total esas solicitudes. */
  unidades_pedidas_en_espera: number;
}

export interface Alertas {
  fecha: string;
  vencimiento: AlertaVencimiento[];
  stock: AlertaStockConDemanda[];
}

/**
 * R7 — Alertas de vencimiento y de stock bajo. Antes se aplica el vencimiento
 * lazy, para no avisar de unidades que ya debieron descartarse.
 * Extra: cada grupo en alerta muestra la demanda que espera en la cola del encargado.
 */
export function obtenerAlertas(ctx: AppContext, umbrales: UmbralesConfig): Alertas {
  return enTransaccion(ctx, () => {
    const today = ctx.clock.today();
    const inventario = ctx.store.listUnits(['disponible', 'reservada']);
    const enEspera = ctx.store.listRequests('en_espera');
    return {
      fecha: today,
      vencimiento: alertasVencimiento(inventario, today, umbrales.alerta_vencimiento_dias),
      stock: alertasStock(inventario, today, umbrales.umbral_stock_disponible_por_grupo).map((a) => {
        const delGrupo = enEspera.filter((r) => r.receptor_grupo === a.grupo);
        return {
          ...a,
          solicitudes_en_espera: delGrupo.length,
          unidades_pedidas_en_espera: delGrupo.reduce((total, r) => total + r.cantidad, 0),
        };
      }),
    };
  });
}

export interface RecomendacionPedido {
  fecha: string;
  formula: string;
  total_a_pedir: number;
  grupos: RecomendacionGrupo[];
}

/**
 * Extra — Cuántas unidades de glóbulos rojos pedir esta semana, por grupo.
 * Stock: el disponible ahora (con vencimiento lazy aplicado).
 * Demanda: la observada en `solicitudes` (docs/solicitudes.jsonl).
 */
export function recomendacionPedido(
  ctx: AppContext,
  umbrales: UmbralesConfig,
  solicitudes: readonly SolicitudObservada[],
): RecomendacionPedido {
  return enTransaccion(ctx, () => {
    const today = ctx.clock.today();
    const stock = stockDisponible(ctx.store.listUnits(['disponible']), today);
    const grupos = recomendarPedido(stock, umbrales.umbral_stock_disponible_por_grupo, demandaPorGrupo(solicitudes));
    return {
      fecha: today,
      formula: 'pedir = máx(0, umbral + demanda observada − stock disponible)',
      total_a_pedir: grupos.reduce((total, g) => total + g.pedir, 0),
      grupos,
    };
  });
}

export interface ConvocatoriaGrupo {
  grupo: Grupo;
  en_alerta: boolean;
  donantes: DonanteAConvocar[];
}

/**
 * R8 — Donantes a convocar.
 * - Con `grupo`: los elegibles de ese grupo (indicando si el grupo está en alerta).
 * - Sin `grupo`: una lista por cada grupo en alerta de stock.
 */
export function donantesAConvocar(ctx: AppContext, umbrales: UmbralesConfig, grupo?: Grupo): ConvocatoriaGrupo[] {
  const today = ctx.clock.today();
  const { stock } = obtenerAlertas(ctx, umbrales);
  const enAlerta = new Set(stock.map((a) => a.grupo));
  const grupos = grupo ? [grupo] : stock.map((a) => a.grupo);
  return grupos.map((g) => ({
    grupo: g,
    en_alerta: enAlerta.has(g),
    donantes: donantesDelGrupo(ctx.store.listDonors(g), g, today),
  }));
}
