// Matrice de référencement produit JONAS : quels champs s'appliquent à un produit, valeurs déjà connues par la fiche,
// champs calculés et complétude. Les définitions viennent de « Matrice_referencement_produit_Jonas.xlsx » (data/matrixData.ts).
import type { Product, Supplier } from '../data/types';
import { MATRIX_ARBO, MATRIX_BLOCKS, MATRIX_FIELDS as ALL_FIELDS } from '../data/matrixData';
import { WHO_OVERRIDE } from '../data/matrixRules';
import { CONTAINER_CAPACITY } from '../data/types';

/** j = JONAS, f = fournisseur, v = fournisseur puis validé JONAS, a = calculé */
export type MatrixWho = 'j' | 'f' | 'v' | 'a';
/** Onglet de la fiche produit où le champ se remplit (un seul endroit dans l'application) */
export type MatrixPlace = 'info' | 'commandes' | 'pack' | 'logistique' | 'conformite';
export const PLACES: MatrixPlace[] = ['info', 'commandes', 'pack', 'logistique', 'conformite'];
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
  /** …ou quand le fournisseur répond OUI à l'une de ces questions (Inner pack, Piles, Dangereux) */
  flags?: string[];
  place?: MatrixPlace;
}

export const REGIME_CODES = ['CL10', 'CL11', 'CL12'];
export const STANDARD = 'Standard / bazar';
/** Champs déjà tenus par la fiche produit (Informations produit) : repris tels quels, jamais ressaisis */
export const SHEET_CODES = new Set(['ID01', 'ID02', 'ID05', 'ID06', 'ID07', 'ID08', 'CL01', 'CL02', 'CL03', 'CL04', 'CL05', 'CL06']);
/**
 * Champs retirés de la matrice : ceux que l'application tient déjà ailleurs (fiche produit, grille tarifaire, commandes, pack, PPWR,
 * display, photos, FDS, DoC, RDUE, fiche fournisseur), et ceux que JONAS a barrés (pas utiles).
 */
export const APP_CODES = new Set([
  ...['ID01', 'ID02', 'ID03', 'ID04', 'ID05', 'ID06', 'ID07', 'ID08', 'ID09', 'ID10'],
  ...['CL01', 'CL02', 'CL03', 'CL04', 'CL05', 'CL06'],
  // Statut cycle de vie : doublon avec la codification (20/80, 80/20, pub, desto, fin de vie) ; canaux, exclusivité : barrés
  // Type d'assortiment : doublon avec la Collection de la fiche (Permanent, Noël…)
  ...['CL07', 'CL08', 'CL09', 'CL13'],
  // Prix, devise, prix de revient, grille, TVA, dates : fiche et commandes ; incoterm + port : fiche fournisseur
  ...['CO01', 'CO02', 'CO03', 'CO04', 'CO08', 'CO09', 'CO10', 'CO11', 'CO12', 'CO13'],
  // Description EN, matière, couleur, poids net, code douanier : fiche ; dimensions : par pièce (PR24)
  ...['PR01', 'PR02', 'PR03', 'PR06', 'PR07', 'PR08', 'PR09', 'PR10', 'PR11', 'PR20'],
  // Barrés : notice, entretien, garantie, pays d'origine, usine
  ...['PR14', 'PR15', 'PR16', 'PR19', 'PR21', 'PR22', 'PR23'],
  // Pack : type, fichiers, validation (onglet Pack) ; barrés : accrochable, EAN, Triman, coordonnées, n° de lot
  ...['PK01', 'PK06', 'PK09', 'PK10', 'PK11', 'PK12', 'PK13', 'PK14'],
  ...['EM01', 'EM02', 'EM03', 'EM04', 'EM05', 'EM06', 'EM07', 'EM08', 'EM09', 'EM10'],
  // Volume carton : calculé sur la fiche
  'CT06',
  ...['DP01', 'DP02', 'DP03', 'DP04', 'DP05', 'DP06', 'DP07', 'DP08', 'DP09', 'DP10', 'DP11', 'DP12'],
  ...['GE10', 'GE13', 'GE14'],
  ...['CP01', 'CP02', 'CP03', 'CP04', 'CP05', 'CP06'],
  ...['BO02', 'BO03', 'BO04'],
  ...['ME01', 'ME02', 'ME03', 'ME04', 'ME05', 'ME06', 'ME07'],
  // Textes de vente : barrés
  ...['TT01', 'TT02', 'TT03', 'TT04', 'TT05', 'TT06', 'TT07'],
  // Usine / audit : sur la fiche fournisseur (une fois pour tous ses produits)
  ...['AU01', 'AU02', 'AU03'],
]);
export const REMOVED_CODES = APP_CODES;

/** Dimensions par pièce (remplace longueur, largeur, hauteur, diamètre, contenance) : une ligne par pièce du produit */
export const PIECES_CODE = 'PR24';
const PIECES_FIELD: MatrixField = { code: PIECES_CODE, bloc: 3, fr: 'Dimensions par pièce', en: 'Size of each piece', who: 'f', req: true };
const LABELS: Record<string, [string, string]> = {
  IN06: ['Poids net inner (kg)', 'Inner net weight (kg)'],
  IN08: ['EAN / DUN-14 inner – auto', 'Inner EAN / DUN-14 – auto'],
  CT10: ['EAN / ITF-14 carton – auto', 'Carton EAN / ITF-14 – auto'],
};
const placeOf = (f: MatrixField): MatrixPlace =>
  REGIME_CODES.includes(f.code)
    ? 'conformite'
    : f.bloc === 1 || f.bloc === 3
      ? 'info'
      : f.bloc === 2
        ? 'commandes'
        : f.bloc === 4
          ? 'pack'
          : f.bloc === 6 || f.bloc === 7 || f.bloc === 9
            ? 'logistique'
            : 'conformite';

export const MATRIX_FIELDS: MatrixField[] = ALL_FIELDS.filter((f) => !REMOVED_CODES.has(f.code))
  .flatMap((f) => (f.code === 'PR05' ? [f, PIECES_FIELD] : [f]))
  .map((f) => {
    // Nb inners par carton : seulement s'il y a un inner
    const flags = f.code === 'CT02' ? ['IN01'] : f.flags?.filter((c) => !REMOVED_CODES.has(c));
    const g: MatrixField = { ...f, who: WHO_OVERRIDE[f.code] ?? f.who, flags };
    if (g.flags && !g.flags.length) delete g.flags;
    if (LABELS[f.code]) [g.fr, g.en] = LABELS[f.code];
    return { ...g, place: placeOf(g) };
  });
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
    CT03: p.cartonL,
    CT04: p.cartonW,
    CT05: p.cartonH,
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

/** Code GTIN-14 (DUN-14 / ITF-14) à partir de l'EAN-13 : indicateur + 12 premiers chiffres + clé recalculée */
export function gtin14(ean13: string | undefined, indicator: number): string | undefined {
  const d = (ean13 ?? '').replace(/\D/g, '');
  if (d.length !== 13) return undefined;
  const body = `${indicator}${d.slice(0, 12)}`;
  const sum = [...body].reverse().reduce((t, c, i) => t + Number(c) * (i % 2 === 0 ? 3 : 1), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

/** Une pièce du produit : longueur, largeur, hauteur, diamètre (cm), contenance */
export interface Piece {
  l?: string;
  w?: string;
  h?: string;
  d?: string;
  c?: string;
}
/** Nombre de pièces du produit (au moins 1) */
export const pieceCount = (v: Record<string, string>) => Math.min(20, Math.max(1, Math.round(num(v.PR05) ?? 1)));
/** Dimensions par pièce enregistrées (ou anciennes dimensions uniques de la matrice, reprises comme pièce 1) */
export function piecesOf(v: Record<string, string>): Piece[] {
  try {
    const x = JSON.parse(v[PIECES_CODE] ?? '');
    if (Array.isArray(x)) return x.map((o) => ({ l: o?.l, w: o?.w, h: o?.h, d: o?.d, c: o?.c }));
  } catch {
    /* pas encore saisi */
  }
  return v.PR06 || v.PR07 || v.PR08 ? [{ l: v.PR06, w: v.PR07, h: v.PR08, d: v.PR09, c: v.PR10 }] : [];
}
/** Champ rempli (dimensions par pièce : toutes les pièces avec longueur, largeur, hauteur, ou un diamètre) */
export function fieldFilled(f: MatrixField, v: Record<string, string>) {
  if (f.code !== PIECES_CODE) return isFilled(v[f.code]);
  const ps = piecesOf(v);
  const n = pieceCount(v);
  return ps.length >= n && ps.slice(0, n).every((x) => (num(x.l) && num(x.w) && num(x.h)) || (num(x.d) && num(x.h)));
}

/** Champs calculés (rayon, famille, sous-famille, cartons par palette, UVC par 40' HC, DUN-14, ITF-14) */
function autoValues(v: Record<string, string>): Record<string, string> {
  const r: Record<string, string> = {};
  const a = arboOf(v.CL01);
  if (a) Object.assign(r, { CL02: a[2], CL03: a[3], CL04: a[4] });
  if (num(v.PA02) && num(v.PA03)) r.PA04 = String(num(v.PA02)! * num(v.PA03)!);
  if (num(v.PA09) && num(v.CT01)) r.PA10 = String(num(v.PA09)! * num(v.CT01)!);
  const inner = isYes(v.IN01);
  const dun = inner ? gtin14(v.ID08, 1) : undefined;
  if (dun) r.IN08 = dun;
  const itf = gtin14(v.ID08, inner ? 2 : 1);
  if (itf) r.CT10 = itf;
  return r;
}

/** Palettisation et conteneurs proposés d'après le carton et le type de palette (modifiables) */
function suggestedValues(v: Record<string, string>): Record<string, string> {
  const r: Record<string, string> = {};
  const [l, w, h, kg] = [num(v.CT03), num(v.CT04), num(v.CT05), num(v.CT07)];
  if (!l || !w || !h) return r;
  const cbm = (l * w * h) / 1e6;
  const pal = v.PA01 ?? '';
  if (pal && !/vrac|floor/i.test(pal)) {
    const [pl, pw] = /100/.test(pal) ? [120, 100] : [120, 80];
    const perLayer = Math.max(Math.floor(pl / l) * Math.floor(pw / w), Math.floor(pl / w) * Math.floor(pw / l));
    // Hauteur chargée : 180 cm palette comprise (15 cm de palette)
    const layers = Math.floor(165 / h);
    if (perLayer > 0 && layers > 0) {
      r.PA02 = String(perLayer);
      r.PA03 = String(layers);
      r.PA05 = String(Math.round(15 + layers * h));
      if (kg) r.PA06 = String(Math.round(perLayer * layers * kg + 25));
    }
  }
  r.PA07 = String(Math.floor(CONTAINER_CAPACITY['20'] / cbm));
  r.PA08 = String(Math.floor(CONTAINER_CAPACITY['40'] / cbm));
  r.PA09 = String(Math.floor(CONTAINER_CAPACITY['40HC'] / cbm));
  for (const k of Object.keys(r)) if (isFilled(v[k]) || r[k] === '0') delete r[k];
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
  const stored: Record<string, string> = { ...p.matrix?.values };
  for (const k of SHEET_CODES) delete stored[k];
  const facts = factValues(p, supplier, brandName);
  // Le brouillon l'emporte (y compris sur le carton de la fiche, modifiable depuis la matrice)
  const merged: Record<string, string> = { ...DEFAULTS, ...stored, ...facts, ...draft };
  for (const k of Object.keys(merged)) if (!isFilled(merged[k])) delete merged[k];
  const sugg = suggestedValues(merged);
  const base = { ...sugg, ...merged };
  const auto = autoValues(base);
  const values = { ...base, ...auto };
  const source: MatrixView['source'] = {};
  for (const k of Object.keys(facts)) source[k] = 'fiche';
  for (const k of Object.keys(stored)) source[k] = 'saisie';
  for (const k of Object.keys(draft)) source[k] = 'saisie';
  for (const k of Object.keys(sugg)) source[k] = 'auto';
  for (const k of Object.keys(auto)) source[k] = 'auto';
  const chosen = REGIME_CODES.map((c) => values[c]).filter(isFilled);
  const regimes = chosen.length ? chosen : suggestRegimes(p);
  const name = ` ${p.name ?? ''} ${p.famille ?? ''} ${p.sousFamille ?? ''} `.toUpperCase();
  const applies = (f: MatrixField) => {
    // Questions affichées seulement si le produit est concerné (régimes proposés par l'IA / la fiche, ou désignation)
    if (f.code === 'PR17') return regimes.some((r) => /Piles|Électrique|Jouet/.test(r)) || /PILE|BATTERIE|USB|RECHARGEABLE|\bLED\b|LUMINEU|ÉLECTRIQUE|ELECTRIQUE|SOLAIRE/.test(name);
    if (f.code === 'PR18')
      return (
        regimes.some((r) => /meuble/i.test(r)) ||
        /À MONTER|A MONTER|ASSEMBL|MEUBLE|ÉTAGÈRE|ETAGERE|\bTABLE\b|CHAISE|TABOURET|ARMOIRE|BUREAU|\bLIT\b|COMMODE|PORTANT|SÉCHOIR|SECHOIR|RANGEMENT/.test(name)
      );
    if (!f.regimes && !f.flags) return true;
    if (f.regimes?.some((r) => regimes.includes(r))) return true;
    return !!f.flags?.some((c) => isYes(values[c]));
  };
  const fields = MATRIX_FIELDS.filter(applies);
  const blocks = MATRIX_BLOCKS.map((name, index) => {
    const fs = fields.filter((f) => f.bloc === index);
    const req = fs.filter((f) => f.req && f.who !== 'a');
    const filled = req.filter((f) => fieldFilled(f, values)).length;
    return { index, name, fields: fs, filled, required: req.length, missing: req.length - filled };
  }).filter((b) => b.fields.length);
  const req = fields.filter((f) => f.req && f.who !== 'a');
  const missing = req.filter((f) => !fieldFilled(f, values));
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

/**
 * Propositions automatiques pour l'onglet Conformité (régimes, conformité générale), à vérifier par JONAS :
 * régimes d'après la désignation, fabricant d'après la fiche fournisseur, normes et CE d'après l'IA, transport dangereux d'après les régimes.
 * Ne remplace jamais une valeur déjà saisie.
 */
export function proposeCompliance(p: Product, supplier: Supplier | undefined, standards: string[] | null): Record<string, string> {
  const have = p.matrix?.values ?? {};
  const out: Record<string, string> = {};
  const put = (c: string, v?: string) => v && !isFilled(have[c]) && (out[c] = v);
  const chosen = REGIME_CODES.map((c) => have[c]).filter(isFilled);
  const regimes = chosen.length ? chosen : suggestRegimes(p).length ? suggestRegimes(p) : [STANDARD];
  if (!chosen.length) regimes.forEach((r, i) => put(REGIME_CODES[i], r));
  if (supplier) put('GE01', [supplier.name, supplier.city, supplier.country].filter(Boolean).join(', ') + (supplier.contact?.email ? ` – ${supplier.contact.email}` : ''));
  const norms = standards ?? (p.aiResearch?.norms ?? []).map((n) => n.name);
  if (norms.length) put('GE08', norms.join(' ; '));
  if (standards) put('GE11', standards.length ? 'OUI / YES' : 'NON / NO');
  put('GE12', regimes.some((r) => /Aérosol|Inflammable/.test(r)) ? 'OUI / YES' : 'NON / NO');
  return out;
}
