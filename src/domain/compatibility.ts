// Lista de grupos y su tipo.
import { GRUPOS, type Grupo } from './types.ts';

/**
 * R3 — Compatibilidad de glóbulos rojos (reglas simplificadas del enunciado).
 * Plaquetas y plasma quedan fuera de alcance.
 *
 * Un grupo como "AB-" tiene dos partes:
 *   - ABO: O, A, B o AB
 *   - Rh: + o -
 */
// Parte ABO del grupo.
type Abo = 'O' | 'A' | 'B' | 'AB';
// Parte Rh del grupo.
type Rh = '+' | '-';

/** Qué ABO puede recibir cada receptor. */
const ABO_RECIBE: Readonly<Record<Abo, readonly Abo[]>> = {
  // O solo recibe O.
  O: ['O'],
  // A recibe A u O.
  A: ['A', 'O'],
  // B recibe B u O.
  B: ['B', 'O'],
  // AB recibe cualquiera (receptor universal en ABO).
  AB: ['AB', 'A', 'B', 'O'],
};

/** Separa un grupo en su parte ABO y su parte Rh. */
export function splitGrupo(grupo: Grupo): { abo: Abo; rh: Rh } {
  // Todo menos el último carácter es el ABO ("AB" de "AB-"); el último es el Rh ("-").
  return { abo: grupo.slice(0, -1) as Abo, rh: grupo.slice(-1) as Rh };
}

/** ¿El receptor puede recibir glóbulos rojos del grupo del donante? */
export function isCompatible(receptor: Grupo, donante: Grupo): boolean {
  // Se separan ambos grupos en ABO y Rh.
  const r = splitGrupo(receptor);
  const d = splitGrupo(donante);
  // ¿El ABO del donante está en la lista de lo que el receptor puede recibir?
  const aboOk = ABO_RECIBE[r.abo].includes(d.abo);
  // Rh negativo solo recibe Rh negativo; Rh positivo recibe ambos.
  const rhOk = r.rh === '+' || d.rh === '-';
  // Es compatible solo si se cumplen las dos condiciones.
  return aboOk && rhOk;
}

/** Todos los grupos que el receptor puede recibir. */
export function compatibleDonorGroups(receptor: Grupo): Grupo[] {
  // Se recorren los 8 grupos y se dejan solo los compatibles con el receptor.
  return GRUPOS.filter((donante) => isCompatible(receptor, donante));
}
