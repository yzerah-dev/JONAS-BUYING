/**
 * Rendu Markdown du rapport de migration Pilot V1 → V2.
 *
 * Deux versions :
 *  - complète (public = false) : pour l'équipe projet, conservée HORS du dépôt (elle contient les paramètres
 *    financiers V1, les identifiants des comptes et les codes fournisseurs) ;
 *  - publique (public = true) : chiffres agrégés et anomalies par référence article, n° de commande ou
 *    n° de conteneur uniquement. Aucun prix, montant, e-mail, nom de personne ni code fournisseur.
 */
import type { Anomalie, RapportMigration } from './v1-vers-v2';

export interface OptionsRendu {
  public: boolean;
  /** Base cible (ex. « PGlite en mémoire ») */
  cible?: string;
}

/** Échappe une valeur pour une cellule de tableau Markdown */
const cel = (v: unknown): string =>
  String(v ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim() || '—';
const nb = (n: number) => n.toLocaleString('fr-FR');

function tableau(entetes: string[], lignes: unknown[][]): string {
  if (!lignes.length) return '_Aucun._\n';
  return [`| ${entetes.join(' | ')} |`, `| ${entetes.map(() => '---').join(' | ')} |`, ...lignes.map((l) => `| ${l.map(cel).join(' | ')} |`)].join('\n') + '\n';
}

const LIBELLES_COMPTES: Record<string, string> = {
  classification_noeuds: 'Classification : nœuds (rayon › famille › sous-famille › sous-sous-famille)',
  marques: 'Marques',
  fournisseurs: 'Fournisseurs',
  contacts_fournisseurs: 'Contacts fournisseurs',
  organisations_fournisseurs: 'Organisations « fournisseur »',
  transitaires: 'Transitaires',
  utilisateurs: 'Comptes utilisateurs (inactifs)',
  articles: 'Articles',
  articles_fournisseurs: 'Liens article ↔ fournisseur',
  conditionnements: 'Conditionnements (carton master, unité)',
  traductions: 'Désignations traduites (packs)',
  offres: 'Offres de prix',
  commandes: 'Commandes (proformas)',
  lignes_commande: 'Lignes de commande',
  paiements: 'Paiements (réellement payés)',
  prix: 'Prix d’achat (historique)',
  conteneurs: 'Conteneurs',
  conteneurs_commandes: 'Liens conteneur ↔ commande',
  conteneurs_lignes: 'Affectations conteneur ↔ ligne',
  fichiers: 'Fichiers (clés de stockage V1)',
  medias: 'Médias DAM (photos, logos)',
  liens_medias: 'Liens médias ↔ objets',
  documents: 'Documents GED (proformas, BL, factures…)',
  journal: 'Journal V1 → journal d’audit',
  historiques: 'Historiques (commandes, conteneurs, articles) → journal d’audit',
};

/** Objets dont la clé peut figurer dans la version publique (références, n° de commande, n° de conteneur, offres) */
const OBJETS_PUBLICS = new Set(['article', 'commande', 'conteneur', 'offre']);

export function rapportEnMarkdown(r: RapportMigration, o: OptionsRendu): string {
  const out: string[] = [];
  const p = (s = '') => out.push(s);
  const anomaliesPubliques = r.anomalies.filter((a) => OBJETS_PUBLICS.has(a.objet));
  const autres = r.anomalies.filter((a) => !OBJETS_PUBLICS.has(a.objet));

  p(o.public ? '# 08 — Rapport de migration des données Pilot V1 → Pilot V2' : '# Rapport complet de migration Pilot V1 → Pilot V2 (CONFIDENTIEL)');
  p();
  if (o.public) {
    p('> Version publiable du rapport : chiffres agrégés et anomalies par référence article, n° de commande ou n° de conteneur.');
    p('> Aucun prix, montant, e-mail ni nom de personne. Le rapport complet (JSON + Markdown) est conservé hors du dépôt, avec la sauvegarde V1.');
  } else {
    p('> Document interne : contient les paramètres financiers V1, les identifiants des comptes et les codes fournisseurs. Ne pas publier ni committer.');
  }
  p();
  p(`- Outil : \`${r.outil}\` — exécuté le ${r.execute_le.replace('T', ' à ').replace(/\.\d+Z$/, ' UTC')}`);
  if (o.cible) p(`- Base cible : ${o.cible}`);
  p(`- Source : sauvegarde V1, ${nb(r.source.documents)} documents (${Object.entries(r.source.par_collection).map(([k, v]) => `${k} ${nb(v)}`).join(', ')}), ${nb(r.source.membres)} comptes, manifeste de ${r.source.fichiers_manifeste === null ? '— (non fourni)' : nb(r.source.fichiers_manifeste)} fichiers`);
  p('- Exécution : une seule transaction (tout ou rien) ; idempotente (clés V1 : `v1_id`, codes, e-mails, clés de stockage, clés du journal) ; aucune donnée corrigée, les écarts sont signalés ci-dessous.');
  if (r.migrations_schema_appliquees?.length) p(`- Schéma V2 appliqué avant la reprise : ${r.migrations_schema_appliquees.join(', ')}`);
  p();

  p('## Correspondances V1 → V2');
  p();
  p(
    tableau(
      ['Collection V1', 'Tables V2', 'Clé de reprise (idempotence)'],
      [
        ['settings (classTree, classCodes, classLeaves, lists)', 'classification_nodes, classification_lists (importClassificationV1 + verifyClassification)', 'chemin V1 (path)'],
        ['settings (fx, landed, company…)', 'non écrits en base : consignés dans le rapport (emplacements proposés § 8)', '—'],
        ['private', 'fusionné avec le document « collection:id » avant reprise (la donnée réservée fait foi)', '—'],
        ['brands', 'brands (code = id V1, signature → description)', 'v1_id / code'],
        ['suppliers', 'suppliers, supplier_contacts, organizations (fournisseur), logo → DAM', 'v1_id / code'],
        ['containers.forwarder', 'forwarders, organizations (transitaire) ; « Vente FOB » exclu', 'code'],
        ['users + members', 'users (INACTIFS), user_roles (rôle proposé) ; aucun secret', 'e-mail'],
        ['products (hors offres)', 'products, product_suppliers, packaging_levels, product_prices, translations, files + media_assets / media_versions / media_links', 'v1_id ; clé de stockage des fichiers'],
        ['products (kind « quotation »)', 'offers', 'v1_id'],
        ['proformas', 'purchase_orders, order_lines, payments (payés uniquement), documents GED (versions de la proforma)', 'v1_id / code'],
        ['containers', 'containers, container_orders, container_lines (affectations), documents GED (BL, factures…)', 'v1_id / code'],
        ['journal + historiques', 'audit_log (« v1.journal », « v1.historique »), texte conservé', 'clé V1 dans changes.v1_cle'],
      ],
    ),
  );

  p('## 1. Comptes avant / après');
  p();
  p(
    tableau(
      ['Objet', 'V1 (avant)', 'Insérés', 'Déjà présents', 'Non repris', 'Total V2 (après)'],
      Object.entries(r.comptes).map(([k, c]) => [LIBELLES_COMPTES[k] ?? k, nb(c.v1), nb(c.inseres), nb(c.deja_presents), nb(c.non_migres), nb(c.total_v2)]),
    ),
  );
  p('« Non repris » : objet V1 impossible à reprendre sans inventer de donnée (voir anomalies et § 9). Les fichiers sont comptés une fois par clé de stockage. Prix : « déjà présents » = prix en euros identiques au prix fournisseur déjà repris en EUR (non dupliqués), « non repris » = prix nuls.');
  p();

  p('## 2. Classification validée (V1 conservée à l’identique)');
  p();
  const c = r.classification;
  p(`- Contrôle : **${c.ok ? 'CONFORME' : 'NON CONFORME'}** — ${nb(c.trouve)} nœuds trouvés pour ${nb(c.attendu)} attendus (libellés, parents et codes TCI identiques) ; ${nb(c.noeuds_crees)} créés à cette exécution ; ${nb(c.valeurs_listes_creees)} valeurs de listes reprises.`);
  if (!c.ok) p(`- Écarts : ${c.manquants.length} manquants, ${c.codes_differents.length} codes différents, ${c.parents_differents.length} parents différents, ${c.noeuds_v1_en_trop.length} nœuds V1 en trop.`);
  const ac = r.articles_classification;
  const totalArt = ac.complet + ac.partiel + ac.hors_arborescence + ac.vide;
  p();
  p('Rattachement des articles (nœud existant le plus précis, jamais inventé) :');
  p();
  p(
    tableau(
      ['Statut', 'Articles', 'Part', 'Traitement'],
      [
        ['complet', nb(ac.complet), pct(ac.complet, totalArt), 'Rattaché au nœud exact'],
        ['partiel', nb(ac.partiel), pct(ac.partiel, totalArt), 'Rattaché au nœud existant le plus précis ; valeurs V1 conservées (v1_classification)'],
        ['hors_arborescence', nb(ac.hors_arborescence), pct(ac.hors_arborescence, totalArt), 'Non rattaché (classification vide) ; valeurs V1 conservées'],
        ['vide', nb(ac.vide), pct(ac.vide, totalArt), 'Non rattaché (aucune valeur en V1)'],
      ],
    ),
  );
  p(`### Articles à compléter (${nb(ac.non_complets.length)})`);
  p();
  p(
    tableau(
      ['Référence', 'Statut', 'Rayon V1', 'Famille V1', 'Sous-famille V1', 'Sous-sous-famille V1', 'Nœud retenu'],
      [...ac.non_complets]
        .sort((a, b) => a.statut.localeCompare(b.statut) || a.ref.localeCompare(b.ref))
        .map((x) => [x.ref, x.statut, x.valeurs_v1.rayon, x.valeurs_v1.famille, x.valeurs_v1.sousFamille, x.valeurs_v1.sousSousFamille, x.chemin_retenu]),
    ),
  );

  p('## 3. Correspondances de statuts V1 → V2');
  p();
  for (const [k, titre] of [
    ['articles', 'Articles'],
    ['commandes', 'Commandes'],
    ['conteneurs', 'Conteneurs'],
    ['offres', 'Offres de prix'],
  ] as const) {
    const m = r.correspondances_statuts[k];
    if (!Object.keys(m).length) continue;
    p(`**${titre}** : ${Object.entries(m).map(([cor, n]) => `${cor} (${nb(n)})`).join(' ; ')}`);
    p();
  }

  p('## 4. Anomalies (signalées, non corrigées)');
  p();
  p('### 4.1 Doublons');
  p();
  p(`- EAN en double : ${nb(r.doublons.ean.length)}`);
  for (const x of r.doublons.ean) p(`  - ${x.ean} : ${x.refs.join(', ')}`);
  p(`- Références en double : ${nb(r.doublons.ref.length)}`);
  for (const x of r.doublons.ref) p(`  - ${x.ref} : articles V1 ${x.articles_v1.join(', ')}`);
  p(`- N° de conteneur en double : ${nb(r.doublons.numero_conteneur.length)}`);
  for (const x of r.doublons.numero_conteneur) p(`  - ${x.numero} : ${x.conteneurs.join(', ')}`);
  p();
  p('### 4.2 Codes EAN');
  p();
  p(`- EAN invalides (contrôle GS1) : ${nb(r.ean_invalides.length)}`);
  for (const x of r.ean_invalides) p(`  - ${x.ref} : ${x.ean} — ${x.motif}`);
  p(`- Articles sans EAN : ${nb(r.articles_sans_ean.length)}${r.articles_sans_ean.length ? ` — ${r.articles_sans_ean.join(', ')}` : ''}`);
  p();
  p('### 4.3 Lignes de commande orphelines');
  p();
  p(tableau(['Commande', 'Article V1', 'Motif'], r.lignes_orphelines.map((x) => [x.commande, x.article_v1, x.motif])));
  p('### 4.4 Affectations de conteneur orphelines');
  p();
  p(tableau(['Conteneur', 'Commande', 'Article V1', 'Motif'], r.affectations_orphelines.map((x) => [x.conteneur, x.commande, x.article_v1, x.motif])));
  p('### 4.5 Fournisseurs manquants');
  p();
  if (o.public) {
    const parObjet = compterPar(r.fournisseurs_manquants.map((x) => x.objet));
    p(r.fournisseurs_manquants.length ? `${nb(r.fournisseurs_manquants.length)} références à un fournisseur absent (${fmtCompte(parObjet)}) :` : '_Aucun._');
    for (const x of r.fournisseurs_manquants.filter((x) => OBJETS_PUBLICS.has(x.objet))) p(`- ${x.objet} ${x.cle}`);
  } else p(tableau(['Objet', 'Clé', 'Fournisseur V1'], r.fournisseurs_manquants.map((x) => [x.objet, x.cle, x.fournisseur_v1])));
  p();
  p('### 4.6 Fichiers absents du stockage V1');
  p();
  // Un même fichier peut être référencé par plusieurs objets (ex. un BL commun à deux conteneurs)
  const distincts = new Set(r.fichiers_absents.map((x) => x.fichier)).size;
  if (r.fichiers_absents.length) p(`${nb(r.fichiers_absents.length)} références vers ${nb(distincts)} fichiers distincts, présentes en V1 mais absentes du manifeste du stockage (non reprises).`);
  if (o.public) {
    if (r.fichiers_absents.length) p(); else p('_Aucun._');
    const parCle = new Map<string, number>();
    for (const x of r.fichiers_absents) if (OBJETS_PUBLICS.has(x.objet)) parCle.set(`${x.objet} ${x.cle}`, (parCle.get(`${x.objet} ${x.cle}`) ?? 0) + 1);
    for (const [k, n] of [...parCle].sort()) p(`- ${k} : ${nb(n)} fichier(s)`);
  } else if (r.fichiers_absents.length) {
    p();
    p(tableau(['Objet', 'Clé', 'Fichier (clé de stockage V1)'], r.fichiers_absents.map((x) => [x.objet, x.cle, x.fichier])));
  } else p('_Aucun._');
  p();
  p('### 4.7 Autres anomalies');
  p();
  p(tableau(['Type', 'Objet', 'Clé', 'Détail'], (o.public ? anomaliesPubliques : r.anomalies).map((a: Anomalie) => [a.type, a.objet, a.cle, a.detail])));
  if (o.public && autres.length) {
    p(`Anomalies sur des fournisseurs, comptes, marques ou le journal (détail dans le rapport complet) : ${fmtCompte(compterPar(autres.map((a) => `${a.type} (${a.objet})`)))}.`);
    p();
  }

  p('## 5. Comptes utilisateurs et rôles');
  p();
  p('Tous les comptes sont créés **inactifs** (activation par l’administrateur), sans mot de passe ni jeton ; la connexion V2 passe par Google Workspace. Décision de la direction du 21/12/2026 : **chaque compte garde son rôle V1**, avec les mêmes droits (correspondance des droits : `shared/roles-v1.ts`). Les droits V1 donnés en plus et les accès temporaires encore valables sont repris en exceptions de droit.');
  p();
  if (o.public) {
    const groupes = new Map<string, { n: number; crees: number; justification: string }>();
    for (const x of r.roles) {
      const k = `${x.role_v1}|${x.roles_v2.join(', ')}`;
      const g = groupes.get(k) ?? { n: 0, crees: 0, justification: x.justification };
      g.n++;
      if (x.compte_v2 === 'cree_inactif') g.crees++;
      groupes.set(k, g);
    }
    p(tableau(['Rôle V1', 'Rôle V2', 'Comptes', 'Créés (inactifs)', 'Statut', 'Justification'], [...groupes].map(([k, g]) => [k.split('|')[0], k.split('|')[1], g.n, g.crees, 'validé par la direction', g.justification])));
    const exc = r.roles.filter((x) => x.exceptions?.length).length;
    if (exc) {
      p();
      p(`Exceptions de droit reprises (droit V1 en plus, accès temporaire) : ${exc} compte(s) ; détail dans le rapport complet.`);
    }
  } else
    p(
      tableau(
        ['Compte V1', 'Rôle V1', 'Rôle V2', 'Actif V1', 'Compte V1 (membre)', 'Compte V2', 'Statut', 'Justification / exceptions / motif'],
        r.roles.map((x) => [x.utilisateur_v1, x.role_v1, x.roles_v2.join(', '), x.actif_v1 === null ? '—' : x.actif_v1 ? 'oui' : 'non', x.compte_membre_v1 ? 'oui' : 'non', x.compte_v2, x.statut, [x.justification, ...(x.exceptions ?? []), x.motif].filter(Boolean).join(' ; ')]),
      ),
    );

  p('## 6. Prix et paiements (nombres uniquement)');
  p();
  p(`- Prix d’achat repris : ${nb(r.prix.achat_devise_fournisseur)} en devise fournisseur (« paSupplier », source précisée), ${nb(r.prix.achat_eur)} en euros (« pa ») ; ${nb(r.prix.pa_identique_non_duplique)} prix en euros identiques au prix fournisseur en EUR non dupliqués ; ${nb(r.prix.prix_nuls_ignores)} prix nuls non repris.`);
  p(`- Paiements créés (uniquement ce qui est réellement payé) : ${nb(r.paiements.acomptes_crees)} acomptes, ${nb(r.paiements.soldes_crees)} soldes, ${nb(r.paiements.reglements_detailles)} règlements détaillés ; ${nb(r.paiements.montants_calcules)} montants recalculés (pourcentage × total des lignes V1) ; ${nb(r.paiements.sans_date_de_paiement)} sans date de paiement (non enregistrée en V1) ; ${nb(r.paiements.montant_nul_ignore)} ignorés (montant nul).`);
  p();

  p('## 7. Données réservées (collection « private ») fusionnées');
  p();
  const f = r.fusion_donnees_reservees;
  p(`- ${nb(f.documents)} documents réservés, ${nb(f.fusionnes)} fusionnés avec leur document d’origine avant reprise ; ${nb(f.orphelins.length)} sans document d’origine${f.orphelins.length ? ` (${f.orphelins.join(', ')})` : ''} ; ${nb(f.champs_en_double)} champs présents des deux côtés (la donnée réservée fait foi).`);
  p();

  p('## 8. Paramètres V1 non repris en base (consignés ici)');
  p();
  p(tableau(['Paramètre', 'Emplacement V2 proposé (à valider)'], r.parametres.emplacements_proposes.map((x) => [x.parametre, x.emplacement])));
  if (!o.public) {
    p('Valeurs V1 (confidentiel) :');
    p();
    p('```json');
    p(JSON.stringify(r.parametres.valeurs, null, 2));
    p('```');
    p();
  }

  p('## 9. Données non migrées et pourquoi');
  p();
  p(tableau(['Donnée', 'Nombre', 'Raison', 'Proposition'], r.non_migre.map((x) => [x.donnee, nb(x.nombre), x.raison, x.proposition])));

  p('## 10. Défauts du schéma V2 constatés (schéma non modifié)');
  p();
  p(tableau(['Table', 'Constat', 'Conséquence', 'Proposition'], r.defauts_schema.map((x) => [x.table, x.constat, x.consequence, x.proposition])));

  p('## 11. Décisions à valider par la direction');
  p();
  for (const d of r.decisions_a_valider) p(`- [ ] ${d}`);
  p();

  p('## 12. Relance et retour arrière');
  p();
  p('- La V1 n’est jamais modifiée : elle reste la référence tant que la V2 n’est pas validée.');
  p('- La reprise est une transaction unique : en cas d’erreur, rien n’est écrit (message « Migration annulée »).');
  p('- Relancer la reprise sur la même base ne double rien : les objets déjà repris sont comptés « déjà présents » et ne sont pas modifiés ; seuls les nouveaux objets V1 sont ajoutés.');
  p('- Le rapport d’une relance refait les contrôles de données (classification, EAN, doublons, lignes et affectations orphelines) ; les anomalies d’écriture (statuts, paiements, documents…) ne concernent que les objets insérés lors de cette relance.');
  p('- Retour arrière sur une base PostgreSQL : restaurer la sauvegarde `pg_dump` prise juste avant la reprise (procédure de sauvegarde / restauration V2).');
  p('- Répétition à blanc (par défaut) : `npx tsx migration/v1-vers-v2.ts <docs.ndjson> <members.json> --manifeste <fichiers.json> --out <dossier hors dépôt>` (PGlite en mémoire, rien n’est conservé).');
  p();
  return out.join('\n');
}

function pct(n: number, total: number) {
  return total ? `${((n / total) * 100).toFixed(1).replace('.', ',')} %` : '—';
}
function compterPar(cles: string[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const k of cles) m[k] = (m[k] ?? 0) + 1;
  return m;
}
const fmtCompte = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([k, v]) => `${k} : ${nb(v)}`)
    .join(', ');
