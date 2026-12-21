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
  // Palettisation : remplie par l'entrepôt JONAS, plus demandée au fournisseur (déc. 2026) ; il garde les cartons par conteneur
  PA02: 'j',
  PA03: 'j',
  PA05: 'j',
  PA06: 'j',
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

/** Palette : remplie par l'entrepôt JONAS (droit « Remplir la palette des produits », donné aussi à la Logistique) */
export const PALLET_CODES = new Set(['PA01', 'PA02', 'PA03', 'PA05', 'PA06']);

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

/** Champs numériques qui doivent être strictement positifs (dimensions, poids, MOQ, délai) ; le prix peut valoir 0 */
const POSITIVE = new Set([
  'CO05',
  'CO06',
  'PR06',
  'PR07',
  'PR08',
  'PR11',
  'PR12',
  'PK02',
  'PK03',
  'PK04',
  'PK05',
  'IN03',
  'IN04',
  'IN05',
  'IN06',
  'CT01',
  'CT03',
  'CT04',
  'CT05',
  'CT07',
  'CT08',
  'PA05',
  'PA06',
]);
const numOf = (v?: string) => {
  const t = (v ?? '').trim().replace(',', '.');
  return t === '' ? undefined : Number(t);
};

/**
 * Valeurs de la matrice incohérentes : négatives ou nulles, poids net supérieur au brut (produit, carton).
 * `values` : ce qui est saisi ; `current` : valeurs déjà connues de la fiche (pour comparer net et brut). Renvoie les messages.
 */
export function matrixErrors(values: Record<string, string>, current: Record<string, string> = {}): string[] {
  const out: string[] = [];
  for (const [c, v] of Object.entries(values)) {
    const n = numOf(v);
    // Seuls les champs numériques sont contrôlés (les autres sont du texte : matière, cible, mentions…)
    if (n === undefined || !(POSITIVE.has(c) || c === 'CO01')) continue;
    if (!Number.isFinite(n)) out.push(`${c} : nombre attendu`);
    else if (POSITIVE.has(c) && n <= 0) out.push(`${c} : doit être supérieur à 0`);
    else if (c === 'CO01' && n < 0) out.push(`${c} : prix négatif`);
  }
  const get = (c: string) => numOf(values[c] ?? current[c]);
  const pairs: [string, string, string][] = [
    ['PR11', 'PR12', 'poids net produit supérieur au poids brut'],
    ['CT08', 'CT07', 'poids net carton supérieur au poids brut'],
  ];
  for (const [net, gross, msg] of pairs) {
    const a = get(net);
    const b = get(gross);
    if (a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && a > b && (net in values || gross in values)) out.push(`${net}/${gross} : ${msg}`);
  }
  return out;
}
