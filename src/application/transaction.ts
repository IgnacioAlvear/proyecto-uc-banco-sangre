// Tipo del contexto (store + reloj).
import type { AppContext } from './context.ts';
// Error de negocio (rechazo esperado).
import { BancoError } from './errors.ts';
// Mantenimiento lazy y el tipo de su resultado.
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
// <T> es genérico: la función devuelve lo mismo que devuelva `fn`.
export function enTransaccion<T>(ctx: AppContext, fn: (mantenimiento: RefreshResult) => T): T {
  // Todo lo de adentro corre en una sola transacción de la base de datos.
  const resultado = ctx.store.transaction(() => {
    // Primero el mantenimiento: descartar vencidas y liberar reservas de más de 24 h.
    const mantenimiento = refreshInventory(ctx);
    try {
      // Se ejecuta el caso de uso; si sale bien, se devuelve su valor marcado como "ok".
      return { ok: true as const, valor: fn(mantenimiento) };
    } catch (e) {
      // Si fue un rechazo de negocio, NO se relanza aquí: se devuelve como resultado,
      // para que la transacción se confirme y el mantenimiento quede guardado.
      if (e instanceof BancoError) return { ok: false as const, error: e };
      // Cualquier otro error se relanza: la transacción se deshace completa.
      throw e;
    }
  });
  // Ya confirmada la transacción, si hubo rechazo de negocio se informa ahora.
  if (!resultado.ok) throw resultado.error;
  // Si todo salió bien, se devuelve el valor del caso de uso.
  return resultado.valor;
}
