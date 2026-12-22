/**
 * Errores de negocio con un código estable. En la etapa 5 cada código se
 * traduce a una respuesta HTTP (404, 409, 422…).
 */
export type CodigoError =
  | 'NO_ENCONTRADA'
  | 'YA_EXISTE'
  | 'DATOS_INVALIDOS'
  | 'TRANSICION_INVALIDA'
  | 'UNIDAD_VENCIDA'
  | 'RESERVA_VENCIDA'
  | 'CONFLICTO_REQUEST_ID'
  | 'SOLICITUD_NO_EN_ESPERA'
  | 'SIN_UNIDADES';

export class BancoError extends Error {
  readonly code: CodigoError;

  constructor(code: CodigoError, message: string) {
    super(message);
    this.name = 'BancoError';
    this.code = code;
  }
}
