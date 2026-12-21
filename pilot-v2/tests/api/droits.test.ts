/**
 * Droits, périmètres et masquage : chaque règle est vérifiée côté serveur, profil par profil.
 */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app';
import { MemoryFileStore } from '../../server/files';
import { demoEnv } from './helpers';

type Env = Awaited<ReturnType<typeof demoEnv>>;
let env: Env;
before(async () => {
  env = await demoEnv();
});

describe('session et protections générales', () => {
  test('sans session : 401 ; écriture sans en-tête X-Pilot : 403 CSRF', async () => {
    assert.equal((await env.anon.get('/products')).status, 401);
    const csrf = await env.call('POST', '/tasks', null, { title: 'x' }, { 'x-pilot': '' });
    assert.equal(csrf.status, 403);
    assert.equal(csrf.body.error, 'csrf');
  });

  test('la connexion démo est impossible en production (refus au démarrage)', () => {
    assert.throws(() => createApp({ db: env.db, files: new MemoryFileStore(), env: 'prod', demoLogin: true, publicUrl: 'https://x', antivirus: false, fx: {} }), /interdite en production/);
  });

  test('connexion démo refusée pour un compte non démo', async () => {
    const jonas = (await env.db.query<{ id: string }>("select id from organizations where kind = 'jonas' limit 1")).rows[0].id;
    const real = (await env.db.query<{ id: string }>("insert into users (email, display_name, org_id) values ('vrai@jonas.test', 'Compte réel', $1) returning id", [jonas])).rows[0].id;
    const r = await env.anon.post('/auth/demo', { userId: real });
    assert.equal(r.status, 403);
  });

  test('session expirée par inactivité : 401', async () => {
    const lea = await env.login('lea.');
    await env.db.query("update sessions set last_seen_at = now() - interval '3 hours' where user_id = $1", [lea.userId]);
    assert.equal((await lea.get('/products')).status, 401);
  });
});

describe('masquage des prix et des marges', () => {
  test('designer : aucun prix, aucune marge, aucun montant de commande', async () => {
    const sarah = await env.login('sarah.');
    const list = await sarah.get('/products?limit=50');
    assert.equal(list.status, 200);
    assert.ok(list.body.rows.length > 0);
    assert.ok(list.body.rows.every((x: Record<string, unknown>) => !('pa' in x) || x.pa === undefined));
    const id = await env.idOf('products', 'ref', 'DEMO-0001');
    const one = await sarah.get(`/products/${id}`);
    assert.equal(one.status, 200);
    const s = JSON.stringify(one.body);
    assert.ok(!/"kind":"achat"/.test(s), 'aucun prix d’achat dans la fiche');
    assert.ok(one.body.finance == null || (one.body.finance.landed == null && one.body.finance.markup == null));
    const orders = await sarah.get('/orders');
    assert.equal(orders.status, 200);
    assert.ok(orders.body.every((o: Record<string, unknown>) => o.amount == null && o.amount_eur == null));
  });

  test('finance : voit les montants des commandes ; pas le catalogue (comme en V1)', async () => {
    const sophie = await env.login('sophie.');
    const orders = await sophie.get('/orders');
    assert.equal(orders.status, 200);
    assert.ok(orders.body.length > 0);
    assert.ok(orders.body.some((o: Record<string, unknown>) => typeof o.amount_eur === 'number' && (o.amount_eur as number) > 0));
    // V1 : la Finance n'a pas le module « Produits »
    const id = await env.idOf('products', 'ref', 'DEMO-0001');
    assert.equal((await sophie.get(`/products/${id}`)).status, 404);
  });

  test('direction : voit prix d’achat, prix de revient et marges sur la fiche', async () => {
    const claire = await env.login('claire.');
    const id = await env.idOf('products', 'ref', 'DEMO-0001');
    const one = await claire.get(`/products/${id}`);
    assert.equal(one.status, 200);
    assert.ok(one.body.finance?.landed?.total > 0);
    assert.ok(typeof one.body.finance.markup === 'number');
  });

  test('logistique : conteneurs oui, prix non', async () => {
    const karim = await env.login('karim.');
    assert.equal((await karim.get('/containers')).status, 200);
    const id = await env.idOf('products', 'ref', 'DEMO-0004');
    const one = await karim.get(`/products/${id}`);
    assert.ok(!/"kind":"achat"/.test(JSON.stringify(one.body)));
  });

  test('cockpit direction : réservé (designer 403) ; montants calculés pour la direction', async () => {
    const sarah = await env.login('sarah.');
    assert.equal((await sarah.get('/dashboard/direction')).status, 403);
    const claire = await env.login('claire.');
    const d = await claire.get('/dashboard/direction');
    assert.equal(d.status, 200);
    assert.ok(d.body.kpis.engaged.eur > 0);
    assert.ok(d.body.kpis.activeOrders.n >= 4);
    assert.ok(d.body.priorities.some((p: { text: string }) => /BAT validé en retard/.test(p.text)));
    assert.ok(d.body.kpis.payments.unconverted >= 0 && typeof d.body.kpis.engaged.unconverted === 'number');
    assert.ok(d.body.priorities.some((p: { text: string }) => /DEMO-CTN-001/.test(p.text)));
    assert.ok(d.body.priorities.some((p: { text: string }) => /Expiré : FDS/.test(p.text)));
  });
});

describe('périmètres (ABAC)', () => {
  test('acheteur limité au rayon cuisine : ne voit pas les jouets (404, pas 403)', async () => {
    const nico = await env.login('nicolas.');
    const list = await nico.get('/products?limit=200');
    assert.ok(list.body.rows.length > 0);
    const nodes = (await env.db.query<{ path: string }>('select c.path from products p join classification_nodes c on c.id = p.classification_id where p.id = any($1::uuid[])', [list.body.rows.map((x: { id: string }) => x.id)])).rows;
    assert.ok(nodes.every((n) => n.path.startsWith('CUISINE & ART DE LA TABLE')));
    const peluche = await env.idOf('products', 'name', 'Peluche ourson 30 cm');
    assert.equal((await nico.get(`/products/${peluche}`)).status, 404);
  });

  test('fournisseur : seulement ses articles, ses commandes envoyées, jamais les brouillons ni les autres fournisseurs', async () => {
    const nb = await env.login('nb.fournisseur');
    const prods = await nb.get('/products?limit=200');
    const sup = await env.idOf('suppliers', 'code', 'DEMO-NB');
    const mine = (await env.db.query<{ product_id: string }>('select product_id from product_suppliers where supplier_id = $1', [sup])).rows.map((r) => r.product_id);
    assert.ok(prods.body.rows.length > 0 && prods.body.rows.every((x: { id: string }) => mine.includes(x.id)));
    const orders = await nb.get('/orders');
    const codes = orders.body.map((o: { code: string }) => o.code);
    assert.ok(codes.includes('DEMO-PF-0001'));
    assert.ok(!codes.includes('DEMO-PF-0005'), 'commande à valider invisible');
    assert.ok(!codes.includes('DEMO-PF-0007'), 'brouillon invisible');
    assert.ok(!codes.includes('DEMO-PF-0002'), 'commande d’un autre fournisseur invisible');
    const other = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0002');
    assert.equal((await nb.get(`/orders/${other}`)).status, 404);
    // Pas d'accès aux écrans internes
    assert.equal((await nb.get('/dashboard/direction')).status, 403);
    assert.equal((await nb.get('/suppliers')).status, 403);
    assert.equal((await nb.get('/refs')).status, 403);
    // Portail : ses actions prioritaires
    const home = await nb.get('/portal/home');
    assert.equal(home.status, 200);
  });

  test('fournisseur : ne voit que les messages « partenaire » et les documents qui le concernent', async () => {
    const nb = await env.login('nb.fournisseur');
    const o1 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0001');
    const com = await nb.get(`/comments?entity_type=order&entity_id=${o1}`);
    assert.equal(com.status, 200);
    assert.ok(com.body.comments.length >= 2);
    assert.ok(com.body.comments.every((c: { visibility: string }) => c.visibility === 'partenaire'));
    const docs = await nb.get('/documents');
    const titles = docs.body.map((d: { title: string }) => d.title);
    assert.ok(titles.some((t: string) => /Proforma DEMO-PF-0001/.test(t)));
    assert.ok(!titles.some((t: string) => /Peluche|Bougie|Lampe|Assiette|Mug/.test(t)), 'aucun document d’un autre fournisseur ni BAT interne');
    // Fichier d'un document d'un autre fournisseur : introuvable
    const fds = (await env.db.query<{ file_id: string }>("select v.file_id from documents d join document_versions v on v.document_id = d.id where d.title like 'FDS%'")).rows[0].file_id;
    assert.equal((await nb.get(`/files/${fds}`)).status, 404);
  });

  test('fournisseur : un message envoyé est toujours « partenaire », même s’il demande « interne »', async () => {
    const nb = await env.login('nb.fournisseur');
    const o1 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0001');
    const r = await nb.post('/comments', { entity_type: 'order', entity_id: o1, body: 'Test', visibility: 'interne' });
    assert.equal(r.status, 201);
    const v = (await env.db.query<{ visibility: string }>('select visibility from comments where id = $1', [r.body.id])).rows[0].visibility;
    assert.equal(v, 'partenaire');
  });

  test('transitaire : ses conteneurs seulement, aucun article, mise à jour des dates mais pas de réception', async () => {
    const tr = await env.login('marie.transitaire');
    assert.equal((await tr.get('/products')).body.rows.length, 0);
    const list = await tr.get('/containers');
    assert.ok(list.body.containers.length >= 1);
    const c1 = list.body.containers.find((c: { code: string }) => c.code === 'DEMO-CTN-001');
    const r = await tr.patch(`/containers/${c1.id}`, { row_version: c1.row_version, eta: '2030-01-15' });
    assert.equal(r.status, 200);
    const recep = await tr.patch(`/containers/${c1.id}`, { row_version: r.body.row_version, status: 'receptionne' });
    assert.equal(recep.status, 403);
    // Conflit de version : refus explicite
    const stale = await tr.patch(`/containers/${c1.id}`, { row_version: c1.row_version, eta: '2030-01-20' });
    assert.equal(stale.status, 409);
    // Pas de prix dans le détail
    const det = await tr.get(`/containers/${c1.id}`);
    assert.ok(!/unit_price|"pa"/.test(JSON.stringify(det.body)));
    // Ni coûts de transport
    assert.ok(!('cost_planned' in det.body.container) && !('cost_actual' in det.body.container));
    const kar = await env.login('karim.logistique');
    assert.ok('cost_planned' in (await kar.get(`/containers/${c1.id}`)).body.container, 'la logistique voit les coûts');
  });

  test('fiche fournisseur : encours de crédit réservé à la Finance', async () => {
    const sid = await env.idOf('suppliers', 'code', 'DEMO-NB');
    const paul = await env.login('paul.qualite');
    const q = await paul.get(`/suppliers/${sid}`);
    assert.equal(q.status, 200);
    assert.ok(!('credit_limit' in q.body.supplier));
    const sophie = await env.login('sophie.finance');
    assert.ok('credit_limit' in (await sophie.get(`/suppliers/${sid}`)).body.supplier);
  });

  test('recherche globale : respecte les droits (fournisseur ne trouve pas la commande d’un autre)', async () => {
    const nb = await env.login('nb.fournisseur');
    const r = await nb.get('/search?q=DEMO-PF-0002');
    assert.equal(r.body.groups.length, 0);
    const lea = await env.login('lea.');
    const r2 = await lea.get('/search?q=mug');
    assert.ok(r2.body.groups.find((g: { type: string }) => g.type === 'product')?.items.length >= 1);
  });
});
