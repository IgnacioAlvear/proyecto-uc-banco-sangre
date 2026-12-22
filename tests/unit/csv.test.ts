// Funciones de Vitest.
import { describe, expect, it } from 'vitest';
// Lector de CSV que se prueba.
import { CsvFormatError, parseCsv } from '../../src/infrastructure/loaders/csv.ts';

describe('parseCsv', () => {
  it('lee encabezado y filas, ignora líneas vacías y acepta CRLF', () => {
    // Texto con saltos de Windows (\r\n) y una línea vacía en medio.
    const rows = parseCsv('a,b\r\n1,2\r\n\r\n3,4\r\n');
    // Dos filas, con su número de línea real (la vacía es la 3 y se salta).
    expect(rows).toEqual([
      { line: 2, record: { a: '1', b: '2' } },
      { line: 4, record: { a: '3', b: '4' } },
    ]);
  });

  it('quita el BOM y acepta otro separador (formato Norma 231)', () => {
    // \uFEFF es el BOM; el separador es ";".
    const rows = parseCsv('\uFEFFCódigo;Valor\n13;Metropolitana de Santiago\n', { separator: ';' });
    // La columna se llama "Código" (sin el BOM pegado adelante).
    expect(rows[0]?.record).toEqual({ Código: '13', Valor: 'Metropolitana de Santiago' });
  });

  it('informa archivo y línea cuando falta una columna', () => {
    // La línea 3 tiene un solo valor: el error debe decir "x.csv:3".
    expect(() => parseCsv('a,b\n1,2\n3\n', { fileName: 'x.csv' })).toThrow('x.csv:3');
  });

  it('rechaza comillas en vez de leerlas mal', () => {
    expect(() => parseCsv('a,b\n"1,5",2\n')).toThrow(CsvFormatError);
  });

  it('rechaza un archivo vacío', () => {
    expect(() => parseCsv('')).toThrow(/vacío/);
  });
});
