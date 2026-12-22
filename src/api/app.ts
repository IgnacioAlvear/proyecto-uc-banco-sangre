// Plugin que genera la especificación OpenAPI a partir de las rutas.
import swagger from '@fastify/swagger';
// Plugin que muestra esa especificación como página web interactiva (Swagger UI).
import swaggerUi from '@fastify/swagger-ui';
// Fastify: el framework HTTP.
import Fastify, { type FastifyInstance } from 'fastify';
// Error que lanza Zod cuando una entrada no cumple el esquema.
import { ZodError } from 'zod';
// Tipos de la capa de aplicación.
import type { UmbralesConfig } from '../application/alerts.ts';
import type { AppContext } from '../application/context.ts';
// Error de negocio y su lista de códigos.
import { BancoError, type CodigoError } from '../application/errors.ts';
import type { SolicitudInput } from '../application/requests.ts';
// Tipo del reloj fijo (para la demo).
import type { FixedClock } from '../clock.ts';
// Errores técnicos que también se traducen a HTTP 409.
import { InvalidTransitionError } from '../domain/unitState.ts';
import { ConcurrencyConflictError } from '../infrastructure/store.ts';
// Grupos de rutas, uno por archivo.
import { rutasAlertas } from './routes/alertas.ts';
import { rutasDemo } from './routes/demo.ts';
import { rutasSolicitudes } from './routes/solicitudes.ts';
import { rutasUnidades } from './routes/unidades.ts';

/** Todo lo que la API necesita para funcionar (se inyecta desde server.ts o desde las pruebas). */
export interface AppDeps {
  // Store + reloj.
  ctx: AppContext;
  // Umbrales de docs/umbrales.json.
  umbrales: UmbralesConfig;
  /** Demanda observada (docs/solicitudes.jsonl) para la recomendación de pedido. */
  solicitudesObservadas?: readonly SolicitudInput[];
  /** Solo en modo demo: reloj que se puede adelantar y solicitudes de docs/ para cargar. */
  demo?: { clock: FixedClock; solicitudes: readonly SolicitudInput[] } | undefined;
  // Si se muestran los registros (logs) de cada petición en la consola.
  logger?: boolean;
}

/** Código de error de negocio → código HTTP. */
const HTTP_STATUS: Record<CodigoError, number> = {
  // 400: la petición está mal formada o trae datos inválidos.
  DATOS_INVALIDOS: 400,
  // 404: no existe lo que se busca.
  NO_ENCONTRADA: 404,
  // 409: choca con el estado actual de los datos.
  YA_EXISTE: 409,
  CONFLICTO_REQUEST_ID: 409,
  TRANSICION_INVALIDA: 409,
  SOLICITUD_NO_EN_ESPERA: 409,
  // 422: la petición se entiende, pero una regla de negocio impide cumplirla.
  UNIDAD_VENCIDA: 422,
  RESERVA_VENCIDA: 422,
  SIN_UNIDADES: 422,
};

/** Construye la aplicación Fastify con Swagger y todas las rutas. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  // Se crea la instancia de Fastify; sin logs salvo que se pidan.
  const app = Fastify({ logger: deps.logger ?? false });

  // La validación la hace Zod dentro de cada ruta (mensajes claros, mismas reglas
  // que la carga de docs/). Los JSON Schema de las rutas son solo para Swagger.
  // Este "validador" no valida nada: devuelve los datos tal cual llegaron.
  app.setValidatorCompiler(() => (data) => ({ value: data }));

  // Manejador central de errores: traduce cada tipo de error a una respuesta HTTP.
  app.setErrorHandler((error, _req, reply) => {
    // Rechazo de negocio: se usa la tabla HTTP_STATUS y se envía código y mensaje.
    if (error instanceof BancoError) {
      return reply.status(HTTP_STATUS[error.code]).send({ error: error.code, mensaje: error.message });
    }
    // Entrada inválida según Zod: 400 con el detalle de cada campo con problema.
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'DATOS_INVALIDOS',
        mensaje: 'La entrada no es válida',
        detalles: error.issues.map((i) => ({ campo: i.path.join('.'), problema: i.message })),
      });
    }
    // Conflicto de concurrencia o cambio de estado no permitido: 409.
    if (error instanceof ConcurrencyConflictError || error instanceof InvalidTransitionError) {
      return reply.status(409).send({ error: 'CONFLICTO', mensaje: error.message });
    }
    // Errores propios de Fastify (por ejemplo, JSON mal escrito) traen su statusCode.
    const status = (error as { statusCode?: number }).statusCode;
    // Si es un error del cliente (4xx), se devuelve con su mensaje.
    if (status && status < 500) {
      return reply.status(status).send({ error: 'PETICION_INVALIDA', mensaje: (error as Error).message });
    }
    // Cualquier otra cosa es un error inesperado: se registra y se responde 500 sin detalles internos.
    app.log.error(error);
    return reply.status(500).send({ error: 'ERROR_INTERNO', mensaje: 'Error inesperado' });
  });

  // Se registra el generador de OpenAPI con la información general de la API.
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Banco de sangre — que no se venza ni falte',
        version: '1.0.0',
        description:
          'Inventario de un banco de sangre ficticio (datos 100 % ficticios). ' +
          'Reglas R1–R8 del enunciado. En modo demo el reloj parte el 16-12-2026 y se puede adelantar en "Demo".',
      },
      // Secciones en que se agrupan las rutas dentro de Swagger.
      tags: [
        { name: 'Solicitudes', description: 'Médico solicitante y acciones del encargado' },
        { name: 'Unidades', description: 'Tecnólogo: donaciones, transfusión, baja e inventario' },
        { name: 'Alertas y donantes', description: 'R7 y R8' },
        { name: 'Demo', description: 'Solo para la demostración: reloj y carga de solicitudes de docs/' },
      ],
    },
  });
  // La página de Swagger queda en /docs.
  await app.register(swaggerUi, { routePrefix: '/docs' });

  // La raíz "/" redirige a Swagger (oculta en la documentación).
  app.get('/', { schema: { hide: true } }, async (_req, reply) => reply.redirect('/docs'));
  // Ruta de salud (oculta): confirma que el servidor responde y muestra la fecha del reloj.
  app.get('/salud', { schema: { hide: true } }, async () => ({
    ok: true,
    hoy: deps.ctx.clock.today(),
    ahora: deps.ctx.clock.now().toISOString(),
  }));

  // Se registran los grupos de rutas.
  rutasSolicitudes(app, deps);
  rutasUnidades(app, deps);
  rutasAlertas(app, deps);
  // Las rutas de demo solo existen en modo demo.
  if (deps.demo) rutasDemo(app, deps, deps.demo);

  // La aplicación queda lista para escuchar (server.ts) o para inyectar peticiones (pruebas).
  return app;
}
