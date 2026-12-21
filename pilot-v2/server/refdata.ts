/**
 * Données de référence (rôles, droits, types de documents, circuits de validation, règles de workflow,
 * entrepôts, intégrations). Insérées une seule fois : les réglages faits ensuite par l'administrateur sont conservés.
 */
import type { Db } from './db';
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from '../shared/permissions';

export const REFDATA_VERSION = '2026-12-21.3';

export const DOCUMENT_TYPES: { code: string; label: string; family: string; confidentiality: string; expires?: boolean; circuit?: string }[] = [
  { code: 'cotation', label: 'Cotation', family: 'achats', confidentiality: 'interne' },
  { code: 'proforma', label: 'Proforma', family: 'achats', confidentiality: 'partenaire' },
  { code: 'bon_commande', label: 'Bon de commande', family: 'achats', confidentiality: 'partenaire' },
  { code: 'contrat_fournisseur', label: 'Contrat fournisseur', family: 'juridique', confidentiality: 'juridique', expires: true },
  { code: 'confirmation_commande', label: 'Confirmation de commande', family: 'achats', confidentiality: 'partenaire' },
  { code: 'charte', label: 'Charte graphique', family: 'marketing', confidentiality: 'interne' },
  { code: 'bat', label: 'BAT', family: 'marketing', confidentiality: 'partenaire', circuit: 'bat' },
  { code: 'fichier_source', label: 'Fichier source', family: 'marketing', confidentiality: 'interne' },
  { code: 'notice', label: 'Notice', family: 'marketing', confidentiality: 'partenaire' },
  { code: 'licence', label: 'Contrat de licence', family: 'juridique', confidentiality: 'juridique', expires: true },
  { code: 'certificat', label: 'Certificat', family: 'juridique', confidentiality: 'partenaire', expires: true, circuit: 'conformite' },
  { code: 'rapport_test', label: 'Rapport de test', family: 'juridique', confidentiality: 'partenaire', expires: true, circuit: 'conformite' },
  { code: 'dip', label: 'DIP (dossier information produit)', family: 'juridique', confidentiality: 'interne', circuit: 'conformite' },
  { code: 'fds', label: 'FDS (fiche de données de sécurité)', family: 'juridique', confidentiality: 'partenaire', expires: true, circuit: 'conformite' },
  { code: 'declaration_conformite', label: 'Déclaration de conformité', family: 'juridique', confidentiality: 'partenaire', circuit: 'conformite' },
  { code: 'facture', label: 'Facture', family: 'finance', confidentiality: 'finance' },
  { code: 'justificatif_paiement', label: 'Justificatif de paiement', family: 'finance', confidentiality: 'finance' },
  { code: 'avoir', label: 'Avoir', family: 'finance', confidentiality: 'finance' },
  { code: 'audit_usine', label: "Audit d'usine", family: 'qualite', confidentiality: 'interne', expires: true },
  { code: 'rapport_inspection', label: "Rapport d'inspection", family: 'qualite', confidentiality: 'partenaire' },
  { code: 'reclamation', label: 'Réclamation', family: 'qualite', confidentiality: 'interne' },
  { code: 'packing_list', label: 'Packing list', family: 'logistique', confidentiality: 'partenaire' },
  { code: 'booking', label: 'Booking', family: 'logistique', confidentiality: 'partenaire' },
  { code: 'bl', label: 'Bill of Lading', family: 'logistique', confidentiality: 'partenaire' },
  { code: 'douane', label: 'Document douanier', family: 'logistique', confidentiality: 'interne' },
  { code: 'facture_transport', label: 'Facture de transport', family: 'finance', confidentiality: 'finance' },
  { code: 'bon_livraison', label: 'Bon de livraison', family: 'logistique', confidentiality: 'interne' },
  { code: 'reception', label: 'Document de réception', family: 'logistique', confidentiality: 'interne' },
  { code: 'autre', label: 'Autre', family: 'autre', confidentiality: 'interne' },
];

export const CIRCUITS = [
  {
    code: 'bat',
    label: 'Validation BAT',
    steps: [
      // Rôles V1 : étape « Direction » (V1 : Direction, Pilote en arbitrage), étape « partie légale » (V1 : Validation pack
      // à l'étape Moinard, et « Valider la partie légale » de la Direction), étape finale (Pilote en arbitrage)
      { step: 1, label: 'Marketing : graphisme', roles: ['marketing', 'chef_produit', 'direction_generale', 'direction', 'pilote'] },
      { step: 2, label: 'Juridique / réglementaire : mentions', roles: ['juridique', 'reglementaire', 'direction_generale', 'validateur', 'direction', 'pilote'] },
      { step: 3, label: 'Acheteur : BAT final', roles: ['acheteur', 'direction_achats', 'direction_generale', 'pilote'] },
    ],
  },
  { code: 'conformite', label: 'Validation conformité', steps: [{ step: 1, label: 'Réglementaire', roles: ['reglementaire', 'juridique', 'direction_generale', 'validateur', 'direction', 'pilote'] }] },
  {
    code: 'commande',
    label: 'Validation commande',
    steps: [
      { step: 1, label: 'Acheteur', roles: ['acheteur', 'direction_achats'] },
      { step: 2, label: 'Direction (au-delà du seuil)', roles: ['direction_achats', 'direction_generale', 'direction', 'pilote'] },
    ],
  },
];

/** Règles de workflow par défaut (modifiables par l'administrateur) */
export const WORKFLOW_RULES = [
  {
    code: 'commande_validee',
    label: 'Commande validée : lancer les équipes',
    event: 'order.validated',
    actions: [
      { type: 'task', role: 'designer', title: 'Créer le packaging', due_days: 10, priority: 'haute', per: 'product' },
      { type: 'task', role: 'validateur', title: 'Contrôler le dossier documentaire', due_days: 15, priority: 'normale', per: 'product' },
      { type: 'task', role: 'finance', title: "Valider l'acompte", due_days: 5, priority: 'haute' },
      { type: 'task', role: 'direction', title: "Programmer l'inspection finale", due_days: 30, priority: 'normale' },
      { type: 'task', role: 'logistique', title: 'Préparer le booking', due_days: 35, priority: 'normale' },
      { type: 'notify_supplier', title: 'Commande à confirmer' },
      { type: 'plan' },
    ],
  },
  {
    code: 'bat_a_valider',
    label: 'BAT déposé : validation marketing',
    event: 'design.submitted',
    actions: [{ type: 'task', role: 'direction', title: 'Valider le BAT', due_days: 3, priority: 'haute' }],
  },
  {
    code: 'bat_valide_marketing',
    label: 'BAT validé marketing : contrôle des mentions',
    event: 'design.marketing_ok',
    actions: [{ type: 'task', role: 'validateur', title: 'Contrôler les mentions du BAT', due_days: 3, priority: 'haute' }],
  },
  {
    code: 'bat_a_corriger',
    label: 'BAT à corriger : retour au designer',
    event: 'design.correction',
    actions: [{ type: 'task', role: 'designer', title: 'Corriger le BAT', due_days: 3, priority: 'haute', assign: 'designer' }],
  },
  {
    code: 'document_fournisseur',
    label: 'Document déposé par un fournisseur : à vérifier',
    event: 'document.supplier_uploaded',
    actions: [{ type: 'task', role: 'acheteur', title: 'Vérifier le document du fournisseur', due_days: 2, priority: 'normale', assign: 'buyer' }],
  },
  {
    code: 'retard_production',
    label: 'Retard signalé par le fournisseur',
    event: 'production.delay',
    actions: [{ type: 'task', role: 'acheteur', title: 'Traiter le retard de production', due_days: 1, priority: 'critique', assign: 'buyer' }],
  },
];

/**
 * Décision de la direction du 21/12/2026 : aucun compte V1 n'a les rôles Réglementaire, Marketing ou Qualité.
 * Leurs tâches automatiques vont à « Validation pack » (réglementaire) et à « Direction » (marketing, qualité).
 * Le dossier documentaire est contrôlé article par article : « Validation pack » ouvre les fiches produit, pas les commandes (comme en V1).
 * Sur une base existante, une action n'est remplacée que si elle est restée telle qu'à l'origine (réglages de l'administrateur conservés).
 */
export const TASK_ROLE_CHANGES: { rule: string; title: string; from: string; to: string }[] = [
  { rule: 'commande_validee', title: 'Contrôler le dossier documentaire', from: 'reglementaire', to: 'validateur' },
  { rule: 'commande_validee', title: "Programmer l'inspection finale", from: 'qualite', to: 'direction' },
  { rule: 'bat_a_valider', title: 'Valider le BAT', from: 'marketing', to: 'direction' },
  { rule: 'bat_valide_marketing', title: 'Contrôler les mentions du BAT', from: 'reglementaire', to: 'validateur' },
];

/** Même décision pour les responsables des étapes du rétroplanning (affichage « équipe … » sur la commande) */
export const PLAN_OWNER_CHANGES: { step: string; from: string; to: string }[] = [
  { step: 'bat', from: 'marketing', to: 'direction' },
  { step: 'conformite', from: 'reglementaire', to: 'validateur' },
  { step: 'inspection', from: 'qualite', to: 'direction' },
];

export const INTEGRATIONS = [
  { code: 'google_auth', label: 'Connexion Google Workspace' },
  { code: 'google_drive', label: 'Google Drive (Drive partagés)' },
  { code: 'gmail', label: 'Gmail' },
  { code: 'google_calendar', label: 'Google Agenda' },
  { code: 'google_sheets', label: 'Google Sheets' },
  { code: 'tci', label: 'ERP TCI' },
  { code: 'ia', label: 'Assistant IA' },
];

export const REAPPRO_TYPES = [
  { code: 'D0', name: 'Discount par défaut', rav: '0' },
  { code: 'DW', name: '20/80 FDR', rav: 'W' },
  { code: 'DP', name: '80/20 FDR', rav: 'P' },
  { code: 'DO', name: 'PUB', rav: 'O' },
  { code: 'D4', name: 'DESTOCKAGE', rav: '4' },
  { code: 'D5', name: 'EN SUPPRESSION', rav: '5' },
  { code: 'DF', name: 'FIN DE VIE', rav: 'F' },
  { code: 'D3', name: 'FDR LOCAL', rav: '3' },
  { code: 'DM', name: 'MAXI 0.5', rav: 'M' },
  { code: 'DX', name: 'MAXI 1', rav: '0' },
  { code: 'DY', name: 'MAXI 1.5', rav: '0' },
  { code: 'DZ', name: 'MAXI 2', rav: '0' },
  { code: 'CROSS', name: 'CROSS MARKET', rav: '' },
];

export async function ensureRefData(db: Db): Promise<boolean> {
  const cur = (await db.query<{ v: string }>("select v from schema_info where k = 'refdata_version'")).rows[0]?.v;
  if (cur === REFDATA_VERSION) return false;
  await db.tx(async (t) => {
    // Rôles absents de la base (première installation, ou rôle ajouté depuis) : ils reçoivent leurs droits par défaut.
    // Les rôles déjà présents gardent les droits réglés par l'administrateur.
    const newRoles = new Set<string>();
    for (const [i, r] of ROLES.entries()) {
      const ins = await t.query('insert into roles (code, label, kind, description, sort) values ($1,$2,$3,$4,$5) on conflict (code) do nothing returning code', [r.code, r.label, r.kind, r.description, i]);
      if (ins.rows.length) newRoles.add(r.code);
    }
    // Droit ajouté depuis (ex. « Remplir la palette des produits », 21/12/2026) : il n'a jamais pu être réglé par
    // l'administrateur, il est donc donné aux rôles qui l'ont par défaut ; les autres droits ne bougent pas.
    const newPerms = new Set<string>();
    for (const p of PERMISSIONS) {
      const ins = await t.query('insert into permissions (code, module, label, sensitive) values ($1,$2,$3,$4) on conflict (code) do nothing returning code', [p.code, p.module, p.label, !!p.sensitive]);
      if (ins.rows.length) newPerms.add(p.code);
    }
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      const grant = newRoles.has(role) ? perms : cur ? perms.filter((x) => newPerms.has(x)) : [];
      for (const perm of grant) await t.query('insert into role_permissions values ($1,$2) on conflict do nothing', [role, perm]);
    }
    // Circuits déjà en base : on y ajoute seulement les nouveaux rôles prévus par défaut à chaque étape
    if (cur && newRoles.size) {
      for (const c of CIRCUITS) {
        const row = (await t.query<{ steps: { step: number; roles: string[] }[] }>('select steps from validation_circuits where code = $1', [c.code])).rows[0];
        if (!row) continue;
        const steps = row.steps.map((s) => {
          const def = c.steps.find((d) => d.step === s.step);
          const add = (def?.roles ?? []).filter((r) => newRoles.has(r) && !s.roles.includes(r));
          return add.length ? { ...s, roles: [...s.roles, ...add] } : s;
        });
        await t.query('update validation_circuits set steps = $2 where code = $1', [c.code, JSON.stringify(steps)]);
      }
    }
    for (const d of DOCUMENT_TYPES) {
      await t.query('insert into document_types (code, label, family, confidentiality, expires, circuit_code) values ($1,$2,$3,$4,$5,$6) on conflict (code) do nothing', [
        d.code,
        d.label,
        d.family,
        d.confidentiality,
        !!d.expires,
        d.circuit ?? null,
      ]);
    }
    // Base existante : tâches automatiques et étapes des métiers sans compte V1 (décision du 21/12/2026)
    if (cur) {
      for (const ch of TASK_ROLE_CHANGES) {
        const row = (await t.query<{ actions: Record<string, unknown>[] }>('select actions from workflow_rules where code = $1', [ch.rule])).rows[0];
        const def = WORKFLOW_RULES.find((w) => w.code === ch.rule)?.actions.find((a) => a.title === ch.title);
        if (row && def) {
          let changed = false;
          const actions = row.actions.map((a) => {
            if (a.type !== 'task' || a.title !== ch.title || a.role !== ch.from) return a;
            changed = true;
            // Seuls l'équipe (et le découpage par article) changent : délai et priorité réglés par l'administrateur sont gardés
            return { ...a, role: ch.to, ...('per' in def && def.per ? { per: def.per } : {}) };
          });
          if (changed) await t.query('update workflow_rules set actions = $2 where code = $1', [ch.rule, JSON.stringify(actions)]);
        }
        // Tâches ouvertes non attribuées sur le même type d'élément : elles changent d'équipe
        const perProduct = !!def && 'per' in def && def.per === 'product';
        await t.query(
          `update tasks set role_code = $3 where rule_code = $1 and role_code = $2 and assignee_id is null and status not in ('fait','annule')
             and ($4::boolean = false or entity_type = 'product')`,
          [ch.rule, ch.from, ch.to, perProduct],
        );
      }
      for (const ch of PLAN_OWNER_CHANGES)
        await t.query("update production_steps set owner_role = $3 where code = $1 and owner_role = $2 and status <> 'fait'", [ch.step, ch.from, ch.to]);
    }
    for (const c of CIRCUITS) await t.query('insert into validation_circuits (code, label, steps) values ($1,$2,$3) on conflict (code) do nothing', [c.code, c.label, JSON.stringify(c.steps)]);
    for (const w of WORKFLOW_RULES)
      await t.query('insert into workflow_rules (code, label, event, actions) values ($1,$2,$3,$4) on conflict (code) do nothing', [w.code, w.label, w.event, JSON.stringify(w.actions)]);
    for (const i of INTEGRATIONS) await t.query('insert into integrations (code, label) values ($1,$2) on conflict (code) do nothing', [i.code, i.label]);
    for (const r of REAPPRO_TYPES) await t.query('insert into reappro_types (code, name, rav) values ($1,$2,$3) on conflict (code) do nothing', [r.code, r.name, r.rav]);
    for (const w of [
      { code: 'MEAUX', name: 'Entrepôt de Meaux', city: 'Meaux' },
      { code: 'PERONNE', name: 'Entrepôt de Péronne', city: 'Péronne' },
    ])
      await t.query('insert into warehouses (code, name, city) values ($1,$2,$3) on conflict (code) do nothing', [w.code, w.name, w.city]);
    await t.query("insert into legal_entities (code, name, country) values ('JONAS_FR', 'JONAS FRANCE', 'FR') on conflict (code) do nothing");
    const org = (await t.query<{ id: string }>("select id from organizations where kind = 'jonas' limit 1")).rows[0];
    if (!org) await t.query("insert into organizations (kind, name, country) values ('jonas', 'JONAS FRANCE', 'FR')");
    await t.query("insert into schema_info (k, v) values ('refdata_version', $1) on conflict (k) do update set v = excluded.v", [REFDATA_VERSION]);
  });
  return true;
}
