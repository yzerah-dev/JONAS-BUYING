/**
 * Tests de la migration Pilot V1 → V2 sur un petit jeu V1 FICTIF (aucune donnée réelle).
 * Lancer : npx tsx --test tests/api/migration.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers';
import type { Db } from '../../server/db';
import { verifyClassification, type ClassificationV1 } from '../../server/classification';
import { controleGtin, migrerV1, type V1Doc } from '../../migration/v1-vers-v2';
import { rapportEnMarkdown } from '../../migration/rapport-markdown';

const S = ' › ';
const CLASSIF: ClassificationV1 = {
  classTree: { MAISON: { CUISINE: ['Ustensiles', 'Rangement'], DÉCO: ['Bougies'] }, SPORT: { FITNESS: ['Tapis'] } },
  classCodes: {
    MAISON: '10',
    [`MAISON${S}CUISINE`]: '1010',
    [`MAISON${S}CUISINE${S}Ustensiles`]: '101010',
    [`MAISON${S}CUISINE${S}Ustensiles${S}Spatules`]: '10101001',
    [`MAISON${S}CUISINE${S}Rangement`]: '101020',
    [`MAISON${S}DÉCO`]: '1020',
    [`MAISON${S}DÉCO${S}Bougies`]: '102010',
    SPORT: '20',
    [`SPORT${S}FITNESS`]: '2010',
    [`SPORT${S}FITNESS${S}Tapis`]: '201010',
  },
  classLeaves: { [`MAISON${S}CUISINE${S}Ustensiles`]: ['Spatules'] },
  lists: { material: ['Bois', 'Inox'], collection: ['Été'] },
};
const NB_NOEUDS = 10;

/** EAN-13 fictif avec une clé de contrôle correcte */
function ean13(base12: string) {
  const s = base12.split('').reduce((a, x, i) => a + Number(x) * (i % 2 ? 3 : 1), 0);
  return base12 + ((10 - (s % 10)) % 10);
}
const EAN_OK = ean13('376000000001');
const EAN_DOUBLE = ean13('376000000002');

const doc = (collection: string, id: string, data: Record<string, unknown>): V1Doc => ({ collection, id, data, updated_at: '2026-12-01T10:00:00.000+00:00', updated_by: null });

function jeuV1(): { docs: V1Doc[]; members: unknown[] } {
  const docs: V1Doc[] = [
    doc('settings', 'main', { ...CLASSIF, fx: { EUR: 1, USD: 0.9, CNY: 0.13 }, landed: { fees: 1, fill: 90, container: '40HC' }, company: { name: 'SOCIÉTÉ FICTIVE', vat: 'FR00000000000' } }),
    doc('brands', 'marque-test', { id: 'marque-test', name: 'Marque Test', tagline: 'PARIS' }),
    doc('brands', 'marque-deux', { id: 'marque-deux', name: 'Marque Deux', tagline: '' }),
    doc('suppliers', 'fourn-a', {
      id: 'fourn-a', name: 'Fournisseur A Ltd', shortName: 'FA', country: 'Chine', city: 'Ningbo', port: 'Ningbo', active: true,
      terms: { currency: 'USD', depositPct: 30, balanceDays: 60 },
      contact: { name: 'Contact Un', role: 'Ventes', phone: '+86 0', email: 'contact.un@fournisseur-a.example' },
      contacts: [
        { name: 'Contact Un', role: 'Ventes', phone: '+86 0', email: 'contact.un@fournisseur-a.example' },
        { name: 'Contact Deux', role: 'Qualité', phone: '', email: 'contact.deux@fournisseur-a.example', wechat: 'cd2' },
      ],
    }),
    doc('suppliers', 'fourn-b', { id: 'fourn-b', name: 'Fournisseur B', country: 'À préciser', city: '', port: '', active: true, terms: { currency: 'EUR', depositPct: 0, balanceDays: 30 }, contact: { name: '', role: '', phone: '', email: '' }, contacts: [], incoterm: 'EXW' }),
    doc('users', 'pilote1', { id: 'pilote1', name: 'Personne Pilote', email: 'pilote@jonas.example', role: 'pilote', title: 'Pilote', active: true, login: 'pilote1' }),
    doc('users', 'acheteur1', { id: 'acheteur1', name: 'Personne Acheteuse', email: 'acheteur@jonas.example', role: 'acheteur', title: 'Acheteur', active: true, tempRole: { role: 'pilote', until: '2026-12-31' } }),
    doc('users', 'valid1', { id: 'valid1', name: 'Personne Valideuse', email: 'valid@jonas.example', role: 'validateur', title: 'Juridique', active: true, validationStep: 'moinard' }),
    doc('users', 'design1', { id: 'design1', name: 'Personne Designer', email: 'design@jonas.example', role: 'designer', title: 'Designer', active: true, designerName: 'DESIGNER UN' }),
    doc('users', 'sup-a', { id: 'sup-a', name: 'Portail A', email: 'portail@fournisseur-a.example', role: 'fournisseur', title: 'Fournisseur', active: true, supplierId: 'fourn-a' }),
    doc('users', 'CART-fourn-a', { id: 'CART-fourn-a', kind: 'cart', sup: 'fourn-a', lines: [] }),
    // Articles
    doc('products', 'P1', {
      id: 'P1', ref: 'TST001', ean: EAN_OK, oldRef: 'OLD-1', supplierRef: 'FA-778', name: 'Spatule bois', brandId: 'marque-test', supplierId: 'fourn-a',
      rayon: 'MAISON', famille: 'CUISINE', sousFamille: 'Ustensiles', sousSousFamille: 'Spatules', univers: 'Maison', collection: 'Été', gender: '', material: 'Bois',
      pa: 2.5, paSupplier: { price: 2.8, currency: 'USD', from: 'PF-T-1' }, pcb: 24, cbmCarton: 0.05, cartonL: 40, cartonW: 30, cartonH: 20, cartonKg: 6.5, weight: 0.2,
      developed: true, devStage: 6, devDeadline: '2026-12-01', nextAction: '—', targetQty: 1000, description: { fr: 'Spatule en bois', en: 'Wooden spatula' },
      photo: { fileId: 'suppliers/fourn-a/p1-principale', mime: 'image/jpeg' }, photos: [{ fileId: 'suppliers/fourn-a/p1-dos', mime: 'image/jpeg' }],
      pack: { type: 'Étiquette', designer: 'DESIGNER UN', validations: {}, dieCut: 'none', artworkVersions: 0, sentToSupplier: false, artworkDeadline: '2026-12-01' },
      designations: { source: 'Spatule bois', status: 'done', at: '2026-12-01', texts: { de: 'Holzspatel', es: 'Espátula de madera' }, edited: ['es'] },
      history: [{ date: '2026-11-30', user: 'Personne Pilote', text: 'Fiche créée' }],
      stock: {}, emoji: '🥄', tint: '#fff',
    }),
    doc('products', 'P2', { id: 'P2', ref: 'TST002', ean: EAN_DOUBLE, name: 'Boîte', brandId: 'marque-test', supplierId: 'fourn-a', rayon: 'MAISON', famille: 'CUISINE', sousFamille: 'Inconnue', developed: false, devStage: 0, pcb: 0, weight: 0, pa: 0, stock: {} }),
    doc('products', 'P3', { id: 'P3', ref: 'TST003', ean: EAN_DOUBLE, name: 'Valise', brandId: 'marque-inconnue', supplierId: 'fourn-a', rayon: 'BAGAGERIE', famille: 'VALISES', developed: false, devStage: 0, stock: {} }),
    doc('products', 'P4', { id: 'P4', ref: 'TST004', ean: '1234567890123', name: 'Sans classement', brandId: 'marque-deux', supplierId: 'fourn-b', rayon: '', developed: false, devStage: 0, stock: {} }),
    doc('products', 'P5', { id: 'P5', ref: 'TST005', ean: '', name: 'Tapis', brandId: 'marque-deux', supplierId: 'fourn-b', rayon: 'SPORT', famille: 'FITNESS', sousFamille: 'Tapis', developed: true, devStage: 6, stock: {} }),
    // Données réservées (collection private)
    doc('private', 'products:P5', { customs: { hs: '95069110', duty: 2.7, antidumping: 0 }, aiResearch: { hs: '0000' } }),
    doc('private', 'products:P1', { customs: { hs: 44191900 } }),
    doc('private', 'containers:PLAN-T2', { label: 'Ramadan 1', client: 'CLIENT FICTIF' }),
    // Offres de prix (products kind « quotation »)
    doc('products', 'Q-1', { id: 'Q-1', kind: 'quotation', supplierId: 'fourn-a', origin: 'rfq', name: 'Spatule bois', photos: [{ fileId: 'jonas/offre-1', mime: 'image/png' }], price: 3.1, currency: 'USD', status: 'acceptee', createdAt: '2026-11-01T09:00:00.000Z', createdBy: 'Personne Acheteuse', productId: 'P1', rounds: [{ by: 'fournisseur', price: 3.4, at: '2026-11-02T09:00:00.000Z', who: 'Portail A' }, { by: 'jonas', price: 3.1, at: '2026-11-03T09:00:00.000Z', who: 'Personne Acheteuse', agreed: true }] }),
    doc('products', 'Q-2', { id: 'Q-2', kind: 'quotation', supplierId: 'fourn-a', origin: 'rfq', name: 'Boîte', photos: [], currency: 'USD', status: 'demande', createdAt: '2026-11-05T09:00:00.000Z', createdBy: 'Personne Acheteuse', sourceProductId: 'P2', qty: 500 }),
    // Commandes
    doc('proformas', 'PF-T-1', {
      id: 'PF-T-1', supplierId: 'fourn-a', currency: 'USD', title: 'Ustensiles', poNumber: 'PO-1', date: '2026-10-01', status: 'en_production', etd: '2026-12-20', eta: '2027-01-25',
      lines: [{ productId: 'P1', qty: 1000, price: 2.8, cbm: 2 }, { productId: 'P2', qty: 500, price: 1 }, { productId: 'INCONNU', qty: 10, price: 1 }],
      depositPct: 30, depositPaid: true, balancePaid: false, balanceDue: '2027-02-18', balanceDays: 60, documents: [],
      versions: [{ version: 1, fileId: 'suppliers/fourn-a/pi-1', name: 'PI-1.pdf', size: 1000, type: 'application/pdf', uploadedAt: '2026-10-01T08:00:00.000Z', uploadedBy: 'Portail A', status: 'signee', signature: { at: '2026-10-02T08:00:00.000Z', by: 'Personne Pilote', role: 'Direction', date: '2026-10-02', etdWanted: '2026-12-20' } }],
      history: [{ date: '2026-10-01', user: 'Personne Pilote', text: 'Proforma créée' }, { date: '2026-10-02', user: 'Personne Pilote', text: 'Proforma signée' }],
    }),
    doc('proformas', 'PF-T-1-2', { id: 'PF-T-1-2', supplierId: 'fourn-a', currency: 'USD', title: 'Reliquat', poNumber: 'PO-1', date: '2026-10-01', status: 'booke', etd: '2027-01-10', eta: '2027-02-15', lines: [{ productId: 'P1', qty: 200, price: 2.8 }], depositPct: 30, depositPaid: false, balancePaid: false, balanceDue: '2027-03-01', documents: [], history: [], split: { root: 'PF-T-1', part: 2 } }),
    doc('proformas', 'PF-T-2', { id: 'PF-T-2', supplierId: 'fourn-b', currency: 'EUR', title: 'Annulée', poNumber: 'PO-2', date: '2026-09-01', status: 'en_dev', etd: '2026-11-01', eta: '2026-12-01', lines: [{ productId: 'P4', qty: 10, price: 5 }], depositPct: 0, depositPaid: true, balancePaid: false, balanceDue: '2026-12-01', documents: [], history: [], cancelled: { at: '2026-09-10T10:00', by: 'Personne Pilote', reason: 'Doublon' } }),
    // Conteneurs
    doc('containers', 'PLAN-T1', {
      id: 'PLAN-T1', number: 'MSCU1234567', type: '40HC', status: 'en_transit', supplierId: 'fourn-a', forwarder: 'Logfret', bookingNo: 'BK-1', carrier: 'MSC', portFrom: 'Ningbo', portTo: 'Le Havre', etdPlanned: '2026-12-20', etaPlanned: '2027-01-25', etdReal: '2026-12-21', warehouse: 'Péronne', planValidated: true, seal: 'S-1',
      allocations: [{ proformaId: 'PF-T-1', productId: 'P1', qty: 600 }, { proformaId: 'PF-T-1', productId: 'P1', qty: 400 }, { proformaId: 'PF-T-1', productId: 'P3', qty: 5 }],
      documents: ['BL.pdf'], docFiles: { 'BL.pdf': { fileId: 'internal/conteneurs/plan-t1-bl', name: 'BL.pdf', size: 10, type: 'application/pdf', at: '2026-12-21T10:00', by: 'Personne Pilote' } },
      dateHistory: [{ date: '2026-12-21', user: 'Personne Pilote', text: 'Départ' }],
    }),
    doc('containers', 'PLAN-T2', { id: 'PLAN-T2', number: 'MSCU1234567', type: '40HC', status: 'booking_demande', supplierId: 'fourn-b', forwarder: 'Vente FOB', portFrom: 'Izmir', portTo: 'Fos', etdPlanned: '2027-01-15', etaPlanned: '2027-01-25', warehouse: 'Péronne', planValidated: false, allocations: [], documents: [], dateHistory: [] }),
    // Journal
    doc('journal', '2026-11-25T10:05~Personne Pilote~1', { id: 1, at: '2026-11-25T10:05', user: 'Personne Pilote', role: 'pilote', type: 'signProforma', target: 'PF-T-1', text: 'Proforma signée' }),
    doc('journal', '2026-11-25T11:00~Personne Pilote~2', { id: 2, at: '2026-11-25T11:00', user: 'Personne Pilote', role: 'pilote', type: 'updateProducts', target: 'TST001', text: 'Fiche modifiée' }),
    doc('journal', '2026/12/11T15:58~Personne Pilote~3', { id: 3, at: '2026/12/11T15:58', user: 'Personne Pilote', role: 'pilote', type: 'addPackFiles', target: 'P1', text: 'Fichier ajouté' }),
    doc('journal', '2026-11-26T09:00~Personne Pilote~4', { id: 4, at: '2026-11-26T09:00', user: 'Personne Pilote', role: 'pilote', type: 'logPassword', target: 'sup-a', text: 'Nouveau mot de passe : Secret123 pour le portail' }),
  ];
  const members = [
    { user_id: '00000000-0000-4000-8000-000000000001', app_user_id: 'pilote1', role: 'pilote', supplier_id: null, forwarder: null, active: true },
    { user_id: '00000000-0000-4000-8000-000000000002', app_user_id: 'sup-a', role: 'fournisseur', supplier_id: 'fourn-a', forwarder: null, active: true },
    { user_id: '00000000-0000-4000-8000-000000000003', app_user_id: 'fantome', role: 'acheteur', supplier_id: null, forwarder: null, active: true },
  ];
  return { docs, members };
}

const MANIFESTE = [
  { path: 'suppliers/fourn-a/p1-principale', size: 2048, mimetype: 'image/jpeg', etag: '"aa11"' },
  // « p1-dos » volontairement absent du stockage V1
  { path: 'suppliers/fourn-a/pi-1', size: 4096, mimetype: 'application/pdf', etag: '"bb22"' },
  { path: 'internal/conteneurs/plan-t1-bl', size: 1024, mimetype: 'application/pdf', etag: '"cc33"' },
];

const n = async (db: Db, sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(sql, params)).rows[0].n;
const un = async <T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

test('contrôle GS1 des EAN', () => {
  assert.equal(controleGtin(EAN_OK), null);
  assert.match(controleGtin('1234567890123') ?? '', /clé de contrôle/);
  assert.match(controleGtin('12345') ?? '', /longueur/);
});

test('reprise complète : comptes du rapport, articles, commandes, conteneurs, comptes inactifs', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  const r = await migrerV1(db, docs, members, { manifeste: MANIFESTE, aujourdhui: '2026-12-21' });

  // Comptes avant / après
  assert.deepEqual(r.comptes.articles, { v1: 5, inseres: 5, deja_presents: 0, non_migres: 0, total_v2: 5 });
  assert.deepEqual(r.comptes.offres, { v1: 2, inseres: 2, deja_presents: 0, non_migres: 0, total_v2: 2 });
  assert.equal(r.comptes.marques.total_v2, 2);
  assert.equal(r.comptes.fournisseurs.total_v2, 2);
  assert.equal(r.comptes.contacts_fournisseurs.inseres, 2); // contact vide du fournisseur B : rien à reprendre
  assert.equal(r.comptes.commandes.inseres, 3);
  assert.deepEqual([r.comptes.lignes_commande.v1, r.comptes.lignes_commande.inseres, r.comptes.lignes_commande.non_migres], [5, 4, 1]);
  assert.equal(r.comptes.conteneurs.inseres, 2);
  assert.equal(r.comptes.journal.inseres, 4);
  assert.equal(r.comptes.historiques.inseres, 4);
  assert.equal(r.source.par_collection.products, 7);

  // Fournisseurs : pays ISO, incoterm FOB par défaut (règle V1), organisation dédiée
  const fa = await un<{ country: string; incoterm: string; currency: string; payment_terms: string; notes: string }>(db, "select country, incoterm, currency, payment_terms, notes from suppliers where code = 'fourn-a'");
  assert.deepEqual([fa.country, fa.incoterm, fa.currency], ['CN', 'FOB', 'USD']);
  assert.match(fa.payment_terms, /30 %/);
  assert.match(fa.notes, /Ningbo/);
  assert.equal(await n(db, "select count(*)::int n from organizations o join suppliers s on s.id = o.supplier_id where o.kind = 'fournisseur'"), 2);
  assert.ok(r.anomalies.some((a) => a.type === 'pays_non_reconnu' && a.cle === 'fourn-b'));

  // Article complet : fournisseur, conditionnements, prix sourcés, photos, traductions, designer
  const p1 = await un<Record<string, unknown>>(db, "select * from products where v1_id = 'P1'");
  assert.equal(p1.ref, 'TST001');
  assert.equal(p1.tci_ref, 'OLD-1');
  assert.equal(p1.status, 'actif');
  assert.equal(p1.dev_stage, 6);
  assert.equal(p1.hs_code, '44191900'); // code SH des données réservées (saisi en nombre en V1)
  assert.ok(p1.designer_id, 'designer rattaché par son nom V1');
  assert.equal(await n(db, "select count(*)::int n from product_suppliers ps join products p on p.id = ps.product_id where p.v1_id = 'P1' and ps.supplier_ref = 'FA-778' and ps.is_main"), 1);
  const master = await un<{ units_per: number; length_cm: string; gross_kg: string }>(db, "select units_per, length_cm, gross_kg from packaging_levels l join products p on p.id = l.product_id where p.v1_id = 'P1' and level = 'master'");
  assert.deepEqual([master.units_per, Number(master.length_cm), Number(master.gross_kg)], [24, 40, 6.5]);
  assert.equal(Number((await un<{ net_kg: string }>(db, "select net_kg from packaging_levels l join products p on p.id = l.product_id where p.v1_id = 'P1' and level = 'unite'")).net_kg), 0.2);
  const prix = (await db.query<{ currency: string; source_type: string; amount: string; source_id: string | null; valid_from: string }>("select currency, source_type, amount, source_id, valid_from::text from product_prices pp join products p on p.id = pp.product_id where p.v1_id = 'P1' order by currency")).rows;
  assert.deepEqual(prix.map((x) => [x.currency, x.source_type, Number(x.amount)]), [['EUR', 'v1_pa', 2.5], ['USD', 'v1_pa_fournisseur', 2.8]]);
  assert.ok(prix.find((x) => x.currency === 'USD')?.source_id, 'prix fournisseur rattaché à sa proforma');
  assert.equal(prix[0].valid_from, '2026-10-01');
  assert.equal(await n(db, "select count(*)::int n from product_prices pp join products p on p.id = pp.product_id where p.v1_id = 'P2'"), 0); // pa = 0 : non repris
  const photos = (await db.query<{ role: string; storage_key: string; sha256: string; scan_status: string; size_bytes: string }>("select ml.role, f.storage_key, f.sha256, f.scan_status, f.size_bytes from media_links ml join products p on p.id = ml.entity_id join media_versions mv on mv.asset_id = ml.asset_id join files f on f.id = mv.file_id where p.v1_id = 'P1'")).rows;
  assert.deepEqual(photos.map((x) => [x.role, x.storage_key, x.scan_status]), [['principale', 'suppliers/fourn-a/p1-principale', 'non_analyse']]);
  assert.equal(photos[0].sha256, 'a-recalculer:md5=aa11');
  assert.equal(Number(photos[0].size_bytes), 2048);
  assert.deepEqual(r.fichiers_absents, [{ objet: 'article', cle: 'TST001', fichier: 'suppliers/fourn-a/p1-dos' }]);
  assert.equal(await n(db, "select count(*)::int n from translations t join products p on p.id = t.entity_id where p.v1_id = 'P1'"), 2);
  assert.equal((await un<{ status: string }>(db, "select t.status from translations t join products p on p.id = t.entity_id where p.v1_id = 'P1' and lang = 'es'")).status, 'a_valider');

  // Commandes : statuts, reliquat, annulation, lignes orphelines, paiement réellement payé
  const pf1 = await un<{ id: string; status: string; v1_status: string; signed_at: Date | null; incoterm: string }>(db, "select id, status, v1_status, signed_at, incoterm from purchase_orders where code = 'PF-T-1'");
  assert.deepEqual([pf1.status, pf1.v1_status, pf1.incoterm], ['en_production', 'en_production', 'FOB']);
  assert.ok(pf1.signed_at);
  const reliquat = await un<{ status: string; v1_status: string; root_order_id: string; part_no: number }>(db, "select status, v1_status, root_order_id, part_no from purchase_orders where code = 'PF-T-1-2'");
  assert.deepEqual([reliquat.status, reliquat.v1_status, reliquat.root_order_id, reliquat.part_no], ['pret', 'booke', pf1.id, 2]);
  const annulee = await un<{ status: string; cancelled_at: Date; cancel_reason: string; incoterm: string }>(db, "select status, cancelled_at, cancel_reason, incoterm from purchase_orders where code = 'PF-T-2'");
  assert.deepEqual([annulee.status, annulee.cancel_reason, annulee.incoterm], ['annule', 'Doublon', 'EXW']);
  assert.equal(annulee.cancelled_at.toISOString(), '2026-09-10T08:00:00.000Z'); // heure de Paris (UTC+2 en septembre)
  assert.deepEqual(r.lignes_orphelines, [{ commande: 'PF-T-1', article_v1: 'INCONNU', motif: 'Article absent de la sauvegarde V1 : ligne non reprise.' }]);
  assert.equal(await n(db, "select count(*)::int n from products where name = '' or v1_id = 'INCONNU'"), 0, 'aucun article inventé');
  const pay = (await db.query<{ kind: string; amount: string; status: string; paid_at: Date | null; code: string }>('select p.kind, p.amount, p.status, p.paid_at, o.code from payments p join purchase_orders o on o.id = p.order_id')).rows;
  // Seul l'acompte réellement payé de PF-T-1 : 30 % × total V1 des lignes (2 800 + 500 + 10)
  assert.deepEqual(pay.map((x) => [x.code, x.kind, Number(x.amount), x.status, x.paid_at]), [['PF-T-1', 'acompte', 993, 'paye', null]]);
  assert.ok(r.anomalies.some((a) => a.type === 'paiement_montant_nul' && a.cle === 'PF-T-2'));
  // GED de la commande : la proforma signée (version figée) et le BL du conteneur qui la transporte
  const ged = (await db.query<{ type_code: string; status: string; locked: boolean }>("select d.type_code, d.status, v.locked from documents d join document_versions v on v.document_id = d.id join document_links l on l.document_id = d.id where l.entity_type = 'order' and l.entity_id = $1 order by d.type_code desc", [pf1.id])).rows;
  assert.deepEqual(ged, [
    { type_code: 'proforma', status: 'valide', locked: true },
    { type_code: 'bl', status: 'valide', locked: false },
  ]);

  // Conteneurs : statut, transitaire, entrepôt, affectations cumulées, doublon de n°, GED
  const c1 = await un<{ id: string; status: string; size: string; forwarder: string; warehouse: string; etd_actual: string }>(db, "select c.id, c.status, c.size, f.name as forwarder, w.code as warehouse, c.etd_actual::text from containers c left join forwarders f on f.id = c.forwarder_id left join warehouses w on w.id = c.warehouse_id where c.code = 'PLAN-T1'");
  assert.deepEqual([c1.status, c1.size, c1.forwarder, c1.warehouse, c1.etd_actual], ['en_transit', '40HC', 'Logfret', 'PERONNE', '2026-12-21']);
  assert.equal(await n(db, 'select count(*)::int n from container_orders where container_id = $1', [c1.id]), 1);
  assert.equal(await n(db, 'select sum(qty)::int n from container_lines where container_id = $1', [c1.id]), 1000);
  assert.equal(r.affectations_orphelines.length, 1);
  assert.deepEqual(r.doublons.numero_conteneur, [{ numero: 'MSCU1234567', conteneurs: ['PLAN-T1', 'PLAN-T2'] }]);
  const c2 = await un<{ status: string; forwarder_id: string | null }>(db, "select status, forwarder_id from containers where code = 'PLAN-T2'");
  assert.deepEqual([c2.status, c2.forwarder_id], ['a_booker', null]); // « Vente FOB » n'est pas un transitaire
  assert.equal(await n(db, "select count(*)::int n from documents d join document_links l on l.document_id = d.id where l.entity_type = 'container' and l.entity_id = $1 and d.type_code = 'bl'", [c1.id]), 1);

  // Comptes : tous inactifs, rôle proposé à valider, aucun secret
  assert.equal(await n(db, 'select count(*)::int n from users'), 5);
  assert.equal(await n(db, 'select count(*)::int n from users where is_active'), 0);
  assert.equal(await n(db, 'select count(*)::int n from auth_identities'), 0);
  assert.equal(await n(db, 'select count(*)::int n from sessions'), 0);
  const roles = Object.fromEntries((await db.query<{ email: string; role_code: string }>('select u.email, ur.role_code from users u join user_roles ur on ur.user_id = u.id')).rows.map((x) => [x.email, x.role_code]));
  // Décision du 21/12/2026 : chaque compte garde son rôle V1
  assert.equal(roles['pilote@jonas.example'], 'pilote');
  assert.equal(roles['valid@jonas.example'], 'validateur');
  assert.equal(roles['acheteur@jonas.example'], 'acheteur');
  assert.equal(roles['design@jonas.example'], 'designer');
  assert.equal(roles['portail@fournisseur-a.example'], 'fournisseur');
  // Accès temporaire V1 « Pilote » jusqu'au 31/12/2026 : repris en droits temporaires, qui expirent le 01/01/2027 à 0 h (Paris)
  const temp = (await db.query<{ permission_code: string; fin: string; reason: string }>(
    "select o.permission_code, to_char(o.expires_at at time zone 'Europe/Paris', 'YYYY-MM-DD HH24:MI') fin, o.reason from user_permission_overrides o join users u on u.id = o.user_id where u.email = 'acheteur@jonas.example'",
  )).rows;
  assert.ok(temp.some((x) => x.permission_code === 'commandes.validate'), 'signature des commandes pendant l’accès Pilote');
  assert.ok(temp.some((x) => x.permission_code === 'admin.users'));
  assert.ok(!temp.some((x) => x.permission_code === 'commandes.write'), 'droit déjà dans le rôle Acheteur : pas d’exception');
  assert.ok(temp.every((x) => x.fin === '2027-01-01 00:00' && /jusqu’au 2026-12-31 inclus/.test(x.reason)));
  assert.equal(await n(db, "select count(*)::int n from user_permission_overrides o join users u on u.id = o.user_id where u.email <> 'acheteur@jonas.example'"), 0);
  assert.equal((await un<{ kind: string }>(db, "select o.kind from users u join organizations o on o.id = u.org_id where u.email = 'portail@fournisseur-a.example'")).kind, 'fournisseur');
  assert.ok(r.roles.every((x) => x.statut === 'validé par la direction'));
  assert.equal(r.roles.find((x) => x.utilisateur_v1 === 'fantome')?.compte_v2, 'non_cree');
  assert.ok(r.non_migre.some((x) => /Paniers fournisseurs/.test(x.donnee)));

  // Journal : texte conservé, date d'origine (heure de Paris), cible résolue, mot de passe masqué
  const j = (await db.query<{ at: Date; user_label: string; entity_type: string | null; texte: string; cle: string }>("select at, user_label, entity_type, changes->>'texte' as texte, changes->>'v1_cle' as cle from audit_log where action = 'v1.journal' order by at")).rows;
  assert.equal(j.length, 4);
  assert.equal(j[0].at.toISOString(), '2026-11-25T09:05:00.000Z');
  assert.deepEqual(j.slice(0, 2).map((x) => x.entity_type), ['order', 'product']);
  assert.equal(j[0].texte, 'Proforma signée');
  assert.ok(j.every((x) => !/Secret123/.test(x.texte)), 'aucun mot de passe repris');
  assert.ok(r.anomalies.some((a) => a.type === 'format_date_non_standard'));
  assert.ok(r.anomalies.some((a) => a.type === 'texte_masque'));

  // Paramètres consignés dans le rapport, jamais en base
  assert.deepEqual(Object.keys(r.parametres.valeurs).sort(), ['company', 'fx', 'landed']);
});

test('classification V1 conservée ; article hors arborescence signalé et non rattaché', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  const r = await migrerV1(db, docs, members, { manifeste: MANIFESTE });
  assert.equal(r.classification.ok, true);
  assert.equal(r.classification.trouve, NB_NOEUDS);
  assert.equal((await verifyClassification(db, CLASSIF)).ok, true);
  assert.equal(await n(db, "select count(*)::int n from classification_nodes where source = 'v1'"), NB_NOEUDS);
  assert.equal((await un<{ code_tci: string }>(db, `select code_tci from classification_nodes where path = 'MAISON${S}CUISINE${S}Ustensiles${S}Spatules'`)).code_tci, '10101001');
  assert.equal(await n(db, "select count(*)::int n from classification_lists where list_key = 'material'"), 2);

  const chemins = Object.fromEntries(
    (await db.query<{ v1_id: string; path: string | null; v1: Record<string, string> }>('select p.v1_id, n.path, p.v1_classification as v1 from products p left join classification_nodes n on n.id = p.classification_id')).rows.map((x) => [x.v1_id, x]),
  );
  assert.equal(chemins.P1.path, `MAISON${S}CUISINE${S}Ustensiles${S}Spatules`);
  assert.equal(chemins.P5.path, `SPORT${S}FITNESS${S}Tapis`);
  assert.equal(chemins.P2.path, `MAISON${S}CUISINE`); // partiel : nœud existant le plus précis
  assert.equal(chemins.P3.path, null); // hors arborescence : non rattaché, rien d'inventé
  assert.deepEqual(chemins.P3.v1, { rayon: 'BAGAGERIE', famille: 'VALISES' }); // valeurs V1 conservées telles quelles
  assert.equal(chemins.P4.path, null);
  assert.equal(await n(db, "select count(*)::int n from classification_nodes where label in ('BAGAGERIE', 'VALISES', 'Inconnue')"), 0);

  const ac = r.articles_classification;
  assert.deepEqual([ac.complet, ac.partiel, ac.hors_arborescence, ac.vide], [2, 1, 1, 1]);
  const p3 = ac.non_complets.find((x) => x.ref === 'TST003');
  assert.deepEqual(p3, { ref: 'TST003', article_v1: 'P3', statut: 'hors_arborescence', chemin_retenu: null, valeurs_v1: { rayon: 'BAGAGERIE', famille: 'VALISES', sousFamille: undefined, sousSousFamille: undefined } });
  assert.deepEqual(ac.non_complets.map((x) => x.ref).sort(), ['TST002', 'TST003', 'TST004']);
  // Contrôles signalés, jamais corrigés
  assert.deepEqual(r.ean_invalides, [{ ref: 'TST004', ean: '1234567890123', motif: 'clé de contrôle incorrecte' }]);
  assert.equal((await un<{ ean: string }>(db, "select ean from products where v1_id = 'P4'")).ean, '1234567890123');
  assert.deepEqual(r.doublons.ean, [{ ean: EAN_DOUBLE, refs: ['TST002', 'TST003'] }]);
  assert.deepEqual(r.articles_sans_ean, ['TST005']);
  assert.ok(r.anomalies.some((a) => a.type === 'marque_inconnue' && a.cle === 'TST003'));
});

test('données réservées (private) fusionnées avant la reprise', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  const r = await migrerV1(db, docs, members, { manifeste: MANIFESTE });
  const p5 = await un<{ hs_code: string; duty_pct: string; antidumping_pct: string }>(db, "select hs_code, duty_pct, antidumping_pct from products where v1_id = 'P5'");
  assert.deepEqual([p5.hs_code, Number(p5.duty_pct), Number(p5.antidumping_pct)], ['95069110', 2.7, 0]);
  assert.deepEqual([r.fusion_donnees_reservees.documents, r.fusion_donnees_reservees.fusionnes, r.fusion_donnees_reservees.orphelins.length], [3, 3, 0]);
  // Données réservées sans colonne V2 : comptées dans « non migré » (nom du conteneur, client, recherches IA)
  for (const motif of [/nom donné par JONAS/, /client destinataire/, /recherches IA/]) assert.ok(r.non_migre.some((x) => motif.test(x.donnee)), String(motif));
});

test('offres de prix V1 → offers, jamais mêlées aux articles', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  const r = await migrerV1(db, docs, members, { manifeste: MANIFESTE });
  assert.equal(await n(db, "select count(*)::int n from products where v1_id like 'Q-%'"), 0);
  const offres = (await db.query<{ v1_id: string; status: string; price: string | null; currency: string; produit: string | null; rounds: unknown[] }>('select o.v1_id, o.status, o.price, o.currency, p.v1_id as produit, o.rounds from offers o left join products p on p.id = o.product_id order by o.v1_id')).rows;
  assert.deepEqual(
    offres.map((x) => [x.v1_id, x.status, x.price === null ? null : Number(x.price), x.currency, x.produit, x.rounds.length]),
    [
      ['Q-1', 'retenue', 3.1, 'USD', 'P1', 2],
      ['Q-2', 'attendue', null, 'USD', 'P2', 0],
    ],
  );
  assert.deepEqual(r.correspondances_statuts.offres, { 'acceptee → retenue': 1, 'demande → attendue': 1 });
});

test('idempotence : relancer ne double rien et ne modifie rien', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  const r1 = await migrerV1(db, docs, members, { manifeste: MANIFESTE });
  const TABLES = ['brands', 'suppliers', 'supplier_contacts', 'organizations', 'forwarders', 'users', 'user_roles', 'products', 'product_suppliers', 'packaging_levels', 'product_prices', 'translations', 'offers', 'purchase_orders', 'order_lines', 'payments', 'containers', 'container_orders', 'container_lines', 'files', 'media_assets', 'media_links', 'documents', 'document_versions', 'audit_log', 'classification_nodes', 'classification_lists'];
  const avant: Record<string, number> = {};
  for (const tb of TABLES) avant[tb] = await n(db, `select count(*)::int n from ${tb}`);
  const versions = await n(db, 'select coalesce(sum(row_version), 0)::int n from products');

  const r2 = await migrerV1(db, docs, members, { manifeste: MANIFESTE });
  for (const tb of TABLES) assert.equal(await n(db, `select count(*)::int n from ${tb}`), avant[tb], `table ${tb}`);
  assert.equal(await n(db, 'select coalesce(sum(row_version), 0)::int n from products'), versions, 'aucun article modifié');
  for (const [k, c] of Object.entries(r2.comptes)) assert.equal(c.inseres, 0, `${k} : rien d'inséré à la 2e exécution`);
  for (const k of ['articles', 'commandes', 'conteneurs', 'offres', 'marques', 'fournisseurs', 'utilisateurs', 'journal', 'historiques'] as const) {
    assert.equal(r2.comptes[k].deja_presents, r1.comptes[k].inseres, `${k} : déjà présents`);
    assert.equal(r2.comptes[k].total_v2, r1.comptes[k].total_v2, `${k} : total identique`);
  }
  // Les contrôles qualité restent identiques d'une exécution à l'autre
  assert.deepEqual(r2.articles_classification, r1.articles_classification);
  assert.deepEqual(r2.lignes_orphelines, r1.lignes_orphelines);
  assert.deepEqual(r2.affectations_orphelines, r1.affectations_orphelines);
  assert.equal(r2.classification.ok, true);
  assert.equal(r2.classification.noeuds_crees, 0);
});

test('tout ou rien : une erreur en cours de reprise annule tout', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  // Base piégée : l'écriture des conteneurs échoue (après celle des articles et des commandes)
  const piege = (d: Db): Db => ({
    query: (sql, params) => (/^insert into containers /.test(sql) ? Promise.reject(new Error('panne simulée')) : d.query(sql, params)),
    exec: (sql) => d.exec(sql),
    tx: (fn) => d.tx((t) => fn(piege(t))),
  });
  await assert.rejects(migrerV1(piege(db), docs, members, { manifeste: MANIFESTE }), /panne simulée/);
  for (const tb of ['products', 'purchase_orders', 'suppliers', 'brands', 'users', 'classification_nodes', 'audit_log', 'files'])
    assert.equal(await n(db, `select count(*)::int n from ${tb}`), 0, `table ${tb} vide après annulation`);
  // La même reprise passe ensuite normalement
  const r = await migrerV1(db, docs, members, { manifeste: MANIFESTE });
  assert.equal(r.comptes.articles.inseres, 5);
});

test('classification de la base contradictoire : migration refusée', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  await db.query("insert into classification_nodes (level, label, path, code_tci, source) values (1, 'AUTRE', 'AUTRE', '99', 'v1')");
  await assert.rejects(migrerV1(db, docs, members), /Classification V2 différente/);
  assert.equal(await n(db, 'select count(*)::int n from products'), 0);
});

test('rapport public : aucun e-mail, nom de personne, prix ni paramètre financier', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  const r = await migrerV1(db, docs, members, { manifeste: MANIFESTE });
  const pub = rapportEnMarkdown(r, { public: true });
  assert.doesNotMatch(pub, /@/);
  assert.doesNotMatch(pub, /Personne (Pilote|Acheteuse|Valideuse|Designer)|Portail A|Contact Un/);
  assert.doesNotMatch(pub, /SOCIÉTÉ FICTIVE|FR00000000000|"USD": 0\.9/);
  assert.doesNotMatch(pub, /\b(2[.,]8|2[.,]5|3[.,]1|993)\b/);
  assert.doesNotMatch(pub, /fourn-a|fourn-b/); // codes fournisseurs : rapport complet seulement
  assert.match(pub, /TST003/); // anomalies par référence article
  assert.match(pub, /PF-T-1/); // … par n° de commande
  assert.match(pub, /MSCU1234567/); // … par n° de conteneur
  const complet = rapportEnMarkdown(r, { public: false });
  assert.match(complet, /CONFIDENTIEL/);
  assert.match(complet, /"USD": 0.9/);
});

test('rôles V1 : un accès temporaire terminé n’est pas repris ; un droit V1 en plus devient une exception permanente', async () => {
  const db = await freshDb();
  const { docs, members } = jeuV1();
  const u = docs.find((d) => d.collection === 'users' && d.id === 'acheteur1');
  assert.ok(u);
  (u.data as Record<string, unknown>).extraPerms = ['logistics.correct', 'proforma.sign'];
  const r = await migrerV1(db, docs, members, { manifeste: MANIFESTE, aujourdhui: '2027-01-02' });
  const rows = (await db.query<{ permission_code: string; expires_at: string | null; reason: string }>(
    "select o.permission_code, o.expires_at, o.reason from user_permission_overrides o join users u on u.id = o.user_id where u.email = 'acheteur@jonas.example' order by 1",
  )).rows;
  // logistics.correct → logistique.write, déjà dans le rôle Acheteur (consolidation) : pas d'exception
  // proforma.sign → signature (commandes.validate), validation des paiements, taux de change : exceptions sans date de fin
  assert.deepEqual(rows.map((x) => x.permission_code), ['commandes.validate', 'finance.taux', 'paiements.approve']);
  assert.ok(rows.every((x) => x.expires_at === null && /Droit V1 en plus du rôle : proforma\.sign/.test(x.reason)));
  const ligne = r.roles.find((x) => x.utilisateur_v1 === 'acheteur1');
  assert.ok(ligne?.exceptions?.some((e) => /terminé le 2026-12-31 : non repris/.test(e)));
  assert.ok(ligne?.exceptions?.some((e) => /logistics\.correct.*déjà compris dans le rôle/.test(e)));
});
