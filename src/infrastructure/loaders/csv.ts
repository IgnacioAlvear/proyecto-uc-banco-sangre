/**
 * Lector de CSV mínimo para los archivos de docs/.
 *
 * Los archivos entregados no usan comillas ni campos con separador adentro,
 * así que basta con dividir por líneas y por separador. Si aparece una comilla
 * se rechaza el archivo en vez de leerlo mal en silencio.
 */

export interface CsvRow {
  /** Número de línea en el archivo (1 = encabezado). */
  line: number;
  record: Record<string, string>;
}

export interface CsvOptions {
  separator?: string;
  /** Nombre del archivo, solo para los mensajes de error. */
  fileName?: string;
}

export class CsvFormatError extends Error {}

export function parseCsv(text: string, options: CsvOptions = {}): CsvRow[] {
  const separator = options.separator ?? ',';
  const fileName = options.fileName ?? 'csv';

  // Quita el BOM de UTF-8 (las listas de la Norma 231 lo traen).
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = clean.split(/\r?\n/);

  const headerLine = lines[0];
  if (headerLine === undefined || headerLine.trim() === '') {
    throw new CsvFormatError(`${fileName}: archivo vacío o sin encabezado`);
  }
  const header = headerLine.split(separator).map((h) => h.trim());

  const rows: CsvRow[] = [];
  lines.slice(1).forEach((raw, i) => {
    const line = i + 2;
    if (raw.trim() === '') return; // líneas en blanco (p. ej. al final)
    if (raw.includes('"')) {
      throw new CsvFormatError(`${fileName}:${line}: no se admiten comillas`);
    }
    const values = raw.split(separator).map((v) => v.trim());
    if (values.length !== header.length) {
      throw new CsvFormatError(
        `${fileName}:${line}: se esperaban ${header.length} columnas y hay ${values.length}`,
      );
    }
    const record: Record<string, string> = {};
    header.forEach((col, j) => {
      record[col] = values[j] ?? '';
    });
    rows.push({ line, record });
  });
  return rows;
}
