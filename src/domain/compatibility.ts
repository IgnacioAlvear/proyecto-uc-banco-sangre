import { GRUPOS, type Grupo } from './types.ts';

/**
 * R3 — Compatibilidad de glóbulos rojos (reglas simplificadas del enunciado).
 * Plaquetas y plasma quedan fuera de alcance.
 *
 * Un grupo como "AB-" tiene dos partes:
 *   - ABO: O, A, B o AB
 *   - Rh: + o -
 */
type Abo = 'O' | 'A' | 'B' | 'AB';
type Rh = '+' | '-';

/** Qué ABO puede recibir cada receptor. */
const ABO_RECIBE: Readonly<Record<Abo, readonly Abo[]>> = {
  O: ['O'],
  A: ['A', 'O'],
  B: ['B', 'O'],
  AB: ['AB', 'A', 'B', 'O'],
};

export function splitGrupo(grupo: Grupo): { abo: Abo; rh: Rh } {
  return { abo: grupo.slice(0, -1) as Abo, rh: grupo.slice(-1) as Rh };
}

/** ¿El receptor puede recibir glóbulos rojos del grupo del donante? */
export function isCompatible(receptor: Grupo, donante: Grupo): boolean {
  const r = splitGrupo(receptor);
  const d = splitGrupo(donante);
  const aboOk = ABO_RECIBE[r.abo].includes(d.abo);
  // Rh negativo solo recibe Rh negativo; Rh positivo recibe ambos.
  const rhOk = r.rh === '+' || d.rh === '-';
  return aboOk && rhOk;
}

/** Todos los grupos que el receptor puede recibir. */
export function compatibleDonorGroups(receptor: Grupo): Grupo[] {
  return GRUPOS.filter((donante) => isCompatible(receptor, donante));
}
