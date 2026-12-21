/**
 * MIGRATION PILOT V1 → PILOT V2 (schéma relationnel PostgreSQL)
 *
 * Principes (non négociables) :
 *  - la sauvegarde V1 est lue, jamais modifiée ; la V1 reste en service ;
 *  - UNE seule transaction : tout ou rien (une erreur annule l'intégralité de la reprise) ;
 *  - idempotente : chaque objet V1 est retrouvé par sa clé V1 (v1_id ou code, e-mail, clé de fichier,
 *    clé du journal). Relancer ne double rien et ne modifie pas ce qui a déjà été repris ;
 *  - aucune donnée n'est corrigée ni inventée : les écarts sont SIGNALÉS dans le rapport ;
 *  - la classification validée de la V1 est reprise à l'identique (importClassificationV1)
 *    puis contrôlée (verifyClassification) ; un article n'est rattaché qu'à un nœud existant ;
 *  - aucun mot de passe, jeton ou identifiant d'authentification V1 n'est importé ;
 *    les comptes V2 sont créés INACTIFS avec leur rôle V1 (décision de la direction du 21/12/2026).
 *
 * Utilisation en ligne de commande (PGlite en mémoire par défaut = répétition à blanc) :
 *   npx tsx migration/v1-vers-v2.ts <docs.ndjson> <members.json> --out <dossier>
 *       [--manifeste <fichiers.json>] [--pg <DATABASE_URL>] [--doc-public <fichier.md>]
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, pgliteDb, pgPoolDb, type Db } from '../server/db';
import { importClassificationV1, resolveV1Path, verifyClassification, type ClassificationV1 } from '../server/classification';
import { rapportEnMarkdown } from './rapport-markdown';
import { ROLE_PERMISSIONS } from '../shared/permissions';
import { V1_ROLE_DEFS, v1TempAccessExpiry, v2PermsOfV1Perm, v2PermsOfV1Role, type V1Role } from '../shared/roles-v1';

export const VERSION_OUTIL = 'migration-v1-vers-v2 1.0.0';

// ---------------------------------------------------------------------------
// Entrées
// ---------------------------------------------------------------------------

/** Une ligne de la sauvegarde V1 (NDJSON) */
export interface V1Doc {
  collection: string;
  id: string;
  data: Record<string, unknown>;
  updated_at?: string | null;
  updated_by?: unknown;
}

/** Une entrée du manifeste des fichiers V1 (stockage) */
export interface FichierManifeste {
  path: string;
  size?: number;
  mimetype?: string;
  etag?: string;
}

export interface OptionsMigration {
  /** Manifeste du stockage V1 : taille, type et empreinte MD5 des fichiers ; sans lui, les fichiers sont supposés présents (taille inconnue = 0) */
  manifeste?: FichierManifeste[];
  /** Date du jour (heure de Paris, AAAA-MM-JJ) pour décider si un accès temporaire V1 est encore valable ; par défaut aujourd'hui */
  aujourdhui?: string;
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

export type TypeObjet = 'article' | 'commande' | 'conteneur' | 'offre' | 'fournisseur' | 'marque' | 'utilisateur' | 'transitaire' | 'journal' | 'parametres' | 'donnees_reservees';

export interface Anomalie {
  type: string;
  objet: TypeObjet;
  /** Clé lisible : référence article, n° de commande, n° de conteneur, code fournisseur… */
  cle: string;
  detail: string;
}

export interface Compte {
  /** Nombre d'objets dans la sauvegarde V1 (avant) */
  v1: number;
  inseres: number;
  deja_presents: number;
  non_migres: number;
  /** Nombre total en base V2 après la reprise */
  total_v2: number;
}

export interface ArticleNonComplet {
  ref: string;
  article_v1: string;
  statut: 'partiel' | 'hors_arborescence' | 'vide';
  /** Nœud retenu (le plus précis existant), null si aucun */
  chemin_retenu: string | null;
  valeurs_v1: { rayon?: string; famille?: string; sousFamille?: string; sousSousFamille?: string };
}

export interface RoleUtilisateur {
  utilisateur_v1: string;
  role_v1: string;
  roles_v2: string[];
  statut: 'validé par la direction';
  justification: string;
  actif_v1: boolean | null;
  compte_membre_v1: boolean;
  compte_v2: 'cree_inactif' | 'deja_present' | 'non_cree';
  /** Droits V1 en plus du rôle et accès temporaire V1, repris en exceptions de droit V2 */
  exceptions?: string[];
  motif?: string;
}

export interface RapportMigration {
  outil: string;
  execute_le: string;
  source: { documents: number; par_collection: Record<string, number>; membres: number; fichiers_manifeste: number | null };
  migrations_schema_appliquees?: string[];
  comptes: Record<string, Compte>;
  classification: {
    ok: boolean;
    attendu: number;
    trouve: number;
    noeuds_crees: number;
    valeurs_listes_creees: number;
    manquants: string[];
    codes_differents: { path: string; attendu: string | null; trouve: string | null }[];
    parents_differents: string[];
    noeuds_v1_en_trop: string[];
  };
  articles_classification: { complet: number; partiel: number; hors_arborescence: number; vide: number; non_complets: ArticleNonComplet[] };
  doublons: {
    ean: { ean: string; refs: string[] }[];
    ref: { ref: string; articles_v1: string[] }[];
    numero_conteneur: { numero: string; conteneurs: string[] }[];
  };
  ean_invalides: { ref: string; ean: string; motif: string }[];
  articles_sans_ean: string[];
  lignes_orphelines: { commande: string; article_v1: string; motif: string }[];
  affectations_orphelines: { conteneur: string; commande: string; article_v1: string; motif: string }[];
  fournisseurs_manquants: { objet: TypeObjet; cle: string; fournisseur_v1: string }[];
  fichiers_absents: { objet: TypeObjet; cle: string; fichier: string }[];
  correspondances_statuts: Record<'articles' | 'commandes' | 'conteneurs' | 'offres', Record<string, number>>;
  roles: RoleUtilisateur[];
  paiements: { acomptes_crees: number; soldes_crees: number; reglements_detailles: number; montants_calcules: number; sans_date_de_paiement: number; montant_nul_ignore: number };
  prix: { achat_eur: number; achat_devise_fournisseur: number; pa_identique_non_duplique: number; prix_nuls_ignores: number };
  fusion_donnees_reservees: { documents: number; fusionnes: number; orphelins: string[]; champs_en_double: number };
  parametres: { valeurs: Record<string, unknown>; emplacements_proposes: { parametre: string; emplacement: string }[] };
  non_migre: { donnee: string; nombre: number; raison: string; proposition?: string }[];
  defauts_schema: { table: string; constat: string; consequence: string; proposition: string }[];
  decisions_a_valider: string[];
  anomalies: Anomalie[];
}

// ---------------------------------------------------------------------------
// Utilitaires de lecture (aucune correction : on lit, on convertit le format, on signale)
// ---------------------------------------------------------------------------

type Objet = Record<string, unknown>;
const estObjet = (v: unknown): v is Objet => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Objet => (estObjet(v) ? v : {});
const tab = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Texte non vide (les nombres sont acceptés et convertis en texte, ex. un code SH saisi en nombre) */
const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : null);
const nombre = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const entier = (v: unknown): number | null => {
  const n = nombre(v);
  return n !== null && Number.isInteger(n) ? n : null;
};
const positif = (v: unknown): number | null => {
  const n = nombre(v);
  return n !== null && n > 0 ? n : null;
};
const present = (v: unknown): boolean =>
  v !== undefined && v !== null && v !== '' && v !== false && !(Array.isArray(v) && v.length === 0) && !(estObjet(v) && Object.keys(v).length === 0);
const arrondi2 = (n: number) => Math.round(n * 100) / 100;

/** Date calendaire 'AAAA-MM-JJ' (les horodatages sont ramenés à leur date) ; null si invalide */
/** La V1 contient quelques dates « AAAA/MM/JJ » : même date, autre séparateur (lue telle quelle, signalée) */
const separateurs = (v: string) => v.replace(/^(\d{4})\/(\d{2})\/(\d{2})/, '$1-$2-$3');
const formatNonStandard = (v: unknown) => typeof v === 'string' && /^\d{4}\/\d{2}\/\d{2}/.test(v);

function jour(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(separateurs(v));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const fmtParis = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
/** Décalage de l'heure de Paris par rapport à UTC (minutes) à un instant donné */
function decalageParis(ms: number): number {
  const p: Record<string, number> = {};
  for (const x of fmtParis.formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 60000;
}

/**
 * Horodatage ISO (UTC). La V1 enregistre souvent l'heure locale sans fuseau (« 2026-11-25T10:05 ») :
 * elle est lue comme heure de Paris (fuseau de JONAS FRANCE). Une date seule = minuit, heure de Paris.
 */
function instant(brut: unknown): string | null {
  if (typeof brut !== 'string' || !brut) return null;
  const v = separateurs(brut);
  if (/[T ]/.test(v) && /(Z|[+-]\d{2}:?\d{2})$/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/.exec(v);
  if (!m || !jour(v)) return null;
  const local = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), Number((m[7] ?? '0').slice(0, 3).padEnd(3, '0')));
  const d1 = decalageParis(local);
  let utc = local - d1 * 60000;
  const d2 = decalageParis(utc);
  if (d2 !== d1) utc = local - d2 * 60000;
  return new Date(utc).toISOString();
}

/** Contrôle GS1 d'un code EAN / GTIN : null si valide, sinon le motif */
export function controleGtin(code: string): string | null {
  if (!/^\d+$/.test(code)) return 'caractères non numériques';
  if (![8, 12, 13, 14].includes(code.length)) return `longueur ${code.length} (8, 12, 13 ou 14 chiffres attendus)`;
  const chiffres = code.split('').map(Number);
  const cle = chiffres.pop() as number;
  const somme = chiffres.reverse().reduce((a, x, i) => a + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (somme % 10)) % 10 === cle ? null : 'clé de contrôle incorrecte';
}

/** Pays V1 (libellé français) → code ISO 3166-1 alpha-2 (convention V2 : « FR »). Simple changement de format. */
const PAYS_ISO: Record<string, string> = {
  chine: 'CN', china: 'CN', turquie: 'TR', inde: 'IN', pologne: 'PL', france: 'FR', vietnam: 'VN', 'viet nam': 'VN', 'viêt nam': 'VN',
  bangladesh: 'BD', pakistan: 'PK', italie: 'IT', espagne: 'ES', portugal: 'PT', allemagne: 'DE', 'hong kong': 'HK', taiwan: 'TW', 'taïwan': 'TW',
  thailande: 'TH', 'thaïlande': 'TH', indonesie: 'ID', 'indonésie': 'ID', cambodge: 'KH', maroc: 'MA', tunisie: 'TN', egypte: 'EG', 'égypte': 'EG',
  'coree du sud': 'KR', 'corée du sud': 'KR', japon: 'JP', malaisie: 'MY', 'royaume-uni': 'GB', belgique: 'BE', 'pays-bas': 'NL', roumanie: 'RO',
  bulgarie: 'BG', grece: 'GR', 'grèce': 'GR', 'etats-unis': 'US', 'états-unis': 'US', bresil: 'BR', 'brésil': 'BR', mexique: 'MX', 'sri lanka': 'LK',
};
function paysIso(v: unknown): string | null {
  const s = txt(v);
  if (!s) return null;
  if (/^[A-Z]{2}$/.test(s)) return s;
  return PAYS_ISO[s.trim().toLowerCase()] ?? null;
}

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Insertion par lots, toujours paramétrée (les noms de tables et colonnes sont des constantes du code) */
async function inserer(t: Db, table: string, colonnes: string[], lignes: unknown[][], suffixe = ''): Promise<number> {
  if (!lignes.length) return 0;
  const taille = Math.max(1, Math.floor(20000 / colonnes.length));
  let n = 0;
  for (let i = 0; i < lignes.length; i += taille) {
    const lot = lignes.slice(i, i + taille);
    const params: unknown[] = [];
    const valeurs = lot.map((l) => {
      if (l.length !== colonnes.length) throw new Error(`Migration : ligne ${table} incohérente (${l.length} valeurs pour ${colonnes.length} colonnes)`);
      return '(' + l.map((v) => (params.push(v), `$${params.length}`)).join(',') + ')';
    });
    const r = await t.query(`insert into ${table} (${colonnes.join(', ')}) values ${valeurs.join(', ')} ${suffixe}`, params);
    n += r.rowCount ?? lot.length;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Correspondances V1 → V2 (proposées, documentées dans le rapport)
// ---------------------------------------------------------------------------

/** Statut d'une proforma V1 → statut d'une commande V2 (v1_status conservé tel quel) */
export const STATUT_COMMANDE: Record<string, string> = {
  a_signer: 'a_valider', // proforma reçue, à signer par JONAS
  en_dev: 'confirme', // signée, packs en développement
  en_production: 'en_production',
  // « Booké » V1 = tous les conteneurs de la commande sont bookés, la marchandise attend le chargement
  // (le portail transitaire V1 classe ces conteneurs dans « Prêts »). « charge » affirmerait un chargement
  // non constaté : on retient « pret », dernier état certain avant le chargement.
  booke: 'pret',
  en_transit: 'en_transit',
  arrive: 'arrive',
};

/** Statut d'un conteneur V1 → V2 (V2 n'a pas « booking demandé » : ramené à « à booker », signalé) */
export const STATUT_CONTENEUR: Record<string, string> = {
  a_booker: 'a_booker',
  booking_demande: 'a_booker',
  booke: 'booke',
  en_transit: 'en_transit',
  arrive: 'arrive',
};

/** Statut d'une offre de prix V1 → statut d'une offre V2 */
export const STATUT_OFFRE: Record<string, string> = {
  demande: 'attendue',
  en_attente: 'recue',
  negociation: 'negociation',
  acceptee: 'retenue',
  refusee: 'refusee',
};

/** Décision de la direction du 21/12/2026 : chaque compte garde son rôle V1 (mêmes rôles, mêmes droits : shared/roles-v1.ts) */
export const DECISION_ROLES = 'Même rôle qu’en V1 (décision de la direction du 21/12/2026).';
export function roleV2(roleV1: string): { roles: string[]; justification: string } {
  if (roleV1 in V1_ROLE_DEFS) return { roles: [roleV1], justification: DECISION_ROLES };
  return { roles: [], justification: `Rôle V1 inconnu (« ${roleV1} ») : aucun rôle donné.` };
}

/** Accès temporaire V1 encore valable à la date du jour (heure de Paris) */
export function accesTemporaireValable(until: string, aujourdhui: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(until) && until >= aujourdhui;
}

/** Type de document GED d'après le nom d'un fichier de conteneur V1 */
function typeDocumentConteneur(nom: string): string {
  const n = norm(nom);
  if (/^(bl|b\/l|bill of lading|telex)/.test(n)) return 'bl';
  if (/^invoice|^facture/.test(n)) return 'facture';
  if (/^packing/.test(n)) return 'packing_list';
  if (/^pi\b|^proforma/.test(n)) return 'proforma';
  if (/^booking/.test(n)) return 'booking';
  return 'autre';
}

const TYPE_MEDIA_VISUEL: Record<string, string> = { blanc: 'packshot', ambiance: 'ambiance', mockup: 'mockup' };

/** Données V1 sans équivalent direct en V2 : comptées et expliquées dans le rapport */
const NON_REPRIS: Record<string, { champ: string; donnee: string; raison: string; proposition?: string }[]> = {
  products: [
    { champ: 'display', donnee: 'Articles : circuit display (présentoir)', raison: 'Même circuit que le pack.', proposition: 'Projet design de type « display ».' },
    { champ: 'matrix', donnee: 'Articles : matrice de référencement (codes ID01, CS03…)', raison: "Aucune définition d'attribut V2 n'existe encore pour ces codes.", proposition: 'Créer les définitions d’attributs puis reprendre les valeurs (attribute_values).' },
    { champ: 'aiResearch', donnee: 'Articles : recherches IA (douane, normes) — données réservées', raison: 'Propositions IA non validées : la V2 ne stocke pas de proposition IA sur la fiche.', proposition: 'Conserver dans la sauvegarde ; relancer l’assistant IA V2 si besoin.' },
    { champ: 'priceGrid', donnee: 'Articles : grilles tarifaires (PR arrivage, PVP, coefs, grilles ERP) — données réservées', raison: 'Pas de structure V2 équivalente (coefs, surcharges, grilles ERP).', proposition: 'Table de grilles tarifaires ou prix « revient_prev » / « pvc » après validation finance.' },
    { champ: 'labelAdvice', donnee: 'Articles : avis d’étiquetage IA', raison: 'Proposition IA non validée.' },
    { champ: 'marketing', donnee: 'Articles : conseil marketing IA (coloris, assortiment)', raison: 'Proposition IA non validée.' },
    { champ: 'packCheck', donnee: 'Articles : contrôle IA du pack', raison: 'Lié au circuit packaging V1.' },
    { champ: 'visuals', donnee: 'Articles : état de création des visuels IA', raison: 'État technique d’un traitement V1 (les visuels produits sont repris comme photos).' },
    { champ: 'stock', donnee: 'Articles : stock par site', raison: 'Donnée de l’ERP TCI (lecture), non stockée en V2.' },
    { champ: 'chat', donnee: 'Articles : discussion JONAS ↔ fournisseur', raison: 'Les commentaires V2 exigent un auteur (compte V2) ; les messages V1 ne portent qu’un nom.', proposition: 'Reprise après activation des comptes (rapprochement des auteurs).' },
    { champ: 'erpUpdate', donnee: 'Articles : écarts à reporter dans l’ERP', raison: 'Tâche ponctuelle V1 sans équivalent.', proposition: 'Créer des tâches « mettre à jour l’ERP » si toujours d’actualité.' },
    { champ: 'lots', donnee: 'Articles : lots de fabrication', raison: 'Pas de table de lots en V2.' },
    { champ: 'compliance', donnee: 'Articles : conformité (DUE-C, FDS, RDUE)', raison: 'Dossier documentaire V2 à reconstituer à partir des documents.' },
    { champ: 'ppwr', donnee: 'Articles : conformité PPWR de l’emballage', raison: 'Pas de structure V2 équivalente.' },
    { champ: 'codesPending', donnee: 'Articles : codes (réf., EAN) en attente d’attribution', raison: 'État transitoire du portail fournisseur V1.' },
    { champ: 'urgent', donnee: 'Articles : marque « push urgent »', raison: 'Pas de champ V2.', proposition: 'Favori ou tâche prioritaire.' },
    { champ: 'assortment', donnee: 'Articles : assortiment du colis (coloris par carton)', raison: 'Pas de structure V2 équivalente (variantes à créer).' },
    { champ: 'devDeadline', donnee: 'Articles : échéance de développement et prochaine action', raison: 'Pas de champ V2 (pilotage par tâches).' },
    { champ: 'imported', donnee: 'Articles : étiquette « Importé » (origine du fichier)', raison: 'Information de traçabilité V1 ; l’origine reste dans la sauvegarde.' },
    { champ: 'createdFrom', donnee: 'Articles : proforma d’origine', raison: 'Retrouvable par les lignes de commande.' },
    { champ: 'devForced', donnee: 'Articles : « développé » forcé à la main', raison: 'Le statut V2 « actif » reprend déjà l’état développé.' },
  ],
  proformas: [
    { champ: 'cancelledLines', donnee: 'Commandes : lignes annulées avant signature', raison: 'Pas de notion de ligne annulée en V2 (elles ne font pas partie de la commande).' },
    { champ: 'booking', donnee: 'Commandes : demande de booking (propositions, relances)', raison: 'Le booking V2 est porté par le conteneur.' },
    { champ: 'priceReview', donnee: 'Commandes : écarts de prix à valider', raison: 'État transitoire V1.' },
    { champ: 'changeRequests', donnee: 'Commandes : demandes de modification', raison: 'Pas de table d’avenants en V2.' },
    { champ: 'reschedules', donnee: 'Commandes : reports de date de départ', raison: 'Conservés dans l’historique repris au journal.' },
    { champ: 'splitRequest', donnee: 'Commandes : demande d’expédition partielle en attente', raison: 'État transitoire V1.' },
    { champ: 'newProformaAsked', donnee: 'Commandes : nouvelle proforma demandée', raison: 'État transitoire V1.' },
    { champ: 'proofRequests', donnee: 'Commandes : demandes de copie de virement', raison: 'État transitoire V1.' },
    { champ: 'imported', donnee: 'Commandes : étiquette « Importé »', raison: 'Information de traçabilité V1.' },
  ],
  containers: [
    { champ: 'seal', donnee: 'Conteneurs : n° de scellé', raison: 'Pas de colonne V2.', proposition: 'Ajouter containers.seal_no.' },
    { champ: 'label', donnee: 'Conteneurs : nom donné par JONAS — données réservées', raison: 'Pas de colonne V2.', proposition: 'Ajouter containers.label.' },
    { champ: 'client', donnee: 'Conteneurs : client destinataire — données réservées', raison: 'Pas de colonne V2.', proposition: 'Lien conteneur → client (table customers).' },
    { champ: 'clientRef', donnee: 'Conteneurs : référence client — données réservées', raison: 'Pas de colonne V2.' },
    { champ: 'fob', donnee: 'Conteneurs : vente FOB (PI client, acompte) — données réservées', raison: 'Pas de structure V2 de vente FOB.' },
    { champ: 'supplierRef', donnee: 'Conteneurs : référence du conteneur chez le fournisseur', raison: 'Pas de colonne V2.' },
    { champ: 'planValidated', donnee: 'Conteneurs : plan de chargement validé / demandé / proposé', raison: 'Circuit du plan de chargement V1 sans équivalent.' },
    { champ: 'checked', donnee: 'Conteneurs : contenu contrôlé par JONAS', raison: 'Pas de champ V2.' },
    { champ: 'receivedOn', donnee: 'Conteneurs : date de réception entrepôt', raison: 'La réception V2 suppose un contrôle ligne à ligne (absent en V1).', proposition: 'Créer les réceptions V2 correspondantes après contrôle.' },
    { champ: 'customs', donnee: 'Conteneurs : état du dédouanement', raison: 'Seul « dédouané » a un statut V2 ; « en cours » n’en a pas.' },
    { champ: 'reception', donnee: 'Conteneurs : contrôle de réception V1', raison: 'Structure différente.' },
    { champ: 'booking', donnee: 'Conteneurs : suivi du booking (relances, confirmation)', raison: 'Pas de structure V2 équivalente.' },
    { champ: 'deliveryDate', donnee: 'Conteneurs : rendez-vous de livraison', raison: 'Pas de colonne V2.' },
    { champ: 'imported', donnee: 'Conteneurs : étiquette « Importé »', raison: 'Information de traçabilité V1.' },
  ],
  suppliers: [
    { champ: 'shortName', donnee: 'Fournisseurs : nom court', raison: 'Pas de colonne V2.' },
    { champ: 'lang', donnee: 'Fournisseurs : langue des e-mails', raison: 'Pas de colonne V2 (la langue est portée par les comptes).' },
    { champ: 'audit', donnee: 'Fournisseurs : audits usine (social, ISO 9001)', raison: 'Les audits V2 sont des documents (GED) ou des usines.', proposition: 'Créer l’usine et déposer les certificats.' },
    { champ: 'imported', donnee: 'Fournisseurs : étiquette « Importé »', raison: 'Information de traçabilité V1.' },
  ],
  users: [
    { champ: 'login', donnee: 'Utilisateurs : identifiant de connexion V1', raison: 'La connexion V2 passe par Google Workspace : aucun identifiant ni mot de passe V1 n’est repris.' },
  ],
  quotations: [
    { champ: 'targetPrice', donnee: 'Offres : prix cible JONAS', raison: 'Pas de colonne dans offers.', proposition: 'Projet de sourcing (target_price).' },
    { champ: 'qty', donnee: 'Offres : quantité envisagée', raison: 'Pas de colonne dans offers.', proposition: 'Projet de sourcing (target_qty).' },
    { champ: 'group', donnee: 'Offres : groupe de comparaison (même demande à plusieurs fournisseurs)', raison: 'Pas de colonne dans offers.', proposition: 'Projet de sourcing commun.' },
    { champ: 'photos', donnee: 'Offres : photos', raison: 'Les liens médias V2 n’acceptent pas le type « offre ».' },
    { champ: 'note', donnee: 'Offres : note', raison: 'Pas de colonne dans offers.' },
    { champ: 'reason', donnee: 'Offres : motif de refus', raison: 'Pas de colonne dans offers.' },
  ],
};

// ---------------------------------------------------------------------------
// Migration
// ---------------------------------------------------------------------------

/** Migre une sauvegarde V1 dans la base V2, en une seule transaction. */
export async function migrerV1(db: Db, docs: V1Doc[], members: unknown[], options: OptionsMigration = {}): Promise<RapportMigration> {
  return db.tx((t) => executer(t, docs, members, options));
}

function rapportVide(docs: V1Doc[], members: unknown[], options: OptionsMigration): RapportMigration {
  const par: Record<string, number> = {};
  for (const d of docs) par[d.collection] = (par[d.collection] ?? 0) + 1;
  return {
    outil: VERSION_OUTIL,
    execute_le: new Date().toISOString(),
    source: { documents: docs.length, par_collection: par, membres: members.length, fichiers_manifeste: options.manifeste ? options.manifeste.length : null },
    comptes: {},
    classification: { ok: false, attendu: 0, trouve: 0, noeuds_crees: 0, valeurs_listes_creees: 0, manquants: [], codes_differents: [], parents_differents: [], noeuds_v1_en_trop: [] },
    articles_classification: { complet: 0, partiel: 0, hors_arborescence: 0, vide: 0, non_complets: [] },
    doublons: { ean: [], ref: [], numero_conteneur: [] },
    ean_invalides: [],
    articles_sans_ean: [],
    lignes_orphelines: [],
    affectations_orphelines: [],
    fournisseurs_manquants: [],
    fichiers_absents: [],
    correspondances_statuts: { articles: {}, commandes: {}, conteneurs: {}, offres: {} },
    roles: [],
    paiements: { acomptes_crees: 0, soldes_crees: 0, reglements_detailles: 0, montants_calcules: 0, sans_date_de_paiement: 0, montant_nul_ignore: 0 },
    prix: { achat_eur: 0, achat_devise_fournisseur: 0, pa_identique_non_duplique: 0, prix_nuls_ignores: 0 },
    fusion_donnees_reservees: { documents: 0, fusionnes: 0, orphelins: [], champs_en_double: 0 },
    parametres: { valeurs: {}, emplacements_proposes: [] },
    non_migre: [],
    defauts_schema: [],
    decisions_a_valider: [],
    anomalies: [],
  };
}

interface FichierPrevu {
  id: string;
  cle: string;
}
interface LienMedia {
  asset: string;
  type: string;
  entite: string;
  role: string;
  ordre: number;
}

async function executer(t: Db, docs: V1Doc[], membresBruts: unknown[], options: OptionsMigration): Promise<RapportMigration> {
  const r = rapportVide(docs, membresBruts, options);
  const signaler = (a: Anomalie) => r.anomalies.push(a);
  const compte = (nom: string): Compte => (r.comptes[nom] ??= { v1: 0, inseres: 0, deja_presents: 0, non_migres: 0, total_v2: 0 });
  const incr = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);

  // -------------------------------------------------------------------------
  // 0. Index des documents, fusion des données réservées (collection « private »)
  // -------------------------------------------------------------------------
  const col = (c: string) => docs.filter((d) => d.collection === c);
  const prives = new Map<string, Objet>();
  for (const d of col('private')) prives.set(d.id, obj(d.data));
  r.fusion_donnees_reservees.documents = prives.size;
  const utilises = new Set<string>();
  /** Document V1 complet = données publiques + données réservées « collection:id » (les réservées font foi) */
  const fusion = (collection: string, d: V1Doc): Objet => {
    const cle = `${collection}:${d.id}`;
    const p = prives.get(cle);
    if (!p) return { ...obj(d.data) };
    utilises.add(cle);
    for (const k of Object.keys(p)) if (k in obj(d.data) && JSON.stringify(obj(d.data)[k]) !== JSON.stringify(p[k])) r.fusion_donnees_reservees.champs_en_double++;
    return { ...obj(d.data), ...p };
  };

  const manifeste = options.manifeste ? new Map(options.manifeste.map((f) => [f.path, f])) : null;

  // Référentiels V2 indispensables (ensureRefData)
  const orgJonas = (await t.query<{ id: string }>("select id from organizations where kind = 'jonas' order by created_at limit 1")).rows[0]?.id;
  if (!orgJonas) throw new Error('Référentiels V2 absents (organisation JONAS) : lancez ensureRefData avant la migration');
  const entiteJonas = (await t.query<{ id: string }>("select id from legal_entities where code = 'JONAS_FR'")).rows[0]?.id ?? null;
  const reappros = new Set((await t.query<{ code: string }>('select code from reappro_types')).rows.map((x) => x.code));
  const entrepots = (await t.query<{ id: string; code: string; name: string; city: string | null }>('select id, code, name, city from warehouses')).rows;
  const entrepot = (v: string | null) => {
    if (!v) return null;
    const n = norm(v);
    return entrepots.find((w) => norm(w.code) === n || norm(w.name) === n || norm(w.city) === n || norm(w.name) === `entrepot de ${n}`)?.id ?? null;
  };

  // -------------------------------------------------------------------------
  // 1. Paramètres : classification validée (à l'identique) + paramètres non repris
  // -------------------------------------------------------------------------
  const reglages = col('settings')[0];
  if (!reglages) throw new Error('Sauvegarde V1 sans paramètres : la classification validée est introuvable, migration interrompue');
  const s = obj(reglages.data);
  if (!estObjet(s.classTree)) throw new Error('Paramètres V1 sans arborescence de classification (classTree) : migration interrompue');
  const classif: ClassificationV1 = {
    classTree: s.classTree as ClassificationV1['classTree'],
    classCodes: estObjet(s.classCodes) ? (s.classCodes as Record<string, string>) : undefined,
    classLeaves: estObjet(s.classLeaves) ? (s.classLeaves as Record<string, string[]>) : undefined,
    lists: estObjet(s.lists) ? (s.lists as Record<string, string[]>) : undefined,
  };
  const imp = await importClassificationV1(t, classif);
  const chk = await verifyClassification(t, classif);
  r.classification = {
    ok: chk.ok,
    attendu: chk.expected,
    trouve: chk.found,
    noeuds_crees: imp.nodes,
    valeurs_listes_creees: imp.lists,
    manquants: chk.missing,
    codes_differents: chk.codeMismatch,
    parents_differents: chk.parentMismatch,
    noeuds_v1_en_trop: chk.extraV1,
  };
  compte('classification_noeuds').v1 = chk.expected;
  compte('classification_noeuds').inseres = imp.nodes;
  compte('classification_noeuds').deja_presents = chk.expected - imp.nodes;
  if (!chk.ok) {
    // La classification validée est la fondation du PIM : on n'importe rien sur une base qui la contredit.
    throw new Error(
      `Classification V2 différente de la classification validée V1 (manquants ${chk.missing.length}, codes ${chk.codeMismatch.length}, parents ${chk.parentMismatch.length}, nœuds V1 en trop ${chk.extraV1.length}) : migration annulée`,
    );
  }
  const noeuds = new Map((await t.query<{ id: string; path: string }>('select id, path from classification_nodes')).rows.map((x) => [x.path, x.id]));

  // Table de paramètres V2 (migration 007, si elle est appliquée) : proposée comme emplacement, jamais alimentée
  // par la reprise (les valeurs de référence sont décidées par l'entreprise, pas recopiées automatiquement).
  const tableParametres = (await t.query<{ ok: boolean }>("select to_regclass('app_settings') is not null as ok")).rows[0]?.ok === true;
  const EMPLACEMENTS: Record<string, string> = {
    fx: tableParametres
      ? 'Table app_settings, clé « fx » (format V2 { rates }) : sens et date des taux V1 à confirmer par la finance, puis saisie dans l’écran Paramètres.'
      : 'Table de cours de change datés (devise, taux, date d’effet), alimentée par la finance.',
    landed: `Paramètres de prix de revient (fret par type de conteneur, frais d’approche, taux de remplissage) : ${tableParametres ? 'table app_settings, clé « landed », après validation finance' : 'table de paramètres finance'}.`,
    company: 'Entité juridique JONAS_FR (legal_entities : n° TVA, adresse, ville, préfixe GS1) — à appliquer après validation.',
    capacity: `Capacité des designers : paramètres du planning design${tableParametres ? ' (table app_settings, clé « capacity »)' : ''}.`,
    defaultCapacity: `Capacité par défaut des designers : paramètres du planning design${tableParametres ? ' (table app_settings, clé « defaultCapacity »)' : ''}.`,
    driveClientId: 'Configuration non secrète de l’intégration Google Drive (integrations.config).',
    mailVia: 'Configuration de l’intégration Gmail (integrations.config).',
    visualPrompts: 'Consignes de création d’images : paramètres de l’assistant IA.',
    priceParams: 'Paramètres des grilles tarifaires : table de paramètres finance.',
    ppwr: 'Identifiants PPWR de la société : entité juridique ou paramètres conformité.',
    companyRev: 'Révision interne V1 du bloc société (sans objet en V2).',
  };
  const DEJA = new Set(['classTree', 'classCodes', 'classLeaves', 'lists']);
  for (const [k, v] of Object.entries(s)) {
    if (DEJA.has(k)) continue;
    r.parametres.valeurs[k] = v;
    r.parametres.emplacements_proposes.push({ parametre: k, emplacement: EMPLACEMENTS[k] ?? (tableParametres ? 'Table app_settings (clé à définir), après validation.' : 'À définir (aucune table de paramètres en V2).') });
  }

  // -------------------------------------------------------------------------
  // Fichiers, médias (DAM) et documents (GED) : préparés au fil de l'eau, écrits à la fin
  // -------------------------------------------------------------------------
  const fichiersExistants = new Map((await t.query<{ id: string; storage_key: string }>('select id, storage_key from files')).rows.map((x) => [x.storage_key, x.id]));
  const assetsExistants = new Map((await t.query<{ file_id: string; asset_id: string }>('select file_id, asset_id from media_versions')).rows.map((x) => [x.file_id, x.asset_id]));
  const fichiersEnGed = new Set((await t.query<{ file_id: string }>('select file_id from document_versions')).rows.map((x) => x.file_id));
  const lignesFichiers: unknown[][] = [];
  const lignesAssets: unknown[][] = [];
  const lignesVersionsMedia: unknown[][] = [];
  const liensMedia: LienMedia[] = [];
  const lignesDocuments: unknown[][] = [];
  const lignesVersionsDoc: unknown[][] = [];
  const lignesLiensDoc: unknown[][] = [];
  const fichiersNouveaux = new Map<string, FichierPrevu>();
  const cF = compte('fichiers');
  const cM = compte('medias');
  const cD = compte('documents');

  /** Fichier du stockage V1 → ligne « files » (clé de stockage V1 conservée). null si absent du stockage V1. */
  const fichiersVus = new Set<string>();
  const fichier = (cle: string, mimeV1: string | null, nomV1: string | null, quand: string | null, objet: TypeObjet, cleObjet: string): string | null => {
    const premiere = !fichiersVus.has(cle);
    fichiersVus.add(cle);
    if (premiere) cF.v1++;
    const existant = fichiersExistants.get(cle);
    if (existant) {
      if (premiere) cF.deja_presents++;
      return existant;
    }
    const prevu = fichiersNouveaux.get(cle)?.id;
    if (prevu) return prevu;
    const m = manifeste?.get(cle);
    if (manifeste && !m) {
      r.fichiers_absents.push({ objet, cle: cleObjet, fichier: cle });
      if (premiere) cF.non_migres++;
      return null;
    }
    const id = randomUUID();
    // Le stockage V1 ne fournit pas de SHA-256 (seulement une empreinte MD5 « etag ») : valeur provisoire préfixée,
    // à recalculer lors de la copie des fichiers vers l'hébergement OVH (voir « défauts de schéma »).
    const etag = m?.etag ? m.etag.replace(/"/g, '') : null;
    const empreinte = etag ? `a-recalculer:md5=${etag}` : `a-recalculer:${cle}`;
    lignesFichiers.push([id, empreinte, m?.size ?? 0, m?.mimetype ?? mimeV1 ?? 'application/octet-stream', nomV1 ?? path.posix.basename(cle), cle, 'non_analyse', quand]);
    fichiersNouveaux.set(cle, { id, cle });
    cF.inseres++;
    return id;
  };
  /** Média DAM (un par fichier, partagé entre articles si le même fichier sert plusieurs fois) */
  const mediasVus = new Set<string>();
  const media = (fileId: string, kind: string, titre: string, marque: string | null): string => {
    const premiere = !mediasVus.has(fileId);
    mediasVus.add(fileId);
    if (premiere) cM.v1++;
    const deja = assetsExistants.get(fileId);
    if (deja) {
      if (premiere && !lignesVersionsMedia.some((l) => l[2] === fileId)) cM.deja_presents++;
      return deja;
    }
    const id = randomUUID();
    lignesAssets.push([id, titre, kind, ['reprise_v1'], marque]);
    lignesVersionsMedia.push([id, 1, fileId, 'Reprise Pilot V1']);
    assetsExistants.set(fileId, id);
    cM.inseres++;
    return id;
  };
  /** Document GED avec ses versions (fichiers V1) et ses liens */
  /** fichiersV1 : nombre de fichiers du document en V1 (les fichiers absents du stockage ne sont pas dans « versions ») */
  const documentGed = (
    d: { titre: string; type: string; statut: string; date: string | null; fournisseur: string | null; quand: string | null },
    versions: { fichier: string; version: number; note: string; verrouille: boolean; quand: string | null }[],
    liens: { type: string; id: string }[],
    fichiersV1 = versions.length,
  ) => {
    if (!fichiersV1) return;
    cD.v1++;
    const v = versions.filter((x) => !fichiersEnGed.has(x.fichier));
    if (!v.length) {
      if (versions.length) cD.deja_presents++;
      else cD.non_migres++; // tous ses fichiers sont absents du stockage V1
      return;
    }
    const id = randomUUID();
    const conf = CONFIDENTIALITE_DOC[d.type] ?? 'interne';
    lignesDocuments.push([id, d.titre, d.type, d.statut, conf, Math.max(...v.map((x) => x.version)), d.date, ['reprise_v1'], d.fournisseur, d.quand ?? new Date().toISOString()]);
    for (const x of v) {
      lignesVersionsDoc.push([id, x.version, x.fichier, x.note, x.verrouille, x.quand ?? new Date().toISOString()]);
      fichiersEnGed.add(x.fichier);
    }
    for (const l of liens) lignesLiensDoc.push([id, l.type, l.id]);
    cD.inseres++;
  };
  const CONFIDENTIALITE_DOC = Object.fromEntries((await t.query<{ code: string; confidentiality: string }>('select code, confidentiality from document_types')).rows.map((x) => [x.code, x.confidentiality]));

  // -------------------------------------------------------------------------
  // 2. Marques (code = identifiant V1)
  // -------------------------------------------------------------------------
  const marques = new Map<string, string>();
  {
    const c = compte('marques');
    const ex = (await t.query<{ id: string; code: string; v1_id: string | null }>('select id, code, v1_id from brands')).rows;
    const parV1 = new Map(ex.filter((x) => x.v1_id).map((x) => [x.v1_id as string, x.id]));
    const parCode = new Map(ex.map((x) => [x.code, x]));
    const lignes: unknown[][] = [];
    for (const d of col('brands')) {
      c.v1++;
      const x = fusion('brands', d);
      const deja = parV1.get(d.id) ?? parCode.get(d.id)?.id;
      if (deja) {
        marques.set(d.id, deja);
        c.deja_presents++;
        if (!parV1.has(d.id)) signaler({ type: 'rapprochement_par_code', objet: 'marque', cle: d.id, detail: 'Marque V2 existante de même code (non issue de la V1) : réutilisée.' });
        continue;
      }
      const id = randomUUID();
      const nom = txt(x.name);
      if (!nom) signaler({ type: 'nom_absent', objet: 'marque', cle: d.id, detail: 'Marque sans nom en V1 : code utilisé comme nom.' });
      lignes.push([id, d.id, nom ?? d.id, txt(x.tagline), d.id]);
      marques.set(d.id, id);
      c.inseres++;
    }
    await inserer(t, 'brands', ['id', 'code', 'name', 'description', 'v1_id'], lignes);
    // Fichiers de l'espace marque (charte, images, packs)
    for (const d of col('brands')) {
      const bid = marques.get(d.id);
      if (!bid) continue;
      for (const [i, a] of tab(fusion('brands', d).assets).entries()) {
        const fa = obj(a);
        const cle = txt(fa.fileId);
        if (!cle) continue;
        const f = fichier(cle, txt(fa.type), txt(fa.name), instant(fa.uploadedAt), 'marque', d.id);
        if (!f) continue;
        const kind = fa.kind === 'charte' ? 'charte' : fa.kind === 'pack' ? 'packaging' : 'photo';
        liensMedia.push({ asset: media(f, kind, txt(fa.name) ?? `${d.id} — fichier ${i + 1}`, bid), type: 'brand', entite: bid, role: kind === 'packaging' ? 'packaging' : 'galerie', ordre: i });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. Fournisseurs (code = identifiant V1) + organisation « fournisseur » + contacts
  // -------------------------------------------------------------------------
  const fournisseurs = new Map<string, { id: string; incoterm: string; devise: string }>();
  const orgFournisseur = new Map<string, string>();
  {
    const c = compte('fournisseurs');
    const cc = compte('contacts_fournisseurs');
    const co = compte('organisations_fournisseurs');
    const ex = (await t.query<{ id: string; code: string; v1_id: string | null; incoterm: string | null; currency: string }>('select id, code, v1_id, incoterm, currency from suppliers')).rows;
    const parV1 = new Map(ex.filter((x) => x.v1_id).map((x) => [x.v1_id as string, x]));
    const parCode = new Map(ex.map((x) => [x.code, x]));
    const orgs = new Map((await t.query<{ id: string; supplier_id: string }>('select id, supplier_id from organizations where supplier_id is not null')).rows.map((x) => [x.supplier_id, x.id]));
    const lignes: unknown[][] = [];
    const contacts: unknown[][] = [];
    const lignesOrgs: unknown[][] = [];
    for (const d of col('suppliers')) {
      c.v1++;
      const x = fusion('suppliers', d);
      const termes = obj(x.terms);
      const deja = parV1.get(d.id) ?? parCode.get(d.id);
      let sid: string;
      if (deja) {
        sid = deja.id;
        fournisseurs.set(d.id, { id: sid, incoterm: deja.incoterm ?? 'FOB', devise: deja.currency });
        c.deja_presents++;
        if (!parV1.has(d.id)) signaler({ type: 'rapprochement_par_code', objet: 'fournisseur', cle: d.id, detail: 'Fournisseur V2 existant de même code (non issu de la V1) : réutilisé.' });
      } else {
        sid = randomUUID();
        const pays = paysIso(x.country);
        if (!pays) signaler({ type: 'pays_non_reconnu', objet: 'fournisseur', cle: d.id, detail: `Pays V1 « ${txt(x.country) ?? '(vide)'} » non reconnu : pays laissé vide.` });
        const devise = txt(termes.currency);
        if (!devise) signaler({ type: 'devise_absente', objet: 'fournisseur', cle: d.id, detail: 'Devise absente en V1 : USD (valeur par défaut V2).' });
        // Règle V1 : sans incoterm saisi, les offres et commandes sont FOB
        const incoterm = txt(x.incoterm) ?? 'FOB';
        const acompte = nombre(termes.depositPct);
        const jours = entier(termes.balanceDays);
        const conditions = [acompte !== null ? `Acompte ${acompte} % à la commande` : null, jours !== null ? `solde ${jours} jours après le départ (copie du BL)` : null].filter(Boolean).join(', ') || null;
        const port = txt(x.port);
        lignes.push([sid, d.id, txt(x.name) ?? d.id, pays, txt(x.city), devise ?? 'USD', incoterm, conditions, x.active === false ? 'suspendu' : 'actif', port ? `Port de chargement (V1) : ${port}` : null, d.id]);
        fournisseurs.set(d.id, { id: sid, incoterm, devise: devise ?? 'USD' });
        c.inseres++;
        // Contacts : la liste « contacts » (le premier = principal), sinon le contact unique
        const liste = tab(x.contacts).length ? tab(x.contacts) : estObjet(x.contact) ? [x.contact] : [];
        for (const [i, ct] of liste.entries()) {
          const k = obj(ct);
          const nom = txt(k.name) ?? txt(k.email) ?? txt(k.phone);
          if (!nom && !txt(k.wechat)) continue; // fiche contact V1 vide : rien à reprendre
          cc.v1++;
          if (!nom) {
            cc.non_migres++;
            signaler({ type: 'contact_sans_nom', objet: 'fournisseur', cle: d.id, detail: 'Contact sans nom, e-mail ni téléphone : non repris.' });
            continue;
          }
          contacts.push([sid, nom, txt(k.role), txt(k.email), txt(k.phone), txt(k.wechat), i === 0]);
          cc.inseres++;
        }
      }
      if (!orgs.has(sid)) {
        const oid = randomUUID();
        lignesOrgs.push([oid, 'fournisseur', txt(x.name) ?? d.id, paysIso(x.country), sid]);
        orgs.set(sid, oid);
        co.inseres++;
      } else co.deja_presents++;
      co.v1++;
      orgFournisseur.set(d.id, orgs.get(sid) as string);
    }
    await inserer(t, 'suppliers', ['id', 'code', 'name', 'country', 'city', 'currency', 'incoterm', 'payment_terms', 'status', 'notes', 'v1_id'], lignes);
    await inserer(t, 'supplier_contacts', ['supplier_id', 'name', 'role', 'email', 'phone', 'wechat', 'is_main'], contacts);
    await inserer(t, 'organizations', ['id', 'kind', 'name', 'country', 'supplier_id'], lignesOrgs);
    // Logo du fournisseur (portail) → DAM
    for (const d of col('suppliers')) {
      const x = fusion('suppliers', d);
      const logo = obj(x.logo);
      const cle = txt(logo.fileId);
      const f = fournisseurs.get(d.id);
      if (!cle || !f) continue;
      const fid = fichier(cle, txt(logo.mime), null, null, 'fournisseur', d.id);
      if (fid) liensMedia.push({ asset: media(fid, 'logo', `Logo ${txt(x.name) ?? d.id}`, null), type: 'supplier', entite: f.id, role: 'principale', ordre: 0 });
    }
  }
  const fournisseurInconnu = (objet: TypeObjet, cle: string, v: unknown) => {
    r.fournisseurs_manquants.push({ objet, cle, fournisseur_v1: txt(v) ?? '(vide)' });
  };

  // -------------------------------------------------------------------------
  // 4. Transitaires (V1 : liste fermée « Logfret », « Kuehne + Nagel » ; « Vente FOB » n'en est pas un)
  // -------------------------------------------------------------------------
  const transitaires = new Map<string, { id: string; org: string }>();
  {
    const c = compte('transitaires');
    const noms = new Set<string>();
    for (const d of col('containers')) if (txt(d.data.forwarder)) noms.add(txt(d.data.forwarder) as string);
    for (const d of col('proformas')) if (txt(obj(d.data.booking).forwarder)) noms.add(txt(obj(d.data.booking).forwarder) as string);
    for (const d of col('users')) if (txt(d.data.forwarder)) noms.add(txt(d.data.forwarder) as string);
    for (const m of membresBruts) if (txt(obj(m).forwarder)) noms.add(txt(obj(m).forwarder) as string);
    noms.delete('Vente FOB');
    const ex = new Map((await t.query<{ id: string; code: string }>('select id, code from forwarders')).rows.map((x) => [x.code, x.id]));
    const orgs = new Map((await t.query<{ id: string; forwarder_id: string }>('select id, forwarder_id from organizations where forwarder_id is not null')).rows.map((x) => [x.forwarder_id, x.id]));
    const lignes: unknown[][] = [];
    const lignesOrgs: unknown[][] = [];
    for (const nom of [...noms].sort()) {
      c.v1++;
      const code = slug(nom);
      let id = ex.get(code);
      if (id) c.deja_presents++;
      else {
        id = randomUUID();
        lignes.push([id, code, nom]);
        c.inseres++;
      }
      let org = orgs.get(id);
      if (!org) {
        org = randomUUID();
        lignesOrgs.push([org, 'transitaire', nom, id]);
      }
      transitaires.set(nom, { id, org });
    }
    await inserer(t, 'forwarders', ['id', 'code', 'name'], lignes);
    await inserer(t, 'organizations', ['id', 'kind', 'name', 'forwarder_id'], lignesOrgs);
  }

  // -------------------------------------------------------------------------
  // 5. Utilisateurs : comptes V2 INACTIFS, rôle proposé (à valider), aucun secret repris
  // -------------------------------------------------------------------------
  const designers = new Map<string, string>(); // nom de designer V1 → compte V2
  {
    const c = compte('utilisateurs');
    const membres = membresBruts.map(obj);
    const ex = new Map((await t.query<{ id: string; email: string }>('select id, lower(email) as email from users')).rows.map((x) => [x.email, x.id]));
    const lignes: unknown[][] = [];
    const roles: unknown[][] = [];
    const vus = new Set<string>();
    // Droits V1 en plus du rôle (extraPerms) et accès temporaire V1 (tempRole) → exceptions de droit V2
    const exceptions = new Map<string, unknown[]>();
    const aujourdhui = options.aujourdhui ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    const exceptionsV1 = (id: string, roleV1: string, x: Objet, cleV1: string): string[] => {
      const notes: string[] = [];
      if (!(roleV1 in V1_ROLE_DEFS) || V1_ROLE_DEFS[roleV1 as V1Role].portal) return notes;
      const base = new Set(ROLE_PERMISSIONS[roleV1] ?? []);
      for (const perm of tab(x.extraPerms).map(txt).filter((v): v is string => !!v)) {
        const v2 = v2PermsOfV1Perm(perm).filter((c) => !base.has(c));
        for (const c of v2) exceptions.set(`${id}|${c}`, [id, c, true, null, `Droit V1 en plus du rôle : ${perm}`]);
        notes.push(v2.length ? `droit V1 en plus « ${perm} » → ${v2.join(', ')}` : `droit V1 en plus « ${perm} » : déjà compris dans le rôle`);
        if (!v2PermsOfV1Perm(perm).length) signaler({ type: 'droit_v1_inconnu', objet: 'utilisateur', cle: cleV1, detail: `Droit V1 en plus « ${perm} » sans équivalent : non repris.` });
      }
      const tr = estObjet(x.tempRole) ? x.tempRole : null;
      const roleTemp = txt(tr?.role);
      const until = txt(tr?.until);
      if (tr && roleTemp && until) {
        const expire = v1TempAccessExpiry(until);
        if (!(roleTemp in V1_ROLE_DEFS) || V1_ROLE_DEFS[roleTemp as V1Role].portal || !expire) {
          signaler({ type: 'acces_temporaire_invalide', objet: 'utilisateur', cle: cleV1, detail: `Accès temporaire V1 « ${roleTemp} » jusqu’au ${until} : non reconnu, non repris.` });
        } else if (!accesTemporaireValable(until, aujourdhui)) {
          notes.push(`accès temporaire « ${V1_ROLE_DEFS[roleTemp as V1Role].label} » terminé le ${until} : non repris`);
        } else {
          const par = [txt(tr.by) ? `donné par ${txt(tr.by)}` : null, txt(tr.at) ? `le ${(txt(tr.at) as string).slice(0, 10)}` : null].filter(Boolean).join(' ');
          const motif = `Accès temporaire V1 « ${V1_ROLE_DEFS[roleTemp as V1Role].label} » jusqu’au ${until} inclus (heure de Paris)${par ? `, ${par}` : ''}`;
          const v2 = v2PermsOfV1Role(roleTemp as V1Role, ROLE_PERMISSIONS.pilote ?? []).filter((c) => !base.has(c) && !exceptions.has(`${id}|${c}`));
          for (const c of v2) exceptions.set(`${id}|${c}`, [id, c, true, expire, motif]);
          notes.push(`${motif} → ${v2.length} droit(s) temporaire(s)`);
        }
      }
      return notes;
    };
    const utilisateurs = col('users').filter((d) => d.data.kind !== 'cart' && !d.id.startsWith('CART-'));
    const paniers = col('users').length - utilisateurs.length;
    if (paniers) r.non_migre.push({ donnee: 'Paniers fournisseurs (documents « CART-… » de la collection users)', nombre: paniers, raison: 'Ce ne sont pas des comptes ; pas de table de panier en V2.', proposition: 'Repartir des besoins en cours dans un projet de sourcing.' });
    for (const d of utilisateurs) {
      c.v1++;
      const x = fusion('users', d);
      const m = membres.find((k) => k.app_user_id === d.id);
      const roleV1 = txt(m?.role) ?? txt(x.role) ?? '';
      if (m && txt(x.role) && m.role !== x.role)
        signaler({ type: 'role_divergent', objet: 'utilisateur', cle: d.id, detail: `Rôle du compte V1 (${txt(m.role)}) différent de la fiche utilisateur (${txt(x.role)}) : rôle du compte retenu.` });
      const p = roleV2(roleV1);
      const ligne: RoleUtilisateur = {
        utilisateur_v1: d.id,
        role_v1: roleV1,
        roles_v2: p.roles,
        statut: 'validé par la direction',
        justification: p.justification,
        actif_v1: typeof (m?.active ?? x.active) === 'boolean' ? ((m?.active ?? x.active) as boolean) : null,
        compte_membre_v1: !!m,
        compte_v2: 'non_cree',
      };
      r.roles.push(ligne);
      const email = txt(x.email);
      if (!email) {
        ligne.motif = 'Pas d’adresse e-mail en V1 : compte V2 non créé.';
        c.non_migres++;
        signaler({ type: 'utilisateur_sans_email', objet: 'utilisateur', cle: d.id, detail: ligne.motif });
        continue;
      }
      const cle = email.toLowerCase();
      const deja = ex.get(cle);
      if (deja || vus.has(cle)) {
        ligne.compte_v2 = 'deja_present';
        c.deja_presents++;
        if (deja && txt(x.designerName)) designers.set(txt(x.designerName) as string, deja);
        continue;
      }
      // Organisation : fournisseur → son organisation ; transitaire → la sienne ; sinon JONAS
      let org = orgJonas;
      if (roleV1 === 'fournisseur') {
        const sup = txt(m?.supplier_id) ?? txt(x.supplierId);
        const o = sup ? orgFournisseur.get(sup) : undefined;
        if (!o) {
          ligne.motif = `Fournisseur du compte inconnu (« ${sup ?? '(vide)'} ») : compte V2 non créé.`;
          c.non_migres++;
          fournisseurInconnu('utilisateur', d.id, sup);
          continue;
        }
        org = o;
      } else if (roleV1 === 'transitaire') {
        const f = txt(m?.forwarder) ?? txt(x.forwarder);
        const o = f ? transitaires.get(f)?.org : undefined;
        if (!o) {
          ligne.motif = `Transitaire du compte inconnu (« ${f ?? '(vide)'} ») : compte V2 non créé.`;
          c.non_migres++;
          continue;
        }
        org = o;
      }
      const id = randomUUID();
      lignes.push([id, email, txt(x.name) ?? d.id, org, txt(x.title), false]);
      for (const role of p.roles) roles.push([id, role]);
      ligne.exceptions = exceptionsV1(id, roleV1, x, d.id);
      ex.set(cle, id);
      vus.add(cle);
      if (txt(x.designerName)) designers.set(txt(x.designerName) as string, id);
      ligne.compte_v2 = 'cree_inactif';
      c.inseres++;
    }
    for (const m of membres) {
      if (!utilisateurs.some((d) => d.id === m.app_user_id)) {
        c.v1++;
        c.non_migres++;
        r.roles.push({
          utilisateur_v1: txt(m.app_user_id) ?? '(inconnu)',
          role_v1: txt(m.role) ?? '',
          roles_v2: roleV2(txt(m.role) ?? '').roles,
          statut: 'validé par la direction',
          justification: roleV2(txt(m.role) ?? '').justification,
          actif_v1: typeof m.active === 'boolean' ? m.active : null,
          compte_membre_v1: true,
          compte_v2: 'non_cree',
          motif: 'Compte V1 sans fiche utilisateur (pas d’e-mail) : compte V2 non créé.',
        });
      }
    }
    await inserer(t, 'users', ['id', 'email', 'display_name', 'org_id', 'title', 'is_active'], lignes);
    await inserer(t, 'user_roles', ['user_id', 'role_code'], roles, 'on conflict do nothing');
    await inserer(t, 'user_permission_overrides', ['user_id', 'permission_code', 'granted', 'expires_at', 'reason'], [...exceptions.values()], 'on conflict do nothing');
  }

  // -------------------------------------------------------------------------
  // 6. Articles (hors offres de prix) : fiche, classification, fournisseur, conditionnements, photos
  // -------------------------------------------------------------------------
  const tousProduits = col('products');
  const docsArticles = tousProduits.filter((d) => obj(d.data).kind !== 'quotation');
  const docsOffres = tousProduits.filter((d) => obj(d.data).kind === 'quotation');
  const articles = new Map<string, { id: string; ref: string; nouveau: boolean; marque: string | null; fournisseur: string | null; data: Objet; majV1: string | null }>();
  {
    const c = compte('articles');
    const ex = (await t.query<{ id: string; v1_id: string | null; ref: string | null }>('select id, v1_id, ref from products')).rows;
    const parV1 = new Map(ex.filter((x) => x.v1_id).map((x) => [x.v1_id as string, x.id]));
    const refsPrises = new Map(ex.filter((x) => x.ref).map((x) => [x.ref as string, x.v1_id ?? '(V2)']));
    const lignes: unknown[][] = [];
    const lignesPs: unknown[][] = [];
    const lignesCond: unknown[][] = [];
    const lignesTrad: unknown[][] = [];
    const cPs = compte('articles_fournisseurs');
    const cCond = compte('conditionnements');
    const cTrad = compte('traductions');

    // Contrôles de doublons sur l'ensemble des articles V1 (signalés, jamais corrigés)
    const parEan = new Map<string, string[]>();
    const parRef = new Map<string, string[]>();
    for (const d of docsArticles) {
      const x = obj(d.data);
      const ean = txt(x.ean);
      const ref = txt(x.ref);
      if (ean) parEan.set(ean, [...(parEan.get(ean) ?? []), ref ?? d.id]);
      if (ref) parRef.set(ref, [...(parRef.get(ref) ?? []), d.id]);
    }
    for (const [ean, refs] of parEan) if (refs.length > 1) r.doublons.ean.push({ ean, refs });
    for (const [ref, ids] of parRef) if (ids.length > 1) r.doublons.ref.push({ ref, articles_v1: ids });

    for (const d of docsArticles) {
      c.v1++;
      const x = fusion('products', d);
      const ref = txt(x.ref);
      const lib = ref ?? d.id;
      const sup = txt(x.supplierId);
      const f = sup ? fournisseurs.get(sup) : undefined;
      const marque = txt(x.brandId);
      const bid = marque ? (marques.get(marque) ?? null) : null;
      if (marque && !bid) signaler({ type: 'marque_inconnue', objet: 'article', cle: lib, detail: `Marque V1 « ${marque} » absente des marques : article sans marque.` });
      if (!f) fournisseurInconnu('article', lib, sup);

      // Contrôles qualité (faits à chaque exécution, que l'article soit nouveau ou déjà repris)
      // EAN : contrôlé et signalé, repris tel quel
      const ean = txt(x.ean);
      if (!ean) r.articles_sans_ean.push(lib);
      else {
        const motif = controleGtin(ean);
        if (motif) r.ean_invalides.push({ ref: lib, ean, motif });
      }
      // Classification : nœud existant le plus précis, jamais inventé
      const valeurs = {
        rayon: txt(x.rayon) ?? undefined,
        famille: txt(x.famille) ?? undefined,
        sousFamille: txt(x.sousFamille) ?? undefined,
        sousSousFamille: txt(x.sousSousFamille) ?? undefined,
      };
      const res = resolveV1Path(classif, valeurs);
      r.articles_classification[res.status]++;
      const noeud = res.path ? (noeuds.get(res.path) ?? null) : null;
      if (res.status !== 'complet') r.articles_classification.non_complets.push({ ref: lib, article_v1: d.id, statut: res.status, chemin_retenu: res.path, valeurs_v1: valeurs });

      const deja = parV1.get(d.id);
      if (deja) {
        articles.set(d.id, { id: deja, ref: lib, nouveau: false, marque: bid, fournisseur: f?.id ?? null, data: x, majV1: d.updated_at ?? null });
        c.deja_presents++;
        continue;
      }
      // Référence : unique en V2 ; un doublon est repris sans référence (et signalé), jamais renommé
      let refV2 = ref;
      if (ref && refsPrises.has(ref)) {
        signaler({ type: 'ref_deja_utilisee', objet: 'article', cle: ref, detail: `Référence déjà portée par l’article V1 « ${refsPrises.get(ref)} » : article V1 « ${d.id} » repris SANS référence, à arbitrer.` });
        refV2 = null;
      }
      if (refV2) refsPrises.set(refV2, d.id);

      const v1Classif: Objet = {};
      for (const k of ['univers', 'rayon', 'famille', 'sousFamille', 'sousSousFamille'] as const) if (x[k] !== undefined) v1Classif[k] = x[k];

      const reappro = txt(x.reappro);
      if (reappro && !reappros.has(reappro)) signaler({ type: 'reappro_inconnu', objet: 'article', cle: lib, detail: `Type de réappro « ${reappro} » absent de la codification : non repris.` });

      // Douane (données réservées) : code SH, droits, antidumping
      const douane = obj(x.customs);
      const pct = (v: unknown, quoi: string) => {
        const n = nombre(v);
        if (n === null) return null;
        if (n < 0 || n >= 1000) {
          signaler({ type: 'valeur_hors_limites', objet: 'article', cle: lib, detail: `${quoi} hors limites : non repris.` });
          return null;
        }
        return n;
      };
      const etape = entier(x.devStage);
      if (x.devStage !== undefined && (etape === null || etape < 0 || etape > 32767)) signaler({ type: 'valeur_invalide', objet: 'article', cle: lib, detail: 'Étape de développement V1 invalide : 0 retenu.' });
      const statut = x.developed === true ? 'actif' : 'developpement';
      incr(r.correspondances_statuts.articles, `${x.developed === true ? 'développé' : 'non développé'} → ${statut}`);
      const qteCible = entier(x.targetQty);
      const desc = obj(x.description);
      const designer = txt(obj(x.pack).designer);

      const id = randomUUID();
      lignes.push([
        id, refV2, ean, txt(x.oldRef), txt(x.name) ?? '', txt(desc.fr), txt(desc.en), bid, noeud,
        txt(x.univers), txt(x.collection), txt(x.saison), txt(x.gamme), reappro && reappros.has(reappro) ? reappro : null,
        txt(x.gender), txt(x.material), txt(x.sizes), txt(x.color), txt(x.pantone), txt(x.colorHex),
        txt(douane.hs), pct(douane.duty, 'Droit de douane'), pct(douane.antidumping, 'Droit antidumping'),
        statut, etape !== null && etape >= 0 && etape <= 32767 ? etape : 0, qteCible !== null && qteCible >= 0 ? qteCible : null,
        designer ? (designers.get(designer) ?? null) : null, JSON.stringify(v1Classif), d.id,
      ]);
      articles.set(d.id, { id, ref: lib, nouveau: true, marque: bid, fournisseur: f?.id ?? null, data: x, majV1: d.updated_at ?? null });
      c.inseres++;

      if (sup) cPs.v1++;
      if (f) {
        lignesPs.push([id, f.id, txt(x.supplierRef), true]);
        cPs.inseres++;
      } else if (sup) cPs.non_migres++;
      // Conditionnements : carton « master » (PCB, dimensions cm, poids brut) et « unité » (poids net)
      const pcb = positif(x.pcb);
      const [l, w, h, kg] = [positif(x.cartonL), positif(x.cartonW), positif(x.cartonH), positif(x.cartonKg)];
      if (pcb || l || w || h || kg) {
        cCond.v1++;
        lignesCond.push([id, 'master', l, w, h, kg, null, pcb !== null && Number.isInteger(pcb) ? pcb : null]);
        cCond.inseres++;
      }
      const poids = positif(x.weight);
      if (poids) {
        cCond.v1++;
        lignesCond.push([id, 'unite', null, null, null, null, poids, 1]);
        cCond.inseres++;
      }
      // Désignations traduites des packs (créées par l'IA en V1) → traductions « ia » / « a_valider » si corrigées
      const des = obj(x.designations);
      if (des.status === 'done') {
        const corrigees = new Set(tab(des.edited).map(String));
        for (const [lang, texte] of Object.entries(obj(des.texts))) {
          if (!txt(texte)) continue;
          cTrad.v1++;
          lignesTrad.push(['product', id, 'designation', lang, texte, corrigees.has(lang) ? 'a_valider' : 'ia']);
          cTrad.inseres++;
        }
      }
    }
    await inserer(t, 'products', [
      'id', 'ref', 'ean', 'tci_ref', 'name', 'description_fr', 'description_en', 'brand_id', 'classification_id',
      'univers', 'collection', 'saison', 'gamme', 'reappro', 'gender', 'material', 'sizes', 'color', 'pantone', 'color_hex',
      'hs_code', 'duty_pct', 'antidumping_pct', 'status', 'dev_stage', 'target_qty', 'designer_id', 'v1_classification', 'v1_id',
    ], lignes);
    await inserer(t, 'product_suppliers', ['product_id', 'supplier_id', 'supplier_ref', 'is_main'], lignesPs, 'on conflict do nothing');
    await inserer(t, 'packaging_levels', ['product_id', 'level', 'length_cm', 'width_cm', 'height_cm', 'gross_kg', 'net_kg', 'units_per'], lignesCond, 'on conflict do nothing');
    await inserer(t, 'translations', ['entity_type', 'entity_id', 'field', 'lang', 'text', 'status'], lignesTrad, 'on conflict do nothing');

    // Photos (principale + galerie) → fichiers + médias DAM + liens vers l'article
    for (const a of articles.values()) {
      if (!a.nouveau) continue;
      const photos: { p: Objet; role: string }[] = [];
      if (estObjet(a.data.photo)) photos.push({ p: a.data.photo, role: 'principale' });
      for (const p of tab(a.data.photos)) if (estObjet(p)) photos.push({ p, role: 'galerie' });
      for (const [i, { p, role }] of photos.entries()) {
        const cle = txt(p.fileId);
        if (!cle) continue;
        const fid = fichier(cle, txt(p.mime), null, null, 'article', a.ref);
        if (!fid) continue;
        const kind = TYPE_MEDIA_VISUEL[txt(p.kind) ?? ''] ?? 'photo';
        const asset = media(fid, kind, `${a.ref} — ${role === 'principale' ? 'photo principale' : `photo ${i}`}`, a.marque);
        liensMedia.push({ asset, type: 'product', entite: a.id, role, ordre: i });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7. Offres de prix V1 (products kind « quotation ») → offers (jamais mêlées aux articles)
  // -------------------------------------------------------------------------
  {
    const c = compte('offres');
    const ex = new Set((await t.query<{ v1_id: string }>('select v1_id from offers where v1_id is not null')).rows.map((x) => x.v1_id));
    const lignes: unknown[][] = [];
    for (const d of docsOffres) {
      c.v1++;
      const x = fusion('products', d);
      if (ex.has(d.id)) {
        c.deja_presents++;
        continue;
      }
      const sup = txt(x.supplierId);
      const f = sup ? fournisseurs.get(sup) : undefined;
      if (!f) {
        c.non_migres++;
        fournisseurInconnu('offre', d.id, sup);
        continue;
      }
      const pid = txt(x.productId);
      const src = txt(x.sourceProductId);
      if (pid && !articles.has(pid)) signaler({ type: 'offre_article_inconnu', objet: 'offre', cle: d.id, detail: `Article créé à l’acceptation (« ${pid} ») absent des articles V1.` });
      const produit = (pid && articles.get(pid)?.id) || (src && articles.get(src)?.id) || null;
      const statutV1 = txt(x.status) ?? '';
      const statut = STATUT_OFFRE[statutV1];
      if (!statut) signaler({ type: 'statut_inconnu', objet: 'offre', cle: d.id, detail: `Statut V1 « ${statutV1} » inconnu : « reçue » retenu.` });
      incr(r.correspondances_statuts.offres, `${statutV1} → ${statut ?? 'recue'}`);
      const prix = nombre(x.price);
      lignes.push([randomUUID(), f.id, produit, txt(x.name), prix !== null && prix >= 0 ? prix : null, txt(x.currency) ?? f.devise, f.incoterm, statut ?? 'recue', JSON.stringify(tab(x.rounds)), d.id, instant(x.createdAt) ?? new Date().toISOString()]);
      c.inseres++;
    }
    await inserer(t, 'offers', ['id', 'supplier_id', 'product_id', 'designation', 'price', 'currency', 'incoterm', 'status', 'rounds', 'v1_id', 'created_at'], lignes);
  }

  // -------------------------------------------------------------------------
  // 8. Proformas → commandes, lignes, paiements réellement payés, documents (GED)
  // -------------------------------------------------------------------------
  const commandes = new Map<string, { id: string; nouveau: boolean; fournisseur: string }>();
  const lignesCommande = new Map<string, string>(); // « commande V1|article V1 » → ligne V2
  {
    const c = compte('commandes');
    const cl = compte('lignes_commande');
    const cp = compte('paiements');
    const ex = new Map((await t.query<{ id: string; v1_id: string; supplier_id: string }>('select id, v1_id, supplier_id from purchase_orders where v1_id is not null')).rows.map((x) => [x.v1_id, x]));
    const parCode = new Map((await t.query<{ id: string; code: string; supplier_id: string }>('select id, code, supplier_id from purchase_orders')).rows.map((x) => [x.code, x]));
    for (const x of (
      await t.query<{ id: string; ov1: string; pv1: string }>(
        'select l.id, o.v1_id as ov1, p.v1_id as pv1 from order_lines l join purchase_orders o on o.id = l.order_id join products p on p.id = l.product_id where o.v1_id is not null and p.v1_id is not null order by l.sort_order',
      )
    ).rows) {
      const k = `${x.ov1}|${x.pv1}`;
      if (!lignesCommande.has(k)) lignesCommande.set(k, x.id);
    }
    const lignes: unknown[][] = [];
    const lignesL: unknown[][] = [];
    const lignesP: unknown[][] = [];
    const racines: { id: string; racine: string; cle: string }[] = [];
    for (const d of col('proformas')) {
      c.v1++;
      const x = fusion('proformas', d);
      const deja = ex.get(d.id) ?? parCode.get(d.id);
      if (deja) {
        commandes.set(d.id, { id: deja.id, nouveau: false, fournisseur: deja.supplier_id });
        c.deja_presents++;
        // Contrôle des lignes orphelines refait à chaque exécution
        for (const lv of tab(x.lines)) {
          const art = txt(obj(lv).productId);
          cl.v1++;
          if (art && articles.has(art)) cl.deja_presents++;
          else r.lignes_orphelines.push({ commande: d.id, article_v1: art ?? '(vide)', motif: 'Article absent de la sauvegarde V1 : ligne non reprise.' });
        }
        continue;
      }
      const sup = txt(x.supplierId);
      const f = sup ? fournisseurs.get(sup) : undefined;
      if (!f) {
        c.non_migres++;
        fournisseurInconnu('commande', d.id, sup);
        cl.v1 += tab(x.lines).length;
        cl.non_migres += tab(x.lines).length;
        continue;
      }
      const statutV1 = txt(x.status) ?? '';
      const annulee = estObjet(x.cancelled) && present(x.cancelled);
      let statut = annulee ? 'annule' : STATUT_COMMANDE[statutV1];
      if (!statut) {
        signaler({ type: 'statut_inconnu', objet: 'commande', cle: d.id, detail: `Statut V1 « ${statutV1} » inconnu : « brouillon » retenu.` });
        statut = 'brouillon';
      }
      if (!annulee && statutV1 === 'a_signer' && obj(x.order).draft === true) statut = 'brouillon';
      incr(r.correspondances_statuts.commandes, `${statutV1}${annulee ? ' (annulée)' : ''} → ${statut}`);
      for (const [champ, v] of [['date', x.date], ['etd', x.etd], ['eta', x.eta], ['balanceDue', x.balanceDue]] as const)
        if (present(v) && !jour(v)) signaler({ type: 'date_invalide', objet: 'commande', cle: d.id, detail: `Date « ${champ} » invalide : non reprise.` });
      const versions = tab(x.versions).map(obj);
      const signee = versions.filter((v) => estObjet(v.signature)).sort((a, b) => (entier(b.version) ?? 0) - (entier(a.version) ?? 0))[0];
      const acompte = nombre(x.depositPct);
      const montantAcompte = nombre(x.depositAmount);
      const jours = entier(x.balanceDays);
      const id = randomUUID();
      const cancelled = obj(x.cancelled);
      lignes.push([
        id, d.id, f.id, entiteJonas, txt(x.title), txt(x.currency) ?? 'EUR', f.incoterm, statut,
        txt(x.poNumber), txt(x.piNumber), txt(x.supplierOrder), txt(x.tciOrder), jour(x.date), jour(x.etd), jour(x.eta),
        acompte !== null && acompte >= 0 && acompte < 1000 ? acompte : null, montantAcompte !== null && montantAcompte >= 0 ? arrondi2(montantAcompte) : null,
        jours !== null ? `Solde ${jours} jours après le départ (copie du BL)` : null,
        statutV1 || null, d.id, signee ? instant(obj(signee.signature).at) : null,
        annulee ? instant(cancelled.at) : null, annulee ? (txt(cancelled.reason) ?? 'Annulée en V1') : null, instant(obj(x.order).at) ?? new Date().toISOString(),
      ]);
      commandes.set(d.id, { id, nouveau: true, fournisseur: f.id });
      c.inseres++;
      const split = obj(x.split);
      if (txt(split.root) && txt(split.root) !== d.id) racines.push({ id, racine: txt(split.root) as string, cle: d.id });
      if (txt(split.root) && txt(split.root) === d.id) racines.push({ id, racine: d.id, cle: d.id });

      // Lignes : uniquement vers un article connu (aucun article inventé)
      let total = 0;
      for (const [i, lv] of tab(x.lines).entries()) {
        const l = obj(lv);
        cl.v1++;
        const q = entier(l.qty);
        const pu = nombre(l.price);
        if (q !== null && pu !== null) total += q * pu;
        const art = txt(l.productId);
        const a = art ? articles.get(art) : undefined;
        if (!a) {
          r.lignes_orphelines.push({ commande: d.id, article_v1: art ?? '(vide)', motif: 'Article absent de la sauvegarde V1 : ligne non reprise.' });
          cl.non_migres++;
          continue;
        }
        if (q === null || q < 0) {
          signaler({ type: 'quantite_invalide', objet: 'commande', cle: d.id, detail: `Ligne ${a.ref} : quantité invalide, ligne non reprise.` });
          cl.non_migres++;
          continue;
        }
        const lid = randomUUID();
        lignesL.push([lid, id, a.id, q, pu !== null && pu >= 0 ? pu : null, nombre(l.cbm), i]);
        if (!lignesCommande.has(`${d.id}|${art}`)) lignesCommande.set(`${d.id}|${art}`, lid);
        else signaler({ type: 'article_en_double', objet: 'commande', cle: d.id, detail: `Article ${a.ref} présent sur plusieurs lignes : les affectations conteneur vont à la première.` });
        cl.inseres++;
      }

      // Paiements : seulement ce qui est réellement payé (règlements datés, ou acompte / solde marqués payés)
      const devise = txt(x.currency) ?? 'EUR';
      const reglements = tab(x.payments).map(obj);
      if (reglements.length) {
        for (const p of reglements) {
          const m = positif(p.amount);
          if (!m) {
            r.paiements.montant_nul_ignore++;
            continue;
          }
          const date = jour(p.date);
          if (!date) r.paiements.sans_date_de_paiement++;
          lignesP.push([id, p.kind === 'balance' ? 'solde' : 'acompte', arrondi2(m), devise, null, 'paye', date ? instant(date) : null, 'Reprise V1 : règlement enregistré en V1.']);
          r.paiements.reglements_detailles++;
          cp.inseres++;
        }
      } else {
        const acompteCalc = montantAcompte !== null && montantAcompte > 0 ? montantAcompte : acompte !== null ? (total * acompte) / 100 : 0;
        if (x.depositPaid === true) {
          if (acompteCalc > 0) {
            lignesP.push([id, 'acompte', arrondi2(acompteCalc), devise, null, 'paye', null, montantAcompte ? 'Reprise V1 : acompte marqué payé (montant négocié V1) ; date de paiement non enregistrée en V1.' : 'Reprise V1 : acompte marqué payé ; montant recalculé (pourcentage × total des lignes V1) ; date de paiement non enregistrée en V1.']);
            r.paiements.acomptes_crees++;
            if (!montantAcompte) r.paiements.montants_calcules++;
            r.paiements.sans_date_de_paiement++;
            cp.inseres++;
          } else {
            r.paiements.montant_nul_ignore++;
            signaler({ type: 'paiement_montant_nul', objet: 'commande', cle: d.id, detail: 'Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé.' });
          }
        }
        if (x.balancePaid === true) {
          const solde = total - acompteCalc;
          if (solde > 0) {
            lignesP.push([id, 'solde', arrondi2(solde), devise, jour(x.balanceDue), 'paye', null, 'Reprise V1 : solde marqué payé ; montant recalculé (total des lignes V1 − acompte) ; date de paiement non enregistrée en V1.']);
            r.paiements.soldes_crees++;
            r.paiements.montants_calcules++;
            r.paiements.sans_date_de_paiement++;
            cp.inseres++;
          } else {
            r.paiements.montant_nul_ignore++;
            signaler({ type: 'paiement_montant_nul', objet: 'commande', cle: d.id, detail: 'Solde marqué payé mais montant restant nul : aucun paiement créé.' });
          }
        }
      }

      // GED : versions de la proforma du fournisseur (une version = un fichier, la version signée est figée)
      const STATUT_DOC: Record<string, string> = { signee: 'valide', a_signer: 'en_validation', refusee: 'refuse', annulee: 'archive', remplacee: 'archive' };
      const vers: { fichier: string; version: number; note: string; verrouille: boolean; quand: string | null }[] = [];
      for (const v of versions) {
        const cle = txt(v.fileId);
        if (!cle) continue;
        const fid = fichier(cle, txt(v.type), txt(v.name), instant(v.uploadedAt), 'commande', d.id);
        if (!fid) continue;
        vers.push({ fichier: fid, version: entier(v.version) ?? vers.length + 1, note: `Reprise V1 : proforma ${txt(v.status) ?? ''}${txt(v.reason) ? ` — ${txt(v.reason)}` : ''}`.trim(), verrouille: v.status === 'signee', quand: instant(v.uploadedAt) });
      }
      const derniere = versions.sort((a, b) => (entier(b.version) ?? 0) - (entier(a.version) ?? 0))[0];
      documentGed({ titre: `Proforma fournisseur ${d.id}`, type: 'proforma', statut: STATUT_DOC[txt(derniere?.status) ?? ''] ?? 'brouillon', date: jour(x.date), fournisseur: f.id, quand: instant(derniere?.uploadedAt) }, vers, [{ type: 'order', id }], versions.filter((v) => txt(v.fileId)).length);
      const autres: { f: Objet; titre: string; type: string }[] = [
        ...tab(x.sourceFiles).map((sf) => ({ f: obj(sf), titre: `Fichier source fournisseur ${d.id}`, type: 'proforma' })),
        ...(estObjet(obj(x.order).file) ? [{ f: obj(obj(x.order).file), titre: `Bon de commande ${d.id}`, type: 'bon_commande' }] : []),
        ...(estObjet(x.depositProof) ? [{ f: obj(x.depositProof), titre: `Justificatif d'acompte ${d.id}`, type: 'justificatif_paiement' }] : []),
        ...(estObjet(x.balanceProof) ? [{ f: obj(x.balanceProof), titre: `Justificatif de solde ${d.id}`, type: 'justificatif_paiement' }] : []),
      ];
      for (const a of autres) {
        const cle = txt(a.f.fileId);
        if (!cle) continue;
        const quand = instant(a.f.at);
        const fid = fichier(cle, txt(a.f.type) ?? txt(a.f.mime), txt(a.f.name), quand, 'commande', d.id);
        documentGed({ titre: a.titre, type: a.type, statut: 'valide', date: jour(a.f.at), fournisseur: f.id, quand }, fid ? [{ fichier: fid, version: 1, note: 'Reprise V1', verrouille: false, quand }] : [], [{ type: 'order', id }], 1);
      }
    }
    await inserer(t, 'purchase_orders', [
      'id', 'code', 'supplier_id', 'legal_entity_id', 'title', 'currency', 'incoterm', 'status', 'po_number', 'pi_number', 'supplier_order', 'tci_order',
      'order_date', 'etd', 'eta', 'deposit_pct', 'deposit_amount', 'payment_terms', 'v1_status', 'v1_id', 'signed_at', 'cancelled_at', 'cancel_reason', 'created_at',
    ], lignes);
    // Expéditions partielles : rattachement au dossier d'origine (reliquats)
    for (const x of racines) {
      const doc = col('proformas').find((d) => d.id === x.cle);
      const part = entier(obj(doc?.data.split).part);
      const racine = commandes.get(x.racine);
      if (x.racine !== x.cle && !racine) signaler({ type: 'expedition_racine_inconnue', objet: 'commande', cle: x.cle, detail: `Proforma d’origine « ${x.racine} » introuvable : reliquat non rattaché.` });
      await t.query('update purchase_orders set root_order_id = $1, part_no = $2 where id = $3', [x.racine !== x.cle ? (racine?.id ?? null) : null, part, x.id]);
    }
    await inserer(t, 'order_lines', ['id', 'order_id', 'product_id', 'qty_ordered', 'unit_price', 'cbm', 'sort_order'], lignesL);
    await inserer(t, 'payments', ['order_id', 'kind', 'amount', 'currency', 'due_on', 'status', 'paid_at', 'note'], lignesP);
    cp.v1 = r.paiements.acomptes_crees + r.paiements.soldes_crees + r.paiements.reglements_detailles;
  }

  // -------------------------------------------------------------------------
  // 9. Prix d'achat (données sensibles, historique) : « pa » en euros et « paSupplier » en devise fournisseur
  // -------------------------------------------------------------------------
  {
    const c = compte('prix');
    const lignes: unknown[][] = [];
    const dateCommande = new Map(col('proformas').map((d) => [d.id, jour(d.data.date)]));
    for (const a of articles.values()) {
      if (!a.nouveau) continue;
      const x = a.data;
      const pa = nombre(x.pa);
      const ps = obj(x.paSupplier);
      const prixF = nombre(ps.price);
      const deviseF = txt(ps.currency);
      const origine = txt(ps.from);
      const depuis = (origine && dateCommande.get(origine)) || jour(a.majV1) || jour(new Date().toISOString());
      const fournisseur = a.fournisseur;
      const sup = txt(x.supplierId);
      const incoterm = (sup && fournisseurs.get(sup)?.incoterm) || 'FOB';
      if (x.pa !== undefined) c.v1++;
      if (x.paSupplier !== undefined) c.v1++;
      if (prixF !== null && prixF > 0 && deviseF) {
        const cmd = origine ? commandes.get(origine) : undefined;
        lignes.push([a.id, 'achat', prixF, deviseF, incoterm, fournisseur, depuis, 'v1_pa_fournisseur', cmd?.id ?? null, `Reprise V1 : prix d’achat dans la devise du fournisseur (champ « paSupplier »)${origine ? `, issu de la proforma ${origine}` : ', saisi sur la fiche'}.`]);
        r.prix.achat_devise_fournisseur++;
        c.inseres++;
      } else if (x.paSupplier !== undefined) {
        r.prix.prix_nuls_ignores++;
        c.non_migres++;
      }
      if (pa !== null && pa > 0) {
        if (deviseF === 'EUR' && prixF === pa) {
          r.prix.pa_identique_non_duplique++;
          c.deja_presents++;
        } else {
          lignes.push([a.id, 'achat', pa, 'EUR', incoterm, fournisseur, depuis, 'v1_pa', null, 'Reprise V1 : prix d’achat unitaire en euros (champ « pa », converti en V1 au cours des paramètres).']);
          r.prix.achat_eur++;
          c.inseres++;
        }
      } else if (x.pa !== undefined) {
        r.prix.prix_nuls_ignores++;
        c.non_migres++;
      }
    }
    await inserer(t, 'product_prices', ['product_id', 'kind', 'amount', 'currency', 'incoterm', 'supplier_id', 'valid_from', 'source_type', 'source_id', 'note'], lignes);
  }

  // -------------------------------------------------------------------------
  // 10. Conteneurs → containers, container_orders, container_lines (affectations), documents (GED)
  // -------------------------------------------------------------------------
  const conteneurs = new Map<string, string>();
  {
    const c = compte('conteneurs');
    const cco = compte('conteneurs_commandes');
    const ccl = compte('conteneurs_lignes');
    const ex = new Map((await t.query<{ id: string; v1_id: string }>('select id, v1_id from containers where v1_id is not null')).rows.map((x) => [x.v1_id, x.id]));
    const parCode = new Map((await t.query<{ id: string; code: string }>('select id, code from containers')).rows.map((x) => [x.code, x.id]));
    const parNumero = new Map<string, string[]>();
    for (const d of col('containers')) {
      const n = txt(d.data.number);
      if (n) parNumero.set(n, [...(parNumero.get(n) ?? []), d.id]);
    }
    for (const [numero, ids] of parNumero) if (ids.length > 1) r.doublons.numero_conteneur.push({ numero, conteneurs: ids });
    const lignes: unknown[][] = [];
    const liensCo: unknown[][] = [];
    const liensCl = new Map<string, { cont: string; ligne: string; qty: number }>();
    for (const d of col('containers')) {
      c.v1++;
      const x = fusion('containers', d);
      const deja = ex.get(d.id) ?? parCode.get(d.id);
      if (deja) {
        conteneurs.set(d.id, deja);
        c.deja_presents++;
        // Contrôle des affectations orphelines refait à chaque exécution
        for (const av of tab(x.allocations)) {
          const a = obj(av);
          const pf = txt(a.proformaId) ?? '';
          const art = txt(a.productId) ?? '';
          if (!commandes.has(pf)) r.affectations_orphelines.push({ conteneur: d.id, commande: pf || '(vide)', article_v1: art || '(vide)', motif: 'Commande absente de la reprise.' });
          else if (!lignesCommande.has(`${pf}|${art}`)) r.affectations_orphelines.push({ conteneur: d.id, commande: pf, article_v1: art || '(vide)', motif: 'Aucune ligne de cette commande pour cet article : affectation non reprise.' });
        }
        continue;
      }
      const sup = txt(x.supplierId);
      if (sup && !fournisseurs.has(sup)) fournisseurInconnu('conteneur', d.id, sup);
      const statutV1 = txt(x.status) ?? '';
      let statut = STATUT_CONTENEUR[statutV1];
      if (!statut) {
        signaler({ type: 'statut_inconnu', objet: 'conteneur', cle: d.id, detail: `Statut V1 « ${statutV1} » inconnu : « à planifier » retenu.` });
        statut = 'a_planifier';
      }
      if (statut === 'arrive' && x.customs === 'dedouane') statut = 'dedouane';
      incr(r.correspondances_statuts.conteneurs, `${statutV1}${x.customs === 'dedouane' ? ' (dédouané)' : ''} → ${statut}`);
      const type = txt(x.type);
      const taille = type && ['20', '40', '40HC', 'LCL'].includes(type) ? type : null;
      if (type && !taille) signaler({ type: 'valeur_invalide', objet: 'conteneur', cle: d.id, detail: `Type de conteneur « ${type} » inconnu : non repris.` });
      const fw = txt(x.forwarder);
      const tr = fw ? transitaires.get(fw) : undefined;
      if (fw && !tr && fw !== 'Vente FOB') signaler({ type: 'transitaire_inconnu', objet: 'conteneur', cle: d.id, detail: `Transitaire « ${fw} » non identifiable.` });
      const wh = txt(x.warehouse);
      const whId = entrepot(wh);
      if (wh && !whId) signaler({ type: 'entrepot_inconnu', objet: 'conteneur', cle: d.id, detail: `Entrepôt « ${wh} » absent des entrepôts V2.` });
      for (const [champ, v] of [['etdPlanned', x.etdPlanned], ['etaPlanned', x.etaPlanned], ['etdReal', x.etdReal], ['etaReal', x.etaReal]] as const)
        if (present(v) && !jour(v)) signaler({ type: 'date_invalide', objet: 'conteneur', cle: d.id, detail: `Date « ${champ} » invalide : non reprise.` });
      const bl = obj(x.bl);
      const id = randomUUID();
      lignes.push([
        id, d.id, txt(x.number), taille, tr?.id ?? null, txt(x.bookingNo), txt(x.carrier), txt(bl.vessel) ?? txt(obj(x.booking).vessel),
        txt(x.portFrom), txt(x.portTo), whId, jour(obj(x.loading).date), jour(x.etdPlanned), jour(x.etaRevised) ?? jour(x.etaPlanned),
        jour(x.etdReal), jour(x.etaReal), statut, positif(bl.cbm), positif(bl.grossKg), d.id,
      ]);
      conteneurs.set(d.id, id);
      c.inseres++;

      // Affectations : conteneur ↔ commandes, conteneur ↔ lignes (quantités)
      const vues = new Set<string>();
      for (const av of tab(x.allocations)) {
        const a = obj(av);
        const pf = txt(a.proformaId) ?? '';
        const art = txt(a.productId) ?? '';
        const cmd = commandes.get(pf);
        if (!cmd) {
          r.affectations_orphelines.push({ conteneur: d.id, commande: pf || '(vide)', article_v1: art || '(vide)', motif: 'Commande absente de la reprise.' });
          continue;
        }
        if (!vues.has(cmd.id)) {
          vues.add(cmd.id);
          liensCo.push([id, cmd.id]);
          cco.inseres++;
        }
        const ligne = lignesCommande.get(`${pf}|${art}`);
        const q = entier(a.qty);
        ccl.v1++;
        if (!ligne) {
          r.affectations_orphelines.push({ conteneur: d.id, commande: pf, article_v1: art || '(vide)', motif: 'Aucune ligne de cette commande pour cet article : affectation non reprise.' });
          ccl.non_migres++;
          continue;
        }
        if (q === null || q <= 0) {
          signaler({ type: 'quantite_invalide', objet: 'conteneur', cle: d.id, detail: `Affectation ${pf} : quantité nulle ou invalide, non reprise.` });
          ccl.non_migres++;
          continue;
        }
        const k = `${id}|${ligne}`;
        const prec = liensCl.get(k);
        if (prec) prec.qty += q;
        else liensCl.set(k, { cont: id, ligne, qty: q });
      }
      if (!tab(x.allocations).length) signaler({ type: 'conteneur_sans_commande', objet: 'conteneur', cle: d.id, detail: 'Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2).' });

      // Documents déposés (BL, facture, packing list, PI…) → GED rattachée au conteneur
      for (const [nom, fv] of Object.entries(obj(x.docFiles))) {
        const f = obj(fv);
        const cle = txt(f.fileId);
        if (!cle) continue;
        const quand = instant(f.at);
        const fid = fichier(cle, txt(f.type), txt(f.name) ?? nom, quand, 'conteneur', d.id);
        documentGed(
          { titre: `${nom.replace(/\.[a-z0-9]+$/i, '')} — ${d.id}`, type: typeDocumentConteneur(nom), statut: 'valide', date: jour(f.at), fournisseur: sup ? (fournisseurs.get(sup)?.id ?? null) : null, quand },
          fid ? [{ fichier: fid, version: 1, note: `Reprise V1 : « ${nom} »`, verrouille: false, quand }] : [],
          [{ type: 'container', id }, ...[...vues].map((o) => ({ type: 'order', id: o }))],
          1,
        );
      }
    }
    await inserer(t, 'containers', [
      'id', 'code', 'number', 'size', 'forwarder_id', 'booking_no', 'carrier', 'vessel', 'pol', 'pod', 'warehouse_id', 'loading_on', 'etd', 'eta',
      'etd_actual', 'eta_actual', 'status', 'cbm', 'weight_kg', 'v1_id',
    ], lignes);
    await inserer(t, 'container_orders', ['container_id', 'order_id'], liensCo, 'on conflict do nothing');
    const cl = [...liensCl.values()].map((x) => [x.cont, x.ligne, x.qty]);
    ccl.inseres = await inserer(t, 'container_lines', ['container_id', 'order_line_id', 'qty'], cl, 'on conflict do nothing');
    // Paires conteneur / commande de la V1 : reprises, déjà présentes ou non reprises (commande absente)
    for (const d of col('containers')) {
      for (const pf of new Set(tab(d.data.allocations).map((a) => txt(obj(a).proformaId) ?? ''))) {
        cco.v1++;
        if (!commandes.has(pf)) cco.non_migres++;
        else if (ex.has(d.id) || parCode.has(d.id)) cco.deja_presents++;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 11. Écriture des fichiers, médias et documents
  // -------------------------------------------------------------------------
  await inserer(t, 'files', ['id', 'sha256', 'size_bytes', 'mime', 'original_name', 'storage_key', 'scan_status', 'created_at'], lignesFichiers.map((l) => [...l.slice(0, 7), l[7] ?? new Date().toISOString()]));
  await inserer(t, 'media_assets', ['id', 'title', 'kind', 'tags', 'brand_id'], lignesAssets);
  await inserer(t, 'media_versions', ['asset_id', 'version', 'file_id', 'note'], lignesVersionsMedia, 'on conflict do nothing');
  {
    const uniques = new Map<string, LienMedia>();
    for (const l of liensMedia) {
      const k = `${l.asset}|${l.type}|${l.entite}`;
      const p = uniques.get(k);
      // Un même fichier principal et en galerie pour un article : on garde le rôle « principale »
      if (!p || (l.role === 'principale' && p.role !== 'principale')) uniques.set(k, l);
    }
    compte('liens_medias').v1 = uniques.size;
    compte('liens_medias').inseres = await inserer(t, 'media_links', ['asset_id', 'entity_type', 'entity_id', 'role', 'sort_order'], [...uniques.values()].map((l) => [l.asset, l.type, l.entite, l.role, l.ordre]), 'on conflict do nothing');
  }
  await inserer(t, 'documents', ['id', 'title', 'type_code', 'status', 'confidentiality', 'current_version', 'doc_date', 'tags', 'supplier_id', 'created_at'], lignesDocuments);
  await inserer(t, 'document_versions', ['document_id', 'version', 'file_id', 'note', 'locked', 'created_at'], lignesVersionsDoc, 'on conflict do nothing');
  await inserer(t, 'document_links', ['document_id', 'entity_type', 'entity_id'], lignesLiensDoc, 'on conflict do nothing');

  // -------------------------------------------------------------------------
  // 12. Journal V1 et historiques (commandes, conteneurs, articles) → journal d'audit (ajout seul)
  // -------------------------------------------------------------------------
  {
    const deja = new Set(
      (await t.query<{ k: string }>("select changes->>'v1_cle' as k from audit_log where action in ('v1.journal', 'v1.historique') and changes ? 'v1_cle'")).rows.map((x) => x.k),
    );
    const refs = new Map<string, string>();
    for (const [v1, a] of articles) refs.set(a.ref, v1);
    const entite = (cible: string | null): { type: string; id: string } | null => {
      if (!cible) return null;
      if (commandes.has(cible)) return { type: 'order', id: (commandes.get(cible) as { id: string }).id };
      if (conteneurs.has(cible)) return { type: 'container', id: conteneurs.get(cible) as string };
      const art = articles.get(cible) ?? articles.get(refs.get(cible) ?? '');
      if (art) return { type: 'product', id: art.id };
      if (fournisseurs.has(cible)) return { type: 'supplier', id: (fournisseurs.get(cible) as { id: string }).id };
      if (marques.has(cible)) return { type: 'brand', id: marques.get(cible) as string };
      return null;
    };
    const cj = compte('journal');
    const ch = compte('historiques');
    const lignes: unknown[][] = [];
    let masques = 0;
    for (const d of col('journal')) {
      cj.v1++;
      const cle = `journal:${d.id}`;
      if (deja.has(cle)) {
        cj.deja_presents++;
        continue;
      }
      const x = obj(d.data);
      const at = instant(x.at);
      if (at && formatNonStandard(x.at)) signaler({ type: 'format_date_non_standard', objet: 'journal', cle: d.id.split('~').pop() ?? d.id, detail: 'Horodatage « AAAA/MM/JJ » lu comme AAAA-MM-JJ (même date, autre séparateur).' });
      if (!at) {
        signaler({ type: 'date_invalide', objet: 'journal', cle: d.id.split('~').pop() ?? d.id, detail: 'Horodatage invalide : entrée non reprise.' });
        cj.non_migres++;
        continue;
      }
      let texte = typeof x.text === 'string' ? x.text : '';
      // Garde-fou : aucun mot de passe ne doit passer dans la V2 (le texte V1 dit « envoyé », jamais le secret)
      if (/(mot de passe|password)\s*[:=]\s*\S/i.test(texte)) {
        texte = '[texte masqué à la migration : mot de passe possible]';
        masques++;
      }
      const cible = txt(x.target);
      const e = entite(cible);
      lignes.push([at, txt(x.user), 'v1.journal', e?.type ?? null, e?.id ?? null, cible, JSON.stringify({ v1_cle: cle, type: txt(x.type), role: txt(x.role), texte })]);
      deja.add(cle);
      cj.inseres++;
    }
    if (masques) signaler({ type: 'texte_masque', objet: 'journal', cle: `${masques} entrée(s)`, detail: 'Texte masqué : mot de passe possible.' });
    const historique = (collection: string, d: V1Doc, champ: string, e: { type: string; id: string } | null) => {
      for (const [i, hv] of tab(obj(d.data)[champ]).entries()) {
        const h = obj(hv);
        ch.v1++;
        const cle = `historique:${collection}:${d.id}:${i}`;
        if (deja.has(cle)) {
          ch.deja_presents++;
          continue;
        }
        const at = instant(h.date ?? h.at);
        if (!at) {
          ch.non_migres++;
          continue;
        }
        lignes.push([at, txt(h.user), 'v1.historique', e?.type ?? null, e?.id ?? null, d.id, JSON.stringify({ v1_cle: cle, texte: typeof h.text === 'string' ? h.text : '' })]);
        deja.add(cle);
        ch.inseres++;
      }
    };
    for (const d of col('proformas')) historique('proformas', d, 'history', commandes.has(d.id) ? { type: 'order', id: (commandes.get(d.id) as { id: string }).id } : null);
    for (const d of col('containers')) historique('containers', d, 'dateHistory', conteneurs.has(d.id) ? { type: 'container', id: conteneurs.get(d.id) as string } : null);
    for (const d of docsArticles) historique('products', d, 'history', articles.has(d.id) ? { type: 'product', id: (articles.get(d.id) as { id: string }).id } : null);
    await inserer(t, 'audit_log', ['at', 'user_label', 'action', 'entity_type', 'entity_id', 'entity_label', 'changes'], lignes);
  }

  // -------------------------------------------------------------------------
  // 13. Bilan : totaux V2, données non reprises, défauts de schéma, décisions à valider
  // -------------------------------------------------------------------------
  const TOTAUX: Record<string, string> = {
    classification_noeuds: "select count(*)::int n from classification_nodes where source = 'v1'",
    marques: 'select count(*)::int n from brands',
    fournisseurs: 'select count(*)::int n from suppliers',
    contacts_fournisseurs: 'select count(*)::int n from supplier_contacts',
    organisations_fournisseurs: "select count(*)::int n from organizations where kind = 'fournisseur'",
    transitaires: 'select count(*)::int n from forwarders',
    utilisateurs: 'select count(*)::int n from users',
    articles: 'select count(*)::int n from products',
    articles_fournisseurs: 'select count(*)::int n from product_suppliers',
    conditionnements: 'select count(*)::int n from packaging_levels',
    traductions: "select count(*)::int n from translations where entity_type = 'product'",
    offres: 'select count(*)::int n from offers',
    commandes: 'select count(*)::int n from purchase_orders',
    lignes_commande: 'select count(*)::int n from order_lines',
    paiements: 'select count(*)::int n from payments',
    prix: 'select count(*)::int n from product_prices',
    conteneurs: 'select count(*)::int n from containers',
    conteneurs_commandes: 'select count(*)::int n from container_orders',
    conteneurs_lignes: 'select count(*)::int n from container_lines',
    fichiers: 'select count(*)::int n from files',
    medias: 'select count(*)::int n from media_assets',
    liens_medias: 'select count(*)::int n from media_links',
    documents: 'select count(*)::int n from documents',
    journal: "select count(*)::int n from audit_log where action = 'v1.journal'",
    historiques: "select count(*)::int n from audit_log where action = 'v1.historique'",
  };
  for (const [nom, sql] of Object.entries(TOTAUX)) compte(nom).total_v2 = (await t.query<{ n: number }>(sql)).rows[0].n;

  // Données réservées sans document d'origine
  for (const k of prives.keys()) if (!utilises.has(k)) r.fusion_donnees_reservees.orphelins.push(k);
  r.fusion_donnees_reservees.fusionnes = utilises.size;

  // Champs V1 sans équivalent : comptage par champ
  const compter = (liste: { champ: string; donnee: string; raison: string; proposition?: string }[], objets: Objet[]) => {
    for (const n of liste) {
      const nb = objets.filter((o) => present(o[n.champ])).length;
      if (nb) r.non_migre.push({ donnee: n.donnee, nombre: nb, raison: n.raison, proposition: n.proposition });
    }
  };
  compter(NON_REPRIS.products, docsArticles.map((d) => fusion('products', d)));
  compter(NON_REPRIS.proformas, col('proformas').map((d) => fusion('proformas', d)));
  compter(NON_REPRIS.containers, col('containers').map((d) => fusion('containers', d)));
  compter(NON_REPRIS.suppliers, col('suppliers').map((d) => fusion('suppliers', d)));
  compter(NON_REPRIS.users, col('users').filter((d) => d.data.kind !== 'cart').map((d) => fusion('users', d)));
  compter(NON_REPRIS.quotations, docsOffres.map((d) => fusion('products', d)));
  const packsSuivis = docsArticles.filter((d) => estObjet(obj(d.data).pack) && !present(obj(obj(d.data).pack).existing)).length;
  const packsExistants = docsArticles.filter((d) => present(obj(obj(d.data).pack).existing)).length;
  if (packsSuivis || packsExistants)
    r.non_migre.push({ donnee: `Articles : circuit packaging V1 (designer, validations Direction / partie légale / fournisseur, die cut) — ${packsSuivis} packs suivis dans le circuit, ${packsExistants} marqués « pack existant »`, nombre: packsSuivis, raison: "Le circuit BAT V2 (projets design, demandes de validation) a d'autres étapes et exige des comptes actifs. Le designer est repris sur l'article quand il correspond à un compte.", proposition: 'Reprendre les packs suivis sous forme de projets design après activation des designers.' });
  const fichiersPack = docsArticles.reduce((a, d) => a + tab(obj(obj(d.data).pack).files).length + tab(obj(obj(d.data).display).files).length, 0);
  if (fichiersPack) r.non_migre.push({ donnee: 'Articles : fichiers de l’espace pack (brief, die cut, versions, dossier créa, fiches qualité)', nombre: fichiersPack, raison: 'Liés au circuit packaging V1 (non repris) ; les fichiers restent dans le stockage V1 et la sauvegarde.', proposition: 'Les reprendre avec les projets design (GED / DAM).' });
  const cbmSeul = docsArticles.filter((d) => positif(d.data.cbmCarton) && !(positif(d.data.cartonL) && positif(d.data.cartonW) && positif(d.data.cartonH))).length;
  if (cbmSeul) r.non_migre.push({ donnee: 'Articles : volume du carton (CBM) sans dimensions', nombre: cbmSeul, raison: 'Les conditionnements V2 n’ont pas de colonne volume : sans dimensions, le CBM V1 est perdu.', proposition: 'Ajouter packaging_levels.volume_m3 (ou saisir les dimensions).' });
  const fob = col('containers').filter((d) => d.data.forwarder === 'Vente FOB').length;
  if (fob) r.non_migre.push({ donnee: 'Conteneurs : « Vente FOB » (pas de transitaire JONAS)', nombre: fob, raison: 'Ce n’est pas un transitaire : conteneur repris sans transitaire.', proposition: 'Marquer la vente FOB sur le conteneur (colonne à prévoir).' });
  const bookingDemande = col('containers').filter((d) => d.data.status === 'booking_demande').length;
  if (bookingDemande) r.non_migre.push({ donnee: 'Conteneurs : nuance « booking demandé »', nombre: bookingDemande, raison: 'Pas de statut V2 équivalent : repris en « à booker » (la nuance est perdue).', proposition: 'Ajouter containers.v1_status ou un statut « booking_demande ».' });
  const nonPayes = col('proformas').filter((d) => d.data.balancePaid !== true && present(d.data.balanceDue)).length;
  if (nonPayes) r.non_migre.push({ donnee: 'Commandes : échéances de solde non payées', nombre: nonPayes, raison: 'Seuls les paiements réellement payés sont repris (aucun paiement prévisionnel créé).', proposition: 'La finance planifie les soldes en V2 (statut « prévu »).' });
  const membresIds = membresBruts.filter((m) => txt(obj(m).user_id)).length;
  if (membresIds) r.non_migre.push({ donnee: 'Comptes V1 : identifiants d’authentification (Supabase)', nombre: membresIds, raison: 'Connexion V2 par Google Workspace : aucun identifiant, mot de passe ni jeton V1 n’est repris.' });
  for (const [k] of Object.entries(r.parametres.valeurs)) r.non_migre.push({ donnee: `Paramètres : ${k}`, nombre: 1, raison: tableParametres ? 'Valeur de référence à valider par l’entreprise avant saisie en V2 : consignée dans ce rapport, non écrite en base.' : 'Aucune table de paramètres en V2 : consigné dans ce rapport.', proposition: r.parametres.emplacements_proposes.find((x) => x.parametre === k)?.emplacement });

  r.defauts_schema = [
    { table: 'files', constat: 'sha256 obligatoire ; le stockage V1 ne fournit qu’une empreinte MD5 (etag).', consequence: 'Empreinte provisoire « a-recalculer:md5=… » : le dédoublonnage par contenu et le contrôle d’intégrité ne sont pas possibles tant qu’elle n’est pas recalculée.', proposition: 'Recalculer le SHA-256 lors de la copie des fichiers vers OVH (traitement « jobs »), ou rendre sha256 facultatif jusqu’à la copie.' },
    { table: 'users', constat: 'Pas de colonne v1_id.', consequence: 'Rapprochement V1 ↔ V2 par e-mail uniquement (une adresse changée en V1 créerait un second compte).', proposition: 'Ajouter users.v1_id (unique).' },
    { table: 'containers', constat: 'Pas de colonnes v1_status, fournisseur, n° de scellé, nom JONAS, client, date de réception.', consequence: 'Nuance « booking demandé » perdue ; conteneurs sans affectation détachés de leur fournisseur ; scellés, noms et clients non repris.', proposition: 'Ajouter v1_status, supplier_id, seal_no, label, customer_id, received_on.' },
    { table: 'packaging_levels', constat: 'Pas de colonne volume (m³).', consequence: 'Le CBM carton V1 est perdu quand les dimensions ne sont pas saisies.', proposition: 'Ajouter volume_m3.' },
    { table: 'offers', constat: 'Pas de prix cible, quantité, note, origine ni groupe de comparaison ; liens médias sans type « offre ».', consequence: 'Ces informations des offres V1 ne sont pas reprises.', proposition: 'Colonnes target_price, qty, note, origin ; rattacher les offres groupées à un projet de sourcing.' },
    { table: 'purchase_orders', constat: 'Pas de statut « booké ».', consequence: 'Commandes bookées reprises en « prêt » (v1_status conservé).', proposition: 'Valider la correspondance ou ajouter un statut « booke ».' },
    { table: 'brands', constat: 'Pas de colonne signature (tagline) ; type de marque obligatoire inconnu en V1.', consequence: 'Signature V1 reprise dans « description » ; type « propre » par défaut du schéma.', proposition: 'Vérifier les marques sous licence.' },
    { table: 'suppliers', constat: 'Pas de nom court ni de port de chargement.', consequence: 'Port repris dans « notes », nom court non repris.', proposition: 'Ajouter short_name et port_of_loading.' },
    { table: 'comments', constat: 'author_id obligatoire.', consequence: 'Discussions V1 (auteur = nom) non reprises.', proposition: 'Reprise après activation des comptes, ou auteur « système » + nom d’origine.' },
  ];
  if (!tableParametres) {
    r.defauts_schema.push({ table: '(paramètres)', constat: 'Aucune table de paramètres (cours de change, prix de revient, société).', consequence: 'Paramètres V1 consignés dans le rapport uniquement.', proposition: 'Voir « emplacements proposés ».' });
  }
  r.decisions_a_valider = [
    'Commande V1 « booké » → V2 « prêt » (v1_status conservé).',
    'Conteneur V1 « booking demandé » → V2 « à booker ».',
    'Article V1 développé → « actif », sinon « développement » (étape V1 conservée dans dev_stage).',
    'Prix d’achat : deux prix « achat » par article (devise fournisseur et euros V1), datés de la proforma d’origine.',
    'Acomptes / soldes marqués payés en V1 : montants recalculés, date de paiement inconnue.',
    'Documents GED repris (proformas, BL, factures, packing lists) : statut « validé » (pas de circuit en V1), étiquette « reprise_v1 ».',
    'Incoterm : FOB quand il n’est pas saisi (règle V1).',
    'Pays des fournisseurs convertis en codes ISO (Chine → CN…) ; valeurs non reconnues laissées vides.',
    `Paramètres V1 (cours de change, prix de revient, société…) : non écrits en base ; emplacement V2 proposé${tableParametres ? ' (app_settings, legal_entities, integrations)' : ''} à valider avant saisie.`,
  ];
  return r;
}

// ---------------------------------------------------------------------------
// Ligne de commande
// ---------------------------------------------------------------------------

/** Lecture d'une sauvegarde NDJSON (une ligne = un document) */
export function lireNdjson(fichierNdjson: string): V1Doc[] {
  return fs
    .readFileSync(fichierNdjson, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l, i) => {
      const d = JSON.parse(l) as V1Doc;
      if (!d || typeof d.collection !== 'string' || typeof d.id !== 'string') throw new Error(`Ligne ${i + 1} : document V1 invalide`);
      return d;
    });
}

function lireArguments(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`Option ${a} : valeur manquante`);
      opt[a.slice(2)] = v;
      i++;
    } else pos.push(a);
  }
  if (pos.length !== 2 || !opt.out)
    throw new Error('Usage : npx tsx migration/v1-vers-v2.ts <docs.ndjson> <members.json> --out <dossier> [--manifeste <fichiers.json>] [--pg <DATABASE_URL>] [--doc-public <fichier.md>]');
  return { docs: pos[0], membres: pos[1], out: opt.out, pg: opt.pg, manifeste: opt.manifeste, docPublic: opt['doc-public'] };
}

async function principal(argv: string[]) {
  const a = lireArguments(argv);
  const docs = lireNdjson(a.docs);
  const membres = JSON.parse(fs.readFileSync(a.membres, 'utf8')) as unknown;
  if (!Array.isArray(membres)) throw new Error('Fichier des comptes V1 : tableau JSON attendu');
  const manifeste = a.manifeste ? (JSON.parse(fs.readFileSync(a.manifeste, 'utf8')) as FichierManifeste[]) : undefined;
  const { loadMigrations } = await import('../server/node/migrations');
  const { ensureRefData } = await import('../server/refdata');

  let db: Db;
  let fermer: () => Promise<unknown>;
  let cible: string;
  if (a.pg) {
    const pg = (await import('pg')).default;
    const pool = new pg.Pool({ connectionString: a.pg });
    db = pgPoolDb(pool as never);
    fermer = () => pool.end();
    cible = 'PostgreSQL';
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const p = new PGlite();
    db = pgliteDb(p as never);
    fermer = () => p.close();
    cible = 'PGlite en mémoire (répétition à blanc : rien n’est conservé)';
  }
  try {
    const appliquees = await migrate(db, loadMigrations());
    await ensureRefData(db);
    const debut = Date.now();
    const rapport = await migrerV1(db, docs, membres, { manifeste });
    rapport.migrations_schema_appliquees = appliquees;
    fs.mkdirSync(a.out, { recursive: true });
    const json = path.join(a.out, 'rapport-migration-v1.json');
    const md = path.join(a.out, 'rapport-migration-v1.md');
    fs.writeFileSync(json, JSON.stringify(rapport, null, 1));
    fs.writeFileSync(md, rapportEnMarkdown(rapport, { public: false, cible }));
    if (a.docPublic) fs.writeFileSync(a.docPublic, rapportEnMarkdown(rapport, { public: true, cible }));
    console.log(`Migration terminée en ${((Date.now() - debut) / 1000).toFixed(1)} s sur ${cible}.`);
    for (const [k, c] of Object.entries(rapport.comptes)) console.log(`  ${k.padEnd(28)} V1 ${String(c.v1).padStart(6)} · insérés ${String(c.inseres).padStart(6)} · déjà ${String(c.deja_presents).padStart(5)} · non repris ${String(c.non_migres).padStart(4)} · total V2 ${c.total_v2}`);
    console.log(`  classification : ${rapport.classification.ok ? 'conforme' : 'NON CONFORME'} (${rapport.classification.trouve}/${rapport.classification.attendu})`);
    console.log(`  anomalies : ${rapport.anomalies.length} · rapport : ${json}`);
  } finally {
    await fermer();
  }
}

const estPrincipal = (() => {
  try {
    return !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();
if (estPrincipal) {
  principal(process.argv.slice(2)).catch((e: unknown) => {
    console.error(`Migration annulée (aucune donnée écrite) : ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
