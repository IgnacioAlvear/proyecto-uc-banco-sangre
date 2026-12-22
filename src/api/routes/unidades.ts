// Tipo de la aplicación Fastify.
import type { FastifyInstance } from 'fastify';
// Casos de uso de unidades.
import {
  descartar,
  historialUnidad,
  listarUnidades,
  registrarDonacion,
  transfundir,
} from '../../application/units.ts';
// Tipo de las dependencias de la API.
import type { AppDeps } from '../app.ts';
// Esquemas de entrada y conversor a JSON Schema.
import { aJsonSchema, descartarBody, donacionBody, idParams, unidadesQuery } from '../schemas.ts';

// Sección "Unidades" de Swagger.
const tags = ['Unidades'];
// JSON Schema del parámetro :id.
const params = aJsonSchema(idParams);

/** Registra las rutas de unidades. */
export function rutasUnidades(app: FastifyInstance, { ctx }: AppDeps): void {
  // POST /donaciones: registra una unidad nueva.
  app.post(
    '/donaciones',
    {
      schema: {
        tags,
        summary: 'Registrar una donación (tecnólogo)',
        description:
          'El sistema calcula el vencimiento (R1): glóbulos rojos 42 días, plaquetas 5, plasma 365. ' +
          'Si la donación ya venció, se registra igual pero queda "descartada" (nunca se reserva). ' +
          'Una fecha de extracción futura se rechaza (400).',
        body: aJsonSchema(donacionBody),
      },
    },
    // Se valida el cuerpo, se registra y se responde 201 (creado) con la unidad.
    async (req, reply) => reply.status(201).send(registrarDonacion(ctx, donacionBody.parse(req.body))),
  );

  // GET /unidades: inventario con filtros opcionales.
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
    // Se validan los filtros de la URL y se lista.
    async (req) => listarUnidades(ctx, unidadesQuery.parse(req.query)),
  );

  // GET /unidades/:id: una unidad con su historial.
  app.get(
    '/unidades/:id',
    { schema: { tags, summary: 'Una unidad, su reserva activa y su historial de estados', params } },
    async (req) => historialUnidad(ctx, idParams.parse(req.params).id),
  );

  // POST /unidades/:id/transfundir: marca la unidad como transfundida.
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

  // POST /unidades/:id/descartar: baja manual con motivo.
  app.post(
    '/unidades/:id/descartar',
    { schema: { tags, summary: 'Dar de baja una unidad', params, body: aJsonSchema(descartarBody) } },
    // Se validan el id y el motivo, y se descarta.
    async (req) => descartar(ctx, idParams.parse(req.params).id, descartarBody.parse(req.body).motivo),
  );
}
