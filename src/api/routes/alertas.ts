// Tipo de la aplicación Fastify.
import type { FastifyInstance } from 'fastify';
// Casos de uso de alertas, donantes y recomendación de pedido.
import { donantesAConvocar, obtenerAlertas, recomendacionPedido } from '../../application/alerts.ts';
// Tipo de las dependencias de la API.
import type { AppDeps } from '../app.ts';
// Esquema del filtro por grupo y conversor a JSON Schema.
import { aJsonSchema, grupoQuery } from '../schemas.ts';

// Sección "Alertas y donantes" de Swagger.
const tags = ['Alertas y donantes'];

/** Registra las rutas de alertas. Si no vienen solicitudes observadas, se usa una lista vacía. */
export function rutasAlertas(app: FastifyInstance, { ctx, umbrales, solicitudesObservadas = [] }: AppDeps): void {
  // GET /recomendacion-pedido: extra, cuánto pedir por grupo.
  app.get(
    '/recomendacion-pedido',
    {
      schema: {
        tags,
        summary: 'Extra: cuántas unidades de glóbulos rojos pedir esta semana',
        description:
          'pedir = máx(0, umbral + demanda observada − stock disponible), por grupo. ' +
          'Demanda observada = unidades pedidas por grupo de receptor en docs/solicitudes.jsonl ' +
          '(un solo día; repetidas cuentan una vez; no se extrapola).',
      },
    },
    async () => recomendacionPedido(ctx, umbrales, solicitudesObservadas),
  );

  // GET /alertas: alertas de vencimiento y de stock bajo.
  app.get(
    '/alertas',
    {
      schema: {
        tags,
        summary: 'Alertas de vencimiento y de stock bajo (R7)',
        description:
          'Vencimiento: unidades disponibles o reservadas que vencen en 3 días o menos (1 para plaquetas). ' +
          'Stock: grupos de glóbulos rojos con disponibles bajo su umbral (docs/umbrales.json), ' +
          'con la demanda que espera decisión del encargado.',
      },
    },
    async () => obtenerAlertas(ctx, umbrales),
  );

  // GET /donantes/convocar: donantes elegibles (de un grupo, o de todos los grupos en alerta).
  app.get(
    '/donantes/convocar',
    {
      schema: {
        tags,
        summary: 'Donantes a convocar (R8)',
        description:
          'Elegibles (90 días o más sin donar y no diferidos), primero quien lleva más tiempo sin donar. ' +
          'Sin grupo: una lista por cada grupo en alerta de stock.',
        querystring: aJsonSchema(grupoQuery),
      },
    },
    // Se valida el filtro ?grupo= (opcional) y se consulta.
    async (req) => donantesAConvocar(ctx, umbrales, grupoQuery.parse(req.query).grupo),
  );
}
