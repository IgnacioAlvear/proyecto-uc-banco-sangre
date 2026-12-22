// Lectura de archivos del disco.
import { readFileSync } from 'node:fs';
// Para unir rutas de carpeta y archivo de forma correcta en cualquier sistema.
import { join } from 'node:path';
// Para convertir una URL file:// en ruta normal.
import { fileURLToPath } from 'node:url';
// Solo el tipo de Zod (para tipar los esquemas genéricos).
import type { z } from 'zod';
// Lector de CSV propio.
import { parseCsv } from './csv.ts';
// Esquemas de validación y sus tipos.
import {
  donanteSchema,
  ejemplosAceptacionSchema,
  establecimientoSchema,
  solicitudSchema,
  umbralesSchema,
  unidadSchema,
  type Donante,
  type EjemplosAceptacion,
  type Establecimiento,
  type Solicitud,
  type Umbrales,
  type Unidad,
} from './schemas.ts';

/**
 * Carga y valida los archivos de docs/. Solo lee: nunca escribe en docs/.
 * Cualquier dato inválido detiene la carga con un error que indica
 * archivo, línea y campo, en vez de seguir con datos a medias.
 */

/** Carpeta docs/ del proyecto (src/infrastructure/loaders → ../../../docs). */
// import.meta.url es la ubicación de este archivo; desde ahí se sube 3 carpetas.
export const DEFAULT_DOCS_DIR = fileURLToPath(new URL('../../../docs/', import.meta.url));

/** Error de carga de docs/ (clase propia para reconocerlo). */
export class DocsLoadError extends Error {}

/** Lee un archivo de texto de la carpeta docs. */
function readText(docsDir: string, fileName: string): string {
  return readFileSync(join(docsDir, fileName), 'utf8');
}

/** Convierte los problemas que encontró Zod en un texto: "campo: mensaje; campo: mensaje". */
function describeIssues(error: z.ZodError): string {
  return error.issues
    // Cada problema: ruta del campo (o "(raíz)" si es el objeto completo) y su mensaje.
    .map((i) => `${i.path.length ? i.path.join('.') : '(raíz)'}: ${i.message}`)
    .join('; ');
}

/** Valida un valor con un esquema; si falla, lanza DocsLoadError indicando dónde. */
function validate<S extends z.ZodType>(
  schema: S,
  value: unknown,
  where: string,
): z.infer<S> {
  // safeParse no lanza error: devuelve { success, data } o { success: false, error }.
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new DocsLoadError(`${where}: ${describeIssues(result.error)}`);
  }
  // Datos ya validados (y transformados, por ejemplo "si" → true).
  return result.data;
}

/** Lee un CSV y valida cada fila con el esquema. */
function loadCsv<S extends z.ZodType>(
  docsDir: string,
  fileName: string,
  schema: S,
): z.infer<S>[] {
  // Se leen las filas del archivo.
  const rows = parseCsv(readText(docsDir, fileName), { fileName });
  // Se valida cada una; el error indicaría "archivo:línea".
  return rows.map((row) => validate(schema, row.record, `${fileName}:${row.line}`));
}

/** Lee un archivo JSON y lo valida con el esquema. */
function loadJson<S extends z.ZodType>(docsDir: string, fileName: string, schema: S): z.infer<S> {
  let data: unknown;
  try {
    // Se interpreta el texto como JSON.
    data = JSON.parse(readText(docsDir, fileName));
  } catch (e) {
    // Si el JSON está mal escrito, se informa con el nombre del archivo.
    throw new DocsLoadError(`${fileName}: JSON inválido (${(e as Error).message})`);
  }
  return validate(schema, data, fileName);
}

/** Verifica que no haya ids repetidos en una lista. */
function assertUniqueIds<T>(items: T[], getId: (item: T) => string, fileName: string): void {
  // Ids ya vistos.
  const seen = new Set<string>();
  for (const item of items) {
    const id = getId(item);
    // Si ya estaba, el archivo tiene un id duplicado.
    if (seen.has(id)) throw new DocsLoadError(`${fileName}: id repetido "${id}"`);
    seen.add(id);
  }
}

/** Carga docs/unidades.csv. */
export function loadUnidades(docsDir = DEFAULT_DOCS_DIR): Unidad[] {
  const unidades = loadCsv(docsDir, 'unidades.csv', unidadSchema);
  assertUniqueIds(unidades, (u) => u.unidad_id, 'unidades.csv');
  return unidades;
}

/** Carga docs/donantes.csv. */
export function loadDonantes(docsDir = DEFAULT_DOCS_DIR): Donante[] {
  const donantes = loadCsv(docsDir, 'donantes.csv', donanteSchema);
  assertUniqueIds(donantes, (d) => d.donante_id, 'donantes.csv');
  return donantes;
}

/** Carga docs/establecimientos.csv. */
export function loadEstablecimientos(docsDir = DEFAULT_DOCS_DIR): Establecimiento[] {
  const establecimientos = loadCsv(docsDir, 'establecimientos.csv', establecimientoSchema);
  assertUniqueIds(establecimientos, (e) => String(e.codigo_deis), 'establecimientos.csv');
  return establecimientos;
}

/**
 * Las solicitudes repetidas (mismo request_id) se conservan tal cual:
 * vienen así a propósito para probar la idempotencia (R6).
 */
export function loadSolicitudes(docsDir = DEFAULT_DOCS_DIR): Solicitud[] {
  const fileName = 'solicitudes.jsonl';
  // JSONL = un objeto JSON por línea.
  const lines = readText(docsDir, fileName).split(/\r?\n/);
  const solicitudes: Solicitud[] = [];
  lines.forEach((raw, i) => {
    // Se saltan las líneas vacías.
    if (raw.trim() === '') return;
    // Ubicación para los mensajes de error (las líneas se cuentan desde 1).
    const where = `${fileName}:${i + 1}`;
    let data: unknown;
    try {
      // Se interpreta la línea como JSON.
      data = JSON.parse(raw);
    } catch (e) {
      throw new DocsLoadError(`${where}: JSON inválido (${(e as Error).message})`);
    }
    // Se valida y se agrega a la lista.
    solicitudes.push(validate(solicitudSchema, data, where));
  });
  return solicitudes;
}

/** Carga docs/umbrales.json. */
export function loadUmbrales(docsDir = DEFAULT_DOCS_DIR): Umbrales {
  return loadJson(docsDir, 'umbrales.json', umbralesSchema);
}

/** Carga docs/ejemplos_aceptacion.json. */
export function loadEjemplosAceptacion(docsDir = DEFAULT_DOCS_DIR): EjemplosAceptacion {
  return loadJson(docsDir, 'ejemplos_aceptacion.json', ejemplosAceptacionSchema);
}

/** Lista de códigos de la Norma Técnica N°231 (formato oficial: BOM, `;`, Código;Valor). */
export function loadCodigosN231(fileName: string, docsDir = DEFAULT_DOCS_DIR): Map<number, string> {
  // Las listas están en la subcarpeta codigos_n231.
  const path = `codigos_n231/${fileName}`;
  // Se leen con separador ";".
  const rows = parseCsv(readText(docsDir, path), { separator: ';', fileName: path });
  // Mapa código → texto (por ejemplo 13 → "Metropolitana").
  const codes = new Map<number, string>();
  for (const { line, record } of rows) {
    // Código como número y su valor como texto.
    const code = Number(record['Código']);
    const value = record['Valor'];
    // Si falta alguno o el código no es entero, el archivo no tiene el formato esperado.
    if (!Number.isInteger(code) || !value) {
      throw new DocsLoadError(`${path}:${line}: se esperan columnas Código;Valor`);
    }
    codes.set(code, value);
  }
  return codes;
}

/** Todos los datos de docs/ ya validados. */
export interface DocsData {
  unidades: Unidad[];
  donantes: Donante[];
  establecimientos: Establecimiento[];
  solicitudes: Solicitud[];
  umbrales: Umbrales;
}

/**
 * Carga todo y revisa que los datos calcen entre sí: cada solicitud viene de un
 * establecimiento conocido y los códigos de región, comuna, servicio de salud y
 * tipo de identificador existen en las listas oficiales de la Norma 231.
 */
export function loadAllDocs(docsDir = DEFAULT_DOCS_DIR): DocsData {
  // Se carga y valida cada archivo.
  const data: DocsData = {
    unidades: loadUnidades(docsDir),
    donantes: loadDonantes(docsDir),
    establecimientos: loadEstablecimientos(docsDir),
    solicitudes: loadSolicitudes(docsDir),
    umbrales: loadUmbrales(docsDir),
  };

  // Listas oficiales de la Norma 231 para los cruces.
  const regiones = loadCodigosN231('region_v1.0.0.csv', docsDir);
  const comunas = loadCodigosN231('comuna_v1.0.0.csv', docsDir);
  const servicios = loadCodigosN231('servicios_salud_v1.0.0.csv', docsDir);
  const tiposId = loadCodigosN231('tipo_identificador_v1.0.0.csv', docsDir);

  // Cada establecimiento debe tener región, comuna y servicio de salud válidos.
  for (const e of data.establecimientos) {
    const where = `establecimientos.csv (${e.codigo_deis})`;
    if (!regiones.has(e.region_codigo)) throw new DocsLoadError(`${where}: región ${e.region_codigo} no existe en la Norma 231`);
    if (!comunas.has(e.comuna_codigo)) throw new DocsLoadError(`${where}: comuna ${e.comuna_codigo} no existe en la Norma 231`);
    if (!servicios.has(e.servicio_salud_codigo)) throw new DocsLoadError(`${where}: servicio de salud ${e.servicio_salud_codigo} no existe en la Norma 231`);
  }

  // Códigos DEIS conocidos.
  const deis = new Set(data.establecimientos.map((e) => e.codigo_deis));
  // Cada solicitud debe venir de un establecimiento conocido y con un tipo de identificador válido.
  for (const s of data.solicitudes) {
    if (!deis.has(s.establecimiento_deis)) {
      throw new DocsLoadError(`solicitudes.jsonl (${s.request_id}): establecimiento ${s.establecimiento_deis} desconocido`);
    }
    if (!tiposId.has(s.tipo_identificador)) {
      throw new DocsLoadError(`solicitudes.jsonl (${s.request_id}): tipo_identificador ${s.tipo_identificador} no existe en la Norma 231`);
    }
  }

  // Todo cuadra: se devuelven los datos.
  return data;
}
