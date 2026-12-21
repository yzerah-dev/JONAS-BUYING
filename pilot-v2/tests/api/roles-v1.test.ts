/**
 * Rôles de la V1 repris à l'identique (décision de la direction du 21/12/2026).
 * 1. La matrice recopiée dans la V2 est exactement celle de la V1 (fichier V1 lu à la racine du dépôt).
 * 2. Les droits V2 qui en découlent reproduisent ce que chaque rôle pouvait voir et faire en V1.
 * 3. Sur l'API : signature des commandes, prix masqués, étape « partie légale » du BAT.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PERMISSIONS, ROLE_PERMISSIONS, ROLES } from '../../shared/permissions';
import { V1_ROLE_DEFS, v1TempAccessExpiry } from '../../shared/roles-v1';
import { demoEnv, freshDb } from './helpers';
import { ensureRefData } from '../../server/refdata';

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
