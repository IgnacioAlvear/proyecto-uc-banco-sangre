/**
 * Errores de negocio con un código estable. En la etapa 5 cada código se
 * traduce a una respuesta HTTP (404, 409, 422…).
 */
// Lista cerrada de códigos posibles; TypeScript avisa si se usa uno que no está aquí.
// El código HTTP de cada uno está en la tabla HTTP_STATUS de src/api/app.ts.
export type CodigoError =
  // No existe la unidad o solicitud buscada (→ 404).
  | 'NO_ENCONTRADA'
  // Se intenta crear algo con un id que ya existe (→ 409).
  | 'YA_EXISTE'
  // Los datos enviados no son válidos (→ 400).
  | 'DATOS_INVALIDOS'
  // Cambio de estado no permitido por R2 (→ 409).
  | 'TRANSICION_INVALIDA'
  // La unidad está vencida (R5) (→ 422).
  | 'UNIDAD_VENCIDA'
  // La reserva cumplió 24 h y se liberó (→ 422).
  | 'RESERVA_VENCIDA'
  // Mismo request_id con datos distintos (→ 409).
  | 'CONFLICTO_REQUEST_ID'
  // Se intenta decidir sobre una solicitud que no está en espera (→ 409).
  | 'SOLICITUD_NO_EN_ESPERA'
  // No hay ninguna unidad que se pueda reservar (→ 422).
  | 'SIN_UNIDADES';

/** Error de negocio: un rechazo esperado, no una falla del programa. */
export class BancoError extends Error {
  // Código que la API traduce a un estado HTTP.
  readonly code: CodigoError;

  constructor(code: CodigoError, message: string) {
    // El mensaje legible queda en `message` (comportamiento estándar de Error).
    super(message);
    // Nombre del error, para reconocerlo.
    this.name = 'BancoError';
    // Se guarda el código.
    this.code = code;
  }
}
