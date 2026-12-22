import { z } from 'zod';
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
  .transform((s) => s.trim().replace(/^(AB|A|B|O)$/, '$1+'))
  .pipe(grupoSchema);

export const solicitudBody = z.object({
  request_id: z.string().min(1).describe('Identificador único de la solicitud (idempotencia, R6)'),
  establecimiento_deis: z.number().int().describe('Código DEIS del establecimiento, p. ej. 999003'),
  paciente_id: z.string().min(1),
  tipo_identificador: z.number().int().describe('Norma 231: 7 = Número de Historia Clínica'),
  receptor_grupo: grupoSchema,
  componente: componenteSchema,
  cantidad: z.number().int().positive(),
  fecha_hora: fechaHoraSchema.optional().describe('"AAAA-MM-DD HH:mm". Si se omite, se usa la hora del reloj'),
});

export const donacionBody = z.object({
  unidad_id: z.string().min(1),
  grupo: grupoSchema,
  componente: componenteSchema,
  fecha_extraccion: calendarDateSchema.describe('AAAA-MM-DD'),
});

export const descartarBody = z.object({
  motivo: z.string().min(1).describe('Motivo de la baja, p. ej. "bolsa rota"'),
});

export const relojBody = z.object({
  avanzar_horas: z.number().positive().max(24 * 30).describe('Horas que avanza el reloj de la demo'),
});

export const idParams = z.object({ id: z.string().min(1) });

export const unidadesQuery = z.object({
  estado: estadoSchema.optional(),
  grupo: grupoEnUrl.optional(),
  componente: componenteSchema.optional(),
});

export const solicitudesQuery = z.object({
  estado: z.enum(['reservada', 'reservada_parcial', 'en_espera', 'cancelada', 'rechazada', 'expirada']).optional(),
});

export const grupoQuery = z.object({ grupo: grupoEnUrl.optional() });

/** JSON Schema para Swagger, generado desde el esquema Zod. */
export function aJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _omitido, ...json } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  return json;
}
