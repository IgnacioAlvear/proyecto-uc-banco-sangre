import type { FastifyInstance } from 'fastify';
import {
  aceptarParcial,
  cancelar,
  consultarSolicitud,
  listarSolicitudes,
  reintentar,
  solicitar,
  solicitudesEnEspera,
} from '../../application/requests.ts';
import type { AppDeps } from '../app.ts';
import { aJsonSchema, idParams, solicitudBody, solicitudesQuery } from '../schemas.ts';

const tags = ['Solicitudes'];
const params = aJsonSchema(idParams);

/** "2026-12-16 10:05" a partir del reloj (hora "de pared", igual que solicitudes.jsonl). */
function fechaHoraDelReloj(ahora: Date): string {
  return ahora.toISOString().slice(0, 16).replace('T', ' ');
}

export function rutasSolicitudes(app: FastifyInstance, { ctx }: AppDeps): void {
  app.post(
    '/solicitudes',
    {
      schema: {
        tags,
        summary: 'Solicitar glóbulos rojos (médico)',
        description:
          'Reserva TODAS las unidades pedidas si alcanzan (R3/R4). Si no alcanzan, no reserva ninguna: ' +
          'responde "rechazada" con el motivo y la solicitud queda "en_espera" para el encargado (decisión 3). ' +
          'Un request_id repetido no reserva de nuevo (R6): responde 200 con repetida = true. ' +
          'Mismo request_id con otros datos → 409.',
        body: aJsonSchema(solicitudBody),
      },
    },
    async (req, reply) => {
      const body = solicitudBody.parse(req.body);
      const r = solicitar(ctx, { ...body, fecha_hora: body.fecha_hora ?? fechaHoraDelReloj(ctx.clock.now()) });
      return reply.status(r.repetida ? 200 : 201).send(r);
    },
  );

  app.get(
    '/solicitudes',
    { schema: { tags, summary: 'Listar solicitudes', querystring: aJsonSchema(solicitudesQuery) } },
    async (req) => listarSolicitudes(ctx, solicitudesQuery.parse(req.query).estado),
  );

  app.get(
    '/solicitudes/en-espera',
    { schema: { tags, summary: 'Cola del encargado: solicitudes en espera de decisión' } },
    async () => solicitudesEnEspera(ctx),
  );

  app.get(
    '/solicitudes/:id',
    { schema: { tags, summary: 'Consultar una solicitud', params } },
    async (req) => consultarSolicitud(ctx, idParams.parse(req.params).id),
  );

  app.post(
    '/solicitudes/:id/reintentar',
    { schema: { tags, summary: 'Encargado: volver a evaluar una solicitud en espera', params } },
    async (req) => reintentar(ctx, idParams.parse(req.params).id),
  );

  app.post(
    '/solicitudes/:id/aceptar-parcial',
    {
      schema: {
        tags,
        summary: 'Encargado: autorizar reservar las unidades que hay',
        description: 'Única forma de una reserva parcial, siempre por decisión humana (decisión 3).',
        params,
      },
    },
    async (req) => aceptarParcial(ctx, idParams.parse(req.params).id),
  );

  app.post(
    '/solicitudes/:id/cancelar',
    { schema: { tags, summary: 'Encargado: cancelar una solicitud en espera', params } },
    async (req) => cancelar(ctx, idParams.parse(req.params).id),
  );
}
