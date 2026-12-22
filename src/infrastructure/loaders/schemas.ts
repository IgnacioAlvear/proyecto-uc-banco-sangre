// Zod: librería para describir y validar la forma de los datos.
import { z } from 'zod';
// Validador de fechas AAAA-MM-DD.
import { isCalendarDate, type CalendarDate } from '../../domain/calendarDate.ts';
// Listas de valores válidos del dominio.
import { COMPONENTES, ESTADOS, GRUPOS } from '../../domain/types.ts';

/**
 * Esquemas Zod de los archivos de docs/. Validan cada fila al cargarla:
 * si un dato viene mal, el error dice qué archivo, qué línea y qué campo.
 * Los valores permitidos (grupos, componentes, estados) vienen del dominio.
 */

// Solo se aceptan los 8 grupos, los 3 componentes y los 4 estados del dominio.
export const grupoSchema = z.enum(GRUPOS);
export const componenteSchema = z.enum(COMPONENTES);
export const estadoSchema = z.enum(ESTADOS);

// Fecha: debe ser texto, debe ser una fecha real y se entrega como CalendarDate.
export const calendarDateSchema = z
  .string()
  .refine(isCalendarDate, { message: 'fecha inválida, se espera AAAA-MM-DD' })
  .transform((s) => s as CalendarDate);

/** Entero escrito como texto en un CSV ("13101" → 13101). */
const intFromText = z
  .string()
  // Solo dígitos.
  .regex(/^\d+$/, { message: 'se espera un número entero' })
  // Se convierte a número.
  .transform(Number);

// ---------- unidades.csv ----------
// Forma de cada fila de unidades.csv.
export const unidadSchema = z.object({
  // Texto no vacío.
  unidad_id: z.string().min(1),
  grupo: grupoSchema,
  componente: componenteSchema,
  fecha_extraccion: calendarDateSchema,
  estado: estadoSchema,
});
// Tipo TypeScript deducido del esquema (no hay que escribirlo dos veces).
export type Unidad = z.infer<typeof unidadSchema>;

// ---------- donantes.csv ----------
export const donanteSchema = z.object({
  donante_id: z.string().min(1),
  grupo: grupoSchema,
  fecha_ultima_donacion: calendarDateSchema,
  // En el CSV viene "si"/"no"; se convierte a true/false.
  diferido: z.enum(['si', 'no']).transform((v) => v === 'si'),
});
export type Donante = z.infer<typeof donanteSchema>;

// ---------- establecimientos.csv ----------
export const establecimientoSchema = z.object({
  // Códigos numéricos que en el CSV vienen como texto.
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
  // Forma exacta "AAAA-MM-DD HH:mm".
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, { message: 'se espera "AAAA-MM-DD HH:mm"' })
  // Y la parte de fecha debe existir de verdad.
  .refine((s) => isCalendarDate(s.slice(0, 10)), { message: 'fecha inválida' });

// Forma de cada línea de solicitudes.jsonl (en JSON los números ya vienen como números).
export const solicitudSchema = z.object({
  request_id: z.string().min(1),
  establecimiento_deis: z.number().int(),
  paciente_id: z.string().min(1),
  tipo_identificador: z.number().int(),
  receptor_grupo: grupoSchema,
  componente: componenteSchema,
  // Entero mayor que 0.
  cantidad: z.number().int().positive(),
  fecha_hora: fechaHoraSchema,
});
export type Solicitud = z.infer<typeof solicitudSchema>;

// ---------- umbrales.json ----------
// Entero mayor o igual a 0.
const enteroNoNegativo = z.number().int().nonnegative();
export const umbralesSchema = z.object({
  // El archivo debe decir exactamente "globulos_rojos".
  componente: z.literal('globulos_rojos'),
  // z.record con un enum exige que estén los 8 grupos.
  umbral_stock_disponible_por_grupo: z.record(grupoSchema, enteroNoNegativo),
  // Días de alerta por componente.
  alerta_vencimiento_dias: z.object({
    globulos_rojos: enteroNoNegativo,
    plaquetas: enteroNoNegativo,
    plasma: enteroNoNegativo,
  }),
});
export type Umbrales = z.infer<typeof umbralesSchema>;

// ---------- ejemplos_aceptacion.json ----------
// Unidad de ejemplo de los criterios de aceptación (trae `vence` directo).
const unidadEjemploSchema = z.object({
  unidad_id: z.string(),
  grupo: grupoSchema,
  vence: calendarDateSchema,
  // CA2 y CA3 no los traen: se asumen glóbulos rojos disponibles.
  componente: componenteSchema.optional(),
  estado: estadoSchema.optional(),
});

// Forma completa del archivo de ejemplos: un objeto por cada criterio CA1..CA7.
export const ejemplosAceptacionSchema = z.object({
  fecha_referencia: calendarDateSchema,
  nota: z.string().optional(),
  // CA1: receptor, unidades y cuál se espera reservar.
  CA1: z.object({
    receptor: grupoSchema,
    unidades: z.array(unidadEjemploSchema),
    esperado_reserva: z.string(),
  }),
  // CA2: además indica qué unidad queda para el final (la O-).
  CA2: z.object({
    receptor: grupoSchema,
    unidades: z.array(unidadEjemploSchema),
    esperado_reserva: z.string(),
    queda_para_el_final: z.string(),
  }),
  // CA3: resultado esperado en texto (rechazo).
  CA3: z.object({
    receptor: grupoSchema,
    unidades: z.array(unidadEjemploSchema),
    esperado: z.string(),
  }),
  // CA4: fechas de extracción, vencimientos esperados y la alerta de plaquetas.
  CA4: z.object({
    'glóbulos_rojos_extraidos': calendarDateSchema,
    esperado_vence: calendarDateSchema,
    plaquetas_extraidas: calendarDateSchema,
    plaquetas_esperado_vence: calendarDateSchema,
    esperado_alerta_plaquetas_en_fecha_referencia: z.string(),
  }),
  // CA5: cuántas veces se envía la solicitud y cuántas reservas deben quedar.
  CA5: z.object({
    request_id: z.string(),
    enviada_veces: z.number().int(),
    esperado_reservas: z.number().int(),
  }),
  // CA6: una unidad vencida y el resultado esperado.
  CA6: z.object({
    unidad: unidadSchema,
    esperado: z.string(),
  }),
  // CA7: donantes con su última donación y quiénes deben ser elegibles.
  CA7: z.object({
    donantes: z.array(
      z.object({ donante_id: z.string(), ultima_donacion: calendarDateSchema }),
    ),
    esperado_elegibles: z.array(z.string()),
    nota: z.string().optional(),
  }),
});
export type EjemplosAceptacion = z.infer<typeof ejemplosAceptacionSchema>;
