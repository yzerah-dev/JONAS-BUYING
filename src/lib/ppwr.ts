// PPWR : règlement (UE) 2025/40 relatif aux emballages et aux déchets d'emballages.
// Applicable depuis le 12 août 2026 ; étiquetage harmonisé au 12 août 2028 ; recyclabilité,
// contenu recyclé, minimisation, espace vide et formats interdits au 1er janvier 2030.
// Ce module décrit ce qu'il faut renseigner par produit et calcule la check-list de conformité.

export type PpwrRole = 'fabricant' | 'importateur' | 'distributeur';
export type PpwrLevel = 'vente' | 'groupe' | 'transport' | 'ecommerce';
export type PpwrGrade = 'A' | 'B' | 'C' | 'D' | 'E';
/** Réponse à un contrôle : conforme, non conforme, ou pas encore vérifié */
export type PpwrAnswer = 'ok' | 'ko' | '';

export interface PpwrComponent {
  id: string;
  level: PpwrLevel;
  /** Ex. boîte, blister, film, étiquette, notice, carton de transport */
  name: string;
  material: string;
  /** Poids par unité vendue (g) ; pour un carton de transport : poids du carton */
  weightG?: number;
  /** Part de matière recyclée (%) */
  recycledPct?: number;
  /** Classe de performance de recyclabilité (A ≥ 95 %, B ≥ 80 %, C ≥ 70 %, D ≥ 50 %, E < 50 %) */
  grade?: PpwrGrade | '';
  /** Composant réutilisable */
  reusable?: boolean;
}

export interface PpwrDoc {
  id: string;
  docType: string;
  name: string;
  size: number;
  type: string;
  uploadedAt: string;
  uploadedBy: string;
}

export interface PpwrData {
  role?: PpwrRole;
  components?: PpwrComponent[];
  /** Emballage en contact avec des denrées alimentaires (PFAS, contenu recyclé « sensible au contact ») */
  foodContact?: boolean;
  /** Somme plomb + cadmium + mercure + chrome VI ≤ 100 mg/kg (art. 5) */
  heavyMetals?: PpwrAnswer;
  heavyMetalsMgKg?: number;
  /** PFAS sous les seuils (contact alimentaire, art. 5) */
  pfas?: PpwrAnswer;
  /** Substances préoccupantes (REACH / SVHC) réduites au minimum (art. 5) */
  svhc?: PpwrAnswer;
  /** Poids et volume réduits au minimum, sans double paroi ni faux fond (art. 10) */
  minimised?: PpwrAnswer;
  /** Taux d'espace vide (%) de l'emballage groupé / transport / e-commerce (art. 24) ; null = non concerné */
  emptySpacePct?: number | null;
  /** Format interdit de l'annexe V ('' = aucun) */
  restricted?: string;
  /** Marquages présents sur l'emballage */
  marks?: Partial<Record<PpwrMark, boolean>>;
  docs?: PpwrDoc[];
  notes?: string;
  at?: string;
  by?: string;
}

/** Données producteur de l'entreprise (Paramètres) */
export interface PpwrCompany {
  /** Identifiant unique REP (France, SYDEREP / ADEME) */
  uid?: string;
  /** Éco-organisme emballages (Citeo, Léko…) */
  ecoOrganisme?: string;
  /** N° d'enregistrement au registre des producteurs (art. 44) dans les autres pays */
  registry?: string;
}

export const PPWR_ROLES: Record<PpwrRole, { label: string; hint: string }> = {
  fabricant: { label: 'Fabricant (marque propre)', hint: 'Emballage conçu ou fabriqué pour JONAS et vendu sous sa marque : JONAS porte toutes les obligations du fabricant (art. 15).' },
  importateur: { label: 'Importateur', hint: 'Emballage d’un fabricant hors UE mis sur le marché par JONAS : vérifier sa conformité et la documentation (art. 18).' },
  distributeur: { label: 'Distributeur', hint: 'Emballage acheté dans l’UE : vérifier le marquage et les documents avant la vente (art. 19).' },
};

export const PPWR_LEVELS: Record<PpwrLevel, string> = {
  vente: 'Emballage de vente (UVC)',
  groupe: 'Emballage groupé (inner, display)',
  transport: 'Emballage de transport (carton maître)',
  ecommerce: 'Emballage e-commerce',
};

export const PPWR_MATERIALS = [
  'Carton / papier',
  'Carton ondulé',
  'Plastique PET',
  'Plastique PEHD',
  'Plastique PEBD',
  'Plastique PP',
  'Plastique PS',
  'Plastique PVC',
  'Autre plastique',
  'Verre',
  'Acier / fer-blanc',
  'Aluminium',
  'Bois',
  'Textile',
  'Céramique',
  'Composite (multi-matériaux)',
] as const;

export const isPlastic = (m: string) => m.startsWith('Plastique') || m === 'Autre plastique';

export const PPWR_GRADES: Record<PpwrGrade, string> = {
  A: 'A — recyclable ≥ 95 %',
  B: 'B — recyclable ≥ 80 %',
  C: 'C — recyclable ≥ 70 %',
  D: 'D — recyclable ≥ 50 %',
  E: 'E — recyclable < 50 %',
};

/** Annexe V : formats d'emballage interdits à partir du 1er janvier 2030 */
export const PPWR_RESTRICTED = [
  'Suremballage plastique à usage unique de produits groupés (film autour de canettes, bouteilles, boîtes…)',
  'Emballage plastique à usage unique de fruits et légumes frais de moins de 1,5 kg',
  'Emballage à usage unique pour aliments et boissons consommés sur place (restauration)',
  'Portions individuelles à usage unique (sauces, condiments, sucre, crème) en restauration',
  'Mini-flacons hôteliers à usage unique (cosmétiques < 50 ml / < 100 g)',
  'Sacs plastiques très légers (< 15 microns) hors usage hygiène ou vrac alimentaire',
] as const;

export type PpwrMark = 'maker' | 'lot' | 'triman' | 'infotri' | 'euLabel' | 'reuseQr';
export const PPWR_MARKS: Record<PpwrMark, { label: string; hint: string; from: string }> = {
  maker: { label: 'Nom, marque, adresse postale et contact électronique de JONAS', hint: 'Sur l’emballage ou dans un document qui l’accompagne (art. 15 et 18)', from: '2026-08-12' },
  lot: { label: 'N° de type, de lot ou de série', hint: 'Permet d’identifier l’emballage (art. 15)', from: '2026-08-12' },
  triman: { label: 'Logo Triman', hint: 'France, loi AGEC (emballages ménagers)', from: '2026-08-12' },
  infotri: { label: 'Info-tri (consigne de tri)', hint: 'France, loi AGEC, jusqu’à l’étiquette harmonisée UE', from: '2026-08-12' },
  euLabel: { label: 'Étiquette harmonisée UE (composition des matériaux)', hint: 'Pictogrammes de tri communs à toute l’UE (art. 12)', from: '2028-08-12' },
  reuseQr: { label: 'QR code réemploi', hint: 'Seulement pour un emballage réutilisable (art. 12)', from: '2028-08-12' },
};

export const PPWR_DOC_TYPES = [
  'Déclaration UE de conformité',
  'Documentation technique',
  'Déclaration fournisseur (matériaux & substances)',
  'Rapport d’essai métaux lourds',
  'Rapport d’essai PFAS',
  'Évaluation de recyclabilité',
  'Certificat de contenu recyclé',
  'Autre',
] as const;

export const PPWR_DEADLINES = [
  { date: '2026-08-12', label: '12 août 2026', what: 'Substances, documentation, déclaration UE, identification' },
  { date: '2028-08-12', label: '12 août 2028', what: 'Étiquette harmonisée UE' },
  { date: '2030-01-01', label: '1er janv. 2030', what: 'Recyclabilité, contenu recyclé, minimisation, espace vide, formats interdits' },
] as const;

/** Contenu recyclé minimum d'un composant plastique au 1er janvier 2030 (art. 7) */
export function recycledTarget(material: string, foodContact: boolean): number | null {
  if (!isPlastic(material)) return null;
  if (foodContact) return material === 'Plastique PET' ? 30 : 10;
  return 35;
}

export type PpwrStatus = 'ok' | 'todo' | 'ko' | 'na';
export interface PpwrCheck {
  id: string;
  label: string;
  ref: string;
  from: string;
  status: PpwrStatus;
  detail: string;
}

const hasDoc = (d: PpwrData, t: string) => (d.docs ?? []).some((x) => x.docType === t);

/** Check-list de conformité PPWR d'un produit */
export function ppwrChecks(d: PpwrData, company: PpwrCompany = {}): PpwrCheck[] {
  const comps = d.components ?? [];
  const described = comps.length > 0 && comps.every((c) => c.material && (c.weightG ?? 0) > 0);
  const plastics = comps.filter((c) => isPlastic(c.material));
  const fc = !!d.foodContact;
  const lowRecycled = plastics.filter((c) => (c.recycledPct ?? 0) < (recycledTarget(c.material, fc) ?? 0));
  const badGrade = comps.filter((c) => c.grade === 'D' || c.grade === 'E');
  const noGrade = comps.filter((c) => !c.grade);
  const marks = d.marks ?? {};
  const reusable = comps.some((c) => c.reusable);
  const mark = (k: PpwrMark): PpwrStatus => (marks[k] ? 'ok' : 'todo');
  const doc = (t: string, why: string): Pick<PpwrCheck, 'status' | 'detail'> => (hasDoc(d, t) ? { status: 'ok', detail: 'document joint' } : { status: 'todo', detail: why });
  const metals = d.heavyMetalsMgKg;
  return [
    {
      id: 'role',
      label: 'Rôle de JONAS défini',
      ref: 'art. 3, 15, 18',
      from: '2026-08-12',
      status: d.role ? 'ok' : 'todo',
      detail: d.role ? PPWR_ROLES[d.role].label : 'fabricant, importateur ou distributeur',
    },
    {
      id: 'components',
      label: 'Composants d’emballage décrits (matériau et poids)',
      ref: 'annexe VII',
      from: '2026-08-12',
      status: described ? 'ok' : 'todo',
      detail: comps.length ? `${comps.length} composant(s)${described ? '' : ' — matériau ou poids manquant'}` : 'aucun composant saisi',
    },
    {
      id: 'metals',
      label: 'Métaux lourds : plomb + cadmium + mercure + chrome VI ≤ 100 mg/kg',
      ref: 'art. 5',
      from: '2026-08-12',
      status: metals !== undefined && metals > 100 ? 'ko' : d.heavyMetals === 'ko' ? 'ko' : d.heavyMetals === 'ok' || (metals !== undefined && metals <= 100) ? 'ok' : 'todo',
      detail: metals !== undefined ? `${metals} mg/kg` : d.heavyMetals === 'ok' ? 'attesté' : 'attestation ou rapport d’essai à obtenir',
    },
    {
      id: 'pfas',
      label: 'PFAS sous les seuils (25 ppb par PFAS, 250 ppb en somme, 50 ppm de fluor total)',
      ref: 'art. 5',
      from: '2026-08-12',
      status: !fc ? 'na' : d.pfas === 'ok' ? 'ok' : d.pfas === 'ko' ? 'ko' : 'todo',
      detail: fc ? 'emballage en contact alimentaire' : 'pas de contact alimentaire',
    },
    {
      id: 'svhc',
      label: 'Substances préoccupantes (REACH / SVHC) réduites au minimum',
      ref: 'art. 5',
      from: '2026-08-12',
      status: d.svhc === 'ok' ? 'ok' : d.svhc === 'ko' ? 'ko' : 'todo',
      detail: d.svhc === 'ok' ? 'déclaré par le fournisseur' : 'déclaration fournisseur à obtenir',
    },
    { id: 'maker', label: PPWR_MARKS.maker.label, ref: 'art. 15, 18', from: '2026-08-12', status: mark('maker'), detail: PPWR_MARKS.maker.hint },
    { id: 'lot', label: PPWR_MARKS.lot.label, ref: 'art. 15', from: '2026-08-12', status: mark('lot'), detail: PPWR_MARKS.lot.hint },
    {
      id: 'doc',
      label: 'Déclaration UE de conformité',
      ref: 'art. 39, annexe VIII',
      from: '2026-08-12',
      ...doc('Déclaration UE de conformité', 'établie par le fabricant ; copie gardée par l’importateur'),
    },
    {
      id: 'tech',
      label: `Documentation technique (conservée ${reusable ? '10' : '5'} ans)`,
      ref: 'annexe VII',
      from: '2026-08-12',
      ...doc('Documentation technique', 'contrôle interne de la production'),
    },
    {
      id: 'supplier',
      label: 'Déclaration fournisseur (matériaux et substances)',
      ref: 'art. 5, 15',
      from: '2026-08-12',
      ...doc('Déclaration fournisseur (matériaux & substances)', 'à demander au fournisseur'),
    },
    {
      id: 'rep',
      label: 'Producteur enregistré (REP) : identifiant unique et éco-organisme',
      ref: 'art. 44, loi AGEC',
      from: '2026-08-12',
      status: company.uid && company.ecoOrganisme ? 'ok' : 'todo',
      detail: company.uid ? `UID ${company.uid}${company.ecoOrganisme ? ` · ${company.ecoOrganisme}` : ''}` : 'à renseigner dans Paramètres',
    },
    {
      id: 'triman',
      label: 'Logo Triman et Info-tri (France)',
      ref: 'loi AGEC',
      from: '2026-08-12',
      status: marks.triman && marks.infotri ? 'ok' : 'todo',
      detail: 'emballages ménagers vendus en France',
    },
    { id: 'euLabel', label: PPWR_MARKS.euLabel.label, ref: 'art. 12', from: '2028-08-12', status: mark('euLabel'), detail: PPWR_MARKS.euLabel.hint },
    {
      id: 'reuseQr',
      label: PPWR_MARKS.reuseQr.label,
      ref: 'art. 12',
      from: '2028-08-12',
      status: !reusable ? 'na' : mark('reuseQr'),
      detail: reusable ? 'emballage réutilisable' : 'pas d’emballage réutilisable',
    },
    {
      id: 'grade',
      label: 'Recyclable : classe A, B ou C pour chaque composant',
      ref: 'art. 6',
      from: '2030-01-01',
      status: badGrade.length ? 'ko' : comps.length && !noGrade.length ? 'ok' : 'todo',
      detail: badGrade.length
        ? `classe insuffisante : ${badGrade.map((c) => `${c.name || c.material} (${c.grade})`).join(', ')}`
        : noGrade.length
          ? `classe à évaluer : ${noGrade.length} composant(s)`
          : 'classe C interdite à partir de 2038',
    },
    {
      id: 'recycled',
      label: 'Contenu recyclé minimum des plastiques',
      ref: 'art. 7',
      from: '2030-01-01',
      status: !plastics.length ? 'na' : lowRecycled.length ? 'ko' : 'ok',
      detail: !plastics.length
        ? 'aucun composant plastique'
        : lowRecycled.length
          ? lowRecycled.map((c) => `${c.name || c.material} : ${c.recycledPct ?? 0} % / ${recycledTarget(c.material, fc)} % exigés`).join(' · ')
          : `objectif atteint (${fc ? 'PET contact alimentaire 30 %, autres 10 %' : '35 %'})`,
    },
    {
      id: 'minimised',
      label: 'Poids et volume réduits au minimum, sans double paroi ni faux fond',
      ref: 'art. 10, annexe IV',
      from: '2030-01-01',
      status: d.minimised === 'ok' ? 'ok' : d.minimised === 'ko' ? 'ko' : 'todo',
      detail: 'à justifier dans la documentation technique',
    },
    {
      id: 'empty',
      label: 'Taux d’espace vide ≤ 50 % (emballage groupé, transport, e-commerce)',
      ref: 'art. 24',
      from: '2030-01-01',
      status: d.emptySpacePct === null ? 'na' : d.emptySpacePct === undefined ? 'todo' : d.emptySpacePct <= 50 ? 'ok' : 'ko',
      detail: d.emptySpacePct === null ? 'non concerné' : d.emptySpacePct === undefined ? 'à mesurer' : `${d.emptySpacePct} %`,
    },
    {
      id: 'restricted',
      label: 'Format d’emballage autorisé (annexe V)',
      ref: 'art. 25',
      from: '2030-01-01',
      status: d.restricted === undefined ? 'todo' : d.restricted ? 'ko' : 'ok',
      detail: d.restricted === undefined ? 'à vérifier' : d.restricted || 'aucun format interdit',
    },
  ];
}

/** Avancement par échéance : contrôles conformes / contrôles applicables */
export function ppwrProgress(checks: PpwrCheck[]) {
  return PPWR_DEADLINES.map((dl) => {
    const list = checks.filter((c) => c.from <= dl.date && c.status !== 'na');
    const ok = list.filter((c) => c.status === 'ok').length;
    return { ...dl, ok, total: list.length, ko: list.filter((c) => c.status === 'ko').length, pct: list.length ? Math.round((ok / list.length) * 100) : 100 };
  });
}

/** Poids d'emballage par matériau et par unité vendue (déclaration à l'éco-organisme) */
export function weightByMaterial(comps: PpwrComponent[], pcb: number) {
  const m = new Map<string, number>();
  for (const c of comps) {
    if (!c.material || !c.weightG) continue;
    // Emballage de transport : poids du carton réparti sur les pièces qu'il contient
    const w = c.level === 'transport' && pcb > 0 ? c.weightG / pcb : c.weightG;
    m.set(c.material, (m.get(c.material) ?? 0) + w);
  }
  return [...m.entries()].map(([material, g]) => ({ material, g: Math.round(g * 100) / 100 })).sort((a, b) => b.g - a.g);
}
