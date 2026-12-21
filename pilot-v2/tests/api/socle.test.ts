import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, classificationV1 } from './helpers';
import { importClassificationV1, verifyClassification, resolveV1Path } from '../../server/classification';

test('migrations + données de référence', async () => {
  const db = await freshDb();
  const roles = (await db.query<{ n: number }>('select count(*)::int n from roles')).rows[0].n;
  assert.equal(roles, 23, '20 rôles du cahier des charges + Pilote, Direction et Validation pack repris de la V1');
  const v1 = (await db.query<{ code: string }>("select code from roles where code in ('pilote','direction','acheteur','designer','validateur','finance','logistique','fournisseur','transitaire')")).rows;
  assert.equal(v1.length, 9, 'les 9 rôles de la V1');
  const perms = (await db.query<{ n: number }>('select count(*)::int n from role_permissions')).rows[0].n;
  assert.ok(perms > 150);
});

test('classification V1 reprise à l’identique (libellés, parents, codes TCI)', async () => {
  const db = await freshDb();
  const c = classificationV1();
  const r = await importClassificationV1(db, c);
  assert.equal(r.nodes, 1124);
  const chk = await verifyClassification(db, c);
  assert.equal(chk.ok, true, JSON.stringify(chk).slice(0, 500));
  assert.equal(chk.found, 1124);
  // Ré-import : rien ne change, rien ne double
  const again = await importClassificationV1(db, c);
  assert.equal(again.nodes, 0);
  const lvl = (await db.query<{ level: number; n: number }>('select level, count(*)::int n from classification_nodes group by 1 order by 1')).rows;
  assert.deepEqual(lvl.map((x) => x.n), [15, 59, 205, 845]);
});

test('classification V1 protégée : ni suppression ni renommage sans accord', async () => {
  const db = await freshDb();
  await importClassificationV1(db, classificationV1());
  await assert.rejects(db.query("delete from classification_nodes where path = 'SPORT › SPORT & FITNESS › Fitness'"), /ne se supprime pas/);
  await assert.rejects(db.query("update classification_nodes set label = 'Autre' where path = 'SPORT'"), /accord explicite/);
  // Ajout par l'administrateur : autorisé
  const parent = (await db.query<{ id: string }>("select id from classification_nodes where path = 'SPORT › SPORT & FITNESS'")).rows[0].id;
  await db.query("insert into classification_nodes (parent_id, level, label, path, source) values ($1, 3, 'Yoga', 'SPORT › SPORT & FITNESS › Yoga', 'admin')", [parent]);
  const chk = await verifyClassification(db, classificationV1());
  assert.equal(chk.ok, true);
});

test('résolution des valeurs V1 d’un article sans rien inventer', () => {
  const c = classificationV1();
  assert.equal(resolveV1Path(c, { rayon: 'SPORT', famille: 'SPORT & FITNESS', sousFamille: 'Fitness' }).status, 'complet');
  assert.equal(resolveV1Path(c, { rayon: 'SPORT', famille: 'Inconnue' }).status, 'partiel');
  assert.equal(resolveV1Path(c, { rayon: 'BAGAGERIE' }).status, 'hors_arborescence');
  assert.equal(resolveV1Path(c, {}).status, 'vide');
});
