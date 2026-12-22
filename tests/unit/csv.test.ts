import { describe, expect, it } from 'vitest';
import { CsvFormatError, parseCsv } from '../../src/infrastructure/loaders/csv.ts';

describe('parseCsv', () => {
  it('lee encabezado y filas, ignora líneas vacías y acepta CRLF', () => {
    const rows = parseCsv('a,b\r\n1,2\r\n\r\n3,4\r\n');
    expect(rows).toEqual([
      { line: 2, record: { a: '1', b: '2' } },
      { line: 4, record: { a: '3', b: '4' } },
    ]);
  });

  it('quita el BOM y acepta otro separador (formato Norma 231)', () => {
    const rows = parseCsv('\uFEFFCódigo;Valor\n13;Metropolitana de Santiago\n', { separator: ';' });
    expect(rows[0]?.record).toEqual({ Código: '13', Valor: 'Metropolitana de Santiago' });
  });

  it('informa archivo y línea cuando falta una columna', () => {
    expect(() => parseCsv('a,b\n1,2\n3\n', { fileName: 'x.csv' })).toThrow('x.csv:3');
  });

  it('rechaza comillas en vez de leerlas mal', () => {
    expect(() => parseCsv('a,b\n"1,5",2\n')).toThrow(CsvFormatError);
  });

  it('rechaza un archivo vacío', () => {
    expect(() => parseCsv('')).toThrow(/vacío/);
  });
});
