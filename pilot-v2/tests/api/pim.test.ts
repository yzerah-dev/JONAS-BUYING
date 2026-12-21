/**
 * Catalogue (PIM) : création d'article et modification en masse, avec droits, périmètres et classification.
 */
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { demoEnv } from './helpers';

type Env = Awaited<ReturnType<typeof demoEnv>>;
let env: Env;
let vaisselle: string;
let jouets: string;
before(async () => {
  env = await demoEnv();
  const node = async (path: string) => (await env.db.query<{ id: string }>('select id from classification_nodes where path = $1', [path])).rows[0].id;
  vaisselle = await node('CUISINE & ART DE LA TABLE › ART DE LA TABLE › Vaisselle');
  jouets = (await env.db.query<{ id: string }>("select id from classification_nodes where path like 'JOUETS & LOISIRS CRÉATIFS › %' and active order by level desc, path limit 1")).rows[0].id;
});

test('création : droit pim.write obligatoire', async () => {
  const sarah = await env.login('sarah.');
  assert.equal((await sarah.post('/products', { name: 'Essai designer', classification_id: vaisselle })).status, 403);
});

test('création : classification existante et active obligatoire', async () => {
  const lea = await env.login('lea.');
  assert.equal((await lea.post('/products', { name: 'Sans classification' })).status, 400);
  assert.equal((await lea.post('/products', { name: 'Nœud inconnu', classification_id: '00000000-0000-4000-8000-000000000000' })).status, 400);
  // Un nœud désactivé (autorisé par la règle : désactiver, jamais supprimer) n'accepte plus de nouveaux articles
  const spare = (await env.db.query<{ id: string }>("select id from classification_nodes n where active and not exists (select 1 from products p where p.classification_id = n.id) and not exists (select 1 from classification_nodes c where c.parent_id = n.id) order by path desc limit 1")).rows[0].id;
  await env.db.query('update classification_nodes set active = false where id = $1', [spare]);
  assert.equal((await lea.post('/products', { name: 'Nœud désactivé', classification_id: spare })).status, 400);
  await env.db.query('update classification_nodes set active = true where id = $1', [spare]);
  const ok = await lea.post('/products', { name: 'Saladier grès 24 cm', classification_id: vaisselle });
  assert.ok(ok.status === 200 || ok.status === 201, JSON.stringify(ok.body));
  const id = ok.body.id ?? ok.body.product?.id;
  const det = await lea.get(`/products/${id}`);
  assert.equal(det.status, 200);
  const log = (await env.db.query<{ n: number }>("select count(*)::int n from audit_log where action = 'article.creation' and entity_id = $1", [id])).rows[0].n;
  assert.equal(log, 1, 'création tracée au journal');
});

test('création : un acheteur limité à la cuisine ne crée pas d’article dans les jouets', async () => {
  const nicolas = await env.login('nicolas.');
  assert.equal((await nicolas.post('/products', { name: 'Peluche hors périmètre', classification_id: jouets })).status, 403);
  const n = (await env.db.query<{ n: number }>("select count(*)::int n from products where name = 'Peluche hors périmètre'")).rows[0].n;
  assert.equal(n, 0, 'rien n’est créé');
  const ok = await nicolas.post('/products', { name: 'Ramequin grès', classification_id: vaisselle });
  assert.ok(ok.status === 200 || ok.status === 201);
});

test('modification en masse : tout ou rien, dans le périmètre, classification active, journal', async () => {
  const mug = await env.idOf('products', 'ref', 'DEMO-0001');
  const assiette = await env.idOf('products', 'ref', 'DEMO-0004');
  const peluche = (await env.db.query<{ id: string }>("select id from products where name like 'Peluche%' and is_demo limit 1")).rows[0].id;
  const nicolas = await env.login('nicolas.');
  // Un article hors périmètre dans la sélection : rien n'est modifié
  const r1 = await nicolas.patch('/products-bulk', { ids: [mug, peluche], patch: { collection: 'Printemps' } });
  assert.equal(r1.status, 403);
  assert.equal((await env.db.query<{ c: string | null }>('select collection c from products where id = $1', [mug])).rows[0].c ?? null, null);
  // Déplacer ses articles hors de son périmètre : refusé, rien n'est modifié
  const r2 = await nicolas.patch('/products-bulk', { ids: [mug, assiette], patch: { classification_id: jouets } });
  assert.equal(r2.status, 403);
  assert.equal((await env.db.query<{ c: string }>('select classification_id c from products where id = $1', [mug])).rows[0].c, vaisselle);
  // Dans le périmètre : appliqué et tracé
  const r3 = await nicolas.patch('/products-bulk', { ids: [mug, assiette], patch: { collection: 'Printemps 2027' } });
  assert.equal(r3.status, 200);
  assert.equal(r3.body.updated, 2);
  const log = (await env.db.query<{ n: number }>("select count(*)::int n from audit_log where action = 'article.modification_groupee' and entity_id = any($1::uuid[])", [[mug, assiette]])).rows[0].n;
  assert.equal(log, 2);
  // Sans droit d'écriture
  const sarah = await env.login('sarah.');
  assert.equal((await sarah.patch('/products-bulk', { ids: [mug], patch: { collection: 'X' } })).status, 403);
});
