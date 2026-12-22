// Tipo de la aplicación Fastify.
import type { FastifyInstance } from 'fastify';
// Casos de uso de solicitudes.
import {
  aceptarParcial,
  cancelar,
  consultarSolicitud,
  listarSolicitudes,
  reintentar,
  solicitar,
  solicitudesEnEspera,
} from '../../application/requests.ts';
// Tipo de las dependencias de la API.
import type { AppDeps } from '../app.ts';
// Esquemas de entrada y conversor a JSON Schema (para Swagger).
import { aJsonSchema, idParams, solicitudBody, solicitudesQuery } from '../schemas.ts';

// Todas estas rutas aparecen bajo la sección "Solicitudes" de Swagger.
const tags = ['Solicitudes'];
// JSON Schema del parámetro :id (se calcula una vez y se reutiliza).
const params = aJsonSchema(idParams);

/** "2026-12-16 10:05" a partir del reloj (hora "de pared", igual que solicitudes.jsonl). */
function fechaHoraDelReloj(ahora: Date): string {
  // "2026-12-16T10:05:00.000Z" → primeros 16 caracteres → se cambia la "T" por un espacio.
  return ahora.toISOString().slice(0, 16).replace('T', ' ');
}

/** Registra las rutas de solicitudes. */
export function rutasSolicitudes(app: FastifyInstance, { ctx }: AppDeps): void {
  // POST /solicitudes: el médico pide unidades.
  app.post(
    '/solicitudes',
    {
      // Documentación que se muestra en Swagger.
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
      // Se valida el cuerpo con Zod (si falla, el manejador de errores responde 400).
      const body = solicitudBody.parse(req.body);
      // Se ejecuta el caso de uso; si no vino fecha_hora, se usa la del reloj.
      const r = solicitar(ctx, { ...body, fecha_hora: body.fecha_hora ?? fechaHoraDelReloj(ctx.clock.now()) });
      // 201 = creada; 200 = era una repetida (no se creó nada nuevo).
      return reply.status(r.repetida ? 200 : 201).send(r);
    },
  );

  // GET /solicitudes: lista todas, o las de un estado (?estado=en_espera).
  app.get(
    '/solicitudes',
    { schema: { tags, summary: 'Listar solicitudes', querystring: aJsonSchema(solicitudesQuery) } },
    async (req) => listarSolicitudes(ctx, solicitudesQuery.parse(req.query).estado),
  );

  // GET /solicitudes/en-espera: la cola del encargado.
  // (Se declara antes que "/solicitudes/:id"; Fastify igual prioriza las rutas fijas sobre las con parámetro.)
  app.get(
    '/solicitudes/en-espera',
    { schema: { tags, summary: 'Cola del encargado: solicitudes en espera de decisión' } },
    async () => solicitudesEnEspera(ctx),
  );

  // GET /solicitudes/:id: consulta una solicitud.
  app.get(
    '/solicitudes/:id',
    { schema: { tags, summary: 'Consultar una solicitud', params } },
    async (req) => consultarSolicitud(ctx, idParams.parse(req.params).id),
  );

  // POST /solicitudes/:id/reintentar: el encargado vuelve a evaluar una en espera.
  app.post(
    '/solicitudes/:id/reintentar',
    { schema: { tags, summary: 'Encargado: volver a evaluar una solicitud en espera', params } },
    async (req) => reintentar(ctx, idParams.parse(req.params).id),
  );

  // POST /solicitudes/:id/aceptar-parcial: el encargado autoriza reservar lo que haya.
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

  // POST /solicitudes/:id/cancelar: el encargado cierra una en espera.
  app.post(
    '/solicitudes/:id/cancelar',
    { schema: { tags, summary: 'Encargado: cancelar una solicitud en espera', params } },
    async (req) => cancelar(ctx, idParams.parse(req.params).id),
  );
}
