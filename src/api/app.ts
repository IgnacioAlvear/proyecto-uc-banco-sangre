import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { UmbralesConfig } from '../application/alerts.ts';
import type { AppContext } from '../application/context.ts';
import { BancoError, type CodigoError } from '../application/errors.ts';
import type { SolicitudInput } from '../application/requests.ts';
import type { FixedClock } from '../clock.ts';
import { InvalidTransitionError } from '../domain/unitState.ts';
import { ConcurrencyConflictError } from '../infrastructure/store.ts';
import { rutasAlertas } from './routes/alertas.ts';
import { rutasDemo } from './routes/demo.ts';
import { rutasSolicitudes } from './routes/solicitudes.ts';
import { rutasUnidades } from './routes/unidades.ts';

export interface AppDeps {
  ctx: AppContext;
  umbrales: UmbralesConfig;
  /** Demanda observada (docs/solicitudes.jsonl) para la recomendación de pedido. */
  solicitudesObservadas?: readonly SolicitudInput[];
  /** Solo en modo demo: reloj que se puede adelantar y solicitudes de docs/ para cargar. */
  demo?: { clock: FixedClock; solicitudes: readonly SolicitudInput[] } | undefined;
  logger?: boolean;
}

/** Código de error de negocio → código HTTP. */
const HTTP_STATUS: Record<CodigoError, number> = {
  DATOS_INVALIDOS: 400,
  NO_ENCONTRADA: 404,
  YA_EXISTE: 409,
  CONFLICTO_REQUEST_ID: 409,
  TRANSICION_INVALIDA: 409,
  SOLICITUD_NO_EN_ESPERA: 409,
  UNIDAD_VENCIDA: 422,
  RESERVA_VENCIDA: 422,
  SIN_UNIDADES: 422,
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });

  // La validación la hace Zod dentro de cada ruta (mensajes claros, mismas reglas
  // que la carga de docs/). Los JSON Schema de las rutas son solo para Swagger.
  app.setValidatorCompiler(() => (data) => ({ value: data }));

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof BancoError) {
      return reply.status(HTTP_STATUS[error.code]).send({ error: error.code, mensaje: error.message });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'DATOS_INVALIDOS',
        mensaje: 'La entrada no es válida',
        detalles: error.issues.map((i) => ({ campo: i.path.join('.'), problema: i.message })),
      });
    }
    if (error instanceof ConcurrencyConflictError || error instanceof InvalidTransitionError) {
      return reply.status(409).send({ error: 'CONFLICTO', mensaje: error.message });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.status(status).send({ error: 'PETICION_INVALIDA', mensaje: (error as Error).message });
    }
    app.log.error(error);
    return reply.status(500).send({ error: 'ERROR_INTERNO', mensaje: 'Error inesperado' });
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Banco de sangre — que no se venza ni falte',
        version: '1.0.0',
        description:
          'Inventario de un banco de sangre ficticio (datos 100 % ficticios). ' +
          'Reglas R1–R8 del enunciado. En modo demo el reloj parte el 16-12-2026 y se puede adelantar en "Demo".',
      },
      tags: [
        { name: 'Solicitudes', description: 'Médico solicitante y acciones del encargado' },
        { name: 'Unidades', description: 'Tecnólogo: donaciones, transfusión, baja e inventario' },
        { name: 'Alertas y donantes', description: 'R7 y R8' },
        { name: 'Demo', description: 'Solo para la demostración: reloj y carga de solicitudes de docs/' },
      ],
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.get('/', { schema: { hide: true } }, async (_req, reply) => reply.redirect('/docs'));
  app.get('/salud', { schema: { hide: true } }, async () => ({
    ok: true,
    hoy: deps.ctx.clock.today(),
    ahora: deps.ctx.clock.now().toISOString(),
  }));

  rutasSolicitudes(app, deps);
  rutasUnidades(app, deps);
  rutasAlertas(app, deps);
  if (deps.demo) rutasDemo(app, deps, deps.demo);

  return app;
}
