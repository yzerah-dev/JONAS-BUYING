// Règles de la matrice de référencement après la remise à plat demandée par JONAS (déc. 2026) :
// qui remplit quoi (jaune = fournisseur, vert = JONAS, auto = calculé), et champs tenus par la fiche produit (carton).
// Partagé par le store (permissions) et lib/matrix (affichage).
import { MATRIX_AUTO_CODES, MATRIX_JONAS_CODES } from './matrixCodes';

/** Qui remplit, quand ça change par rapport à la matrice Excel */
export const WHO_OVERRIDE: Record<string, 'j' | 'f' | 'a'> = {
  // Vert : JONAS
  CL07: 'j',
  PR13: 'j',
  PK07: 'j',
  PK08: 'j',
  PA01: 'j',
  TX03: 'j',
  GE01: 'j',
  GE03: 'j',
  GE04: 'j',
  GE05: 'j',
  GE06: 'j',
  GE07: 'j',
  GE08: 'j',
  GE09: 'j',
  GE11: 'j',
  GE12: 'j',
  // Jaune : fournisseur
  PR24: 'f',
  // Calculés depuis l'EAN-13 (DUN-14 / ITF-14)
  IN08: 'a',
  CT10: 'a',
};

/** Champs du carton tenus par la fiche produit : une seule valeur, modifiable depuis la matrice (fournisseur compris) */
export const LINKED_CARTON: Record<string, 'pcb' | 'cartonL' | 'cartonW' | 'cartonH' | 'cartonKg'> = {
  CT01: 'pcb',
  CT03: 'cartonL',
  CT04: 'cartonW',
  CT05: 'cartonH',
  CT07: 'cartonKg',
};

export const isJonasCode = (c: string) => (c in WHO_OVERRIDE ? WHO_OVERRIDE[c] === 'j' : MATRIX_JONAS_CODES.has(c));
export const isAutoCode = (c: string) => (c in WHO_OVERRIDE ? WHO_OVERRIDE[c] === 'a' : MATRIX_AUTO_CODES.has(c));
