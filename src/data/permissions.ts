// Rôles, modules visibles et droits d'action.
// Matrice unique : utilisée par l'interface (affichage) ET par le store (contrôle des actions).
import { MOINARD_OFF, type Role, type User, type ValidationStep } from './types';

export type Module = 'home' | 'proformas' | 'produits' | 'developpement' | 'design' | 'conteneurs' | 'fournisseurs' | 'finance' | 'parametres' | 'journal' | 'booking';

export type Perm =
  | 'proforma.sign' // signer une proforma (engagement d'achat)
  | 'proforma.edit' // changer le statut et l'intitulé d'une proforma
  | 'finance.pay' // marquer acomptes / soldes payés
  | 'finance.view' // voir montants, acomptes, soldes
  | 'pack.design' // déposer artwork, demander die cut, forwarder le pack
  | 'pack.reject' // refuser un pack (retour au designer)
  | 'pack.legal' // valider la partie légale à la place de Moinard (contrôle IA ou forcée)
  | 'dev.advance' // faire avancer un développement produit
  | 'logistics.plan' // consolider, créer conteneurs, valider plan de chargement
  | 'logistics.booking' // booking, départ, réception, révision ETA
  | 'users.manage' // gérer utilisateurs et rôles
  | 'pack.assign' // réaffecter un pack à un autre designer / une autre semaine
  | 'logistics.correct' // corriger un plan validé / un conteneur en transit, et les lignes d'une proforma partie
  | 'product.pallet' // remplir la palette des produits (entrepôt) : type, cartons par couche, couches, hauteur, poids
  | 'proforma.autovalidate'; // valider une proforma créée automatiquement (retirer « création auto – à valider »), sans autre modification

export interface RoleDef {
  label: string;
  description: string;
  modules: Module[];
  perms: Perm[];
  portal?: boolean;
}

const ALL_MODULES: Module[] = ['home', 'proformas', 'produits', 'developpement', 'design', 'conteneurs', 'fournisseurs', 'finance', 'parametres', 'journal', 'booking'];
const ALL_PERMS: Perm[] = [
  'proforma.sign',
  'proforma.edit',
  'finance.pay',
  'finance.view',
  'pack.design',
  'pack.reject',
  'pack.legal',
  'dev.advance',
  'logistics.plan',
  'logistics.booking',
  'users.manage',
  'pack.assign',
  'logistics.correct',
  'product.pallet',
  'proforma.autovalidate',
];

export const ROLE_DEFS: Record<Role, RoleDef> = {
  pilote: {
    label: 'Pilote',
    description: 'Administrateur de la plateforme : accès complet, gestion des utilisateurs.',
    modules: ALL_MODULES,
    perms: ALL_PERMS,
  },
  direction: {
    label: 'Direction',
    description: 'Vision complète, signature des proformas, validation Direction des packs, consolidation et booking des conteneurs.',
    modules: ALL_MODULES,
    perms: ['proforma.sign', 'finance.view', 'pack.reject', 'pack.legal', 'pack.assign', 'logistics.plan', 'logistics.booking', 'users.manage', 'product.pallet'],
  },
  acheteur: {
    label: 'Acheteur',
    description: 'Proformas, développement produit, consolidation des conteneurs.',
    modules: ['home', 'proformas', 'produits', 'developpement', 'design', 'conteneurs', 'booking', 'fournisseurs', 'parametres'],
    perms: ['proforma.edit', 'proforma.autovalidate', 'finance.view', 'dev.advance', 'logistics.plan', 'pack.reject', 'pack.assign', 'product.pallet'],
  },
  designer: {
    label: 'Designer',
    description: 'Ses produits à développer et ses packs par semaine : artwork, die cut, envoi au circuit de validation.',
    modules: ['home', 'produits', 'developpement', 'design', 'parametres'],
    perms: ['pack.design'],
  },
  validateur: {
    label: 'Validation pack',
    description: 'Valide ou refuse les packs à son étape du circuit.',
    modules: ['home', 'produits', 'design', 'parametres'],
    perms: ['pack.reject'],
  },
  finance: {
    label: 'Finance',
    description: 'Factures, acomptes, soldes et échéances.',
    modules: ['home', 'proformas', 'fournisseurs', 'finance', 'parametres'],
    perms: ['finance.pay', 'finance.view'],
  },
  logistique: {
    label: 'Logistique',
    description: 'Plans de chargement, bookings, transit et réception ; palette des produits (entrepôt).',
    modules: ['home', 'proformas', 'produits', 'conteneurs', 'booking', 'fournisseurs', 'parametres'],
    perms: ['logistics.plan', 'logistics.booking', 'product.pallet'],
  },
  fournisseur: {
    label: 'Fournisseur',
    description: 'Portail fournisseur : uniquement ses propres données.',
    modules: [],
    perms: [],
    portal: true,
  },
  transitaire: {
    label: 'Transitaire',
    description: 'Portail transitaire : ses conteneurs bookés (confirmation, départ, ETA, documents, douane, livraison).',
    modules: [],
    perms: [],
    portal: true,
  },
};

export const ROLES = Object.keys(ROLE_DEFS) as Role[];

/** Droit du rôle, ou droit donné en plus à cette personne (ex. corriger les plans en transit) */
export const can = (u: User, p: Perm) => u.active && (ROLE_DEFS[u.role].perms.includes(p) || !!u.extraPerms?.includes(p));
export const canSee = (u: User, m: Module) => u.active && ROLE_DEFS[u.role].modules.includes(m);
export const isSupplier = (u: User) => u.role === 'fournisseur';
export const isForwarder = (u: User) => u.role === 'transitaire' && !!u.forwarder;
/** Page d'accueil selon le rôle : portail fournisseur, portail transitaire ou application JONAS */
export const homeOf = (u: User) => (isSupplier(u) ? '/portail' : u.role === 'transitaire' ? '/transitaire/a-booker' : '/');

/** Qui peut signer une étape du circuit Direction → Moinard → Fournisseur (le pack uploadé part chez la Direction) */
export function canValidateStep(u: User, step: ValidationStep): boolean {
  if (!u.active) return false;
  if (u.role === 'pilote') return true; // arbitrage
  if (step === 'fournisseur') return u.role === 'fournisseur';
  // Moinard désactivé : la Direction peut faire passer un pack resté chez Moinard
  if (step === 'moinard' && MOINARD_OFF && u.validationStep === 'direction') return true;
  return u.validationStep === step;
}

export const PERM_LABELS: Record<Perm, string> = {
  'proforma.sign': 'Signer les proformas',
  'proforma.edit': 'Modifier les proformas (statut, intitulé)',
  'finance.view': 'Voir montants et acomptes',
  'finance.pay': 'Enregistrer les paiements',
  'pack.design': 'Artwork, die cut, envoi des packs',
  'pack.reject': 'Refuser un pack',
  'pack.legal': 'Valider la partie légale sans Moinard (IA ou forcée)',
  'dev.advance': 'Faire avancer le développement',
  'logistics.plan': 'Consolidation & plan de chargement',
  'logistics.booking': 'Bookings, départ, réception, ETA',
  'users.manage': 'Gérer les utilisateurs',
  'pack.assign': 'Réaffecter les packs (designer, semaine)',
  'logistics.correct': 'Corriger un plan validé / en transit et les lignes d’une proforma partie',
  'product.pallet': 'Remplir la palette des produits (entrepôt)',
  'proforma.autovalidate': 'Valider les créations auto de proformas',
};

export const MODULE_LABELS: Record<Module, string> = {
  home: 'Mon espace',
  proformas: 'Proformas',
  produits: 'Total – Produits',
  developpement: 'Développement',
  design: 'Design',
  conteneurs: 'Conteneurs',
  fournisseurs: 'Fournisseurs',
  finance: 'Finance',
  parametres: 'Paramètres',
  journal: 'Journal d’activité',
  booking: 'Booking',
};
