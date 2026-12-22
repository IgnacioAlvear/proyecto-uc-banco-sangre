import { z } from 'zod';
import { isCalendarDate, type CalendarDate } from '../../domain/calendarDate.ts';
import { COMPONENTES, ESTADOS, GRUPOS } from '../../domain/types.ts';

/**
 * Esquemas Zod de los archivos de docs/. Validan cada fila al cargarla:
 * si un dato viene mal, el error dice qué archivo, qué línea y qué campo.
 * Los valores permitidos (grupos, componentes, estados) vienen del dominio.
 */

export const grupoSchema = z.enum(GRUPOS);
export const componenteSchema = z.enum(COMPONENTES);
export const estadoSchema = z.enum(ESTADOS);

export const calendarDateSchema = z
  .string()
  .refine(isCalendarDate, { message: 'fecha inválida, se espera AAAA-MM-DD' })
  .transform((s) => s as CalendarDate);

/** Entero escrito como texto en un CSV ("13101" → 13101). */
const intFromText = z
  .string()
  .regex(/^\d+$/, { message: 'se espera un número entero' })
  .transform(Number);

// ---------- unidades.csv ----------
export const unidadSchema = z.object({
  unidad_id: z.string().min(1),
  grupo: grupoSchema,
  componente: componenteSchema,
  fecha_extraccion: calendarDateSchema,
  estado: estadoSchema,
});
export type Unidad = z.infer<typeof unidadSchema>;

// ---------- donantes.csv ----------
export const donanteSchema = z.object({
  donante_id: z.string().min(1),
  grupo: grupoSchema,
  fecha_ultima_donacion: calendarDateSchema,
  diferido: z.enum(['si', 'no']).transform((v) => v === 'si'),
});
export type Donante = z.infer<typeof donanteSchema>;

// ---------- establecimientos.csv ----------
export const establecimientoSchema = z.object({
  codigo_deis: intFromText,
  nombre: z.string().min(1),
  region_codigo: intFromText,
  comuna_codigo: intFromText,
  servicio_salud_codigo: intFromText,
});
export type Establecimiento = z.infer<typeof establecimientoSchema>;

// ---------- solicitudes.jsonl ----------
/** "2026-12-16 08:12": fecha y hora "de pared", sin zona horaria. */
export const fechaHoraSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, { message: 'se espera "AAAA-MM-DD HH:mm"' })
  .refine((s) => isCalendarDate(s.slice(0, 10)), { message: 'fecha inválida' });

export const solicitudSchema = z.object({
  request_id: z.string().min(1),
  establecimiento_deis: z.number().int(),
  paciente_id: z.string().min(1),
  tipo_identificador: z.number().int(),
  receptor_grupo: grupoSchema,
  componente: componenteSchema,
  cantidad: z.number().int().positive(),
  fecha_hora: fechaHoraSchema,
});
export type Solicitud = z.infer<typeof solicitudSchema>;

// ---------- umbrales.json ----------
const enteroNoNegativo = z.number().int().nonnegative();
export const umbralesSchema = z.object({
  componente: z.literal('globulos_rojos'),
  // z.record con un enum exige que estén los 8 grupos.
  umbral_stock_disponible_por_grupo: z.record(grupoSchema, enteroNoNegativo),
  alerta_vencimiento_dias: z.object({
    globulos_rojos: enteroNoNegativo,
    plaquetas: enteroNoNegativo,
    plasma: enteroNoNegativo,
  }),
});
export type Umbrales = z.infer<typeof umbralesSchema>;

// ---------- ejemplos_aceptacion.json ----------
const unidadEjemploSchema = z.object({
  unidad_id: z.string(),
  grupo: grupoSchema,
  vence: calendarDateSchema,
  // CA2 y CA3 no los traen: se asumen glóbulos rojos disponibles.
  componente: componenteSchema.optional(),
  estado: estadoSchema.optional(),
});

export const ejemplosAceptacionSchema = z.object({
  fecha_referencia: calendarDateSchema,
  nota: z.string().optional(),
  CA1: z.object({
    receptor: grupoSchema,
    unidades: z.array(unidadEjemploSchema),
    esperado_reserva: z.string(),
  }),
  CA2: z.object({
    receptor: grupoSchema,
    unidades: z.array(unidadEjemploSchema),
    esperado_reserva: z.string(),
    queda_para_el_final: z.string(),
  }),
  CA3: z.object({
    receptor: grupoSchema,
    unidades: z.array(unidadEjemploSchema),
    esperado: z.string(),
  }),
  CA4: z.object({
    'glóbulos_rojos_extraidos': calendarDateSchema,
    esperado_vence: calendarDateSchema,
    plaquetas_extraidas: calendarDateSchema,
    plaquetas_esperado_vence: calendarDateSchema,
    esperado_alerta_plaquetas_en_fecha_referencia: z.string(),
  }),
  CA5: z.object({
    request_id: z.string(),
    enviada_veces: z.number().int(),
    esperado_reservas: z.number().int(),
  }),
  CA6: z.object({
    unidad: unidadSchema,
    esperado: z.string(),
  }),
  CA7: z.object({
    donantes: z.array(
      z.object({ donante_id: z.string(), ultima_donacion: calendarDateSchema }),
    ),
    esperado_elegibles: z.array(z.string()),
    nota: z.string().optional(),
  }),
});
export type EjemplosAceptacion = z.infer<typeof ejemplosAceptacionSchema>;
