import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import { parseCsv } from './csv.ts';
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
export const DEFAULT_DOCS_DIR = fileURLToPath(new URL('../../../docs/', import.meta.url));

export class DocsLoadError extends Error {}

function readText(docsDir: string, fileName: string): string {
  return readFileSync(join(docsDir, fileName), 'utf8');
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => `${i.path.length ? i.path.join('.') : '(raíz)'}: ${i.message}`)
    .join('; ');
}

function validate<S extends z.ZodType>(
  schema: S,
  value: unknown,
  where: string,
): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new DocsLoadError(`${where}: ${describeIssues(result.error)}`);
  }
  return result.data;
}

function loadCsv<S extends z.ZodType>(
  docsDir: string,
  fileName: string,
  schema: S,
): z.infer<S>[] {
  const rows = parseCsv(readText(docsDir, fileName), { fileName });
  return rows.map((row) => validate(schema, row.record, `${fileName}:${row.line}`));
}

function loadJson<S extends z.ZodType>(docsDir: string, fileName: string, schema: S): z.infer<S> {
  let data: unknown;
  try {
    data = JSON.parse(readText(docsDir, fileName));
  } catch (e) {
    throw new DocsLoadError(`${fileName}: JSON inválido (${(e as Error).message})`);
  }
  return validate(schema, data, fileName);
}

function assertUniqueIds<T>(items: T[], getId: (item: T) => string, fileName: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    const id = getId(item);
    if (seen.has(id)) throw new DocsLoadError(`${fileName}: id repetido "${id}"`);
    seen.add(id);
  }
}

export function loadUnidades(docsDir = DEFAULT_DOCS_DIR): Unidad[] {
  const unidades = loadCsv(docsDir, 'unidades.csv', unidadSchema);
  assertUniqueIds(unidades, (u) => u.unidad_id, 'unidades.csv');
  return unidades;
}

export function loadDonantes(docsDir = DEFAULT_DOCS_DIR): Donante[] {
  const donantes = loadCsv(docsDir, 'donantes.csv', donanteSchema);
  assertUniqueIds(donantes, (d) => d.donante_id, 'donantes.csv');
  return donantes;
}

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
  const lines = readText(docsDir, fileName).split(/\r?\n/);
  const solicitudes: Solicitud[] = [];
  lines.forEach((raw, i) => {
    if (raw.trim() === '') return;
    const where = `${fileName}:${i + 1}`;
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      throw new DocsLoadError(`${where}: JSON inválido (${(e as Error).message})`);
    }
    solicitudes.push(validate(solicitudSchema, data, where));
  });
  return solicitudes;
}

export function loadUmbrales(docsDir = DEFAULT_DOCS_DIR): Umbrales {
  return loadJson(docsDir, 'umbrales.json', umbralesSchema);
}

export function loadEjemplosAceptacion(docsDir = DEFAULT_DOCS_DIR): EjemplosAceptacion {
  return loadJson(docsDir, 'ejemplos_aceptacion.json', ejemplosAceptacionSchema);
}

/** Lista de códigos de la Norma Técnica N°231 (formato oficial: BOM, `;`, Código;Valor). */
export function loadCodigosN231(fileName: string, docsDir = DEFAULT_DOCS_DIR): Map<number, string> {
  const path = `codigos_n231/${fileName}`;
  const rows = parseCsv(readText(docsDir, path), { separator: ';', fileName: path });
  const codes = new Map<number, string>();
  for (const { line, record } of rows) {
    const code = Number(record['Código']);
    const value = record['Valor'];
    if (!Number.isInteger(code) || !value) {
      throw new DocsLoadError(`${path}:${line}: se esperan columnas Código;Valor`);
    }
    codes.set(code, value);
  }
  return codes;
}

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
  const data: DocsData = {
    unidades: loadUnidades(docsDir),
    donantes: loadDonantes(docsDir),
    establecimientos: loadEstablecimientos(docsDir),
    solicitudes: loadSolicitudes(docsDir),
    umbrales: loadUmbrales(docsDir),
  };

  const regiones = loadCodigosN231('region_v1.0.0.csv', docsDir);
  const comunas = loadCodigosN231('comuna_v1.0.0.csv', docsDir);
  const servicios = loadCodigosN231('servicios_salud_v1.0.0.csv', docsDir);
  const tiposId = loadCodigosN231('tipo_identificador_v1.0.0.csv', docsDir);

  for (const e of data.establecimientos) {
    const where = `establecimientos.csv (${e.codigo_deis})`;
    if (!regiones.has(e.region_codigo)) throw new DocsLoadError(`${where}: región ${e.region_codigo} no existe en la Norma 231`);
    if (!comunas.has(e.comuna_codigo)) throw new DocsLoadError(`${where}: comuna ${e.comuna_codigo} no existe en la Norma 231`);
    if (!servicios.has(e.servicio_salud_codigo)) throw new DocsLoadError(`${where}: servicio de salud ${e.servicio_salud_codigo} no existe en la Norma 231`);
  }

  const deis = new Set(data.establecimientos.map((e) => e.codigo_deis));
  for (const s of data.solicitudes) {
    if (!deis.has(s.establecimiento_deis)) {
      throw new DocsLoadError(`solicitudes.jsonl (${s.request_id}): establecimiento ${s.establecimiento_deis} desconocido`);
    }
    if (!tiposId.has(s.tipo_identificador)) {
      throw new DocsLoadError(`solicitudes.jsonl (${s.request_id}): tipo_identificador ${s.tipo_identificador} no existe en la Norma 231`);
    }
  }

  return data;
}
