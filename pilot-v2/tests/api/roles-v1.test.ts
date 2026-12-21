/**
 * Rôles de la V1 repris à l'identique (décision de la direction du 21/12/2026).
 * 1. La matrice recopiée dans la V2 est exactement celle de la V1 (fichier V1 lu à la racine du dépôt).
 * 2. Les droits V2 qui en découlent reproduisent ce que chaque rôle pouvait voir et faire en V1.
 * 3. Sur l'API : signature des commandes, prix masqués, étape « partie légale » du BAT.
 * 4. Tâches automatiques : chacune va à un rôle V1 qui a des comptes (réglementaire → Validation pack ; marketing, qualité → Direction).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PERMISSIONS, ROLE_PERMISSIONS, ROLES } from '../../shared/permissions';
import { V1_ROLE_DEFS, v1TempAccessExpiry } from '../../shared/roles-v1';
import { demoEnv, freshDb } from './helpers';
import { ensureRefData, WORKFLOW_RULES } from '../../server/refdata';
import { DEFAULT_PLAN } from '../../shared/calc';

const here = path.dirname(fileURLToPath(import.meta.url));
const V1_FILE = path.resolve(here, '../../../src/data/permissions.ts');
const perms = (role: string) => new Set(ROLE_PERMISSIONS[role]);
const PRICES = ['prix.achat.read', 'prix.revient.read', 'prix.vente.read', 'marge.read', 'clients.read', 'finance.read'];

test('la matrice des rôles recopiée en V2 est exactement celle de la V1', { skip: !fs.existsSync(V1_FILE) && 'V1 absente' }, async () => {
  const v1 = (await import(pathToFileURL(V1_FILE).href)) as { ROLE_DEFS: Record<string, unknown> };
  assert.deepEqual(V1_ROLE_DEFS, v1.ROLE_DEFS);
});

test('les 9 rôles V1 existent en V2 avec le même libellé', () => {
  for (const [code, def] of Object.entries(V1_ROLE_DEFS)) {
    const r = ROLES.find((x) => x.code === code);
    assert.ok(r, code);
    assert.equal(r.label, def.label, code);
    assert.equal(r.kind, def.portal ? 'externe' : 'interne', code);
  }
});

test('droits V2 des rôles V1 : ce que chacun voyait et faisait en V1, rien de plus', () => {
  // Pilote : accès complet
  const internes = PERMISSIONS.map((p) => p.code).filter((c) => !c.startsWith('portail.'));
  assert.deepEqual([...perms('pilote')].sort(), [...internes].sort());
  // Direction : signe les commandes, gère les utilisateurs, voit tout, valide la partie légale ; n'enregistre pas les paiements
  const dir = perms('direction');
  for (const p of ['commandes.validate', 'admin.users', 'dashboard.direction', 'audit.read', 'conformite.validate', 'paiements.approve', 'logistique.write', ...PRICES]) assert.ok(dir.has(p), `direction : ${p}`);
  for (const p of ['paiements.confirm', 'design.write', 'admin.settings', 'ged.delete']) assert.ok(!dir.has(p), `direction sans ${p}`);
  // Acheteur : prépare les commandes mais ne les signe pas ; consolide les conteneurs ; voit les prix
  const ach = perms('acheteur');
  for (const p of ['commandes.write', 'paiements.request', 'logistique.write', 'pim.write', 'taches.manage', ...PRICES]) assert.ok(ach.has(p), `acheteur : ${p}`);
  for (const p of ['commandes.validate', 'paiements.approve', 'paiements.confirm', 'dashboard.direction', 'audit.read', 'admin.users']) assert.ok(!ach.has(p), `acheteur sans ${p}`);
  // Designer : ses packs ; ni commandes ni prix (V1 : pas de module Proformas, pas de « Voir la finance »)
  const des = perms('designer');
  for (const p of ['design.write', 'dam.write', 'pim.read']) assert.ok(des.has(p), `designer : ${p}`);
  for (const p of ['commandes.read', 'pim.write', 'logistique.read', ...PRICES]) assert.ok(!des.has(p), `designer sans ${p}`);
  // Validation pack : produits et design en lecture, aucun prix
  const val = perms('validateur');
  for (const p of ['design.read', 'pim.read']) assert.ok(val.has(p), `validateur : ${p}`);
  for (const p of ['commandes.read', 'design.write', 'pim.write', ...PRICES]) assert.ok(!val.has(p), `validateur sans ${p}`);
  // Finance : paiements et prix ; pas de catalogue ni de conteneurs (V1 : pas de module Produits ni Conteneurs) ; ne signe pas
  const fin = perms('finance');
  for (const p of ['paiements.request', 'paiements.confirm', 'finance.taux', 'commandes.read', 'fournisseurs.banque.read', ...PRICES]) assert.ok(fin.has(p), `finance : ${p}`);
  for (const p of ['pim.read', 'logistique.read', 'commandes.validate', 'paiements.approve']) assert.ok(!fin.has(p), `finance sans ${p}`);
  // Logistique : conteneurs et bookings ; aucun prix
  const log = perms('logistique');
  for (const p of ['logistique.write', 'pim.read', 'commandes.read']) assert.ok(log.has(p), `logistique : ${p}`);
  for (const p of ['commandes.write', ...PRICES]) assert.ok(!log.has(p), `logistique sans ${p}`);
  // Portails
  assert.deepEqual(ROLE_PERMISSIONS.fournisseur, ['portail.fournisseur']);
  assert.deepEqual(ROLE_PERMISSIONS.transitaire, ['portail.transitaire']);
});

test('accès temporaire V1 « jusqu’au JJ inclus » : fin le lendemain à 0 h, heure de Paris', () => {
  assert.equal(v1TempAccessExpiry('2026-12-31'), '2027-01-01 00:00:00 Europe/Paris');
  assert.equal(v1TempAccessExpiry('2026-02-28'), '2026-03-01 00:00:00 Europe/Paris');
  assert.equal(v1TempAccessExpiry('31/12/2026'), null);
});

test('API : seule la Direction (ou le Pilote) signe une commande ; la Validation pack valide la partie légale du BAT', async () => {
  const env = await demoEnv();
  const o5 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0005');
  // Acheteuse : prépare, ne signe pas (V1 : « proforma.sign » réservé à la Direction et au Pilote)
  const lea = await env.login('lea.');
  assert.equal((await lea.post(`/orders/${o5}/validate`)).status, 403);
  const nadia = await env.login('nadia.');
  assert.equal((await nadia.post(`/orders/${o5}/validate`)).status, 200);

  // Validation pack : n'a pas l'étape 1, a l'étape 2 (partie légale) ; la designer n'a aucune étape
  const dp1 = await env.idOf('design_projects', 'code', 'DEMO-DES-001');
  const val = (await env.db.query<{ id: string }>("select v.id from validation_requests v join document_links l on l.document_id = v.entity_id where l.entity_id = $1 and v.status = 'en_cours'", [dp1])).rows[0].id;
  const bruno = await env.login('bruno.');
  assert.equal((await bruno.post(`/validations/${val}/decide`, { decision: 'approuve' })).status, 403, 'étape 1 : pas la sienne');
  assert.equal((await nadia.post(`/validations/${val}/decide`, { decision: 'approuve' })).status, 200, 'étape 1 : la Direction (étape « Direction » de la V1)');
  assert.equal((await env.login('sarah.')).userId.length > 0, true);
  assert.equal((await (await env.login('sarah.')).post(`/validations/${val}/decide`, { decision: 'approuve' })).status, 403);
  assert.equal((await bruno.post(`/validations/${val}/decide`, { decision: 'approuve' })).status, 200, 'étape 2 : partie légale');

  // Prix masqués pour la Validation pack et la Logistique, visibles pour la Direction et le Pilote
  const prod = (await env.db.query<{ id: string }>("select id from products where ref like 'DEMO-%' order by ref limit 1")).rows[0].id;
  const fiche = async (who: string) => (await (await env.login(who)).get(`/products/${prod}`)).body;
  for (const who of ['bruno.', 'karim.']) {
    const b = await fiche(who);
    assert.ok(!JSON.stringify(b.prices ?? []).includes('"achat"'), `${who} ne voit pas le prix d'achat`);
  }
  for (const who of ['nadia.', 'yann.']) {
    const b = await fiche(who);
    assert.ok(JSON.stringify(b.prices ?? []).includes('"achat"'), `${who} voit le prix d'achat`);
  }
});

test('base déjà installée : les rôles V1 sont ajoutés avec leurs droits, sans écraser les réglages de l’administrateur', async () => {
  const db = await freshDb();
  // État d'une base installée avant l'ajout des rôles V1, avec un réglage fait par l'administrateur
  await db.query("delete from roles where code in ('pilote','direction','validateur')");
  await db.query(
    "update validation_circuits set steps = (select jsonb_agg(jsonb_set(s, '{roles}', (select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(s->'roles') r where r #>> '{}' not in ('pilote','direction','validateur')))) from jsonb_array_elements(steps) s)",
  );
  await db.query("insert into role_permissions values ('acheteur', 'ged.delete')");
  await db.query("update schema_info set v = 'ancienne' where k = 'refdata_version'");
  assert.equal(await ensureRefData(db), true);
  const n = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0].n;
  assert.equal(await n("select count(*)::int n from role_permissions where role_code = 'pilote'"), ROLE_PERMISSIONS.pilote.length);
  assert.equal(await n("select count(*)::int n from role_permissions where role_code = 'validateur'"), ROLE_PERMISSIONS.validateur.length);
  assert.equal(await n("select count(*)::int n from role_permissions where role_code = 'acheteur' and permission_code = 'ged.delete'"), 1, 'réglage administrateur conservé');
  const bat = (await db.query<{ steps: { step: number; roles: string[] }[] }>("select steps from validation_circuits where code = 'bat'")).rows[0].steps;
  assert.ok(bat.find((s) => s.step === 2)?.roles.includes('validateur'), 'Validation pack ajoutée à l’étape « mentions »');
  assert.ok(bat.find((s) => s.step === 1)?.roles.includes('direction'));
  assert.ok(!bat.find((s) => s.step === 1)?.roles.includes('validateur'));
});

const V1_INTERNES = Object.entries(V1_ROLE_DEFS).filter(([, d]) => !d.portal).map(([c]) => c);

test('tâches automatiques et étapes du planning : toutes confiées à un rôle V1 (aucune tâche sans destinataire)', () => {
  for (const w of WORKFLOW_RULES)
    for (const a of w.actions) if (a.type === 'task') assert.ok(V1_INTERNES.includes(a.role as string), `${w.code} / ${a.title} → ${a.role}`);
  for (const s of DEFAULT_PLAN) assert.ok(V1_INTERNES.includes(s.role as string), `${s.code} → ${s.role}`);
  const role = (rule: string, title: string) => WORKFLOW_RULES.find((w) => w.code === rule)?.actions.find((a) => a.title === title);
  assert.equal(role('commande_validee', 'Contrôler le dossier documentaire')?.role, 'validateur');
  assert.equal((role('commande_validee', 'Contrôler le dossier documentaire') as { per?: string }).per, 'product', 'article par article');
  assert.equal(role('bat_valide_marketing', 'Contrôler les mentions du BAT')?.role, 'validateur');
  assert.equal(role('bat_a_valider', 'Valider le BAT')?.role, 'direction');
  assert.equal(role('commande_validee', "Programmer l'inspection finale")?.role, 'direction');
});

test('API : la Validation pack reçoit le contrôle réglementaire et peut ouvrir chaque article ; la Direction reçoit marketing et qualité', async () => {
  const env = await demoEnv();
  const o5 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0005');
  const nadia = await env.login('nadia.');
  const bruno = await env.login('bruno.');
  assert.equal((await nadia.post(`/orders/${o5}/validate`)).status, 200);

  const produits = (await env.db.query<{ product_id: string }>('select distinct product_id from order_lines where order_id = $1', [o5])).rows.map((r) => r.product_id).sort();
  const dossier = (
    await env.db.query<{ entity_type: string; entity_id: string; role_code: string }>(
      "select entity_type, entity_id, role_code from tasks where rule_code = 'commande_validee' and title like 'Contrôler le dossier documentaire%' and entity_id = any($1::uuid[])",
      [produits],
    )
  ).rows;
  assert.deepEqual(dossier.map((t) => t.entity_id).sort(), produits, 'une tâche par article de la commande');
  assert.ok(dossier.every((t) => t.entity_type === 'product' && t.role_code === 'validateur'));
  const insp = (await env.db.query<{ role_code: string }>("select role_code from tasks where rule_code = 'commande_validee' and entity_id = $1 and title like 'Programmer l''inspection%'", [o5])).rows;
  assert.deepEqual(insp.map((t) => t.role_code), ['direction']);

  // Bruno voit ses tâches et ouvre l'article concerné ; la commande ne lui est pas ouverte (comme en V1)
  const mesTaches = (await bruno.get('/tasks?status=open')).body.tasks as { entity_id: string; title: string }[];
  for (const pid of produits) assert.ok(mesTaches.some((t) => t.entity_id === pid && t.title.startsWith('Contrôler le dossier documentaire')), 'tâche visible');
  for (const pid of produits) assert.equal((await bruno.get(`/products/${pid}`)).status, 200, 'article ouvert');
  assert.equal((await bruno.get(`/orders/${o5}`)).status, 404);
  // Nadia (Direction) voit l'inspection et la validation marketing du BAT déposé
  const sesTaches = (await nadia.get('/tasks?status=open')).body.tasks as { entity_id: string; title: string }[];
  assert.ok(sesTaches.some((t) => t.entity_id === o5 && t.title.startsWith("Programmer l'inspection finale")));
  const dp1 = await env.idOf('design_projects', 'code', 'DEMO-DES-001');
  assert.ok(sesTaches.some((t) => t.entity_id === dp1 && t.title.startsWith('Valider le BAT')));

  // Étape 1 du BAT validée → contrôle des mentions pour la Validation pack, qui ouvre le projet
  const val = (await env.db.query<{ id: string }>("select v.id from validation_requests v join document_links l on l.document_id = v.entity_id where l.entity_id = $1 and v.status = 'en_cours'", [dp1])).rows[0].id;
  assert.equal((await nadia.post(`/validations/${val}/decide`, { decision: 'approuve' })).status, 200);
  const t2 = (await bruno.get('/tasks?status=open')).body.tasks as { entity_id: string; title: string }[];
  assert.ok(t2.some((t) => t.entity_id === dp1 && t.title.startsWith('Contrôler les mentions du BAT')));
  assert.equal((await bruno.get(`/design/projects/${dp1}`)).status, 200);

  // Planning de la commande : responsables Direction / Validation pack
  const steps = Object.fromEntries((await env.db.query<{ code: string; owner_role: string }>('select code, owner_role from production_steps where order_id = $1', [o5])).rows.map((r) => [r.code, r.owner_role]));
  assert.deepEqual([steps.bat, steps.conformite, steps.inspection], ['direction', 'validateur', 'direction']);
  // Plus aucune tâche automatique pour une équipe sans compte
  const orphelines = (await env.db.query<{ n: number }>("select count(*)::int n from tasks where rule_code is not null and role_code in ('reglementaire','marketing','qualite')")).rows[0].n;
  assert.equal(orphelines, 0);
});

test('base déjà installée : les tâches automatiques changent d’équipe, les réglages de l’administrateur sont gardés', async () => {
  const db = await freshDb();
  // Règles telles qu'avant la décision, dont un délai réglé par l'administrateur et une action qu'il a renommée
  const avant = (code: string, f: (a: Record<string, unknown>) => Record<string, unknown>) =>
    db.query('update workflow_rules set actions = $2 where code = $1', [code, JSON.stringify(WORKFLOW_RULES.find((w) => w.code === code)!.actions.map((a) => f({ ...a })))]);
  await avant('commande_validee', (a) => {
    if (a.title === 'Contrôler le dossier documentaire') return { ...a, role: 'reglementaire', per: undefined, due_days: 20 };
    if (a.title === "Programmer l'inspection finale") return { ...a, role: 'qualite' };
    return a;
  });
  await avant('bat_a_valider', (a) => ({ ...a, role: 'marketing' }));
  await avant('bat_valide_marketing', (a) => ({ ...a, role: 'reglementaire', title: 'Mentions légales (réglage admin)' }));
  // Tâches ouvertes et étape de planning créées avant la décision
  const sup = (await db.query<{ id: string }>("insert into suppliers (code, name) values ('T-1', 'Fournisseur test') returning id")).rows[0].id;
  const ord = (await db.query<{ id: string }>("insert into purchase_orders (code, supplier_id) values ('T-PF-1', $1) returning id", [sup])).rows[0].id;
  const tache = async (rule: string, role: string, type: string, id: string) =>
    (await db.query<{ id: string }>("insert into tasks (title, entity_type, entity_id, role_code, source, rule_code) values ('t', $3, $4, $2, 'workflow', $1) returning id", [rule, role, type, id])).rows[0].id;
  const tInsp = await tache('commande_validee', 'qualite', 'order', ord);
  const tDossier = await tache('commande_validee', 'reglementaire', 'order', ord);
  await db.query("insert into production_steps (order_id, code, label, owner_role) values ($1, 'inspection', 'Inspection finale', 'qualite'), ($1, 'bat', 'BAT validé', 'marketing')", [ord]);
  await db.query("update production_steps set status = 'fait' where order_id = $1 and code = 'bat'", [ord]);
  await db.query("update schema_info set v = 'ancienne' where k = 'refdata_version'");

  assert.equal(await ensureRefData(db), true);
  const actions = async (code: string) => (await db.query<{ actions: Record<string, unknown>[] }>('select actions from workflow_rules where code = $1', [code])).rows[0].actions;
  const cv = await actions('commande_validee');
  const dossier = cv.find((a) => a.title === 'Contrôler le dossier documentaire')!;
  assert.deepEqual([dossier.role, dossier.per, dossier.due_days], ['validateur', 'product', 20], 'équipe changée, délai de l’administrateur gardé');
  assert.equal(cv.find((a) => a.title === "Programmer l'inspection finale")!.role, 'direction');
  assert.equal((await actions('bat_a_valider'))[0].role, 'direction');
  assert.equal((await actions('bat_valide_marketing'))[0].role, 'reglementaire', 'action renommée par l’administrateur : non modifiée');
  const role = async (id: string) => (await db.query<{ role_code: string }>('select role_code from tasks where id = $1', [id])).rows[0].role_code;
  assert.equal(await role(tInsp), 'direction');
  assert.equal(await role(tDossier), 'reglementaire', 'tâche sur une commande : la Validation pack ne l’ouvrirait pas, elle reste visible des responsables');
  const steps = Object.fromEntries((await db.query<{ code: string; owner_role: string }>('select code, owner_role from production_steps where order_id = $1', [ord])).rows.map((r) => [r.code, r.owner_role]));
  assert.deepEqual([steps.inspection, steps.bat], ['direction', 'marketing'], 'étape déjà faite : historique inchangé');
});
