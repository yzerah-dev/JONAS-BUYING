// Matrice de référencement produit JONAS : quels champs s'appliquent à un produit, valeurs déjà connues par la fiche,
// champs calculés et complétude. Les définitions viennent de « Matrice_referencement_produit_Jonas.xlsx » (data/matrixData.ts).
import type { Product, Supplier } from '../data/types';
import { MATRIX_ARBO, MATRIX_BLOCKS, MATRIX_FIELDS } from '../data/matrixData';

/** j = JONAS, f = fournisseur, v = fournisseur puis validé JONAS, a = calculé */
export type MatrixWho = 'j' | 'f' | 'v' | 'a';
export interface MatrixField {
  code: string;
  bloc: number;
  fr: string;
  en: string;
  who: MatrixWho;
  req: boolean;
  list?: string;
  clients?: string[];
  /** Le champ ne s'applique qu'à ces régimes réglementaires… */
  regimes?: string[];
  /** …ou quand le fournisseur répond OUI à l'une de ces questions (Inner pack, Display, Piles, Dangereux, EUDR) */
  flags?: string[];
}

export const REGIME_CODES = ['CL10', 'CL11', 'CL12'];
export const STANDARD = 'Standard / bazar';
export { MATRIX_BLOCKS, MATRIX_FIELDS };

export const isYes = (v?: string) => !!v && /^OUI/i.test(v.trim());

/** Régimes proposés d'après la fiche (rayon, famille, désignation) tant que JONAS ne les a pas choisis */
export function suggestRegimes(p: Product): string[] {
  const t = `${p.rayon ?? ''} ${p.famille ?? ''} ${p.name ?? ''} ${p.description?.fr ?? ''}`.toUpperCase();
  const r: string[] = [];
  const add = (x: string) => !r.includes(x) && r.length < 3 && r.push(x);
  if (/BOUGIE|PARFUM D.AMBIANCE|DIFFUSEUR|DÉSODORISANT|DESODORISANT/.test(t)) add("Bougie / parfum d'ambiance");
  if (/INSECTICIDE|ANTI[- ]?(MOUSTIQUE|NUISIBLE|MITE)|RATICIDE|GLU|PIÈGE|PIEGE/.test(t)) add('Biocide / insecticide');
  if (/AÉROSOL|AEROSOL/.test(t)) add('Aérosol');
  if (/HYGI|BEAUT|PARFUM|BRUME|COSM|SHAMP|GEL DOUCHE|SAVON|CRÈME|CREME|DÉODORANT|DEODORANT|MAQUILL|DENTIFRICE|SPRAY TEXTILE/.test(t)) add('Cosmétique');
  if (/ENTRETIEN|DROGUERIE|NETTOY|LESSIVE|DÉTERGENT|DETERGENT|VAISSELLE LIQUIDE|JAVEL|DÉTARTR|DETARTR/.test(t)) add('Entretien / détergent (CLP)');
  if (/TEXTILE|MODE|PLAID|COUVERTURE|COUV\.|CHAUSSETTE|COLLANT|LINGE|SERVIETTE|DRAP|COUSSIN|TAPIS|SAC |PANTOUFLE|CHAUSSURE/.test(t)) add('Textile / chaussure');
  if (/JOUET|LOISIRS CRÉATIFS|PELUCHE|ARDOISE MAGIQUE/.test(t)) add('Jouet');
  if (/CUISINE|ART DE LA TABLE|CONSERVATION|BOCAL|ASSIETTE|VERRE|POÊLE|POELE|CASSEROLE|PLATEAU|COUVERT|USTENSILE|MOULE|GOBELET|BOL |TASSE|PICHET|BOUTEILLE/.test(t)) add('Contact alimentaire');
  if (/ÉLECTRI|ELECTRI|USB|LED|RECHARGEABLE|VENTILATEUR|HACHOIR|BATTEUR|SÈCHE-CHEVEUX|SECHE-CHEVEUX/.test(t)) add('Électrique / électronique');
  if (/PILE|BATTERIE|RECHARGEABLE/.test(t)) add('Piles / batteries');
  if (/BOIS|BAMBOU|MEUBLE|PAPIER|CARTON|CAHIER/.test(t) && !r.length) add('Bois / meuble / papier');
  return r.length ? r : [STANDARD];
}

/** Valeurs déjà connues par la fiche produit (reprises sans ressaisie) */
export function factValues(p: Product, supplier?: Supplier, brandName?: string): Record<string, string> {
  const v: Record<string, string | number | undefined> = {
    ID01: p.ref,
    ID02: supplier?.name,
    ID03: p.supplierRef,
    ID04: p.description?.en && p.description.en.length <= 120 ? p.description.en : undefined,
    ID05: p.name,
    ID06: brandName,
    ID08: p.ean,
    CL06: p.collection,
    CO01: p.paSupplier?.price,
    CO02: p.paSupplier?.currency,
    CO04: supplier?.port || undefined,
    PR01: p.description?.en,
    PR02: p.material && !/préciser/i.test(p.material) ? p.material : undefined,
    PR20: p.customs?.hs,
    CT01: p.pcb > 1 ? p.pcb : undefined,
    CT06: p.cbmCarton ? Number(p.cbmCarton.toFixed(4)) : undefined,
    CT07: p.cartonKg,
    DP01: p.display ? 'OUI / YES' : undefined,
  };
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== undefined && x !== null && String(x).trim() !== '')
      .map(([k, x]) => [k, String(x)]),
  );
}

const num = (s?: string) => {
  const n = Number((s ?? '').replace(',', '.').replace(/[^\d.-]/g, ''));
  return s && Number.isFinite(n) && n > 0 ? n : undefined;
};
const arboOf = (v?: string) => (v ? MATRIX_ARBO.find((a) => v.startsWith(a[0])) : undefined);
export const arboLabel = (a: (typeof MATRIX_ARBO)[number]) => `${a[0]} – ${a[1]}`;
export const ARBO = MATRIX_ARBO;

/** Champs calculés (rayon, famille, sous-famille, volume carton, cartons par palette, UVC par 40' HC) */
function autoValues(v: Record<string, string>): Record<string, string> {
  const r: Record<string, string> = {};
  const a = arboOf(v.CL01);
  if (a) Object.assign(r, { CL02: a[2], CL03: a[3], CL04: a[4] });
  const [l, w, h] = [num(v.CT03), num(v.CT04), num(v.CT05)];
  if (l && w && h) r.CT06 = ((l * w * h) / 1e6).toFixed(4);
  else if (v.CT06) r.CT06 = v.CT06;
  if (num(v.PA02) && num(v.PA03)) r.PA04 = String(num(v.PA02)! * num(v.PA03)!);
  if (num(v.PA09) && num(v.CT01)) r.PA10 = String(num(v.PA09)! * num(v.CT01)!);
  return r;
}

export interface MatrixView {
  /** Valeurs effectives : saisies, sinon reprises de la fiche, plus les champs calculés */
  values: Record<string, string>;
  /** Origine de la valeur : saisie dans la matrice, reprise de la fiche, calculée */
  source: Record<string, 'saisie' | 'fiche' | 'auto'>;
  regimes: string[];
  regimesSuggested: boolean;
  fields: MatrixField[];
  blocks: { index: number; name: string; fields: MatrixField[]; filled: number; required: number; missing: number }[];
  required: number;
  filled: number;
  missingBy: { j: number; f: number };
  pct: number;
}

export const isFilled = (v?: string) => !!v && v.trim() !== '';

export function matrixView(p: Product, supplier?: Supplier, brandName?: string, draft: Record<string, string> = {}): MatrixView {
  const saved = { ...p.matrix?.values, ...draft };
  for (const k of Object.keys(saved)) if (!isFilled(saved[k])) delete saved[k];
  const facts = factValues(p, supplier, brandName);
  const base: Record<string, string> = { ...facts, ...saved };
  const auto = autoValues(base);
  const values = { ...base, ...auto };
  const source: MatrixView['source'] = {};
  for (const k of Object.keys(facts)) source[k] = 'fiche';
  for (const k of Object.keys(saved)) source[k] = 'saisie';
  for (const k of Object.keys(auto)) source[k] = 'auto';
  const chosen = REGIME_CODES.map((c) => values[c]).filter(isFilled);
  const regimes = chosen.length ? chosen : suggestRegimes(p);
  const applies = (f: MatrixField) => {
    if (!f.regimes && !f.flags) return true;
    if (f.regimes?.some((r) => regimes.includes(r))) return true;
    return !!f.flags?.some((c) => isYes(values[c]));
  };
  const fields = MATRIX_FIELDS.filter(applies);
  const blocks = MATRIX_BLOCKS.map((name, index) => {
    const fs = fields.filter((f) => f.bloc === index);
    const req = fs.filter((f) => f.req && f.who !== 'a');
    const filled = req.filter((f) => isFilled(values[f.code])).length;
    return { index, name, fields: fs, filled, required: req.length, missing: req.length - filled };
  }).filter((b) => b.fields.length);
  const req = fields.filter((f) => f.req && f.who !== 'a');
  const missing = req.filter((f) => !isFilled(values[f.code]));
  const filled = req.length - missing.length;
  return {
    values,
    source,
    regimes,
    regimesSuggested: !chosen.length,
    fields,
    blocks,
    required: req.length,
    filled,
    missingBy: { j: missing.filter((f) => f.who === 'j').length, f: missing.filter((f) => f.who !== 'j').length },
    pct: req.length ? Math.round((filled / req.length) * 100) : 100,
  };
}

/** Nom de bloc lisible : « COSMÉTIQUE (RÈG. 1223/2009) » → « Cosmétique (Règ. 1223/2009) » */
export function blockTitle(name: string) {
  const s = name.toLowerCase();
  return (
    s.charAt(0).toUpperCase() +
    s
      .slice(1)
      .replace(/\b(clp|rep|ppwr|uvc|plv|eudr|inco|ce|cee|qc|ue|jonas)\b/g, (m) => m.toUpperCase())
      .replace(/règ\./g, 'Règ.')
      .replace(/dir\./g, 'Dir.')
  );
}
