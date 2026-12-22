// Utilidades de archivos para crear carpetas temporales con datos inválidos.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Funciones de Vitest (afterEach corre después de cada prueba).
import { afterEach, describe, expect, it } from 'vitest';
// Cargadores que se prueban.
import {
  DocsLoadError,
  loadAllDocs,
  loadDonantes,
  loadEjemplosAceptacion,
  loadSolicitudes,
  loadUmbrales,
  loadUnidades,
} from '../../src/infrastructure/loaders/loadDocs.ts';

describe('carga de los archivos reales de docs/', () => {
  it('carga todo y los datos calzan entre sí', () => {
    // loadAllDocs también hace los cruces con la Norma 231; si algo no calza, lanza error.
    const data = loadAllDocs();
    // Cantidades esperadas de cada archivo.
    expect(data.unidades).toHaveLength(200);
    expect(data.donantes).toHaveLength(80);
    expect(data.establecimientos).toHaveLength(1);
    expect(data.solicitudes).toHaveLength(40);
  });

  it('unidades: conserva estados tal como vienen (incluidas vencidas marcadas disponibles)', () => {
    const unidades = loadUnidades();
    // Se revisa una fila completa.
    const u1001 = unidades.find((u) => u.unidad_id === 'U-1001');
    expect(u1001).toEqual({
      unidad_id: 'U-1001',
      grupo: 'A+',
      componente: 'plasma',
      fecha_extraccion: '2026-10-12',
      estado: 'disponible',
    });
    // U-1167 se extrajo el 01-11 (vencida el 13-12) y aún figura disponible: a propósito.
    expect(unidades.find((u) => u.unidad_id === 'U-1167')?.estado).toBe('disponible');
  });

  it('donantes: "diferido" si/no se convierte a verdadero/falso', () => {
    const donantes = loadDonantes();
    // D-6 está diferido ("si" → true).
    expect(donantes.find((d) => d.donante_id === 'D-6')?.diferido).toBe(true);
    // D-10 completo, con diferido "no" → false.
    expect(donantes.find((d) => d.donante_id === 'D-10')).toEqual({
      donante_id: 'D-10',
      grupo: 'O-',
      fecha_ultima_donacion: '2026-09-10',
      diferido: false,
    });
  });

  it('solicitudes: conserva las 5 repetidas a propósito (mismo request_id)', () => {
    const solicitudes = loadSolicitudes();
    const ids = solicitudes.map((s) => s.request_id);
    // Ids que aparecen más de una vez (indexOf da la primera aparición; si no es esta, está repetido).
    const repetidos = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    expect(repetidos.sort()).toEqual(['REQ-0004', 'REQ-0012', 'REQ-0021', 'REQ-0029', 'REQ-0034']);
    // 40 líneas, 35 ids distintos.
    expect(new Set(ids).size).toBe(35);
  });

  it('umbrales: los 8 grupos y los días de alerta por componente', () => {
    const umbrales = loadUmbrales();
    // Algunos umbrales de ejemplo.
    expect(umbrales.umbral_stock_disponible_por_grupo['O-']).toBe(10);
    expect(umbrales.umbral_stock_disponible_por_grupo['O+']).toBe(25);
    expect(umbrales.umbral_stock_disponible_por_grupo['A+']).toBe(20);
    // Están los 8 grupos.
    expect(Object.keys(umbrales.umbral_stock_disponible_por_grupo)).toHaveLength(8);
    // Días de alerta por componente.
    expect(umbrales.alerta_vencimiento_dias).toEqual({ globulos_rojos: 3, plasma: 3, plaquetas: 1 });
  });

  it('ejemplos de aceptación: se leen con su resultado esperado', () => {
    const ej = loadEjemplosAceptacion();
    expect(ej.fecha_referencia).toBe('2026-12-16');
    expect(ej.CA1.esperado_reserva).toBe('U-102');
    expect(ej.CA2.esperado_reserva).toBe('U-302');
    expect(ej.CA4.esperado_vence).toBe('2026-12-17');
    expect(ej.CA7.esperado_elegibles).toEqual(['D-10']);
  });
});

describe('errores de carga con datos inválidos', () => {
  // Carpeta temporal de la prueba actual (si se creó).
  let dir: string | undefined;
  // Después de cada prueba se borra la carpeta temporal.
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  /** Crea una carpeta temporal con los archivos indicados (nombre → contenido) y devuelve su ruta. */
  function tempDocs(files: Record<string, string>): string {
    dir = mkdtempSync(join(tmpdir(), 'banco-sangre-'));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    return dir;
  }

  it('grupo inválido: indica archivo, línea y campo', () => {
    // La línea 3 tiene el grupo "C+", que no existe.
    const docs = tempDocs({
      'unidades.csv': 'unidad_id,grupo,componente,fecha_extraccion,estado\nU-1,O+,plasma,2026-10-12,disponible\nU-2,C+,plasma,2026-10-12,disponible\n',
    });
    expect(() => loadUnidades(docs)).toThrow(DocsLoadError);
    // El mensaje dice "unidades.csv:3: grupo...".
    expect(() => loadUnidades(docs)).toThrow(/unidades\.csv:3: grupo/);
  });

  it('fecha imposible es rechazada', () => {
    // 30 de febrero no existe.
    const docs = tempDocs({
      'unidades.csv': 'unidad_id,grupo,componente,fecha_extraccion,estado\nU-1,O+,plasma,2026-02-30,disponible\n',
    });
    expect(() => loadUnidades(docs)).toThrow(/fecha_extraccion/);
  });

  it('id de unidad repetido es rechazado', () => {
    // U-1 aparece dos veces.
    const docs = tempDocs({
      'unidades.csv': 'unidad_id,grupo,componente,fecha_extraccion,estado\nU-1,O+,plasma,2026-10-12,disponible\nU-1,O-,plasma,2026-10-12,disponible\n',
    });
    expect(() => loadUnidades(docs)).toThrow(/id repetido "U-1"/);
  });

  it('solicitud con cantidad 0 es rechazada con su número de línea', () => {
    // Arma una línea JSONL válida salvo por la cantidad.
    const linea = (cantidad: number) =>
      JSON.stringify({
        request_id: 'REQ-1', establecimiento_deis: 999003, paciente_id: 'PAC-1', tipo_identificador: 7,
        receptor_grupo: 'O+', componente: 'globulos_rojos', cantidad, fecha_hora: '2026-12-16 08:00',
      });
    // Línea 1 con cantidad 1 (válida) y línea 2 con cantidad 0 (inválida).
    const docs = tempDocs({ 'solicitudes.jsonl': `${linea(1)}\n${linea(0)}\n` });
    expect(() => loadSolicitudes(docs)).toThrow(/solicitudes\.jsonl:2: cantidad/);
  });

  it('umbrales sin un grupo son rechazados', () => {
    // Solo trae O-; faltan los otros 7 grupos.
    const docs = tempDocs({
      'umbrales.json': JSON.stringify({
        componente: 'globulos_rojos',
        umbral_stock_disponible_por_grupo: { 'O-': 10 },
        alerta_vencimiento_dias: { globulos_rojos: 3, plasma: 3, plaquetas: 1 },
      }),
    });
    expect(() => loadUmbrales(docs)).toThrow(DocsLoadError);
  });
});
