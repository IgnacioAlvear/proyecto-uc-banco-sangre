import { describe, expect, it } from 'vitest';
import { parseCalendarDate as d } from '../../src/domain/calendarDate.ts';
import { withExpiry } from '../../src/domain/expiry.ts';
import {
  UnsupportedComponentError,
  preferenceLevel,
  selectUnits,
} from '../../src/domain/selection.ts';
import type { Estado, Grupo, UnidadInventario } from '../../src/domain/types.ts';
import { loadUnidades } from '../../src/infrastructure/loaders/loadDocs.ts';

const HOY = d('2026-12-16');

function u(unidad_id: string, grupo: Grupo, vence: string, estado: Estado = 'disponible'): UnidadInventario {
  return { unidad_id, grupo, componente: 'globulos_rojos', estado, vence: d(vence) };
}

const pedido = (receptor: Grupo, cantidad = 1) =>
  ({ receptor, componente: 'globulos_rojos', cantidad }) as const;

describe('R4 niveles de preferencia', () => {
  it('idéntico = 1, compatible no O- = 2, O- = 3, incompatible = null', () => {
    expect(preferenceLevel('A+', 'A+')).toBe(1);
    expect(preferenceLevel('A+', 'A-')).toBe(2);
    expect(preferenceLevel('A+', 'O+')).toBe(2);
    expect(preferenceLevel('A+', 'O-')).toBe(3);
    expect(preferenceLevel('A+', 'B+')).toBeNull();
    // Para un receptor O-, O- es su grupo idéntico.
    expect(preferenceLevel('O-', 'O-')).toBe(1);
  });
});

describe('selectUnits', () => {
  it('un nivel mejor gana aunque la otra unidad venza antes', () => {
    const sel = selectUnits(pedido('A+'), [u('U-O-', 'O-', '2026-12-17'), u('U-A+', 'A+', '2026-12-30')], HOY);
    expect(sel.elegidas.map((x) => x.unidad_id)).toEqual(['U-A+']);
  });

  it('ignora unidades reservadas, transfundidas, descartadas y de otro componente', () => {
    const inventario: UnidadInventario[] = [
      u('U-1', 'O+', '2026-12-17', 'reservada'),
      u('U-2', 'O+', '2026-12-17', 'transfundida'),
      u('U-3', 'O+', '2026-12-17', 'descartada'),
      { ...u('U-4', 'O+', '2026-12-17'), componente: 'plasma' },
      u('U-5', 'O+', '2026-12-25'),
    ];
    expect(selectUnits(pedido('O+'), inventario, HOY).elegidas.map((x) => x.unidad_id)).toEqual(['U-5']);
  });

  it('R5: no elige unidades vencidas y las informa para descartarlas', () => {
    const sel = selectUnits(pedido('O+'), [u('U-vieja', 'O+', '2026-12-15'), u('U-ok', 'O+', '2026-12-20')], HOY);
    expect(sel.elegidas.map((x) => x.unidad_id)).toEqual(['U-ok']);
    expect(sel.vencidas.map((x) => x.unidad_id)).toEqual(['U-vieja']);
  });

  it('decisión 2: una unidad que vence hoy todavía se puede elegir', () => {
    const sel = selectUnits(pedido('O+'), [u('U-hoy', 'O+', '2026-12-16'), u('U-mañana', 'O+', '2026-12-17')], HOY);
    expect(sel.elegidas[0]?.unidad_id).toBe('U-hoy');
    expect(sel.vencidas).toEqual([]);
  });

  it('cantidad > 1: elige en orden de preferencia e informa cuántas faltan', () => {
    const inventario = [u('U-a', 'O-', '2026-12-20'), u('U-b', 'O+', '2026-12-22'), u('U-c', 'O+', '2026-12-18')];
    const sel = selectUnits(pedido('O+', 5), inventario, HOY);
    expect(sel.elegidas.map((x) => x.unidad_id)).toEqual(['U-c', 'U-b', 'U-a']);
    expect(sel.faltan).toBe(2);
    expect(sel.resultado).toBe('parcial');
  });

  it('resultado completa / sin_unidades_compatibles', () => {
    expect(selectUnits(pedido('O+'), [u('U-1', 'O+', '2026-12-20')], HOY).resultado).toBe('completa');
    const sel = selectUnits(pedido('O-'), [u('U-1', 'O+', '2026-12-20')], HOY);
    expect(sel.resultado).toBe('sin_unidades_compatibles');
    expect(sel.faltan).toBe(1);
  });

  it('el desempate por id hace el resultado siempre igual', () => {
    const sel = selectUnits(pedido('O+', 2), [u('U-2', 'O+', '2026-12-20'), u('U-1', 'O+', '2026-12-20')], HOY);
    expect(sel.elegidas.map((x) => x.unidad_id)).toEqual(['U-1', 'U-2']);
  });

  it('rechaza componentes fuera de alcance y cantidades inválidas', () => {
    expect(() => selectUnits({ receptor: 'O+', componente: 'plaquetas', cantidad: 1 }, [], HOY)).toThrow(
      UnsupportedComponentError,
    );
    expect(() => selectUnits(pedido('O+', 0), [], HOY)).toThrow(/cantidad/);
  });
});

describe('selectUnits con el inventario real de docs/unidades.csv (hoy 16-12)', () => {
  const inventario = loadUnidades().map(withExpiry);

  it('receptor O-: descarta las 4 vencidas marcadas disponibles y elige la que vence antes', () => {
    const sel = selectUnits(pedido('O-'), inventario, HOY);
    expect(sel.vencidas.map((x) => x.unidad_id).sort()).toEqual(['U-1105', 'U-1138', 'U-1167', 'U-1171']);
    expect(sel.elegidas.map((x) => x.unidad_id)).toEqual(['U-1102']); // extraída 08-11, vence 20-12
    expect(sel.ranking).toHaveLength(9);
  });

  it('receptor B+: U-1021 vence hoy y se usa primero (decisión 2)', () => {
    const sel = selectUnits(pedido('B+'), inventario, HOY);
    expect(sel.elegidas[0]).toMatchObject({ unidad_id: 'U-1021', vence: '2026-12-16' });
  });

  it('pregunta de la defensa: piden 30 O- y solo hay 9 usables → parcial, faltan 21', () => {
    const sel = selectUnits(pedido('O-', 30), inventario, HOY);
    expect(sel.resultado).toBe('parcial');
    expect(sel.elegidas).toHaveLength(9);
    expect(sel.faltan).toBe(21);
  });
});
