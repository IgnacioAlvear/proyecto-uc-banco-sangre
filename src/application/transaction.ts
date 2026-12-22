import type { AppContext } from './context.ts';
import { BancoError } from './errors.ts';
import { refreshInventory, type RefreshResult } from './refreshInventory.ts';

/**
 * Ejecuta un caso de uso en UNA transacción, precedido del mantenimiento lazy
 * (descartar vencidas y liberar reservas vencidas).
 *
 * Qué pasa si algo falla:
 *  - Rechazo de negocio (BancoError, p. ej. "unidad vencida"): se GUARDA el
 *    mantenimiento y después se informa el rechazo. Así, R5 se cumple: la unidad
 *    vencida queda descartada aunque la operación se rechace (CA6).
 *    Regla para los casos de uso: un BancoError se lanza ANTES de escribir nada propio.
 *  - Error inesperado (bug, conflicto de concurrencia…): se deshace TODO.
 */
export function enTransaccion<T>(ctx: AppContext, fn: (mantenimiento: RefreshResult) => T): T {
  const resultado = ctx.store.transaction(() => {
    const mantenimiento = refreshInventory(ctx);
    try {
      return { ok: true as const, valor: fn(mantenimiento) };
    } catch (e) {
      if (e instanceof BancoError) return { ok: false as const, error: e };
      throw e;
    }
  });
  if (!resultado.ok) throw resultado.error;
  return resultado.valor;
}
