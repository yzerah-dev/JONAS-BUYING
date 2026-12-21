/**
 * Circuits métier : validation de commande (workflow réel), BAT (marketing → réglementaire → acheteur → fournisseur),
 * paiements (séparation des responsabilités), verrouillage optimiste, dépôt de fichiers (type réel contrôlé), portail fournisseur.
 */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { demoEnv } from './helpers';

type Env = Awaited<ReturnType<typeof demoEnv>>;
let env: Env;
before(async () => {
  env = await demoEnv();
});

describe('commande', () => {
  test('validation : refusée sans droit, refusée si un prix manque, puis tâches + rétroplanning + fournisseur prévenu', async () => {
    const sarah = await env.login('sarah.');
    const o5 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0005');
    assert.equal((await sarah.post(`/orders/${o5}/validate`)).status, 403);
    const hugo = await env.login('hugo.');
    const o7 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0007');
    const missing = await hugo.post(`/orders/${o7}/validate`);
    assert.equal(missing.status, 400);
    assert.match(missing.body.message, /Prix manquant/);
    const ok = await hugo.post(`/orders/${o5}/validate`);
    assert.equal(ok.status, 200);
    assert.ok(ok.body.tasks >= 5, 'tâches créées par la règle « commande validée »');
    const steps = (await env.db.query<{ n: number }>('select count(*)::int n from production_steps where order_id = $1', [o5])).rows[0].n;
    assert.equal(steps, 11);
    const notif = (await env.db.query<{ n: number }>("select count(*)::int n from notifications n join users u on u.id = n.user_id where u.email = 'nb.fournisseur@demo.invalid' and n.entity_id = $1", [o5])).rows[0].n;
    assert.equal(notif, 1);
    // Rejouer l'événement ne duplique pas les tâches ouvertes
    assert.equal((await hugo.post(`/orders/${o5}/validate`)).status, 409);
    // Après validation, le fournisseur et la devise sont figés (règle base de données)
    const sz = await env.idOf('suppliers', 'code', 'DEMO-SZ');
    await assert.rejects(env.db.query('update purchase_orders set supplier_id = $2 where id = $1', [o5, sz]), /PILOT/);
  });

  test('portail fournisseur : confirmation, avancement de production plafonné, retard → tâche critique acheteur', async () => {
    const nb = await env.login('nb.fournisseur');
    const o5 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0005');
    const conf = await nb.post(`/portal/orders/${o5}/confirm`, { etd: '2031-01-10', comment: 'Usine en congés' });
    assert.equal(conf.status, 200);
    const etd = (await env.db.query<{ etd: string; status: string }>('select etd, status from purchase_orders where id = $1', [o5])).rows[0];
    assert.equal(etd.status, 'confirme');
    assert.notEqual(etd.etd, '2031-01-10', 'la date proposée n’est pas appliquée d’office');
    const lines = (await env.db.query<{ id: string; qty_ordered: number }>('select id, qty_ordered from order_lines where order_id = $1 order by sort_order', [o5])).rows;
    const tooMuch = await nb.post(`/portal/orders/${o5}/production`, { lines: [{ line_id: lines[0].id, qty_produced: Math.ceil(lines[0].qty_ordered * 1.1) + 1 }] });
    assert.equal(tooMuch.status, 400);
    const prod = await nb.post(`/portal/orders/${o5}/production`, { lines: [{ line_id: lines[0].id, qty_produced: 100 }], delay: { reason: 'Rupture de matière première', new_etd: '2031-02-01' } });
    assert.equal(prod.status, 200);
    const task = (await env.db.query<{ priority: string }>("select priority from tasks where rule_code = 'retard_production' and entity_id = $1", [o5])).rows[0];
    assert.equal(task?.priority, 'critique');
    // Un autre fournisseur ne peut rien déclarer sur cette commande
    const sz = await env.login('sz.fournisseur');
    assert.equal((await sz.post(`/portal/orders/${o5}/production`, { lines: [] })).status, 404);
  });
});

describe('BAT : circuit complet', () => {
  test('marketing → réglementaire → acheteur ; version figée ; transmission au fournisseur ; BAT usine', async () => {
    const dp1 = await env.idOf('design_projects', 'code', 'DEMO-DES-001');
    const val = (await env.db.query<{ id: string }>("select v.id from validation_requests v join document_links l on l.document_id = v.entity_id where l.entity_id = $1 and v.status = 'en_cours'", [dp1])).rows[0].id;
    // Mauvaise personne pour l'étape
    const sarah = await env.login('sarah.');
    assert.equal((await sarah.post(`/validations/${val}/decide`, { decision: 'approuve' })).status, 403);
    const julie = await env.login('julie.');
    // Refus sans motif : refusé
    assert.equal((await julie.post(`/validations/${val}/decide`, { decision: 'correction' })).status, 400);
    const s1 = await julie.post(`/validations/${val}/decide`, { decision: 'approuve' });
    assert.equal(s1.status, 200);
    assert.ok((await env.db.query<{ n: number }>("select count(*)::int n from tasks where rule_code = 'bat_valide_marketing' and entity_id = $1", [dp1])).rows[0].n === 1, 'tâche réglementaire créée');
    const emma = await env.login('emma.');
    assert.equal((await emma.post(`/validations/${val}/decide`, { decision: 'approuve' })).status, 200);
    const lea = await env.login('lea.');
    const s3 = await lea.post(`/validations/${val}/decide`, { decision: 'approuve' });
    assert.equal(s3.body.status, 'approuve');
    const dp = (await env.db.query<{ status: string; approved_version: number }>('select status, approved_version from design_projects where id = $1', [dp1])).rows[0];
    assert.equal(dp.status, 'valide');
    assert.equal(dp.approved_version, 2);
    // Version approuvée figée
    const doc = (await env.db.query<{ id: string }>("select d.id from documents d join document_links l on l.document_id = d.id where l.entity_id = $1 and d.type_code = 'bat'", [dp1])).rows[0].id;
    await assert.rejects(env.db.query('delete from document_versions where document_id = $1 and version = 2', [doc]), /figée/);
    // Le fournisseur ne voit pas encore le BAT
    const nb = await env.login('nb.fournisseur');
    assert.equal((await nb.get(`/documents/${doc}`)).status, 404);
    // Transmission : réservée acheteur / direction
    assert.equal((await sarah.post(`/design/projects/${dp1}/transmit`)).status, 403);
    assert.equal((await lea.post(`/design/projects/${dp1}/transmit`)).status, 200);
    assert.equal((await nb.get(`/documents/${doc}`)).status, 200);
    // Un autre fournisseur ne le voit toujours pas
    const sz = await env.login('sz.fournisseur');
    assert.equal((await sz.get(`/documents/${doc}`)).status, 404);
    assert.equal((await nb.post(`/design/projects/${dp1}/factory-ok`)).status, 200);
    assert.equal((await env.db.query<{ status: string }>('select status from design_projects where id = $1', [dp1])).rows[0].status, 'bat_usine_valide');
  });

  test('un projet validé ne peut pas revenir « en cours » (règle base de données)', async () => {
    const dp4 = await env.idOf('design_projects', 'code', 'DEMO-DES-004');
    await env.db.query("update design_projects set status = 'valide' where id = $1", [dp4]).catch(() => undefined);
    await assert.rejects(env.db.query("update design_projects set status = 'en_cours' where id = $1", [dp4]), /PILOT/);
  });
});

describe('paiements : séparation des responsabilités', () => {
  test('demandeur ≠ validateur ≠ confirmateur ; le designer ne peut rien faire', async () => {
    const lea = await env.login('lea.');
    const o2 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0002');
    const req = await lea.post(`/orders/${o2}/payments`, { kind: 'solde', amount: 1000 });
    assert.equal(req.status, 201);
    // Designer : pas d'accès aux commandes (comme en V1) → le paiement lui est invisible
    const sarah = await env.login('sarah.');
    assert.equal((await sarah.post(`/payments/${req.body.id}/approve`)).status, 404);
    // Léa (acheteuse) n'a pas le droit de valider
    assert.equal((await lea.post(`/payments/${req.body.id}/approve`)).status, 403);
    // Hugo a demandé lui-même ? non ; il valide
    const hugo = await env.login('hugo.');
    const req2 = await hugo.post(`/orders/${o2}/payments`, { kind: 'autre', amount: 50 });
    const self = await hugo.post(`/payments/${req2.body.id}/approve`);
    assert.equal(self.status, 403);
    assert.match(self.body.message, /Séparation des responsabilités/);
    assert.equal((await hugo.post(`/payments/${req.body.id}/approve`)).status, 200);
    // Confirmation : réservée à la finance, et pas par la personne qui a validé
    assert.equal((await hugo.post(`/payments/${req.body.id}/confirm`)).status, 403);
    const sophie = await env.login('sophie.');
    assert.equal((await sophie.post(`/payments/${req.body.id}/confirm`)).status, 200);
    // Contrôle en base : même par accès direct, un validateur ne peut pas confirmer son propre paiement
    await assert.rejects(env.db.query('update payments set paid_confirmed_by = approved_by where id = $1', [req.body.id]));
  });
});

describe('fiche article : conflits et contrôles', () => {
  test('modification concurrente : la seconde est refusée (409) ; EAN invalide refusé', async () => {
    const ines = await env.login('ines.');
    const id = await env.idOf('products', 'ref', 'DEMO-0010');
    const p = await ines.get(`/products/${id}`);
    const v = p.body.product.row_version;
    const a = await ines.patch(`/products/${id}`, { row_version: v, name: 'Coussin velours 45 x 45 cm' });
    assert.equal(a.status, 200);
    const b = await ines.patch(`/products/${id}`, { row_version: v, name: 'Autre nom' });
    assert.equal(b.status, 409);
    const ean = await ines.patch(`/products/${id}`, { row_version: a.body.row_version, ean: '2000000000011' });
    assert.equal(ean.status, 400);
    // Historique : la modification est tracée
    const h = await ines.get(`/history?entity_type=product&entity_id=${id}`);
    assert.ok(h.body.history.some((x: { action: string }) => /article/.test(x.action)));
  });

  test('designer : ne peut pas modifier un prix d’achat', async () => {
    const sarah = await env.login('sarah.');
    const id = await env.idOf('products', 'ref', 'DEMO-0010');
    const r = await sarah.post(`/products/${id}/prices`, { kind: 'achat', amount: 1, currency: 'USD' });
    assert.equal(r.status, 403);
  });
});

describe('dépôt de fichiers', () => {
  test('un exécutable déguisé en PDF est refusé ; un vrai PDF est accepté et le doublon signalé', async () => {
    const lea = await env.login('lea.');
    const fake = new FormData();
    fake.set('file', new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 1, 2, 3, 4])], 'facture.pdf', { type: 'application/pdf' }));
    fake.set('type_code', 'autre');
    const r = await lea.form('/documents', fake);
    assert.equal(r.status, 400);
    const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const ok = new FormData();
    ok.set('file', new File([pdf], 'note.pdf', { type: 'application/pdf' }));
    ok.set('type_code', 'autre');
    ok.set('title', 'Note de test');
    const r1 = await lea.form('/documents', ok);
    assert.equal(r1.status, 201);
    const again = new FormData();
    again.set('file', new File([pdf], 'note-copie.pdf', { type: 'application/pdf' }));
    again.set('type_code', 'autre');
    const r2 = await lea.form('/documents', again);
    assert.equal(r2.status, 201);
    assert.equal(r2.body.duplicateOf?.id, r1.body.id);
  });

  test('un fournisseur dépose un certificat : il reste en validation et l’acheteur reçoit une tâche', async () => {
    const nb = await env.login('nb.fournisseur');
    const o1 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0001');
    const f = new FormData();
    f.set('file', new File([new TextEncoder().encode('%PDF-1.4\n% certificat\n%%EOF\n')], 'cert.pdf'));
    f.set('type_code', 'certificat');
    f.set('title', 'Certificat LFGB mug');
    f.set('links', JSON.stringify([{ entity_type: 'order', entity_id: o1 }]));
    const r = await nb.form('/documents', f);
    assert.equal(r.status, 201);
    const d = (await env.db.query<{ status: string; confidentiality: string }>('select status, confidentiality from documents where id = $1', [r.body.id])).rows[0];
    assert.deepEqual(d, { status: 'en_validation', confidentiality: 'partenaire' });
    const t = (await env.db.query<{ assignee_id: string }>("select assignee_id from tasks where rule_code = 'document_fournisseur' and entity_id = $1", [r.body.id])).rows[0];
    const nico = await env.idOf('users', 'email', 'nicolas.acheteur@demo.invalid');
    assert.equal(t.assignee_id, nico, 'tâche confiée à l’acheteur de la commande');
    // Un fournisseur ne peut pas associer son document à la commande d'un autre
    const o2 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0002');
    const g = new FormData();
    g.set('file', new File([new TextEncoder().encode('%PDF-1.4\n% autre\n%%EOF\n')], 'x.pdf'));
    g.set('links', JSON.stringify([{ entity_type: 'order', entity_id: o2 }]));
    assert.equal((await nb.form('/documents', g)).status, 404);
  });
});

describe('tâches et notifications', () => {
  test('une tâche ne peut pas être confiée à un partenaire externe ; prise d’une tâche d’équipe', async () => {
    const hugo = await env.login('hugo.');
    const nbUser = await env.idOf('users', 'email', 'nb.fournisseur@demo.invalid');
    assert.equal((await hugo.post('/tasks', { title: 'Test', assignee_id: nbUser })).status, 403);
    const sophie = await env.login('sophie.');
    const mine = await sophie.get('/tasks?status=open');
    const pool = mine.body.tasks.find((t: { pool?: boolean; assignee_id: string | null }) => !t.assignee_id);
    assert.ok(pool, 'tâche d’équipe Finance présente');
    assert.equal((await sophie.patch(`/tasks/${pool.id}`, { status: 'en_cours' })).status, 200);
    const t = (await env.db.query<{ assignee_id: string }>('select assignee_id from tasks where id = $1', [pool.id])).rows[0];
    assert.equal(t.assignee_id, sophie.userId);
    // Une autre personne ne voit pas / ne modifie pas cette tâche
    const sarah = await env.login('sarah.');
    assert.equal((await sarah.patch(`/tasks/${pool.id}`, { status: 'fait' })).status, 404);
  });
});
