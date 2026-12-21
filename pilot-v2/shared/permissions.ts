/**
 * Catalogue des rôles et des droits de Pilot V2 (source de vérité par défaut).
 * Enregistré en base au démarrage (sans écraser les réglages de l'administrateur).
 * Les droits sont TOUJOURS vérifiés côté serveur ; l'écran ne fait que refléter.
 */

import { V1_ROLE_DEFS, v2PermsOfV1Role, type V1Role } from './roles-v1';

export type RoleKind = 'interne' | 'externe';
export interface RoleDef {
  code: string;
  label: string;
  kind: RoleKind;
  description: string;
}

export const ROLES: RoleDef[] = [
  // Rôles de la V1, repris à l'identique (libellé, description, droits) : voir shared/roles-v1.ts
  { code: 'pilote', label: V1_ROLE_DEFS.pilote.label, kind: 'interne', description: V1_ROLE_DEFS.pilote.description },
  { code: 'direction', label: V1_ROLE_DEFS.direction.label, kind: 'interne', description: V1_ROLE_DEFS.direction.description },
  { code: 'validateur', label: V1_ROLE_DEFS.validateur.label, kind: 'interne', description: V1_ROLE_DEFS.validateur.description },
  // Rôles du cahier des charges V2 (Acheteur, Designer, Finance, Logistique, Fournisseur, Transitaire : mêmes droits qu'en V1)
  { code: 'direction_generale', label: 'Direction générale', kind: 'interne', description: 'Vision complète, validations finales' },
  { code: 'direction_achats', label: 'Direction achats', kind: 'interne', description: 'Pilotage des achats et des acheteurs' },
  { code: 'acheteur', label: V1_ROLE_DEFS.acheteur.label, kind: 'interne', description: V1_ROLE_DEFS.acheteur.description },
  { code: 'chef_produit', label: 'Chef de produit', kind: 'interne', description: 'Fiches articles, gammes, prix de vente' },
  { code: 'designer', label: V1_ROLE_DEFS.designer.label, kind: 'interne', description: V1_ROLE_DEFS.designer.description },
  { code: 'marketing', label: 'Marketing', kind: 'interne', description: 'Contenus, chartes, validation graphique' },
  { code: 'juridique', label: 'Juridique', kind: 'interne', description: 'Contrats, licences, mentions' },
  { code: 'reglementaire', label: 'Réglementaire', kind: 'interne', description: 'Conformité produit (DIP, CPNP, CLP, FDS…)' },
  { code: 'qualite', label: 'Qualité', kind: 'interne', description: 'Inspections, non-conformités' },
  { code: 'finance', label: V1_ROLE_DEFS.finance.label, kind: 'interne', description: V1_ROLE_DEFS.finance.description },
  { code: 'logistique', label: V1_ROLE_DEFS.logistique.label, kind: 'interne', description: V1_ROLE_DEFS.logistique.description },
  { code: 'commercial', label: 'Commercial', kind: 'interne', description: 'Catalogues, tarifs autorisés, disponibilités' },
  { code: 'administrateur', label: 'Administrateur', kind: 'interne', description: 'Utilisateurs, droits, workflows, paramètres' },
  { code: 'fournisseur', label: V1_ROLE_DEFS.fournisseur.label, kind: 'externe', description: V1_ROLE_DEFS.fournisseur.description },
  { code: 'usine', label: 'Usine', kind: 'externe', description: 'Production des commandes de son fournisseur' },
  { code: 'agent_sourcing', label: 'Agent de sourcing', kind: 'externe', description: 'Fournisseurs qui lui sont confiés' },
  { code: 'transitaire', label: V1_ROLE_DEFS.transitaire.label, kind: 'externe', description: V1_ROLE_DEFS.transitaire.description },
  { code: 'laboratoire', label: 'Laboratoire', kind: 'externe', description: 'Rapports de tests des dossiers confiés' },
  { code: 'inspecteur', label: 'Inspecteur qualité', kind: 'externe', description: 'Inspections qui lui sont confiées' },
  { code: 'prestataire', label: 'Prestataire', kind: 'externe', description: 'Accès limité aux dossiers confiés' },
];

export interface PermDef {
  code: string;
  module: string;
  label: string;
  sensitive?: boolean;
}

export const PERMISSIONS: PermDef[] = [
  { code: 'dashboard.direction', module: 'pilotage', label: 'Cockpit direction' },
  { code: 'reporting.view', module: 'pilotage', label: 'Reporting' },
  { code: 'pim.read', module: 'pim', label: 'Consulter les articles' },
  { code: 'pim.write', module: 'pim', label: 'Modifier les articles' },
  { code: 'pim.palette.write', module: 'pim', label: 'Remplir la palette des produits (entrepôt)' },
  { code: 'pim.import', module: 'pim', label: 'Importer / modifier en masse' },
  { code: 'pim.export', module: 'pim', label: 'Exporter' },
  { code: 'pim.classification.admin', module: 'pim', label: 'Enrichir la classification et les attributs' },
  { code: 'dam.read', module: 'dam', label: 'Consulter les médias' },
  { code: 'dam.write', module: 'dam', label: 'Déposer / modifier des médias' },
  { code: 'ged.read', module: 'ged', label: 'Consulter les documents internes' },
  { code: 'ged.write', module: 'ged', label: 'Déposer des documents' },
  { code: 'ged.validate', module: 'ged', label: 'Valider des documents' },
  { code: 'ged.delete', module: 'ged', label: 'Mettre à la corbeille / restaurer' },
  { code: 'ged.read.finance', module: 'ged', label: 'Documents financiers', sensitive: true },
  { code: 'ged.read.juridique', module: 'ged', label: 'Documents juridiques (contrats, licences)', sensitive: true },
  { code: 'prix.achat.read', module: 'prix', label: "Voir les prix d'achat", sensitive: true },
  { code: 'prix.achat.write', module: 'prix', label: "Saisir les prix d'achat", sensitive: true },
  { code: 'prix.revient.read', module: 'prix', label: 'Voir les prix de revient', sensitive: true },
  { code: 'prix.vente.read', module: 'prix', label: 'Voir les prix de vente', sensitive: true },
  { code: 'prix.vente.write', module: 'prix', label: 'Saisir les prix de vente', sensitive: true },
  { code: 'marge.read', module: 'prix', label: 'Voir les marges', sensitive: true },
  { code: 'clients.read', module: 'prix', label: 'Voir les clients et affectations', sensitive: true },
  { code: 'fournisseurs.read', module: 'srm', label: 'Consulter les fournisseurs' },
  { code: 'fournisseurs.write', module: 'srm', label: 'Modifier les fournisseurs' },
  { code: 'fournisseurs.banque.read', module: 'srm', label: 'Voir les coordonnées bancaires', sensitive: true },
  { code: 'fournisseurs.banque.verify', module: 'srm', label: 'Vérifier un changement de coordonnées bancaires', sensitive: true },
  { code: 'sourcing.read', module: 'sourcing', label: 'Consulter sourcing et cotations' },
  { code: 'sourcing.write', module: 'sourcing', label: 'Lancer des RFQ, négocier' },
  { code: 'commandes.read', module: 'achats', label: 'Consulter les commandes' },
  { code: 'commandes.write', module: 'achats', label: 'Créer / modifier les commandes' },
  { code: 'commandes.validate', module: 'achats', label: 'Valider les commandes' },
  { code: 'design.read', module: 'design', label: 'Consulter les projets design' },
  { code: 'design.write', module: 'design', label: 'Travailler sur les projets design' },
  { code: 'design.validate', module: 'design', label: 'Valider les BAT (marketing)' },
  { code: 'conformite.read', module: 'conformite', label: 'Consulter la conformité' },
  { code: 'conformite.validate', module: 'conformite', label: 'Valider la conformité / mentions' },
  { code: 'qualite.read', module: 'qualite', label: 'Consulter la qualité' },
  { code: 'qualite.write', module: 'qualite', label: 'Inspections et non-conformités' },
  { code: 'production.read', module: 'production', label: 'Consulter le rétroplanning' },
  { code: 'production.write', module: 'production', label: 'Mettre à jour le rétroplanning' },
  { code: 'finance.read', module: 'finance', label: 'Consulter la finance achats', sensitive: true },
  { code: 'finance.taux', module: 'finance', label: 'Fixer les taux de change de référence', sensitive: true },
  { code: 'paiements.request', module: 'finance', label: 'Demander un paiement', sensitive: true },
  { code: 'paiements.approve', module: 'finance', label: 'Valider un paiement', sensitive: true },
  { code: 'paiements.confirm', module: 'finance', label: 'Confirmer un paiement effectué', sensitive: true },
  { code: 'logistique.read', module: 'logistique', label: 'Consulter conteneurs et réceptions' },
  { code: 'logistique.write', module: 'logistique', label: 'Bookings, conteneurs, réceptions' },
  { code: 'litiges.read', module: 'litiges', label: 'Consulter les litiges' },
  { code: 'litiges.write', module: 'litiges', label: 'Gérer les litiges' },
  { code: 'taches.manage', module: 'pilotage', label: 'Attribuer les tâches des autres' },
  { code: 'ia.use', module: 'ia', label: "Utiliser l'assistant IA" },
  { code: 'admin.users', module: 'admin', label: 'Gérer les utilisateurs et les droits', sensitive: true },
  { code: 'admin.workflows', module: 'admin', label: 'Modifier les workflows' },
  { code: 'admin.settings', module: 'admin', label: 'Paramètres et intégrations' },
  { code: 'audit.read', module: 'admin', label: "Consulter le journal d'audit", sensitive: true },
  { code: 'portail.fournisseur', module: 'portails', label: 'Portail fournisseur' },
  { code: 'portail.transitaire', module: 'portails', label: 'Portail transitaire' },
  { code: 'portail.labo', module: 'portails', label: 'Portail laboratoire / inspection' },
];

const ALL_INTERNAL_READ = ['pim.read', 'dam.read', 'ged.read', 'fournisseurs.read', 'commandes.read', 'design.read', 'conformite.read', 'qualite.read', 'production.read', 'logistique.read', 'litiges.read', 'sourcing.read', 'ia.use'];
const PRICES_ALL = ['prix.achat.read', 'prix.revient.read', 'prix.vente.read', 'marge.read', 'clients.read'];

const ALL_INTERNAL = PERMISSIONS.map((p) => p.code).filter((c) => !c.startsWith('portail.'));
const V1_ROLES: V1Role[] = ['pilote', 'direction', 'validateur', 'acheteur', 'designer', 'finance', 'logistique', 'fournisseur', 'transitaire'];

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  // Rôles V1 : droits traduits de la matrice V1 (shared/roles-v1.ts), sans rien ajouter ni retirer
  ...Object.fromEntries(V1_ROLES.map((r) => [r, v2PermsOfV1Role(r, ALL_INTERNAL)])),
  direction_generale: [
    ...ALL_INTERNAL_READ, ...PRICES_ALL, 'dashboard.direction', 'reporting.view', 'pim.write', 'pim.export', 'dam.write', 'ged.write', 'ged.validate',
    'ged.read.finance', 'ged.read.juridique', 'prix.achat.write', 'prix.vente.write', 'fournisseurs.write', 'commandes.write', 'commandes.validate',
    'design.validate', 'finance.read', 'paiements.approve', 'taches.manage', 'admin.users', 'audit.read', 'fournisseurs.banque.read',
  ],
  direction_achats: [
    ...ALL_INTERNAL_READ, ...PRICES_ALL, 'dashboard.direction', 'reporting.view', 'pim.write', 'pim.import', 'pim.export', 'dam.write', 'ged.write', 'ged.validate',
    'ged.read.finance', 'prix.achat.write', 'fournisseurs.write', 'sourcing.write', 'commandes.write', 'commandes.validate', 'production.write',
    'finance.read', 'paiements.request', 'paiements.approve', 'litiges.write', 'taches.manage', 'admin.users',
  ],
  chef_produit: [
    ...ALL_INTERNAL_READ, 'prix.vente.read', 'prix.revient.read', 'marge.read', 'clients.read', 'reporting.view', 'pim.write', 'pim.import', 'pim.export',
    'dam.write', 'ged.write', 'prix.vente.write', 'design.write',
  ],
  marketing: ['pim.read', 'pim.write', 'dam.read', 'dam.write', 'ged.read', 'ged.write', 'design.read', 'design.validate', 'conformite.read', 'prix.vente.read', 'commandes.read', 'ia.use'],
  juridique: ['pim.read', 'dam.read', 'ged.read', 'ged.write', 'ged.validate', 'ged.read.juridique', 'design.read', 'conformite.read', 'conformite.validate', 'fournisseurs.read', 'litiges.read', 'ia.use'],
  reglementaire: ['pim.read', 'pim.write', 'dam.read', 'ged.read', 'ged.write', 'ged.validate', 'design.read', 'conformite.read', 'conformite.validate', 'fournisseurs.read', 'ia.use'],
  qualite: ['pim.read', 'dam.read', 'dam.write', 'ged.read', 'ged.write', 'commandes.read', 'production.read', 'qualite.read', 'qualite.write', 'litiges.read', 'litiges.write', 'fournisseurs.read', 'ia.use'],
  commercial: ['pim.read', 'pim.export', 'dam.read', 'ged.read', 'prix.vente.read', 'clients.read', 'logistique.read', 'commandes.read', 'ia.use'],
  administrateur: ['admin.users', 'admin.workflows', 'admin.settings', 'audit.read', 'pim.read', 'pim.classification.admin'],
  usine: ['portail.fournisseur'],
  agent_sourcing: ['portail.fournisseur'],
  laboratoire: ['portail.labo'],
  inspecteur: ['portail.labo'],
  prestataire: [],
};

export const EXTERNAL_ROLES = new Set(ROLES.filter((r) => r.kind === 'externe').map((r) => r.code));

/** Données sensibles masquées selon les droits (à l'écran ET dans les réponses de l'API, exports, IA) */
export type SensitiveGroup = 'prix_achat' | 'prix_revient' | 'prix_vente' | 'marge' | 'clients' | 'banque' | 'finance';
export const SENSITIVE_PERMISSION: Record<SensitiveGroup, string> = {
  prix_achat: 'prix.achat.read',
  prix_revient: 'prix.revient.read',
  prix_vente: 'prix.vente.read',
  marge: 'marge.read',
  clients: 'clients.read',
  banque: 'fournisseurs.banque.read',
  finance: 'finance.read',
};

/** Type de prix → groupe sensible */
export const PRICE_KIND_GROUP: Record<string, SensitiveGroup> = {
  achat: 'prix_achat',
  revient_prev: 'prix_revient',
  revient_reel: 'prix_revient',
  vente_ht: 'prix_vente',
  pvc: 'prix_vente',
  promo: 'prix_vente',
  client: 'clients',
};

export function rolePermissions(roles: string[], table: Record<string, string[]> = ROLE_PERMISSIONS): Set<string> {
  const out = new Set<string>();
  for (const r of roles) for (const p of table[r] ?? []) out.add(p);
  return out;
}

/**
 * Niveau de conditionnement modifiable par une personne (règle unique, écran et serveur) :
 * tous les niveaux avec « Modifier les articles » ; la palette aussi avec « Remplir la palette des produits »
 * (entrepôt JONAS, donné à la Logistique). Jamais un partenaire externe : la palette n'est plus demandée au fournisseur.
 */
export function canWritePackaging(has: (perm: string) => boolean, level: string, external = false): boolean {
  if (external) return false;
  return has('pim.write') || (level === 'palette' && has('pim.palette.write'));
}
