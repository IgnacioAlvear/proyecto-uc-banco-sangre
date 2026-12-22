import type { FastifyInstance } from 'fastify';
import {
  descartar,
  historialUnidad,
  listarUnidades,
  registrarDonacion,
  transfundir,
} from '../../application/units.ts';
import type { AppDeps } from '../app.ts';
import { aJsonSchema, descartarBody, donacionBody, idParams, unidadesQuery } from '../schemas.ts';

const tags = ['Unidades'];
const params = aJsonSchema(idParams);

export function rutasUnidades(app: FastifyInstance, { ctx }: AppDeps): void {
  app.post(
    '/donaciones',
    {
      schema: {
        tags,
        summary: 'Registrar una donación (tecnólogo)',
        description: 'El sistema calcula el vencimiento (R1): glóbulos rojos 42 días, plaquetas 5, plasma 365.',
        body: aJsonSchema(donacionBody),
      },
    },
    async (req, reply) => reply.status(201).send(registrarDonacion(ctx, donacionBody.parse(req.body))),
  );

  app.get(
    '/unidades',
    {
      schema: {
        tags,
        summary: 'Inventario (con vencimiento lazy aplicado)',
        description: 'Filtros opcionales. Ejemplo: estado=disponible&grupo=O-',
        querystring: aJsonSchema(unidadesQuery),
      },
    },
    async (req) => listarUnidades(ctx, unidadesQuery.parse(req.query)),
  );

  app.get(
    '/unidades/:id',
    { schema: { tags, summary: 'Una unidad, su reserva activa y su historial de estados', params } },
    async (req) => historialUnidad(ctx, idParams.parse(req.params).id),
  );

  app.post(
    '/unidades/:id/transfundir',
    {
      schema: {
        tags,
        summary: 'Transfundir una unidad reservada',
        description: 'Una unidad vencida no se transfunde: queda descartada y responde 422 (R5).',
        params,
      },
    },
    async (req) => transfundir(ctx, idParams.parse(req.params).id),
  );

  app.post(
    '/unidades/:id/descartar',
    { schema: { tags, summary: 'Dar de baja una unidad', params, body: aJsonSchema(descartarBody) } },
    async (req) => descartar(ctx, idParams.parse(req.params).id, descartarBody.parse(req.body).motivo),
  );
}
