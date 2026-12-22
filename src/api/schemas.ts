// Zod: validación de entradas.
import { z } from 'zod';
// Se reutilizan los mismos esquemas que validan docs/ (mismas reglas en la carga y en la API).
import {
  calendarDateSchema,
  componenteSchema,
  estadoSchema,
  fechaHoraSchema,
  grupoSchema,
} from '../infrastructure/loaders/schemas.ts';

// Mensajes de validación en español ("Opción inválida…" en vez de "Invalid option…").
z.config(z.locales.es());

/**
 * Esquemas Zod de lo que recibe la API. Zod valida (con mensajes claros) y,
 * además, de estos mismos esquemas se genera la documentación de Swagger.
 */

/**
 * En una URL, "+" significa espacio: "?grupo=O+" llega como "O ". Se corrige
 * aquí para que funcione aunque alguien escriba la URL a mano.
 */
const grupoEnUrl = z
  .string()
  // Se quitan espacios; si quedó solo "AB", "A", "B" u "O", se le agrega el "+" perdido.
  .transform((s) => s.trim().replace(/^(AB|A|B|O)$/, '$1+'))
  // Luego se valida como grupo normal.
  .pipe(grupoSchema);

// Cuerpo de POST /solicitudes. `.describe` agrega la ayuda que se ve en Swagger.
export const solicitudBody = z.object({
  request_id: z.string().min(1).describe('Identificador único de la solicitud (idempotencia, R6)'),
  establecimiento_deis: z.number().int().describe('Código DEIS del establecimiento, p. ej. 999003'),
  paciente_id: z.string().min(1),
  tipo_identificador: z.number().int().describe('Norma 231: 7 = Número de Historia Clínica'),
  receptor_grupo: grupoSchema,
  componente: componenteSchema,
  cantidad: z.number().int().positive(),
  // Opcional: si no viene, la ruta usa la hora del reloj.
  fecha_hora: fechaHoraSchema.optional().describe('"AAAA-MM-DD HH:mm". Si se omite, se usa la hora del reloj'),
});

// Cuerpo de POST /donaciones (registrar donación).
export const donacionBody = z.object({
  unidad_id: z.string().min(1),
  grupo: grupoSchema,
  componente: componenteSchema,
  fecha_extraccion: calendarDateSchema.describe('AAAA-MM-DD'),
});

// Cuerpo de POST /unidades/:id/descartar.
export const descartarBody = z.object({
  motivo: z.string().min(1).describe('Motivo de la baja, p. ej. "bolsa rota"'),
});

// Cuerpo de POST /demo/reloj: horas positivas, como máximo 30 días.
export const relojBody = z.object({
  avanzar_horas: z.number().positive().max(24 * 30).describe('Horas que avanza el reloj de la demo'),
});

// Parámetro :id de la URL (texto no vacío).
export const idParams = z.object({ id: z.string().min(1) });

// Filtros opcionales de GET /unidades.
export const unidadesQuery = z.object({
  estado: estadoSchema.optional(),
  grupo: grupoEnUrl.optional(),
  componente: componenteSchema.optional(),
});

// Filtro opcional de GET /solicitudes.
export const solicitudesQuery = z.object({
  estado: z.enum(['reservada', 'reservada_parcial', 'en_espera', 'cancelada', 'rechazada', 'expirada']).optional(),
});

// Filtro opcional por grupo (donantes a convocar).
export const grupoQuery = z.object({ grupo: grupoEnUrl.optional() });

/** JSON Schema para Swagger, generado desde el esquema Zod. */
export function aJsonSchema(schema: z.ZodType): Record<string, unknown> {
  // Zod genera el JSON Schema de la ENTRADA (io: 'input'); lo que no se puede representar queda como "cualquiera".
  // Se quita la propiedad $schema porque Fastify/Swagger no la necesita.
  const { $schema: _omitido, ...json } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  return json;
}
