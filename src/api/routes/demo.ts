import type { FastifyInstance } from 'fastify';
import { solicitar } from '../../application/requests.ts';
import { BancoError } from '../../application/errors.ts';
import type { AppDeps } from '../app.ts';
import { aJsonSchema, relojBody } from '../schemas.ts';

const tags = ['Demo'];

/**
 * Rutas solo para la demostración (no existen con el reloj real):
 *  - ver y adelantar el reloj, para mostrar en vivo la regla de 24 h (R2),
 *    la cancelación de las reservas de la carga inicial (decisión 8) y los vencimientos;
 *  - cargar las solicitudes de docs/solicitudes.jsonl.
 */
export function rutasDemo(app: FastifyInstance, { ctx }: AppDeps, demo: NonNullable<AppDeps['demo']>): void {
  const reloj = () => ({ hoy: demo.clock.today(), ahora: demo.clock.now().toISOString() });

  app.get('/demo/reloj', { schema: { tags, summary: 'Ver el reloj de la demo' } }, async () => reloj());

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
      demo.clock.advanceHours(relojBody.parse(req.body).avanzar_horas);
      return reloj();
    },
  );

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
      demo.solicitudes.map((s) => {
        try {
          const r = solicitar(ctx, s);
          return { request_id: r.request_id, resultado: r.resultado, repetida: r.repetida, mensaje: r.mensaje };
        } catch (e) {
          if (e instanceof BancoError) return { request_id: s.request_id, error: e.code, mensaje: e.message };
          throw e;
        }
      }),
  );
}
