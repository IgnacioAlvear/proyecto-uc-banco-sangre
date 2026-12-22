// Tipo de la aplicación Fastify.
import type { FastifyInstance } from 'fastify';
// Caso de uso para procesar solicitudes.
import { solicitar } from '../../application/requests.ts';
// Error de negocio.
import { BancoError } from '../../application/errors.ts';
// Tipo de las dependencias de la API.
import type { AppDeps } from '../app.ts';
// Esquema del cuerpo para adelantar el reloj.
import { aJsonSchema, relojBody } from '../schemas.ts';

// Sección "Demo" de Swagger.
const tags = ['Demo'];

/**
 * Rutas solo para la demostración (no existen con el reloj real):
 *  - ver y adelantar el reloj, para mostrar en vivo la regla de 24 h (R2),
 *    la cancelación de las reservas de la carga inicial (decisión 8) y los vencimientos;
 *  - cargar las solicitudes de docs/solicitudes.jsonl.
 */
// NonNullable: aquí `demo` siempre existe (app.ts solo llama a esta función en modo demo).
export function rutasDemo(app: FastifyInstance, { ctx }: AppDeps, demo: NonNullable<AppDeps['demo']>): void {
  // Función auxiliar: la fecha y hora actuales del reloj de la demo.
  const reloj = () => ({ hoy: demo.clock.today(), ahora: demo.clock.now().toISOString() });

  // GET /demo/reloj: muestra el reloj.
  app.get('/demo/reloj', { schema: { tags, summary: 'Ver el reloj de la demo' } }, async () => reloj());

  // POST /demo/reloj: adelanta el reloj N horas. Ejemplo de cuerpo: { "avanzar_horas": 24 }.
  // Solo avanza: para volver al inicio hay que reiniciar el servidor.
  // Para partir en otra fecha, ver DEMO_INICIO en src/server.ts.
  app.post(
    '/demo/reloj',
    {
      schema: {
        tags,
        summary: 'Adelantar el reloj de la demo',
        description: 'Ejemplo: 24 h para ver liberarse las reservas no usadas (R2).',
        body: aJsonSchema(relojBody),
      },
    },
    async (req) => {
      // Se valida el cuerpo y se adelanta el reloj.
      demo.clock.advanceHours(relojBody.parse(req.body).avanzar_horas);
      // Se responde con la nueva fecha y hora.
      return reloj();
    },
  );

  // POST /demo/cargar-solicitudes: procesa las 40 líneas de solicitudes.jsonl.
  app.post(
    '/demo/cargar-solicitudes',
    {
      schema: {
        tags,
        summary: 'Procesar las 40 líneas de docs/solicitudes.jsonl',
        description: 'Con el reloj actual de la demo. Las repetidas no reservan de nuevo (R6).',
      },
    },
    async () =>
      // Se procesa cada solicitud en orden y se devuelve un resumen por línea.
      demo.solicitudes.map((s) => {
        try {
          const r = solicitar(ctx, s);
          // Resumen de lo que pasó con esta solicitud.
          return { request_id: r.request_id, resultado: r.resultado, repetida: r.repetida, mensaje: r.mensaje };
        } catch (e) {
          // Un rechazo de negocio no detiene la carga: se informa en su línea y se sigue.
          if (e instanceof BancoError) return { request_id: s.request_id, error: e.code, mensaje: e.message };
          // Un error inesperado sí se propaga (lo responde el manejador de errores).
          throw e;
        }
      }),
  );
}
