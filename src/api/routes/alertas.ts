import type { FastifyInstance } from 'fastify';
import { donantesAConvocar, obtenerAlertas, recomendacionPedido } from '../../application/alerts.ts';
import type { AppDeps } from '../app.ts';
import { aJsonSchema, grupoQuery } from '../schemas.ts';

const tags = ['Alertas y donantes'];

export function rutasAlertas(app: FastifyInstance, { ctx, umbrales, solicitudesObservadas = [] }: AppDeps): void {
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
    async (req) => donantesAConvocar(ctx, umbrales, grupoQuery.parse(req.query).grupo),
  );
}
