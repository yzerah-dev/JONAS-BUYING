/**
 * Palette des produits : remplie par l'entrepôt JONAS (V1, 21/12/2026), plus demandée ni montrée au fournisseur.
 * 1. Règle unique (écran + serveur) : « Modifier les articles » → tous les niveaux ; « Remplir la palette » → la palette seule.
 * 2. Rôles : le droit V1 « product.pallet » donne en V2 « pim.palette.write » à la Logistique, la Direction et l'Acheteur.
 * 3. API : la Logistique enregistre la palette, pas le carton ; le fournisseur ne peut rien écrire et ne voit pas la palette.
 * 4. Base existante : le nouveau droit est donné aux rôles prévus par défaut, sans toucher aux autres réglages.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canWritePackaging, PERMISSIONS, ROLE_PERMISSIONS } from '../../shared/permissions';
import { V1_PERM_TO_V2, V1_ROLE_DEFS } from '../../shared/roles-v1';
import { ensureRefData, REFDATA_VERSION } from '../../server/refdata';
import { demoEnv, freshDb } from './helpers';

const has = (perms: string[]) => (x: string) => perms.includes(x);

test('règle unique : qui peut modifier quel niveau de conditionnement', () => {
  const levels = ['unite', 'inner', 'master', 'display', 'palette'];
  // Modifier les articles : tout
  for (const lv of levels) assert.equal(canWritePackaging(has(['pim.write']), lv), true, lv);
  // Remplir la palette (entrepôt) : la palette seulement
  for (const lv of levels) assert.equal(canWritePackaging(has(['pim.palette.write']), lv), lv === 'palette', lv);
  // Ni l'un ni l'autre : rien
  for (const lv of levels) assert.equal(canWritePackaging(has(['pim.read', 'logistique.write']), lv), false, lv);
  // Un partenaire externe (fournisseur) : jamais, même avec un droit donné par erreur
  for (const lv of levels) assert.equal(canWritePackaging(has(['pim.write', 'pim.palette.write']), lv, true), false, lv);
});

test('rôles : « Remplir la palette » (V1 product.pallet) pour la Logistique, la Direction et l’Acheteur', () => {
  assert.ok(PERMISSIONS.some((p) => p.code === 'pim.palette.write' && p.label === 'Remplir la palette des produits (entrepôt)'));
  assert.deepEqual(V1_PERM_TO_V2['product.pallet'], ['pim.palette.write']);
  for (const r of ['logistique', 'direction', 'acheteur', 'pilote']) assert.ok(ROLE_PERMISSIONS[r].includes('pim.palette.write'), r);
  for (const r of ['designer', 'validateur', 'finance', 'fournisseur', 'transitaire', 'commercial', 'usine']) assert.ok(!ROLE_PERMISSIONS[r].includes('pim.palette.write'), r);
  // La Logistique ne modifie toujours pas les articles
  assert.ok(!ROLE_PERMISSIONS.logistique.includes('pim.write'));
  assert.match(V1_ROLE_DEFS.logistique.description, /palette des produits \(entrepôt\)/);
});

test('API : la Logistique remplit la palette (et seulement elle) ; le fournisseur ne voit ni ne remplit la palette', async () => {
  const env = await demoEnv();
  const prod = (await env.db.query<{ product_id: string }>("select product_id from design_projects where code = 'DEMO-DES-004'")).rows[0].product_id;
  const karim = await env.login('karim.');
  const palette = { per_layer: 8, layers: 5, height_cm: 160, gross_kg: 320, stackable: false };

  // Fiche : la Logistique voit le crayon sur la palette seulement
  const fiche = (await karim.get(`/products/${prod}`)).body;
  assert.deepEqual(fiche.perms.packaging, ['palette']);
  assert.equal(fiche.perms.edit, false);

  // Palette : enregistrée et journalisée
  assert.equal((await karim.put(`/products/${prod}/packaging/palette`, palette)).status, 200);
  const row = (await env.db.query<{ per_layer: number; layers: number; stackable: boolean }>("select per_layer, layers, stackable from packaging_levels where product_id = $1 and level = 'palette'", [prod])).rows[0];
  assert.deepEqual({ ...row }, { per_layer: 8, layers: 5, stackable: false });
  const log = (await env.db.query<{ n: number }>("select count(*)::int n from audit_log where action = 'article.conditionnement' and entity_id = $1 and user_id = $2", [prod, karim.userId])).rows[0];
  assert.equal(log.n, 1);

  // Carton, unité, inner, présentoir : refusés, rien n'est modifié
  const before = (await env.db.query("select * from packaging_levels where product_id = $1 and level = 'master'", [prod])).rows[0];
  for (const lv of ['master', 'unite', 'inner', 'display']) {
    const r = await karim.put(`/products/${prod}/packaging/${lv}`, { units_per: 99 });
    assert.equal(r.status, 403, lv);
  }
  assert.deepEqual((await env.db.query("select * from packaging_levels where product_id = $1 and level = 'master'", [prod])).rows[0], before);

  // L'acheteuse (modifier les articles) : tous les niveaux
  const lea = await env.login('lea.');
  assert.deepEqual((await lea.get(`/products/${prod}`)).body.perms.packaging, ['unite', 'inner', 'master', 'display', 'palette']);
  // La designer, la finance : aucun
  for (const who of ['sarah.', 'sophie.']) {
    const u = await env.login(who);
    assert.equal((await u.put(`/products/${prod}/packaging/palette`, palette)).status, 403, who);
  }

  // Fournisseur : écriture refusée sur tous les niveaux, palette absente de sa fiche et de son BAT
  const nb = await env.login('nb.fournisseur');
  for (const lv of ['palette', 'master']) assert.equal((await nb.put(`/products/${prod}/packaging/${lv}`, palette)).status, 403, lv);
  const supFiche = await nb.get(`/products/${prod}`);
  if (supFiche.status === 200) {
    assert.ok(!supFiche.body.packaging.some((x: { level: string }) => x.level === 'palette'));
    assert.deepEqual(supFiche.body.perms.packaging, []);
  }
  const dp = (await env.db.query<{ id: string }>("select id from design_projects where code = 'DEMO-DES-004'")).rows[0].id;
  const bat = await nb.get(`/design/projects/${dp}`);
  assert.equal(bat.status, 200);
  assert.ok(bat.body.packaging.length > 0);
  assert.ok(!bat.body.packaging.some((x: { level: string }) => x.level === 'palette'));
  // Côté JONAS, la palette reste visible sur le même projet
  assert.ok((await lea.get(`/design/projects/${dp}`)).body.packaging.some((x: { level: string }) => x.level === 'palette'));
});

test('base existante : le nouveau droit est donné aux rôles prévus, les réglages de l’administrateur sont gardés', async () => {
  const db = await freshDb();
  // État d'avant : le droit n'existait pas ; l'administrateur avait retiré « logistique.read » à la Logistique
  await db.query("delete from role_permissions where permission_code = 'pim.palette.write'");
  await db.query("delete from permissions where code = 'pim.palette.write'");
  await db.query("delete from role_permissions where role_code = 'logistique' and permission_code = 'logistique.read'");
  await db.query("update schema_info set v = '2026-12-21.2' where k = 'refdata_version'");
  assert.equal(await ensureRefData(db), true);
  const of = async (role: string) => new Set((await db.query<{ permission_code: string }>('select permission_code from role_permissions where role_code = $1', [role])).rows.map((r) => r.permission_code));
  for (const r of ['logistique', 'direction', 'acheteur', 'pilote']) assert.ok((await of(r)).has('pim.palette.write'), r);
  for (const r of ['designer', 'finance', 'fournisseur']) assert.ok(!(await of(r)).has('pim.palette.write'), r);
  assert.ok(!(await of('logistique')).has('logistique.read'), 'réglage de l’administrateur conservé');
  assert.equal((await db.query<{ v: string }>("select v from schema_info where k = 'refdata_version'")).rows[0].v, REFDATA_VERSION);
});
