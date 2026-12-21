/**
 * Photo principale choisie d'après le nom du fichier (même règle que la V1 du 21/12/2026) :
 * « RÉF$all » (tous les coloris) > « RÉF » (réf. JONAS, EAN, réf. TCI ou fournisseur) > autre photo.
 * 1. Règle partagée écran / serveur (shared/photos.ts).
 * 2. API : dépôt de photos sur un article — la principale change seulement si le nom désigne mieux l'article.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { becomesMainPhoto, mainPhotoRank, pickMainPhoto } from '../../shared/photos';
import { demoEnv, TINY_JPEG } from './helpers';

const IDS = ['34039', '3303210938192', 'BM-60', null, ''];

test('rang d’un nom de fichier (convention des photos JONAS)', () => {
  const rank = (n: string) => mainPhotoRank(n, IDS);
  assert.equal(rank('34039$all.jpg'), 2);
  assert.equal(rank('34039 ALL.png'), 2);
  assert.equal(rank('34039_all.jpeg'), 2);
  assert.equal(rank('34039.jpg'), 1);
  assert.equal(rank('3303210938192.jpg'), 1);
  assert.equal(rank('BM-60.webp'), 1);
  assert.equal(rank('bm60.JPG'), 1);
  for (const n of ['34039$1.jpg', '34039$9.jpg', '34039 BATH MAT.jpg', '340391.jpg', 'all.jpg', 'photo.jpg', '.jpg']) assert.equal(rank(n), 0, n);
  // Sans identifiant, rien n'est reconnu
  assert.equal(mainPhotoRank('34039.jpg', [null, '', undefined]), 0);
});

test('choix parmi plusieurs photos et remplacement de la principale', () => {
  assert.equal(pickMainPhoto(['34039$1.jpg', '34039.jpg', '34039$all.jpg', '34039$2.jpg'], (x) => x, IDS), '34039$all.jpg');
  assert.equal(pickMainPhoto(['34039$1.jpg', '34039.jpg', 'BM-60.jpg'], (x) => x, IDS), '34039.jpg');
  assert.equal(pickMainPhoto(['34039$1.jpg', '34039$2.jpg'], (x) => x, IDS), undefined);
  const b = (name: string, currentMainName: string | null, asked = false) => becomesMainPhoto({ asked, name, currentMainName, ids: IDS });
  assert.deepEqual(b('photo.jpg', null), { main: true, byName: false }); // premier visuel de l'article
  assert.deepEqual(b('34039.jpg', null), { main: true, byName: true });
  assert.deepEqual(b('photo.jpg', 'ancienne.jpg'), { main: false, byName: false });
  assert.deepEqual(b('34039.jpg', 'ancienne.jpg'), { main: true, byName: true });
  assert.deepEqual(b('BM-60.jpg', '34039.jpg'), { main: false, byName: false }); // à égalité, on garde la première
  assert.deepEqual(b('34039$all.jpg', '34039.jpg'), { main: true, byName: true });
  assert.deepEqual(b('34039.jpg', '34039$all.jpg'), { main: false, byName: false });
  assert.deepEqual(b('photo.jpg', '34039$all.jpg', true), { main: true, byName: false }); // demandé explicitement
});

test('API : la photo principale suit le nom du fichier déposé, une seule principale par article', async () => {
  const env = await demoEnv();
  const prod = (await env.db.query<{ id: string; ref: string; ean: string | null }>("select p.id, p.ref, p.ean from design_projects d join products p on p.id = d.product_id where d.code = 'DEMO-DES-004'")).rows[0];
  const lea = await env.login('lea.');
  let n = 0;
  // Contenu différent à chaque dépôt (sinon le fichier est reconnu comme doublon)
  const send = async (name: string, kind = 'photo', role?: string) => {
    const f = new FormData();
    f.set('file', new File([TINY_JPEG, new Uint8Array([++n])], name, { type: 'image/jpeg' }));
    f.set('kind', kind);
    f.set('entity_type', 'product');
    f.set('entity_id', prod.id);
    if (role) f.set('role', role);
    const r = await lea.form('/media', f);
    assert.equal(r.status, 201, `${name} : ${JSON.stringify(r.body)}`);
    return r.body as { id: string; main: boolean; mainByName: boolean };
  };
  const mains = async () => (await env.db.query<{ asset_id: string }>("select asset_id from media_links where entity_type = 'product' and entity_id = $1 and role = 'principale'", [prod.id])).rows.map((x) => x.asset_id);
  const seeded = await mains();
  assert.equal(seeded.length, 1, 'visuel principal de la démo');

  const pick = async (name: string, kind?: string, role?: string) => {
    const r = await send(name, kind, role);
    const m = await mains();
    assert.equal(m.length, 1, `${name} : une seule principale`);
    return { main: r.main, byName: r.mainByName, isMain: m[0] === r.id };
  };

  // Nom quelconque, autre coloris : la principale ne change pas
  assert.deepEqual(await pick('vue-de-cote.jpg'), { main: false, byName: false, isMain: false });
  assert.deepEqual(await pick(`${prod.ref}$1.jpg`), { main: false, byName: false, isMain: false });
  assert.deepEqual(await mains(), seeded);
  // Nom exact de l'article : devient la principale
  assert.deepEqual(await pick(`${prod.ref}.jpg`), { main: true, byName: true, isMain: true });
  const exact = (await mains())[0];
  // Même rang : la première reste
  assert.deepEqual(await pick(`${prod.ref.toLowerCase()}.JPG`), { main: false, byName: false, isMain: false });
  if (prod.ean) assert.deepEqual(await pick(`${prod.ean}.jpg`), { main: false, byName: false, isMain: false });
  assert.deepEqual(await mains(), [exact]);
  // Tous les coloris : devient la principale
  assert.deepEqual(await pick(`${prod.ref}$all.jpg`), { main: true, byName: true, isMain: true });
  // Pas une photo (ambiance, packaging) : jamais principale par son nom
  assert.deepEqual(await pick(`${prod.ref}$all.jpeg`, 'ambiance'), { main: false, byName: false, isMain: false });
  // Demandée explicitement : principale, quel que soit le nom
  assert.deepEqual(await pick('choix-acheteuse.jpg', 'photo', 'principale'), { main: true, byName: false, isMain: true });

  // Journal : la raison du choix est tracée
  const log = (await env.db.query<{ changes: Record<string, unknown> }>("select changes from audit_log where action = 'media.depot' and entity_id = $1 and changes ? 'principale' order by id", [prod.id])).rows.map((x) => x.changes.principale);
  assert.deepEqual(log, ['choisie d’après le nom du fichier', 'choisie d’après le nom du fichier', 'oui']);
});
