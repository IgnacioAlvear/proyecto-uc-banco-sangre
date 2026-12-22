/**
 * Lector de CSV mínimo para los archivos de docs/.
 *
 * Los archivos entregados no usan comillas ni campos con separador adentro,
 * así que basta con dividir por líneas y por separador. Si aparece una comilla
 * se rechaza el archivo en vez de leerlo mal en silencio.
 */

/** Una fila leída del CSV. */
export interface CsvRow {
  /** Número de línea en el archivo (1 = encabezado). */
  line: number;
  // Valores de la fila, indexados por el nombre de la columna (del encabezado).
  record: Record<string, string>;
}

/** Opciones del lector. */
export interface CsvOptions {
  // Separador de columnas (por defecto coma; las listas de la Norma 231 usan ";").
  separator?: string;
  /** Nombre del archivo, solo para los mensajes de error. */
  fileName?: string;
}

/** Error de formato del CSV (clase propia para distinguirlo de otros errores). */
export class CsvFormatError extends Error {}

/** Convierte el texto de un CSV en una lista de filas. */
export function parseCsv(text: string, options: CsvOptions = {}): CsvRow[] {
  // Valores por defecto si no se indicaron ("??" usa el de la derecha cuando falta el de la izquierda).
  const separator = options.separator ?? ',';
  const fileName = options.fileName ?? 'csv';

  // Quita el BOM de UTF-8 (las listas de la Norma 231 lo traen).
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  // Divide en líneas, aceptando saltos de Windows (\r\n) y de Linux (\n).
  const lines = clean.split(/\r?\n/);

  // La primera línea es el encabezado.
  const headerLine = lines[0];
  // Si no hay encabezado, el archivo no sirve.
  if (headerLine === undefined || headerLine.trim() === '') {
    throw new CsvFormatError(`${fileName}: archivo vacío o sin encabezado`);
  }
  // Nombres de las columnas, sin espacios sobrantes.
  const header = headerLine.split(separator).map((h) => h.trim());

  // Aquí se juntan las filas leídas.
  const rows: CsvRow[] = [];
  // Se recorren las líneas de datos (todas menos el encabezado).
  lines.slice(1).forEach((raw, i) => {
    // Número de línea real en el archivo (i parte en 0 y el encabezado es la línea 1).
    const line = i + 2;
    if (raw.trim() === '') return; // líneas en blanco (p. ej. al final)
    // Este lector no entiende comillas: mejor fallar que leer mal.
    if (raw.includes('"')) {
      throw new CsvFormatError(`${fileName}:${line}: no se admiten comillas`);
    }
    // Se separan los valores y se les quitan espacios.
    const values = raw.split(separator).map((v) => v.trim());
    // Cada fila debe tener tantas columnas como el encabezado.
    if (values.length !== header.length) {
      throw new CsvFormatError(
        `${fileName}:${line}: se esperaban ${header.length} columnas y hay ${values.length}`,
      );
    }
    // Se arma el objeto { columna: valor }.
    const record: Record<string, string> = {};
    header.forEach((col, j) => {
      record[col] = values[j] ?? '';
    });
    // Se guarda la fila con su número de línea (útil para los mensajes de error).
    rows.push({ line, record });
  });
  return rows;
}
