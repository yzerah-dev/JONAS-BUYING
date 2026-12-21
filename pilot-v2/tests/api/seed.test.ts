import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoEnv } from './helpers';
import { seedDemo } from '../../server/seed/demo';
import { verifyClassification } from '../../server/classification';
import { classificationV1 } from './helpers';

test('jeu de démonstration : fictif, marqué, rangé dans la vraie classification V1, idempotent', async () => {
  const { db, files } = await demoEnv();
  const users = (await db.query<{ email: string; display_name: string; is_demo: boolean }>('select email, display_name, is_demo from users where is_demo')).rows;
  assert.ok(users.length >= 20);
  assert.ok(users.every((u) => u.email.endsWith('@demo.invalid') && u.display_name.endsWith('(démo)')));
  const prods = (await db.query<{ ref: string; classification_id: string | null; ean: string | null }>('select ref, classification_id, ean from products')).rows;
  assert.ok(prods.every((p) => p.ref.startsWith('DEMO-')));
  assert.ok(prods.filter((p) => p.ean).every((p) => p.ean!.startsWith('20')), 'EAN en préfixe interne GS1 20');
  // Aucun nœud de classification ajouté : la classification V1 reste strictement identique
  const check = await verifyClassification(db, classificationV1());
  assert.equal(check.ok, true);
  assert.equal((await db.query<{ n: number }>("select count(*)::int n from classification_nodes where source <> 'v1'")).rows[0].n, 0);
  const media = (await db.query<{ is_example: boolean; title: string }>('select is_example, title from media_assets')).rows;
  assert.ok(media.length > 0 && media.every((m) => m.is_example && m.title.startsWith("Visuel d'exemple")));
  assert.ok((await db.query<{ n: number }>('select count(*)::int n from documents where not is_example')).rows[0].n === 0);
  // Workflow réel : la commande validée a créé des tâches et un rétroplanning
  assert.ok((await db.query<{ n: number }>("select count(*)::int n from tasks where rule_code = 'commande_validee'")).rows[0].n >= 5);
  const again = await seedDemo(db, { env: 'test', files });
  assert.equal(again.skipped, true);
  await assert.rejects(seedDemo(db, { env: 'prod', files }), /interdit en production/);
});
