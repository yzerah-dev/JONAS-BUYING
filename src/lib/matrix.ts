// Matrice de référencement produit JONAS : quels champs s'appliquent à un produit, valeurs déjà connues par la fiche,
// champs calculés et complétude. Les définitions viennent de « Matrice_referencement_produit_Jonas.xlsx » (data/matrixData.ts).
import type { Product, Supplier } from '../data/types';
import { MATRIX_ARBO, MATRIX_BLOCKS, MATRIX_FIELDS as ALL_FIELDS } from '../data/matrixData';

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
/** Champs déjà tenus par la fiche produit (Informations produit) : repris tels quels, jamais ressaisis dans la matrice */
export const SHEET_CODES = new Set(['ID01', 'ID02', 'ID05', 'ID06', 'ID07', 'ID08', 'CL01', 'CL02', 'CL03', 'CL04', 'CL05', 'CL06']);
/**
 * Champs de la matrice retirés : ID09 (Acheteur) à la demande de JONAS, et tout ce que l'application tient déjà ailleurs
 * (pas de double saisie) : fiche produit, grille tarifaire, commandes / conteneurs, emballage PPWR, display, photos, conformité (FDS, DoC, RDUE).
 */
export const APP_CODES = new Set([
  // Identification et classement : fiche produit
  ...['ID01', 'ID02', 'ID03', 'ID04', 'ID05', 'ID06', 'ID07', 'ID08', 'ID10'],
  ...['CL01', 'CL02', 'CL03', 'CL04', 'CL05', 'CL06'],
  // Achat & prix : prix fournisseur, port, prix de revient, grille tarifaire (prix de vente, PVC, TVA), date de besoin, ETA des conteneurs
  ...['CO01', 'CO02', 'CO04', 'CO08', 'CO09', 'CO10', 'CO11', 'CO12', 'CO13'],
  // Produit : description EN, matière, couleur, poids, code douanier
  ...['PR01', 'PR02', 'PR03', 'PR11', 'PR20'],
  // Emballage : type, fichiers et validation du pack (onglet Pack) ; matériaux d'emballage (module PPWR)
  ...['PK01', 'PK13', 'PK14'],
  ...['EM01', 'EM02', 'EM03', 'EM04', 'EM05', 'EM06', 'EM07', 'EM08', 'EM09', 'EM10'],
  // Carton : colisage, dimensions, CBM, poids
  ...['CT01', 'CT03', 'CT04', 'CT05', 'CT06', 'CT07'],
  // Display : module display du produit
  ...['DP01', 'DP02', 'DP03', 'DP04', 'DP05', 'DP06', 'DP07', 'DP08', 'DP09', 'DP10', 'DP11', 'DP12'],
  // Conformité : DoC, RDUE, documents ; FDS (classification, pictogrammes, mentions H / P) ; RDUE bois
  ...['GE10', 'GE13', 'GE14'],
  ...['CP01', 'CP02', 'CP03', 'CP04', 'CP05', 'CP06'],
  ...['BO02', 'BO03', 'BO04'],
  // Photos & médias : galerie et visuels ; description FR
  ...['ME01', 'ME02', 'ME03', 'ME04', 'ME05', 'ME06', 'ME07'],
  'TT04',
]);
export const REMOVED_CODES = new Set(['ID09', ...APP_CODES]);
export const MATRIX_FIELDS = ALL_FIELDS.filter((f) => !REMOVED_CODES.has(f.code));
/** Personne responsable UE : KOMPASS par défaut, d'autres peuvent être ajoutées */
export const RESP_UE_DEFAULT = 'KOMPASS';
/** Valeurs mises d'office tant que personne ne les a changées */
const DEFAULTS: Record<string, string> = { GE02: RESP_UE_DEFAULT };
export { MATRIX_BLOCKS };

export const isYes = (v?: string) => !!v && /^OUI/i.test(v.trim());

/** Régimes proposés d'après la fiche (rayon, famille, désignation) tant que JONAS ne les a pas choisis */
export function suggestRegimes(p: Product): string[] {
  // La désignation décide ; le rayon ne sert que de repli (un rayon « Entretien » contient aussi des balais, « Hygiène » des limes…)
  const n = ` ${p.name ?? ''} ${p.famille ?? ''} `.toUpperCase();
  const ray = (p.rayon ?? '').toUpperCase();
  const r: string[] = [];
  const add = (x: string) => !r.includes(x) && r.length < 3 && r.push(x);
  const chem =
    /NETTOY|LESSIVE|DÉTERGENT|DETERGENT|LIQUIDE VAISSELLE|PRODUIT VAISSELLE|JAVEL|DÉTARTR|DETARTR|DÉSINFECT|DESINFECT|ADOUCISSANT|GEL WC|BLOC WC|PASTILLE|PODS|DÉGRAISS|DEGRAISS|DÉBOUCH|DEBOUCH|ANTICALCAIRE|ANTI-CALCAIRE|CIRE|DÉTACH|DETACH|SAVON NOIR|CRISTAUX|BICARBONATE|VINAIGRE MÉNAGER|LAVE-VITRE|SPRAY VITRE|\\bCOLLE\\b|SPRAY TEXTILE|PARFUM DE LINGE|ACIDE CITRIQUE|VINAIGRE|DÉSHUMIDIF|DESHUMIDIF|ABSORBEUR D.HUMIDITÉ|LINGETTES? (NETTOY|MÉNAG|MENAG|DÉSINF|DESINF|ANTIBACT)/.test(
      n,
    );
  const ambiance = /BOUGIE|PARFUM D.AMBIANCE|DIFFUSEUR|DÉSODORISANT|DESODORISANT|ENCENS|BRÛLE-PARFUM|BRULE-PARFUM|FONDANT|PARFUM VOITURE/.test(n);
  const cosm =
    /GEL DOUCHE|SAVON|SHAMP|APRÈS-SHAMP|CRÈME|CREME |LAIT CORPS|LOTION|DÉODORANT|DEODORANT|PARFUM|EAU DE (TOILETTE|PARFUM)|\bEDP\b|\bEDT\b|BRUME|STYLO|MAQUILL|VERNIS|DENTIFRICE|BAIN DE BOUCHE|HUILE (CORPS|CHEVEUX|DE MASSAGE)|MASQUE|GOMMAGE|BAUME|SÉRUM|SERUM|COLORATION|HENNÉ|HENNE|SPRAY CORPS/.test(
      n,
    ) &&
    !ambiance &&
    !/SPRAY TEXTILE|PARFUM DE LINGE/.test(n);
  if (/ANTIBACT|INSECTICIDE|ANTI[- ]?(MOUSTIQUE|NUISIBLE|MITE|CAFARD|FOURMI)|RATICIDE|SOURICIDE|GLUE (À|A) SOURIS|PIÈGE|PIEGE/.test(n)) add('Biocide / insecticide');
  if (
    cosm ||
    (/HYGI|BEAUT/.test(ray) &&
      !/LIME|BROSSE|PEIGNE|RASOIR|PINCE|MIROIR|TROUSSE|ÉPONGE|EPONGE|COTON|CISEAU|ACCESSOIRE|ÉLASTIQUE|ELASTIQUE|BARRETTE|CHOUCHOU|BANDEAU|SÈCHE|SECHE|LISSEUR|BOUCLEUR|BIGOUDI|TONDEUSE|ÉPILATEUR|EPILATEUR/.test(
        n,
      ))
  )
    add('Cosmétique');
  if (chem && !(cosm && /DENTIFRICE|SAVON|BAIN DE BOUCHE/.test(n))) add('Entretien / détergent (CLP)');
  if (ambiance) add("Bougie / parfum d'ambiance");
  if (/AÉROSOL|AEROSOL|BOMBE/.test(n)) add('Aérosol');
  if (
    /TEXTILE|MODE/.test(ray) ||
    /PLAID|COUVERTURE|COUV\.|CHAUSSETTE|SOCQUETTE|COLLANT|SERVIETTE|DRAP|HOUSSE DE COUETTE|COUSSIN|RIDEAU|TORCHON|TABLIER|PANTOUFLE|CHAUSSON|CHAUSSURE|PYJAMA|T-SHIRT|PEIGNOIR|NAPPE|PLAID|OREILLER|COUETTE|BONNET|ÉCHARPE|ECHARPE|GANTS? (EN )?(LAINE|POLAIRE|TRICOT)/.test(
      n,
    )
  )
    add('Textile / chaussure');
  if ((/JOUET/.test(ray) && !/LAMPE|SOLAIRE|BOUILLOTTE/.test(n)) || (!/BOUILLOTTE/.test(n) && /JOUET|PELUCHE|ARDOISE MAGIQUE|PUZZLE|POUPÉE|POUPEE|DOUDOU/.test(n))) add('Jouet');
  if (
    (/CUISINE|ART DE LA TABLE/.test(ray) && !/TABLIER|TORCHON|NAPPE|GANT|MANIQUE/.test(n)) ||
    /BOCAL|ASSIETTE|VERRE À|VERRES|POÊLE|POELE|CASSEROLE|FAITOUT|PLAT |COUVERT|CUILL|FOURCHETTE|MOULE|GOBELET|BOL |TASSE|MUG|PICHET|BOUTEILLE|GOURDE|BOÎTE (DE CONSERVATION|REPAS|À PIZZA)|LUNCH|PLANCHE À DÉCOUPER|THERMOS|CARAFE|TRAY|BOWL|STRAW|PAPER CUP|PAPER PLATE|PLATEAU|ÉCUMOIRE|ECUMOIRE|PLAQUES? DE CUISSON|PLAT À FOUR|PÂTISSERIE|PATISSERIE|EMPORTE-PIÈCE|THÉIÈRE|THEIERE|USTENSILE|SPATULE|LOUCHE|PAILLE/.test(
      n,
    )
  )
    add('Contact alimentaire');
  if (
    /ÉLECTRIQUE|ELECTRIQUE|USB|\bLED\b|RECHARGEABLE|VENTILATEUR|HACHOIR|BATTEUR|BLENDER|MIXEUR|BOUILLOIRE|GRILLE-PAIN|FRITEUSE (À AIR|SANS HUILE|ÉLECTRIQUE)|SÈCHE-CHEVEUX|SECHE-CHEVEUX|LISSEUR|TONDEUSE|ÉPILATEUR|EPILATEUR|LAMPE|GUIRLANDE|CHARGEUR|ENCEINTE|ÉCOUTEUR|ECOUTEUR|RADIATEUR|BALANCE|\d+ ?W\b/.test(
      n,
    )
  )
    add('Électrique / électronique');
  if (/\bPILES?\b|BATTERIE|RECHARGEABLE|LITHIUM/.test(n)) add('Piles / batteries');
  if (!r.length && (/PAPETERIE/.test(ray) || /\bBOIS\b|BAMBOU|MEUBLE|CAHIER|CARNET|AGENDA|ENVELOPPE|PAPIER CADEAU|SAC (EN )?PAPIER/.test(n))) add('Bois / meuble / papier');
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
    ID07: p.gamme,
    CL01: p.sousSousFamille,
    CL02: p.rayon,
    CL03: p.famille,
    CL04: p.sousFamille,
    CL05: p.saison,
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
  for (const k of SHEET_CODES) delete saved[k];
  const base: Record<string, string> = { ...DEFAULTS, ...saved, ...facts };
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
