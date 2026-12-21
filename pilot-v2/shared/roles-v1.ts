/**
 * Rôles de la V1, repris À L'IDENTIQUE en V2 (décision de la direction du 21/12/2026 : « les rôles sont les mêmes que V1 »).
 *
 * 1. V1_ROLE_DEFS est une copie exacte de la matrice V1 (src/data/permissions.ts à la racine du dépôt, ROLE_DEFS) :
 *    même code, même libellé, mêmes modules visibles, mêmes droits. Un test compare les deux (tests/api/roles-v1.test.ts).
 * 2. Les fonctions ci-dessous traduisent chaque module et chaque droit V1 en droits V2, table par table.
 *    Les modules qui n'existaient pas en V1 (qualité, litiges, GED…) sont rattachés au module V1 le plus proche ;
 *    ce rattachement est documenté dans docs/04-securite-applicative.md.
 */

export type V1Module = 'home' | 'proformas' | 'produits' | 'developpement' | 'design' | 'conteneurs' | 'fournisseurs' | 'finance' | 'parametres' | 'journal' | 'booking';
export type V1Perm =
  | 'proforma.sign'
  | 'proforma.edit'
  | 'finance.pay'
  | 'finance.view'
  | 'pack.design'
  | 'pack.reject'
  | 'pack.legal'
  | 'dev.advance'
  | 'logistics.plan'
  | 'logistics.booking'
  | 'users.manage'
  | 'pack.assign'
  | 'logistics.correct'
  | 'product.pallet';
export type V1Role = 'pilote' | 'direction' | 'acheteur' | 'designer' | 'validateur' | 'finance' | 'logistique' | 'fournisseur' | 'transitaire';

export interface V1RoleDef {
  label: string;
  description: string;
  modules: V1Module[];
  perms: V1Perm[];
  portal?: boolean;
}

const ALL_MODULES: V1Module[] = ['home', 'proformas', 'produits', 'developpement', 'design', 'conteneurs', 'fournisseurs', 'finance', 'parametres', 'journal', 'booking'];
const ALL_PERMS: V1Perm[] = [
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
];

/** Copie exacte de ROLE_DEFS (V1) */
export const V1_ROLE_DEFS: Record<V1Role, V1RoleDef> = {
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
    perms: ['proforma.edit', 'finance.view', 'dev.advance', 'logistics.plan', 'pack.reject', 'pack.assign', 'product.pallet'],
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

/** Rôles V1 qui modifient les fiches produit (V1 : canEditProduct, store.ts) */
export const V1_EDIT_PRODUCT_ROLES: V1Role[] = ['pilote', 'direction', 'acheteur'];

/** Module V1 visible → droits de lecture V2 */
export const V1_MODULE_TO_V2: Record<V1Module, string[]> = {
  home: [],
  proformas: ['commandes.read', 'production.read', 'litiges.read', 'qualite.read'],
  produits: ['pim.read', 'dam.read', 'conformite.read'],
  developpement: ['pim.read', 'sourcing.read'],
  design: ['design.read', 'dam.read', 'conformite.read'],
  conteneurs: ['logistique.read'],
  booking: ['logistique.read'],
  fournisseurs: ['fournisseurs.read'],
  finance: ['finance.read', 'ged.read.finance', 'reporting.view'],
  parametres: [],
  journal: ['audit.read'],
};

/** Droit V1 → droits V2 */
export const V1_PERM_TO_V2: Record<V1Perm, string[]> = {
  // Signer = engager l'achat ; en V1, la signature permet aussi toutes les actions de l'acheteur sur la proforma
  'proforma.sign': ['commandes.validate', 'commandes.write', 'production.write', 'prix.achat.write', 'sourcing.write', 'fournisseurs.write', 'paiements.approve', 'finance.taux', 'litiges.write', 'qualite.write'],
  'proforma.edit': ['commandes.write', 'production.write', 'prix.achat.write', 'sourcing.write', 'fournisseurs.write', 'paiements.request', 'litiges.write', 'qualite.write'],
  // Enregistrer les paiements ; grille de prix et paramètres de coût (V1 : canPriceGrid, setPriceParams)
  'finance.pay': ['paiements.request', 'paiements.confirm', 'finance.taux', 'fournisseurs.banque.verify', 'prix.vente.write'],
  // « Voir la finance » : tout ce que la V1 masque sans ce droit (0013 : prix d'achat, revient, vente, client, acomptes, règlements)
  'finance.view': ['prix.achat.read', 'prix.revient.read', 'prix.vente.read', 'marge.read', 'clients.read', 'finance.read', 'ged.read.finance', 'fournisseurs.banque.read'],
  'pack.design': ['design.write', 'dam.write'],
  'pack.reject': ['design.validate'],
  'pack.legal': ['conformite.validate', 'ged.validate'],
  'pack.assign': ['taches.manage'],
  'dev.advance': ['pim.write'],
  'logistics.plan': ['logistique.write'],
  'logistics.booking': ['logistique.write'],
  'logistics.correct': ['logistique.write'],
  'users.manage': ['admin.users'],
  // Palette des produits remplie par l'entrepôt JONAS, plus par le fournisseur (V1, 21/12/2026)
  'product.pallet': ['pim.palette.write'],
};

/** Toute l'équipe V1 : fichiers lus et déposés (0002, règle 104), fonctions IA (api/_membre.ts, règle 103) */
const V1_TEAM_V2 = ['ged.read', 'ged.write', 'ia.use'];
/** Modifier les fiches produit (canEditProduct) */
const V1_EDIT_PRODUCT_V2 = ['pim.write', 'pim.import', 'pim.export', 'dam.write', 'prix.vente.write'];

/** Droits V2 d'un droit V1 donné en plus à une personne (extraPerms) */
export function v2PermsOfV1Perm(perm: string): string[] {
  return V1_PERM_TO_V2[perm as V1Perm] ?? [];
}

/**
 * Droits V2 d'un rôle V1.
 * `allInternal` : liste de tous les droits internes V2 (le Pilote V1 a « accès complet »).
 */
export function v2PermsOfV1Role(role: V1Role, allInternal: string[]): string[] {
  const def = V1_ROLE_DEFS[role];
  if (role === 'pilote') return [...allInternal];
  if (def.portal) return role === 'fournisseur' ? ['portail.fournisseur'] : ['portail.transitaire'];
  const out = new Set<string>(V1_TEAM_V2);
  for (const m of def.modules) for (const p of V1_MODULE_TO_V2[m]) out.add(p);
  for (const perm of def.perms) for (const p of V1_PERM_TO_V2[perm]) out.add(p);
  if (V1_EDIT_PRODUCT_ROLES.includes(role)) for (const p of V1_EDIT_PRODUCT_V2) out.add(p);
  // Vision complète (tous les modules V1) → cockpit direction
  if (ALL_MODULES.every((m) => def.modules.includes(m))) out.add('dashboard.direction');
  return [...out].sort();
}

/** Fin d'un accès temporaire V1 « jusqu'au JJ inclus, heure de Paris » → instant d'expiration (lendemain 00:00 à Paris) */
export function v1TempAccessExpiry(until: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) return null;
  const [y, m, d] = until.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const day = next.toISOString().slice(0, 10);
  return `${day} 00:00:00 Europe/Paris`;
}
