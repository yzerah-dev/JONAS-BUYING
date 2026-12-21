/**
 * Portail fournisseur, repris de la V1 du 21/12/2026 :
 * 1. Les commandes dont la date de chargement est dépassée forment UNE action « Mettre à jour les dates » ;
 *    son lien n'ouvre que les commandes concernées (une seule → sa page ; plusieurs → la liste filtrée).
 * 2. « Mes commandes » : numéros (proforma, commande fournisseur, commande JONAS), volume, photo du premier article ;
 *    uniquement ses commandes ; la photo vient d'un visuel officiel qu'il peut ouvrir.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lateOrders, portalActionLink } from '../../shared/portal';
import { demoEnv } from './helpers';

test('règles : commandes en retard et lien d’une action', () => {
  const today = '2026-12-21';
  const o = (id: string, status: string, etd: string | null) => ({ id, status, etd });
  const list = [o('a', 'en_production', '2026-12-20'), o('b', 'confirme', '2026-12-01'), o('c', 'en_production', '2026-12-21'), o('d', 'charge', '2026-11-01'), o('e', 'pret', '2026-12-10'), o('f', 'confirme', null), o('g', 'valide', '2026-10-01')];
  // Dépassée (avant aujourd'hui, heure de Paris), pas encore chargée ; la plus ancienne d'abord
  assert.deepEqual(lateOrders(list, today).map((x) => x.id), ['b', 'e', 'a']);

  assert.equal(portalActionLink({ kind: 'dates', id: 'a', ids: ['a'] }), '/portail/commandes/a');
  assert.equal(portalActionLink({ kind: 'dates', id: 'a', ids: ['a', 'b', 'a'] }), '/portail/commandes?ids=a%2Cb&k=dates');
  assert.equal(portalActionLink({ kind: 'confirmer', id: 'x' }), '/portail/commandes/x');
  assert.equal(portalActionLink({ kind: 'bat', id: 'y' }), '/portail/bat/y');
  assert.equal(portalActionLink({ kind: 'rfq', id: 'z' }), null);
});

test('API : une seule action « Mettre à jour les dates » pour les commandes en retard du fournisseur, et seulement les siennes', async () => {
  const env = await demoEnv();
  const nb = await env.login('nb.fournisseur');
  const dates = async () => ((await nb.get('/portal/home')).body.actions as { kind: string; ids?: string[]; order?: string; label: string; level: string }[]).filter((a) => a.kind === 'dates');
  assert.deepEqual(await dates(), [], 'aucune date dépassée dans la démo');

  const id = (code: string) => env.idOf('purchase_orders', 'code', code);
  const [o1, o5, o2] = [await id('DEMO-PF-0001'), await id('DEMO-PF-0005'), await id('DEMO-PF-0002')];
  // Une commande en retard : l'action ouvre sa page
  await env.db.query("update purchase_orders set etd = current_date - 5 where id = $1", [o1]);
  // Commande d'un autre fournisseur en retard : jamais dans ses actions
  await env.db.query("update purchase_orders set etd = current_date - 30 where id = $1", [o2]);
  let a = await dates();
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].ids, [o1]);
  assert.equal(a[0].order, 'DEMO-PF-0001');
  assert.equal(a[0].level, 'urgent');
  assert.equal(portalActionLink({ kind: 'dates', id: o1, ids: a[0].ids }), `/portail/commandes/${o1}`);

  // Deux commandes en retard : une seule action, qui ouvre la liste limitée à ces deux commandes
  await env.db.query("update purchase_orders set status = 'confirme', etd = current_date - 10 where id = $1", [o5]);
  a = await dates();
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].ids, [o5, o1]);
  assert.match(a[0].label, /\(2 commandes\)/);
  assert.equal(portalActionLink({ kind: 'dates', id: a[0].ids![0], ids: a[0].ids }), `/portail/commandes?ids=${encodeURIComponent(`${o5},${o1}`)}&k=dates`);
  // Plus d'action « production » sur une commande en retard (c'est la date qu'il faut mettre à jour)
  const all = (await nb.get('/portal/home')).body.actions as { kind: string; id: string }[];
  assert.ok(!all.some((x) => x.kind === 'production' && [o1, o5].includes(x.id)));

  // L'autre fournisseur a sa propre action, sans les commandes de NB
  const sz = (await env.db.query<{ email: string }>("select u.email from users u join organizations g on g.id = u.org_id join suppliers s on s.id = g.supplier_id where s.code = 'DEMO-SZ' limit 1")).rows[0];
  if (sz) {
    const other = await env.login(sz.email);
    const theirs = ((await other.get('/portal/home')).body.actions as { kind: string; ids?: string[] }[]).filter((x) => x.kind === 'dates');
    assert.deepEqual(theirs.map((x) => x.ids), [[o2]]);
  }
});

test('API : « Mes commandes » du fournisseur — numéros, volume, photo officielle, rien des autres', async () => {
  const env = await demoEnv();
  const nb = await env.login('nb.fournisseur');
  await env.db.query("update purchase_orders set supplier_order = 'NB-PO-778', tci_order = 'TCI-4410' where code = 'DEMO-PF-0001'");
  const rows = (await nb.get('/orders')).body as Record<string, unknown>[];
  const codes = rows.map((r) => r.code);
  assert.ok(codes.includes('DEMO-PF-0001'));
  for (const other of ['DEMO-PF-0002', 'DEMO-PF-0003', 'DEMO-PF-0004']) assert.ok(!codes.includes(other), other);
  const o1 = rows.find((r) => r.code === 'DEMO-PF-0001')!;
  assert.equal(o1.supplier_order, 'NB-PO-778');
  assert.equal(o1.tci_order, 'TCI-4410');
  assert.ok('pi_number' in o1);
  assert.ok('cbm' in o1);
  // Photo du premier article : un visuel officiel, que le fournisseur peut ouvrir
  assert.ok(o1.photo_file_id, 'photo du premier article');
  const img = await nb.get(`/files/${o1.photo_file_id}`);
  assert.equal(img.status, 200);
  // Un visuel non officiel n'est jamais proposé au fournisseur
  await env.db.query("update media_assets set is_official = false where id in (select asset_id from media_versions where file_id = $1)", [o1.photo_file_id]);
  const again = ((await nb.get('/orders')).body as Record<string, unknown>[]).find((r) => r.code === 'DEMO-PF-0001')!;
  assert.notEqual(again.photo_file_id, o1.photo_file_id);
  if (again.photo_file_id) assert.equal((await nb.get(`/files/${again.photo_file_id}`)).status, 200);
});

test('acompte vu par le fournisseur : aucun, à venir, payé (règle partagée)', async () => {
  const { depositState } = await import('../../shared/portal');
  assert.equal(depositState({ deposit_pct: null, deposit_amount: null }), null);
  assert.equal(depositState({ deposit_pct: 0, deposit_amount: 0, deposit_paid: true }), null);
  assert.equal(depositState({ deposit_pct: '30.00', deposit_paid: false }), 'a_venir');
  assert.equal(depositState({ deposit_pct: 30, deposit_paid: true }), 'paye');
  assert.equal(depositState({ deposit_amount: 1500 }), 'a_venir');
});

test('API : le fournisseur voit le montant et l’acompte de SES commandes, dans leur devise, jamais converti en € (décision du 21/12/2026)', async () => {
  const env = await demoEnv();
  const nb = await env.login('nb.fournisseur');
  const o1 = ((await nb.get('/orders')).body as Record<string, unknown>[]).find((r) => r.code === 'DEMO-PF-0001')!;
  // 6000 × 0,62 + 3000 × 0,64 + 4000 × 0,85 + 1200 × 3,10
  assert.equal(o1.amount, 12760);
  assert.equal(o1.currency, 'USD');
  assert.equal(Number(o1.deposit_pct), 30);
  assert.equal(o1.deposit_paid, true, 'acompte confirmé par la Finance dans la démo');
  assert.equal(o1.amount_eur, null, 'conversion JONAS jamais envoyée au fournisseur');
  // Fiche commande : même montant, acompte payé ; ni conversion € ni liste des paiements internes
  const id = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0001');
  const det = (await nb.get(`/orders/${id}`)).body;
  assert.equal(det.totals.amount, 12760);
  assert.equal(det.totals.currency, 'USD');
  assert.equal(det.totals.deposit_pct, 30);
  assert.equal(det.totals.deposit, 3828);
  assert.equal(det.totals.deposit_paid, true);
  assert.equal(det.totals.amount_eur, null);
  assert.deepEqual(det.payments, []);

  // Acompte pas encore payé (paiement seulement validé, pas confirmé) : « à venir »
  const pt = (await env.db.query<{ email: string }>("select u.email from users u join organizations g on g.id = u.org_id join suppliers s on s.id = g.supplier_id where s.code = 'DEMO-PT' limit 1")).rows[0];
  const ana = await env.login(pt.email);
  const o4 = ((await ana.get('/orders')).body as Record<string, unknown>[]).find((r) => r.code === 'DEMO-PF-0004')!;
  assert.equal(o4.deposit_paid, false);
  assert.equal(Number(o4.deposit_pct), 30);
  // Paiement de l'acompte confirmé → « payé »
  const o4id = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0004');
  await env.db.query("insert into payments (order_id, kind, amount, currency, status) values ($1, 'acompte', 100, 'EUR', 'valide')", [o4id]);
  assert.equal(((await ana.get(`/orders/${o4id}`)).body.totals.deposit_paid), false, 'validé mais pas encore payé');
  await env.db.query("update payments set status = 'paye' where order_id = $1 and kind = 'acompte'", [o4id]);
  assert.equal(((await ana.get(`/orders/${o4id}`)).body.totals.deposit_paid), true);

  // Côté JONAS, la conversion en € reste disponible pour qui voit les prix d'achat
  const lea = await env.login('lea.');
  const mine = ((await lea.get('/orders')).body as Record<string, unknown>[]).find((r) => r.code === 'DEMO-PF-0001')!;
  assert.equal(typeof mine.amount_eur, 'number');
  // Et toujours rien pour qui ne voit pas les prix (logistique)
  const karim = await env.login('karim.');
  const kr = ((await karim.get('/orders')).body as Record<string, unknown>[]).find((r) => r.code === 'DEMO-PF-0001')!;
  assert.equal(kr.amount, null);
  assert.ok(!('deposit_pct' in kr));
});
