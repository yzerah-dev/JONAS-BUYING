// Conformité d'un produit : PPWR (emballage), RDUE / EUDR (déforestation), déclaration UE de conformité (DUE-C)
// et fiche de données de sécurité (FDS). Détection de ce qui s'applique, remplissage automatique d'après tout
// ce que la fiche sait déjà, et liste de ce qu'il faut demander au fournisseur (portail, onglet « Conformité »).
import type { PpwrAnswer, PpwrComponent, PpwrData, PpwrDoc } from './ppwr';
import { PPWR_MATERIALS } from './ppwr';

/* ───────────────────────────── Types ───────────────────────────── */

export interface EuDocData {
  /** Qui établit la déclaration : JONAS (marque propre / fabricant au sens du règlement) ou le fabricant (copie gardée par JONAS) */
  issuer?: 'jonas' | 'fournisseur';
  /** N° de la déclaration */
  number?: string;
  /** Identification du produit : modèle, type, lot ou n° de série */
  model?: string;
  /** Objet de la déclaration (description permettant la traçabilité) */
  object?: string;
  /** Fabricant (nom et adresse) quand ce n'est pas JONAS */
  maker?: string;
  makerAddress?: string;
  /** Législations d'harmonisation (clés de LEGISLATIONS) */
  laws?: string[];
  /** Normes harmonisées ou spécifications appliquées */
  standards?: { ref: string; title?: string }[];
  /** Organisme notifié (nom, n°, certificat) */
  notified?: string;
  /** Informations supplémentaires */
  extra?: string;
  place?: string;
  date?: string;
  signer?: string;
  signerRole?: string;
  /** Dernier PDF édité (rangé dans les documents PPWR « Déclaration UE de conformité ») */
  pdf?: { fileId: string; at: string; by: string; version: number };
}

export type GhsCode = 'GHS01' | 'GHS02' | 'GHS03' | 'GHS04' | 'GHS05' | 'GHS06' | 'GHS07' | 'GHS08' | 'GHS09';

export interface FdsIngredient {
  name: string;
  cas?: string;
  ec?: string;
  pct?: string;
  clp?: string;
}

export interface FdsData {
  /** Besoin forcé à la main (sinon déduit du produit) */
  need?: FdsNeed;
  version?: string;
  revision?: string;
  ufi?: string;
  tradeName?: string;
  use?: string;
  usesAdvised?: string;
  emergency?: string;
  pictos?: GhsCode[];
  signal?: '' | 'Danger' | 'Attention';
  hazards?: string[];
  precautions?: string[];
  /** Mentions EUH et autres dangers (PBT, vPvB, perturbateur endocrinien) */
  otherHazards?: string;
  ingredients?: FdsIngredient[];
  /** Sections 4 à 16 en texte libre (clé = n° de section) */
  sections?: Record<string, string>;
  transport?: { un?: string; name?: string; cls?: string; pg?: string; env?: boolean; none?: boolean };
  pdf?: { fileId: string; at: string; by: string; version: number };
}

export type FdsNeed = 'obligatoire' | 'recommandee' | 'non';

export interface EudrData {
  /** Dans le champ du règlement : déduit (commodités détectées) ou forcé */
  scope?: 'oui' | 'non';
  commodities?: string[];
  hs?: string;
  /** Nom scientifique et commun des essences (bois) */
  species?: string;
  country?: string;
  region?: string;
  /** Géolocalisation des parcelles : coordonnées ou GeoJSON (polygone au-delà de 4 ha) */
  geo?: string;
  productionFrom?: string;
  productionTo?: string;
  /** Production sans déforestation après le 31/12/2020 */
  deforestationFree?: PpwrAnswer;
  /** Production conforme à la législation du pays de production */
  legal?: PpwrAnswer;
  /** Évaluation du risque */
  risk?: '' | 'negligeable' | 'non_negligeable';
  mitigation?: string;
  /** Déclaration de diligence raisonnée (système d'information UE) : n° de référence et n° de vérification */
  ddsRef?: string;
  ddsVerif?: string;
  /** Déclaration amont (fournisseur ou opérateur précédent) */
  upstreamRef?: string;
  notes?: string;
}

/** Réponse du fournisseur à un élément demandé */
export interface ComplianceAnswer {
  values?: Record<string, string>;
  rows?: { name: string; material: string; weightG?: number; recycledPct?: number }[];
  files?: string[];
  at: string;
  by: string;
}

export interface ComplianceRequest {
  at: string;
  by: string;
  /** Clés de REQUEST_ITEMS demandées */
  items: string[];
  note?: string;
  answers?: Record<string, ComplianceAnswer>;
  /** Demande close par JONAS */
  closedAt?: string;
}

export interface ComplianceData {
  doc?: EuDocData;
  fds?: FdsData;
  eudr?: EudrData;
  request?: ComplianceRequest;
  /** Documents hors PPWR (rapports d'essai, FDS du fabricant, preuves RDUE…) */
  docs?: (PpwrDoc & { area: Area })[];
  /** Dernier « Remplir automatiquement » */
  autofill?: { at: string; by: string; filled: number };
}

export type Area = 'ppwr' | 'doc' | 'fds' | 'eudr';

/* ─────────────────────── Produit vu par la détection ─────────────────────── */

/** Ce que la détection lit d'un produit (indépendant du store) */
export interface ProductFacts {
  ref: string;
  name: string;
  rayon?: string;
  famille?: string;
  sousFamille?: string;
  material?: string;
  descriptionFr?: string;
  descriptionEn?: string;
  hs?: string;
  norms?: string[];
  packType?: string;
  supplierCountry?: string;
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const text = (f: ProductFacts) => norm([f.name, f.rayon, f.famille, f.sousFamille, f.material, f.descriptionFr, f.descriptionEn, ...(f.norms ?? [])].filter(Boolean).join(' | '));
const hsOf = (f: ProductFacts) => (f.hs ?? '').replace(/\D/g, '');

/* ──────────────── Législations (déclaration UE de conformité) ──────────────── */

export interface Legislation {
  key: string;
  short: string;
  title: string;
  /** Marquage CE : la déclaration UE est obligatoire */
  ce: boolean;
  /** Détection : mots (texte de la fiche, sans accents) ou début de code NC */
  words?: RegExp;
  hs?: string[];
  /** Normes harmonisées les plus courantes, proposées dans l'éditeur */
  standards: { ref: string; title: string }[];
  /** Organisme notifié possible (selon le module d'évaluation) */
  notified?: boolean;
}

export const LEGISLATIONS: Legislation[] = [
  {
    key: 'toys',
    short: 'Jouets',
    title: 'Directive 2009/48/CE relative à la sécurité des jouets',
    ce: true,
    words: /\b(jouet|jeu |jeux|toy|peluche|poupee|puzzle|figurine|hochet|doudou|jeu de|ballon|bulles? de savon|pate a modeler|loisirs creatifs enfant)/,
    hs: ['9503', '9504', '9505'],
    standards: [
      { ref: 'EN 71-1:2014+A1:2018', title: 'Propriétés mécaniques et physiques' },
      { ref: 'EN 71-2:2020', title: 'Inflammabilité' },
      { ref: 'EN 71-3:2019+A2:2024', title: 'Migration de certains éléments' },
      { ref: 'EN 62115:2020', title: 'Jouets électriques' },
    ],
    notified: true,
  },
  {
    key: 'lvd',
    short: 'Basse tension',
    title: 'Directive 2014/35/UE relative au matériel électrique (basse tension)',
    ce: true,
    words: /\b(electrique|secteur|230 ?v|chargeur|lampe|luminaire|guirlande lumineuse|bouilloire|seche-cheveux|lisseur|ventilateur|adaptateur secteur|alimentation)/,
    hs: ['8516', '8509', '8513', '9405', '8504'],
    standards: [
      { ref: 'EN 60335-1:2012+A15:2021', title: 'Appareils électrodomestiques — sécurité, règles générales' },
      { ref: 'EN 60598-1:2021', title: 'Luminaires — exigences générales' },
      { ref: 'EN 62368-1:2020+A11:2020', title: 'Équipements audio/vidéo et informatiques' },
      { ref: 'EN 62233:2008', title: 'Champs électromagnétiques des appareils domestiques' },
    ],
  },
  {
    key: 'emc',
    short: 'CEM',
    title: 'Directive 2014/30/UE relative à la compatibilité électromagnétique',
    ce: true,
    words: /\b(electrique|electronique|led|usb|pile|batterie|rechargeable|chargeur|lampe|bluetooth|enceinte|ecouteur|montre connectee|lumineu)/,
    hs: ['8516', '8509', '8513', '8517', '8518', '8525', '8543', '9405', '8504'],
    standards: [
      { ref: 'EN IEC 55014-1:2021', title: 'Appareils électrodomestiques — émission' },
      { ref: 'EN IEC 55014-2:2021', title: 'Appareils électrodomestiques — immunité' },
      { ref: 'EN IEC 55015:2019+A11:2020', title: 'Éclairage — perturbations radioélectriques' },
      { ref: 'EN IEC 61000-3-2:2019', title: 'Courants harmoniques' },
      { ref: 'EN 61000-3-3:2013+A2:2021', title: 'Fluctuations de tension et flicker' },
    ],
  },
  {
    key: 'rohs',
    short: 'RoHS',
    title: 'Directive 2011/65/UE relative à la limitation de substances dangereuses dans les EEE (RoHS)',
    ce: true,
    words: /\b(electrique|electronique|led|usb|pile|batterie|rechargeable|chargeur|lampe|bluetooth|enceinte|ecouteur|lumineu)/,
    hs: ['8516', '8509', '8513', '8517', '8518', '8525', '8543', '9405', '8504'],
    standards: [{ ref: 'EN IEC 63000:2018', title: 'Documentation technique — substances dangereuses' }],
  },
  {
    key: 'red',
    short: 'Radio',
    title: 'Directive 2014/53/UE relative aux équipements radioélectriques (RED)',
    ce: true,
    words: /\b(bluetooth|wifi|wi-fi|radio|telecommande|nfc|rfid|connecte|sans fil|wireless)/,
    hs: ['8517', '8525', '8526', '8527'],
    standards: [
      { ref: 'EN 300 328 V2.2.2', title: 'Équipements 2,4 GHz (Bluetooth, Wi-Fi)' },
      { ref: 'EN 301 489-1 V2.2.3', title: 'CEM des équipements radio — partie commune' },
      { ref: 'EN 301 489-17 V3.2.4', title: 'CEM — systèmes de transmission large bande' },
      { ref: 'EN 62479:2010', title: 'Exposition humaine aux champs (faible puissance)' },
    ],
    notified: true,
  },
  {
    key: 'ppe',
    short: 'EPI',
    title: 'Règlement (UE) 2016/425 relatif aux équipements de protection individuelle',
    ce: true,
    words: /\b(gants? de protection|lunettes de soleil|casque|genouillere|protection individuelle|bouchons? d'oreille|masque de protection|gilet (de sauvetage|haute visibilite))/,
    standards: [
      { ref: 'EN ISO 12312-1:2022', title: 'Lunettes de soleil' },
      { ref: 'EN ISO 21420:2020', title: 'Gants de protection — exigences générales' },
    ],
    notified: true,
  },
  {
    key: 'food',
    short: 'Contact alimentaire',
    title: 'Règlement (CE) 1935/2004 matériaux au contact des denrées alimentaires (et règlement (UE) 10/2011 pour les plastiques)',
    ce: false,
    words:
      /\b(assiette|verre a|tasse|mug|gourde|bouteille|boite (repas|a lunch|alimentaire|hermetique)|lunch ?box|couverts?|cuillere|fourchette|bol|saladier|carafe|plateau repas|vaisselle|ustensile|cuisine|alimentaire|food|paille|tupperware|gobelet|thermos|biberon|planche a decouper|moule)/,
    hs: ['3924', '6911', '6912', '7013', '7323', '8215', '4419'],
    standards: [
      { ref: 'Règlement (UE) 10/2011', title: 'Matériaux et objets en matière plastique — migration globale et spécifique' },
      { ref: 'Règlement (CE) 2023/2006', title: 'Bonnes pratiques de fabrication' },
      { ref: 'EN 1186', title: 'Essais de migration (plastiques)' },
    ],
  },
  {
    key: 'batteries',
    short: 'Piles et batteries',
    title: 'Règlement (UE) 2023/1542 relatif aux batteries et aux déchets de batteries',
    ce: true,
    words: /\b(pile|batterie|accumulateur|rechargeable|lithium|power ?bank)/,
    hs: ['8506', '8507'],
    standards: [
      { ref: 'EN 62133-2:2017', title: 'Sécurité des accumulateurs lithium portables' },
      { ref: 'EN 60086-5:2016', title: 'Sécurité des piles électriques à électrolyte aqueux' },
    ],
  },
  {
    key: 'ppwr',
    short: 'Emballage (PPWR)',
    title: 'Règlement (UE) 2025/40 relatif aux emballages et aux déchets d’emballages (PPWR)',
    ce: false,
    standards: [
      { ref: 'Règlement (UE) 2025/40, art. 5', title: 'Substances dans les emballages (métaux lourds, PFAS)' },
      { ref: 'EN 13427:2004', title: 'Emballage — utilisation des normes européennes' },
    ],
  },
];

export const lawOf = (k: string) => LEGISLATIONS.find((l) => l.key === k);

/** Législations qui s'appliquent d'après la fiche (l'emballage relève toujours du PPWR) */
export function detectLaws(f: ProductFacts): string[] {
  const t = text(f);
  const hs = hsOf(f);
  const out = LEGISLATIONS.filter((l) => l.key !== 'ppwr' && ((l.words && l.words.test(t)) || (hs && l.hs?.some((h) => hs.startsWith(h))))).map((l) => l.key);
  // Radio sans basse tension : souvent sur piles, mais RED couvre aussi sécurité et CEM
  return [...out, 'ppwr'];
}

export type DocNeed = 'ce' | 'food' | 'packaging';
/** Déclaration UE de conformité : obligatoire (marquage CE), contact alimentaire, ou emballage seul (PPWR) */
export function docNeed(laws: string[]): DocNeed {
  if (laws.some((k) => lawOf(k)?.ce)) return 'ce';
  if (laws.includes('food')) return 'food';
  return 'packaging';
}
export const DOC_NEED_LABEL: Record<DocNeed, string> = {
  ce: 'Obligatoire — produit marqué CE',
  food: 'Obligatoire — contact alimentaire',
  packaging: 'Emballage seulement (PPWR)',
};

/* ──────────────────────── Fiche de données de sécurité ──────────────────────── */

const FDS_MUST =
  /\b(aerosol|spray|bombe|desodorisant|parfum d'ambiance|diffuseur|huile essentielle|recharge (de )?parfum|nettoyant|detergent|lessive|javel|detachant|degraissant|colle|glue|resine|peinture|vernis|solvant|white spirit|acetone|alcool a bruler|allume-feu|combustible|gaz|briquet|insecticide|anti-moustique|antimousse|engrais|cire liquide|encre|recharge)/;
const FDS_ADVISED =
  /\b(bougie|fondant|cire parfumee|savon|gel douche|shampoing|creme|cosmetique|vernis a ongles|slime|pate a modeler|sable magique|bombe de bain|sel de bain|pile bouton|batterie lithium)/;

/** FDS : obligatoire pour un mélange ou une substance dangereux (REACH art. 31), recommandée sinon pour les produits chimiques grand public */
export function fdsNeed(f: ProductFacts): { need: FdsNeed; why: string } {
  const t = text(f);
  const hs = hsOf(f);
  const m = t.match(FDS_MUST);
  if (m) return { need: 'obligatoire', why: `produit chimique (« ${m[1]} ») : FDS à fournir s’il est classé dangereux (REACH art. 31)` };
  if (/^(32|33|34|38)/.test(hs)) return { need: 'obligatoire', why: `code NC ${hs.slice(0, 4)} (produits chimiques)` };
  const a = t.match(FDS_ADVISED);
  if (a) return { need: 'recommandee', why: `« ${a[1]} » : FDS ou fiche d’information à demander au fournisseur (CLP, allergènes, transport)` };
  return { need: 'non', why: 'article (objet) : pas de FDS, information SVHC (REACH art. 33) si présence > 0,1 %' };
}
export const FDS_NEED_LABEL: Record<FdsNeed, string> = { obligatoire: 'Obligatoire', recommandee: 'Recommandée', non: 'Non concerné' };

export const GHS: Record<GhsCode, string> = {
  GHS01: 'Explosif',
  GHS02: 'Inflammable',
  GHS03: 'Comburant',
  GHS04: 'Gaz sous pression',
  GHS05: 'Corrosif',
  GHS06: 'Toxicité aiguë',
  GHS07: 'Nocif, irritant',
  GHS08: 'Danger pour la santé',
  GHS09: 'Danger pour l’environnement',
};

/** Mentions de danger courantes (règlement CLP 1272/2008) */
export const H_PHRASES: Record<string, string> = {
  H222: 'Aérosol extrêmement inflammable.',
  H223: 'Aérosol inflammable.',
  H225: 'Liquide et vapeurs très inflammables.',
  H226: 'Liquide et vapeurs inflammables.',
  H228: 'Matière solide inflammable.',
  H229: 'Récipient sous pression : peut éclater sous l’effet de la chaleur.',
  H280: 'Contient un gaz sous pression ; peut exploser sous l’effet de la chaleur.',
  H290: 'Peut être corrosif pour les métaux.',
  H302: 'Nocif en cas d’ingestion.',
  H304: 'Peut être mortel en cas d’ingestion et de pénétration dans les voies respiratoires.',
  H314: 'Provoque de graves brûlures de la peau et de graves lésions des yeux.',
  H315: 'Provoque une irritation cutanée.',
  H317: 'Peut provoquer une allergie cutanée.',
  H318: 'Provoque de graves lésions des yeux.',
  H319: 'Provoque une sévère irritation des yeux.',
  H332: 'Nocif par inhalation.',
  H335: 'Peut irriter les voies respiratoires.',
  H336: 'Peut provoquer somnolence ou vertiges.',
  H361: 'Susceptible de nuire à la fertilité ou au fœtus.',
  H373: 'Risque présumé d’effets graves pour les organes à la suite d’expositions répétées ou d’une exposition prolongée.',
  H400: 'Très toxique pour les organismes aquatiques.',
  H410: 'Très toxique pour les organismes aquatiques, entraîne des effets néfastes à long terme.',
  H411: 'Toxique pour les organismes aquatiques, entraîne des effets néfastes à long terme.',
  H412: 'Nocif pour les organismes aquatiques, entraîne des effets néfastes à long terme.',
  H413: 'Peut être nocif à long terme pour les organismes aquatiques.',
  EUH208: 'Contient (nom de la substance sensibilisante). Peut produire une réaction allergique.',
  EUH210: 'Fiche de données de sécurité disponible sur demande.',
};

/** Conseils de prudence courants */
export const P_PHRASES: Record<string, string> = {
  P101: 'En cas de consultation d’un médecin, garder à disposition le récipient ou l’étiquette.',
  P102: 'Tenir hors de portée des enfants.',
  P210: 'Tenir à l’écart de la chaleur, des surfaces chaudes, des étincelles, des flammes nues et de toute autre source d’inflammation. Ne pas fumer.',
  P211: 'Ne pas vaporiser sur une flamme nue ou sur toute autre source d’ignition.',
  P251: 'Ne pas perforer, ni brûler, même après usage.',
  P261: 'Éviter de respirer les poussières/fumées/gaz/brouillards/vapeurs/aérosols.',
  P264: 'Se laver les mains soigneusement après manipulation.',
  P271: 'Utiliser seulement en plein air ou dans un endroit bien ventilé.',
  P273: 'Éviter le rejet dans l’environnement.',
  P280: 'Porter des gants de protection/des vêtements de protection/un équipement de protection des yeux/du visage.',
  'P301+P310': 'EN CAS D’INGESTION : appeler immédiatement un CENTRE ANTIPOISON ou un médecin.',
  'P302+P352': 'EN CAS DE CONTACT AVEC LA PEAU : laver abondamment à l’eau.',
  'P305+P351+P338':
    'EN CAS DE CONTACT AVEC LES YEUX : rincer avec précaution à l’eau pendant plusieurs minutes. Enlever les lentilles de contact si la victime en porte et si elles peuvent être facilement enlevées. Continuer à rincer.',
  'P333+P313': 'En cas d’irritation ou d’éruption cutanée : consulter un médecin.',
  'P337+P313': 'Si l’irritation oculaire persiste : consulter un médecin.',
  P331: 'NE PAS faire vomir.',
  P391: 'Recueillir le produit répandu.',
  P405: 'Garder sous clef.',
  'P410+P412': 'Protéger du rayonnement solaire. Ne pas exposer à une température supérieure à 50 °C.',
  P501: 'Éliminer le contenu/récipient conformément à la réglementation locale.',
};

/** Les 16 rubriques de l'annexe II de REACH (règlement 2020/878) */
export const FDS_SECTIONS = [
  'Identification de la substance/du mélange et de la société/l’entreprise',
  'Identification des dangers',
  'Composition/informations sur les composants',
  'Premiers secours',
  'Mesures de lutte contre l’incendie',
  'Mesures à prendre en cas de dispersion accidentelle',
  'Manipulation et stockage',
  'Contrôles de l’exposition/protection individuelle',
  'Propriétés physiques et chimiques',
  'Stabilité et réactivité',
  'Informations toxicologiques',
  'Informations écologiques',
  'Considérations relatives à l’élimination',
  'Informations relatives au transport',
  'Informations relatives à la réglementation',
  'Autres informations',
] as const;

/** Ce qu'on attend dans les rubriques en texte libre (4 à 13, 15, 16) */
export const FDS_HINTS: Record<string, string> = {
  '4': 'Inhalation, contact cutané, contact oculaire, ingestion ; symptômes ; soins médicaux immédiats.',
  '5': 'Moyens d’extinction appropriés et à éviter ; dangers particuliers ; conseils aux pompiers.',
  '6': 'Précautions individuelles ; protection de l’environnement ; méthodes de nettoyage.',
  '7': 'Précautions de manipulation ; conditions de stockage sûres, incompatibilités.',
  '8': 'Valeurs limites d’exposition ; protection des yeux, des mains, respiratoire.',
  '9': 'État physique, couleur, odeur, point d’éclair, pH, densité, solubilité…',
  '10': 'Réactivité, stabilité chimique, conditions et matières à éviter, produits de décomposition.',
  '11': 'Toxicité aiguë, irritation, sensibilisation, CMR (d’après les composants).',
  '12': 'Toxicité aquatique, persistance, bioaccumulation, PBT/vPvB, perturbateurs endocriniens.',
  '13': 'Élimination du produit et de l’emballage (déchets dangereux ou non, filière).',
  '15': 'Réglementations nationales et UE spécifiques (REACH, CLP, détergents, biocides, ICPE…).',
  '16': 'Modifications depuis la version précédente, abréviations, sources des données, texte des mentions H.',
};

export const ORFILA = 'INRS ORFILA (centres antipoison) : +33 (0)1 45 42 59 59 — 24 h/24';

/* ─────────────────────────────── RDUE / EUDR ─────────────────────────────── */

export const EUDR_COMMODITIES: { key: string; label: string; words: RegExp; hs: string[] }[] = [
  {
    key: 'bois',
    label: 'Bois (articles, meubles, papier, carton, imprimés)',
    words:
      /\b(bois|wood|wooden|chene|hetre|pin |acacia|teck|noyer|contreplaque|mdf|meuble en bois|cadre photo bois|planche a decouper|papier cadeau|cahier|carnet|agenda|carte de voeux|sac papier|livre|calendrier|serviette en papier|charbon de bois)/,
    hs: ['44', '47', '48', '49', '940330', '940340', '940350', '940360', '940391', '940161', '940169', '9406'],
  },
  { key: 'caoutchouc', label: 'Caoutchouc naturel', words: /\b(caoutchouc|latex|rubber|hevea)/, hs: ['4001', '4005', '4006', '4007', '4008', '4010', '4011', '4012', '4013', '4015', '4016', '4017'] },
  { key: 'bovins', label: 'Bovins : cuir', words: /\b(cuir|leather|peau de vache|daim|nubuck)/, hs: ['4101', '4104', '4107'] },
  { key: 'cacao', label: 'Cacao, chocolat', words: /\b(cacao|chocolat|cocoa)/, hs: ['18'] },
  { key: 'cafe', label: 'Café', words: /\b(cafe|coffee)\b/, hs: ['0901', '2101'] },
  { key: 'palme', label: 'Huile de palme et dérivés', words: /\b(huile de palme|palm oil|palmiste)/, hs: ['1207', '1511', '1513', '2306', '3823'] },
  { key: 'soja', label: 'Soja', words: /\b(soja|soy)/, hs: ['1201', '1208', '1507', '2304'] },
];

export const EUDR_DEADLINES = [
  { date: '2026-12-30', label: '30 déc. 2026', what: 'Grandes et moyennes entreprises : diligence raisonnée et déclaration avant mise sur le marché' },
  { date: '2027-06-30', label: '30 juin 2027', what: 'Micro et petites entreprises' },
] as const;

/** Commodités RDUE repérées dans la fiche (l'emballage seul n'entre pas dans le champ) */
export function detectEudr(f: ProductFacts): string[] {
  const t = text(f);
  const hs = hsOf(f);
  return EUDR_COMMODITIES.filter((c) => c.words.test(t) || (hs && c.hs.some((h) => hs.startsWith(h)))).map((c) => c.key);
}

/* ─────────────────────── Remplissage automatique PPWR ─────────────────────── */

const EU =
  /^(france|allemagne|belgique|italie|espagne|portugal|pays-bas|pologne|roumanie|autriche|irlande|grece|suede|danemark|finlande|tchequie|hongrie|slovaquie|slovenie|croatie|bulgarie|lituanie|lettonie|estonie|luxembourg|malte|chypre)/;

/** Composants d'emballage probables d'après le type de pack (matériaux seulement : les poids viennent du fournisseur ou de Claude) */
export function componentsFromPack(packType: string): Omit<PpwrComponent, 'id'>[] {
  const t = norm(packType);
  const out: Omit<PpwrComponent, 'id'>[] = [];
  if (/coffret/.test(t)) out.push({ level: 'vente', name: 'Coffret rigide', material: 'Carton / papier' });
  else if (/boite|etui|carton imprime/.test(t)) out.push({ level: 'vente', name: /etui/.test(t) ? 'Étui' : 'Boîte', material: 'Carton / papier' });
  if (/papier de soie/.test(t)) out.push({ level: 'vente', name: 'Papier de soie', material: 'Carton / papier' });
  if (/carte|hangtag|etiquette|bandeau/.test(t)) out.push({ level: 'vente', name: /bandeau/.test(t) ? 'Bandeau' : /carte/.test(t) ? 'Carte' : 'Étiquette volante', material: 'Carton / papier' });
  if (/crochet/.test(t)) out.push({ level: 'vente', name: 'Crochet', material: 'Plastique PS' });
  if (/polybag|sachet/.test(t)) out.push({ level: 'vente', name: 'Sachet', material: 'Plastique PEBD' });
  if (/blister/.test(t)) out.push({ level: 'vente', name: 'Blister', material: 'Plastique PET' });
  return out;
}

export interface AutofillInput {
  facts: ProductFacts;
  ppwr: PpwrData;
  /** Pack conçu par un designer JONAS (pas un pack existant du fournisseur) */
  designedByJonas: boolean;
  pcb: number;
  /** Poids net produit (kg) et poids brut du carton (kg) */
  weightKg?: number;
  cartonKg?: number;
  docs: { docType: string }[];
  /** Marquages vus sur le pack par le contrôle IA (texte des contrôles conformes) */
  packChecks?: { item: string; status: string }[];
  answers?: Record<string, ComplianceAnswer>;
}

const uid = (i: number) => `c${Date.now().toString(36)}${i}${Math.random().toString(36).slice(2, 5)}`;

/** Ce qu'on peut déduire de la fiche pour le PPWR. `filled` décrit chaque champ rempli (rien n'est écrasé). */
export function autofillPpwr(x: AutofillInput): { patch: Partial<PpwrData>; filled: string[] } {
  const d = x.ppwr;
  const patch: Partial<PpwrData> = {};
  const filled: string[] = [];
  const t = text(x.facts);
  if (!d.role) {
    const eu = EU.test(norm(x.facts.supplierCountry ?? ''));
    patch.role = x.designedByJonas ? 'fabricant' : eu ? 'distributeur' : 'importateur';
    filled.push(
      `Rôle : ${patch.role === 'fabricant' ? 'fabricant (pack créé par le studio JONAS)' : patch.role === 'distributeur' ? 'distributeur (fournisseur dans l’UE)' : 'importateur (fournisseur hors UE)'}`,
    );
  }
  if (d.foodContact === undefined) {
    const food = (LEGISLATIONS.find((l) => l.key === 'food')!.words as RegExp).test(t) || (x.facts.norms ?? []).some((n) => /1935\/2004|10\/2011/.test(n));
    patch.foodContact = food;
    filled.push(food ? 'Contact alimentaire : oui (désignation / normes)' : 'Contact alimentaire : non');
  }
  let comps = d.components ?? [];
  // Réponse du fournisseur : composants détaillés
  const rows = x.answers?.['ppwr.components']?.rows ?? [];
  if (rows.length && !comps.some((c) => (c.weightG ?? 0) > 0)) {
    comps = rows.map((r, i) => ({
      id: uid(i),
      level: /transport|master|carton (maitre|de transport)|外箱/.test(norm(r.name)) ? 'transport' : 'vente',
      name: r.name,
      material: r.material,
      weightG: r.weightG,
      recycledPct: r.recycledPct,
    }));
    filled.push(`${rows.length} composant(s) repris de la réponse du fournisseur`);
  }
  if (!comps.length && x.facts.packType) {
    const guess = componentsFromPack(x.facts.packType);
    if (guess.length) {
      comps = guess.map((c, i) => ({ ...c, id: uid(i) }));
      filled.push(`Composants d’après le pack « ${x.facts.packType} » : ${guess.map((g) => g.name).join(', ')} (poids à compléter)`);
    }
  }
  // Carton de transport : poids = brut − net du carton
  const net = x.weightKg && x.pcb ? x.weightKg * x.pcb : 0;
  const shipperG = x.cartonKg && net && x.cartonKg > net ? Math.round((x.cartonKg - net) * 1000) : undefined;
  if (!comps.some((c) => c.level === 'transport')) {
    comps = [...comps, { id: uid(9), level: 'transport', name: 'Carton de transport', material: 'Carton ondulé', weightG: shipperG }];
    filled.push(
      shipperG ? `Carton de transport : ${shipperG} g maximum (brut − net du carton, emballages de vente compris)` : 'Carton de transport ajouté (poids à compléter : brut et net du carton manquants)',
    );
  }
  // Classe de recyclabilité usuelle des matériaux mono-matériau
  comps = comps.map((c) => {
    if (c.grade || !c.material) return c;
    const g = /^Carton/.test(c.material)
      ? 'A'
      : c.material === 'Verre' || c.material === 'Aluminium' || c.material === 'Acier / fer-blanc'
        ? 'A'
        : c.material === 'Plastique PET' || c.material === 'Plastique PEHD' || c.material === 'Plastique PP'
          ? 'B'
          : c.material === 'Plastique PEBD'
            ? 'C'
            : c.material === 'Plastique PS' || c.material === 'Plastique PVC' || c.material.startsWith('Composite')
              ? 'E'
              : '';
    return g ? { ...c, grade: g } : c;
  });
  const graded = comps.filter((c, i) => c.grade && !(d.components ?? [])[i]?.grade).length;
  if (graded) filled.push(`Classe de recyclabilité estimée pour ${graded} composant(s) (matériau seul, à confirmer)`);
  if (JSON.stringify(comps) !== JSON.stringify(d.components ?? [])) patch.components = comps;
  // Recyclé : réponse du fournisseur
  const a = x.answers ?? {};
  const metals = Number(String(a['ppwr.metals']?.values?.mgkg ?? '').replace(',', '.'));
  if (d.heavyMetalsMgKg === undefined && a['ppwr.metals']?.values?.mgkg && Number.isFinite(metals)) {
    patch.heavyMetalsMgKg = metals;
    filled.push(`Métaux lourds : ${metals} mg/kg (réponse fournisseur)`);
  }
  if (!d.heavyMetals && x.docs.some((y) => y.docType === 'Rapport d’essai métaux lourds')) {
    patch.heavyMetals = 'ok';
    filled.push('Métaux lourds : conforme (rapport d’essai joint)');
  }
  const svhc = a['ppwr.supplierDecl']?.values?.svhc;
  if (!d.svhc && (svhc === 'non' || x.docs.some((y) => y.docType === 'Déclaration fournisseur (matériaux & substances)'))) {
    patch.svhc = svhc === 'oui' ? 'ko' : 'ok';
    filled.push('Substances préoccupantes : déclarées par le fournisseur');
  }
  if (d.restricted === undefined && !/hotel|mini ?flacon|dosette|portion individuelle/.test(t) && !(patch.foodContact ?? d.foodContact)) {
    patch.restricted = '';
    filled.push('Format d’emballage : aucun format interdit (produit non alimentaire, hors hôtellerie)');
  }
  // Marquages vus sur le pack par le contrôle IA
  const seen = (re: RegExp) => (x.packChecks ?? []).some((c) => c.status === 'ok' && re.test(norm(c.item)));
  const marks = { ...d.marks };
  const markIf = (k: keyof NonNullable<PpwrData['marks']>, re: RegExp, label: string) => {
    if (marks[k] === undefined && seen(re)) {
      marks[k] = true;
      filled.push(`${label} : vu sur le pack (contrôle IA)`);
    }
  };
  markIf('maker', /importateur|adresse|jonas/, 'Nom et adresse de JONAS');
  markIf('lot', /lot|reference|ean|code-barres/, 'Identification (réf. / lot)');
  markIf('triman', /triman/, 'Logo Triman');
  markIf('infotri', /info-?tri|consigne de tri/, 'Info-tri');
  if (JSON.stringify(marks) !== JSON.stringify(d.marks ?? {})) patch.marks = marks;
  return { patch, filled };
}

/* ──────────────────────── Demande au fournisseur ──────────────────────── */

export type L3 = { fr: string; en: string; zh: string };
export interface ReqField {
  k: string;
  label: L3;
  type?: 'text' | 'number' | 'yesno' | 'textarea' | 'date';
  unit?: string;
}
export interface ReqItemDef {
  key: string;
  area: Area;
  label: L3;
  hint: L3;
  /** Type de document attendu (rangé avec ce type) */
  docType?: string;
  fields?: ReqField[];
  /** Tableau des composants d'emballage */
  rows?: boolean;
}

const yes = (fr: string, en: string, zh: string): L3 => ({ fr, en, zh });

export const REQUEST_ITEMS: ReqItemDef[] = [
  {
    key: 'ppwr.components',
    area: 'ppwr',
    label: yes('Composants d’emballage', 'Packaging components', '包装组成'),
    hint: yes(
      'Chaque élément de l’emballage (boîte, film, étiquette, calage, carton de transport) : matériau, poids en grammes, part de recyclé.',
      'Each packaging part (box, film, label, insert, shipping carton): material, weight in grams, recycled content.',
      '每个包装部件（彩盒、薄膜、标签、内衬、外箱）：材质、重量（克）、再生料比例。',
    ),
    rows: true,
  },
  {
    key: 'ppwr.supplierDecl',
    area: 'ppwr',
    label: yes('Déclaration matériaux et substances de l’emballage', 'Packaging materials & substances declaration', '包装材料与物质声明'),
    hint: yes(
      'Déclaration signée : matériaux, absence de substances SVHC > 0,1 %, conformité au règlement (UE) 2025/40.',
      'Signed declaration: materials, no SVHC above 0.1 %, compliance with Regulation (EU) 2025/40.',
      '签字声明：材质、SVHC 含量不超过 0.1 %、符合欧盟法规 (EU) 2025/40。',
    ),
    docType: 'Déclaration fournisseur (matériaux & substances)',
    fields: [{ k: 'svhc', label: yes('Substances SVHC > 0,1 % ?', 'SVHC above 0.1 %?', '是否含 SVHC > 0.1 %？'), type: 'yesno' }],
  },
  {
    key: 'ppwr.metals',
    area: 'ppwr',
    label: yes('Rapport d’essai métaux lourds (emballage)', 'Heavy metals test report (packaging)', '包装重金属测试报告'),
    hint: yes('Plomb + cadmium + mercure + chrome VI ≤ 100 mg/kg.', 'Lead + cadmium + mercury + chromium VI ≤ 100 mg/kg.', '铅+镉+汞+六价铬总和 ≤ 100 mg/kg。'),
    docType: 'Rapport d’essai métaux lourds',
    fields: [{ k: 'mgkg', label: yes('Résultat (mg/kg)', 'Result (mg/kg)', '结果 (mg/kg)'), type: 'number', unit: 'mg/kg' }],
  },
  {
    key: 'ppwr.pfas',
    area: 'ppwr',
    label: yes('Rapport d’essai PFAS (contact alimentaire)', 'PFAS test report (food contact)', 'PFAS 测试报告（食品接触）'),
    hint: yes('25 ppb par PFAS, 250 ppb en somme, 50 ppm de fluor total.', '25 ppb per PFAS, 250 ppb in total, 50 ppm total fluorine.', '单一 PFAS 25 ppb，总和 250 ppb，总氟 50 ppm。'),
    docType: 'Rapport d’essai PFAS',
  },
  {
    key: 'doc.tests',
    area: 'doc',
    label: yes('Rapports d’essai du produit', 'Product test reports', '产品测试报告'),
    hint: yes(
      'Rapports d’un laboratoire accrédité pour les normes listées (ex. EN 71, EN 60335, EN 55014, migration alimentaire).',
      'Reports from an accredited lab for the listed standards (e.g. EN 71, EN 60335, EN 55014, food migration).',
      '认可实验室针对所列标准出具的报告（如 EN 71、EN 60335、EN 55014、食品迁移）。',
    ),
    docType: 'Rapport d’essai produit',
    fields: [
      { k: 'standards', label: yes('Normes testées', 'Standards tested', '测试标准'), type: 'text' },
      { k: 'lab', label: yes('Laboratoire et n° de rapport', 'Lab and report no.', '实验室及报告编号'), type: 'text' },
    ],
  },
  {
    key: 'doc.maker',
    area: 'doc',
    label: yes('Fabricant et identification du produit', 'Manufacturer and product identification', '制造商及产品识别'),
    hint: yes(
      'Raison sociale et adresse de l’usine, n° de modèle ou de type porté sur le produit.',
      'Factory legal name and address, model or type number on the product.',
      '工厂名称和地址，产品上的型号。',
    ),
    fields: [
      { k: 'maker', label: yes('Fabricant', 'Manufacturer', '制造商'), type: 'text' },
      { k: 'address', label: yes('Adresse', 'Address', '地址'), type: 'textarea' },
      { k: 'model', label: yes('Modèle / type', 'Model / type', '型号'), type: 'text' },
    ],
  },
  {
    key: 'doc.supplierDoc',
    area: 'doc',
    label: yes('Déclaration UE de conformité du fabricant', 'Manufacturer’s EU declaration of conformity', '制造商欧盟符合性声明'),
    hint: yes('Signée par le fabricant, avec les directives et normes appliquées.', 'Signed by the manufacturer, listing directives and standards applied.', '由制造商签署，列明适用的指令和标准。'),
    docType: 'Déclaration UE de conformité (fabricant)',
  },
  {
    key: 'fds.sds',
    area: 'fds',
    label: yes('Fiche de données de sécurité (FDS / SDS)', 'Safety Data Sheet (SDS)', '安全技术说明书 (SDS)'),
    hint: yes(
      'FDS du fabricant en 16 rubriques (format UE, règlement 2020/878), en anglais ou en français.',
      'Manufacturer’s 16-section SDS (EU format, Regulation 2020/878), in English or French.',
      '制造商 16 项 SDS（欧盟格式，法规 2020/878），英文或法文。',
    ),
    docType: 'FDS du fabricant',
    fields: [
      { k: 'un', label: yes('N° ONU (transport)', 'UN number (transport)', '联合国编号（运输）'), type: 'text' },
      { k: 'hazards', label: yes('Mentions de danger (H…)', 'Hazard statements (H…)', '危险说明 (H…)'), type: 'text' },
    ],
  },
  {
    key: 'fds.composition',
    area: 'fds',
    label: yes('Composition', 'Composition', '成分'),
    hint: yes(
      'Substances, n° CAS et pourcentage (y compris parfums et allergènes).',
      'Substances, CAS no. and percentage (including fragrances and allergens).',
      '物质、CAS 号及百分比（包括香精和过敏原）。',
    ),
    fields: [{ k: 'composition', label: yes('Substance — CAS — %', 'Substance — CAS — %', '物质 — CAS — %'), type: 'textarea' }],
  },
  {
    key: 'eudr.origin',
    area: 'eudr',
    label: yes('Origine de la matière (RDUE)', 'Raw material origin (EUDR)', '原材料来源（欧盟零毁林法规）'),
    hint: yes(
      'Pays et région de production, essence (bois : nom commun et scientifique), période de récolte ou de production.',
      'Country and region of production, species (wood: common and scientific name), harvest or production period.',
      '生产国家和地区、树种（木材：通用名和学名）、采伐或生产时间。',
    ),
    fields: [
      { k: 'country', label: yes('Pays de production', 'Country of production', '生产国'), type: 'text' },
      { k: 'region', label: yes('Région', 'Region', '地区'), type: 'text' },
      { k: 'species', label: yes('Essence / espèce', 'Species', '树种 / 品种'), type: 'text' },
      { k: 'period', label: yes('Période de production', 'Production period', '生产时间'), type: 'text' },
    ],
  },
  {
    key: 'eudr.geo',
    area: 'eudr',
    label: yes('Géolocalisation des parcelles', 'Plot geolocation', '地块地理位置'),
    hint: yes(
      'Coordonnées GPS (latitude, longitude) de chaque parcelle ; polygone (GeoJSON) au-delà de 4 hectares.',
      'GPS coordinates (latitude, longitude) of each plot; polygon (GeoJSON) above 4 hectares.',
      '每个地块的 GPS 坐标（纬度、经度）；超过 4 公顷需提供多边形 (GeoJSON)。',
    ),
    docType: 'Géolocalisation (GeoJSON / KML)',
    fields: [{ k: 'geo', label: yes('Coordonnées', 'Coordinates', '坐标'), type: 'textarea' }],
  },
  {
    key: 'eudr.legality',
    area: 'eudr',
    label: yes('Preuves de légalité et de non-déforestation', 'Legality and deforestation-free evidence', '合法性及零毁林证明'),
    hint: yes(
      'Permis d’exploitation, certificats (FSC, PEFC…), contrats d’achat de la matière, attestation de non-déforestation après le 31/12/2020.',
      'Harvesting permits, certificates (FSC, PEFC…), raw material purchase contracts, statement of no deforestation after 31/12/2020.',
      '采伐许可证、认证（FSC、PEFC…）、原料采购合同、2020/12/31 之后无毁林声明。',
    ),
    docType: 'Preuve de légalité RDUE',
  },
  {
    key: 'eudr.dds',
    area: 'eudr',
    label: yes('N° de déclaration de diligence (si déjà déposée)', 'Due diligence statement number (if already filed)', '尽职调查声明编号（如已提交）'),
    hint: yes(
      'N° de référence et de vérification du système d’information de l’UE (TRACES).',
      'Reference and verification number from the EU information system (TRACES).',
      '欧盟信息系统 (TRACES) 的参考号和验证号。',
    ),
    fields: [
      { k: 'ref', label: yes('N° de référence', 'Reference number', '参考号'), type: 'text' },
      { k: 'verif', label: yes('N° de vérification', 'Verification number', '验证号'), type: 'text' },
    ],
  },
];

export const reqItem = (k: string) => REQUEST_ITEMS.find((x) => x.key === k);

/** Éléments demandés encore sans réponse du fournisseur */
export function complianceTodo(p: { compliance?: ComplianceData }) {
  const r = p.compliance?.request;
  return r && !r.closedAt ? r.items.filter((k) => !r.answers?.[k]) : [];
}

export interface NeedsInput {
  ppwr: PpwrData;
  compliance: ComplianceData;
  laws: string[];
  fds: FdsNeed;
  eudr: boolean;
  /** Types des fiches qualité du pack (MSDS, certificat, rapport de test…) */
  quality?: string[];
}

/** Éléments encore manquants, à demander au fournisseur */
export function missingItems(x: NeedsInput): string[] {
  const d = x.ppwr;
  const c = x.compliance;
  const q = x.quality ?? [];
  const fromQuality: Record<string, string> = {
    'FDS du fabricant': 'MSDS (fiche de sécurité)',
    'Rapport d’essai produit': 'Rapport de test',
    'Déclaration UE de conformité (fabricant)': 'Certificat de conformité',
  };
  const has = (t: string) => (d.docs ?? []).some((y) => y.docType === t) || (c.docs ?? []).some((y) => y.docType === t) || (!!fromQuality[t] && q.includes(fromQuality[t]));
  const comps = d.components ?? [];
  const out: string[] = [];
  if (!comps.length || comps.some((y) => !y.material || !(y.weightG ?? 0))) out.push('ppwr.components');
  if (!has('Déclaration fournisseur (matériaux & substances)') && d.svhc !== 'ok') out.push('ppwr.supplierDecl');
  if (!has('Rapport d’essai métaux lourds') && d.heavyMetals !== 'ok' && d.heavyMetalsMgKg === undefined) out.push('ppwr.metals');
  if (d.foodContact && d.pfas !== 'ok' && !has('Rapport d’essai PFAS')) out.push('ppwr.pfas');
  const ce = docNeed(x.laws) !== 'packaging';
  if (ce && !has('Rapport d’essai produit')) out.push('doc.tests');
  if (ce && !(c.doc?.maker && c.doc?.model)) out.push('doc.maker');
  if (ce && c.doc?.issuer === 'fournisseur' && !has('Déclaration UE de conformité (fabricant)')) out.push('doc.supplierDoc');
  const fdsNeedNow = c.fds?.need ?? x.fds;
  if (fdsNeedNow !== 'non' && !has('FDS du fabricant')) out.push('fds.sds');
  if (fdsNeedNow !== 'non' && !(c.fds?.ingredients ?? []).length) out.push('fds.composition');
  const inEudr = c.eudr?.scope ? c.eudr.scope === 'oui' : x.eudr;
  if (inEudr) {
    const e = c.eudr ?? {};
    if (!e.country || (!e.species && (e.commodities ?? []).includes('bois'))) out.push('eudr.origin');
    if (!e.geo && !has('Géolocalisation (GeoJSON / KML)')) out.push('eudr.geo');
    if (!has('Preuve de légalité RDUE')) out.push('eudr.legality');
    if (!e.ddsRef && !e.upstreamRef) out.push('eudr.dds');
  }
  return out;
}

/** Report de la réponse du fournisseur dans les données de conformité (sans écraser ce qui est saisi) */
export function applyAnswer(key: string, a: ComplianceAnswer, ppwr: PpwrData, c: ComplianceData): { ppwr: PpwrData; compliance: ComplianceData } {
  const v = a.values ?? {};
  let p = ppwr;
  let k = c;
  const num = (s?: string) => {
    const n = Number(String(s ?? '').replace(',', '.'));
    return s && Number.isFinite(n) ? n : undefined;
  };
  switch (key) {
    case 'ppwr.components':
      if (a.rows?.length) {
        // Le fournisseur fait foi : ses composants remplacent ceux déduits ou estimés ; le carton de transport pesé est gardé s'il n'en donne pas
        const rows: PpwrComponent[] = a.rows
          .filter((r) => r.name || r.material)
          .map((r, i) => ({
            id: uid(i),
            level: /transport|master|shipping|outer|外箱/i.test(r.name) ? 'transport' : 'vente',
            name: r.name,
            material: (PPWR_MATERIALS as readonly string[]).includes(r.material) ? r.material : 'Autre plastique',
            weightG: r.weightG,
            recycledPct: r.recycledPct,
          }));
        const keep = rows.some((r) => r.level === 'transport') ? [] : (p.components ?? []).filter((x) => x.level === 'transport');
        p = { ...p, components: [...rows, ...keep] };
      }
      break;
    case 'ppwr.supplierDecl':
      if (!p.svhc && v.svhc) p = { ...p, svhc: v.svhc === 'non' ? 'ok' : 'ko' };
      break;
    case 'ppwr.metals':
      if (p.heavyMetalsMgKg === undefined && num(v.mgkg) !== undefined) p = { ...p, heavyMetalsMgKg: num(v.mgkg) };
      break;
    case 'doc.maker':
      k = { ...k, doc: { ...k.doc, maker: k.doc?.maker || v.maker, makerAddress: k.doc?.makerAddress || v.address, model: k.doc?.model || v.model } };
      break;
    case 'doc.tests':
      if (v.standards && !(k.doc?.standards ?? []).length)
        k = {
          ...k,
          doc: {
            ...k.doc,
            standards: v.standards
              .split(/[;,\n]+/)
              .map((s) => s.trim())
              .filter(Boolean)
              .map((ref) => ({ ref })),
          },
        };
      break;
    case 'fds.sds':
      if (v.un && !k.fds?.transport?.un) k = { ...k, fds: { ...k.fds, transport: { ...k.fds?.transport, un: v.un } } };
      if (v.hazards && !(k.fds?.hazards ?? []).length)
        k = { ...k, fds: { ...k.fds, hazards: (v.hazards.toUpperCase().match(/EUH\d{3}|H\d{3}/g) ?? []).filter((h) => h in H_PHRASES || /^H\d{3}$/.test(h)) } };
      break;
    case 'fds.composition':
      if (v.composition && !(k.fds?.ingredients ?? []).length)
        k = {
          ...k,
          fds: {
            ...k.fds,
            ingredients: v.composition
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean)
              .map((l) => {
                const cas = l.match(/\b\d{2,7}-\d{2}-\d\b/)?.[0];
                const pct = l.match(/[<>≤≥]?\s*\d+(?:[.,]\d+)?\s*(?:-\s*\d+(?:[.,]\d+)?)?\s*%/)?.[0];
                const name = l
                  .replace(cas ?? '\u0000', '')
                  .replace(pct ?? '\u0000', '')
                  .replace(/[—–;|,-]+\s*$/g, '')
                  .replace(/\s*[—–;|]\s*/g, ' ')
                  .trim();
                return { name: name || l, cas, pct: pct?.replace(/\s+/g, ' ') };
              }),
          },
        };
      break;
    case 'eudr.origin':
      k = {
        ...k,
        eudr: { ...k.eudr, country: k.eudr?.country || v.country, region: k.eudr?.region || v.region, species: k.eudr?.species || v.species, productionFrom: k.eudr?.productionFrom || v.period },
      };
      break;
    case 'eudr.geo':
      if (v.geo) k = { ...k, eudr: { ...k.eudr, geo: k.eudr?.geo || v.geo } };
      break;
    case 'eudr.dds':
      if (v.ref) k = { ...k, eudr: { ...k.eudr, upstreamRef: k.eudr?.upstreamRef || [v.ref, v.verif].filter(Boolean).join(' / ') } };
      break;
  }
  return { ppwr: p, compliance: k };
}

/* ─────────────────────── Avancement par onglet ─────────────────────── */

export function docProgress(d: EuDocData = {}) {
  const steps = [!!d.issuer, !!(d.model && d.object), (d.laws ?? []).length > 0, (d.standards ?? []).length > 0, !!(d.place && d.date && d.signer), !!d.pdf];
  return { ok: steps.filter(Boolean).length, total: steps.length };
}
export function fdsProgress(f: FdsData = {}) {
  const s = f.sections ?? {};
  const steps = [
    !!f.tradeName,
    !!f.use,
    f.signal !== undefined,
    (f.ingredients ?? []).length > 0,
    ...['4', '5', '6', '7', '8', '9', '10', '11', '12', '13'].map((k) => !!s[k]?.trim()),
    !!(f.transport?.none || f.transport?.un),
    !!f.pdf,
  ];
  return { ok: steps.filter(Boolean).length, total: steps.length };
}
export function eudrProgress(e: EudrData = {}) {
  const steps = [
    (e.commodities ?? []).length > 0,
    !!e.hs,
    !!e.country,
    !!e.geo,
    !!(e.productionFrom || e.productionTo),
    e.deforestationFree === 'ok',
    e.legal === 'ok',
    !!e.risk,
    !!(e.ddsRef || e.upstreamRef),
  ];
  return { ok: steps.filter(Boolean).length, total: steps.length };
}
