// Funciones puras de alertas (R7) y sus tipos.
import {
  alertasStock,
  alertasVencimiento,
  stockDisponible,
  type AlertaStock,
  type AlertaVencimiento,
} from '../domain/alerts.ts';
// Funciones puras de la recomendación de pedido (extra) y sus tipos.
import {
  demandaPorGrupo,
  recomendarPedido,
  type RecomendacionGrupo,
  type SolicitudObservada,
} from '../domain/restock.ts';
// Selección de donantes (R8); se renombra para no chocar con la función de este archivo.
import { donantesAConvocar as donantesDelGrupo, type DonanteAConvocar } from '../domain/donors.ts';
// Tipos del dominio.
import type { Componente, Grupo } from '../domain/types.ts';
// Tipo del contexto.
import type { AppContext } from './context.ts';
// Ejecutor de casos de uso en una transacción con mantenimiento lazy.
import { enTransaccion } from './transaction.ts';

/** Lo que se necesita de docs/umbrales.json. */
export interface UmbralesConfig {
  // Stock mínimo deseado por grupo.
  umbral_stock_disponible_por_grupo: Readonly<Record<Grupo, number>>;
  // Días de anticipación de la alerta de vencimiento por componente.
  alerta_vencimiento_dias: Readonly<Record<Componente, number>>;
}

/** Alerta de stock bajo, más la demanda que está esperando. */
export interface AlertaStockConDemanda extends AlertaStock {
  /** Solicitudes de este grupo de receptor que esperan decisión del encargado. */
  solicitudes_en_espera: number;
  /** Unidades que piden en total esas solicitudes. */
  unidades_pedidas_en_espera: number;
}

/** Respuesta de GET /alertas. */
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
  // Se ejecuta en una transacción (incluye el mantenimiento lazy).
  return enTransaccion(ctx, () => {
    // Fecha de hoy según el reloj inyectado.
    const today = ctx.clock.today();
    // Unidades que todavía cuentan (disponibles o reservadas).
    const inventario = ctx.store.listUnits(['disponible', 'reservada']);
    // Solicitudes que esperan decisión del encargado.
    const enEspera = ctx.store.listRequests('en_espera');
    return {
      fecha: today,
      // Alertas de vencimiento según los días de umbrales.json.
      vencimiento: alertasVencimiento(inventario, today, umbrales.alerta_vencimiento_dias),
      // Alertas de stock, y a cada una se le agrega la demanda en espera de su grupo.
      stock: alertasStock(inventario, today, umbrales.umbral_stock_disponible_por_grupo).map((a) => {
        // Solicitudes en espera cuyo receptor es de este grupo.
        const delGrupo = enEspera.filter((r) => r.receptor_grupo === a.grupo);
        return {
          // Se copian los datos de la alerta.
          ...a,
          // Cuántas solicitudes esperan.
          solicitudes_en_espera: delGrupo.length,
          // Suma de las unidades que piden esas solicitudes.
          unidades_pedidas_en_espera: delGrupo.reduce((total, r) => total + r.cantidad, 0),
        };
      }),
    };
  });
}

/** Respuesta de GET /recomendacion-pedido. */
export interface RecomendacionPedido {
  fecha: string;
  // La fórmula en texto, para que quien lea la respuesta sepa de dónde salen los números.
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
    // Fecha de hoy.
    const today = ctx.clock.today();
    // Stock disponible por grupo, contado sobre las unidades disponibles.
    const stock = stockDisponible(ctx.store.listUnits(['disponible']), today);
    // Se aplica la fórmula a cada grupo con la demanda observada.
    const grupos = recomendarPedido(stock, umbrales.umbral_stock_disponible_por_grupo, demandaPorGrupo(solicitudes));
    return {
      fecha: today,
      formula: 'pedir = máx(0, umbral + demanda observada − stock disponible)',
      // Total sumando lo que hay que pedir de cada grupo.
      total_a_pedir: grupos.reduce((total, g) => total + g.pedir, 0),
      grupos,
    };
  });
}

/** Donantes a convocar de un grupo. */
export interface ConvocatoriaGrupo {
  grupo: Grupo;
  // true si el grupo está bajo su umbral.
  en_alerta: boolean;
  donantes: DonanteAConvocar[];
}

/**
 * R8 — Donantes a convocar.
 * - Con `grupo`: los elegibles de ese grupo (indicando si el grupo está en alerta).
 * - Sin `grupo`: una lista por cada grupo en alerta de stock.
 */
export function donantesAConvocar(ctx: AppContext, umbrales: UmbralesConfig, grupo?: Grupo): ConvocatoriaGrupo[] {
  // Fecha de hoy.
  const today = ctx.clock.today();
  // Se calculan las alertas de stock (esto ya aplica el mantenimiento lazy).
  const { stock } = obtenerAlertas(ctx, umbrales);
  // Conjunto de grupos en alerta, para preguntar rápido si un grupo lo está.
  const enAlerta = new Set(stock.map((a) => a.grupo));
  // Si se pidió un grupo, solo ese; si no, todos los grupos en alerta.
  const grupos = grupo ? [grupo] : stock.map((a) => a.grupo);
  // Para cada grupo: si está en alerta y la lista ordenada de donantes elegibles (solo del mismo grupo).
  return grupos.map((g) => ({
    grupo: g,
    en_alerta: enAlerta.has(g),
    donantes: donantesDelGrupo(ctx.store.listDonors(g), g, today),
  }));
}
