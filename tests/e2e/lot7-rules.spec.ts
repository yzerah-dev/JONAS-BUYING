// Lot 7 : contrôles avant d'engager JONAS (règles de l'application, vérifiées sans navigateur)
import { expect, test } from './fixtures';
import { canDeleteProforma, isAllowed, load, reducer, signChecks, signedVersion, type State } from '../../src/data/store';

const as = (s: State, userId: string): State => ({ ...s, currentUserId: userId });

test('signature : un écart avec le fichier de la PI bloque ; seule la Direction force, avec un motif noté au journal', () => {
  const s0 = load();
  // PF-2026-0146 : version déposée à signer ; on lit ses lignes sur le fichier puis on change une quantité de la commande
  const pf0 = s0.proformas.find((p) => p.id === 'PF-2026-0146')!;
  const fileLines = pf0.lines.map((l) => ({ ...l }));
  const s: State = {
    ...s0,
    proformas: s0.proformas.map((p) =>
      p.id === pf0.id
        ? { ...p, versions: p.versions!.map((v) => (v.status === 'a_signer' ? { ...v, lines: fileLines } : v)), lines: p.lines.map((l, i) => (i === 0 ? { ...l, qty: l.qty + 24 } : l)) }
        : p,
    ),
  };
  const pf = s.proformas.find((p) => p.id === pf0.id)!;
  const checks = signChecks(s, pf);
  expect(checks.find((c) => c.code === 'diff')).toMatchObject({ block: true, productIds: [pf.lines[0].productId] });
  const sign = { type: 'signProforma' as const, id: pf.id, etdWanted: pf.etd };
  // Pilote et Direction sans motif : refusé ; pilote avec motif : refusé (forçage réservé à la Direction)
  expect(isAllowed(as(s, 'yzerah'), sign)).toBe(false);
  expect(isAllowed(as(s, 'direction'), sign)).toBe(false);
  expect(isAllowed(as(s, 'yzerah'), { ...sign, force: 'Accord téléphonique usine' })).toBe(false);
  expect(isAllowed(as(s, 'direction'), { ...sign, force: 'ok' })).toBe(false);
  // Direction avec motif : signée, signature marquée « forcée » avec le motif et les contrôles passés outre
  const after = reducer(as(s, 'direction'), { ...sign, force: 'Accord téléphonique usine, v2 à venir' });
  const signed = signedVersion(after.proformas.find((p) => p.id === pf.id)!)!;
  expect(signed.signature?.forced).toEqual({ reason: 'Accord téléphonique usine, v2 à venir', checks: ['1 écart(s) entre les lignes et le fichier de la PI'] });
  expect(after.journal![0].text).toContain('SIGNATURE FORCÉE');
  expect(after.journal![0].user).toBe('Rudy Zerah');
});

test('signature : prix à 0 et produit sans réf. JONAS ni EAN sont bloquants ; marque et n° de PI manquants sont à vérifier', () => {
  const s0 = load();
  const pf0 = s0.proformas.find((p) => p.id === 'PF-2026-0153')!;
  const pid = pf0.lines[0].productId;
  const s: State = {
    ...s0,
    products: s0.products.map((p) => (p.id === pid ? { ...p, ref: 'PROV-TEST-1', ean: '', brandId: '', codesPending: undefined } : p)),
    proformas: s0.proformas.map((p) => (p.id === pf0.id ? { ...p, lines: p.lines.map((l, i) => (i === 0 ? { ...l, price: 0 } : l)) } : p)),
  };
  const codes = Object.fromEntries(signChecks(s, s.proformas.find((p) => p.id === pf0.id)!).map((c) => [c.code, c.block]));
  expect(codes).toMatchObject({ price0: true, noId: true, brand: false, piNumber: false });
});

test('commande signée : JONAS ne modifie plus prix et quantités, il propose un avenant que le fournisseur accepte (appliqué, arrondi au colis)', () => {
  const s = as(load(), 'yzerah');
  const pf = s.proformas.find((p) => p.id === 'PF-2026-0148')!;
  const l = pf.lines[0];
  expect(isAllowed(s, { type: 'setProformaLine', id: pf.id, productId: l.productId, qty: l.qty + 100 })).toBe(false);
  const ask = { type: 'requestLineChange' as const, id: pf.id, productId: l.productId, qty: l.qty + 100, reason: 'Client : quantité augmentée' };
  expect(isAllowed(s, ask)).toBe(true);
  const s1 = reducer(s, ask);
  const req = s1.proformas.find((p) => p.id === pf.id)!.changeRequests!.at(-1)!;
  expect(req).toMatchObject({ side: 'jonas', status: 'pending', qtyBefore: l.qty, qty: l.qty + 100 });
  expect(s1.journal![0].text).toContain(`qté ${l.qty} → ${l.qty + 100}`);
  // JONAS ne peut pas accepter son propre avenant ; le fournisseur de la commande, oui
  const decide = { type: 'decideLineChange' as const, id: pf.id, requestId: req.id, accept: true };
  expect(isAllowed(s1, decide)).toBe(false);
  const sup = s1.users.find((u) => u.supplierId === pf.supplierId)!;
  const s2 = reducer(as(s1, sup.id), decide);
  const line = s2.proformas.find((p) => p.id === pf.id)!.lines[0];
  const pcb = s2.products.find((p) => p.id === l.productId)!.pcb;
  expect(line.qty).toBeGreaterThanOrEqual(l.qty + 100);
  expect(line.qty % pcb).toBe(0);
});

test('suppression : impossible pour une commande signée, bookée ou payée (annulation avec motif seulement)', () => {
  const s = load();
  const u = s.users.find((x) => x.id === 'direction')!;
  for (const id of ['PF-2026-0148', 'PF-2026-0141', 'PF-2026-0139']) expect(canDeleteProforma(s, u, s.proformas.find((p) => p.id === id)!)).toBe(false);
  const unsigned = s.proformas.find((p) => p.status === 'a_signer' && !signedVersion(p) && !p.depositPaid)!;
  expect(canDeleteProforma(s, u, unsigned)).toBe(true);
  expect(isAllowed(as(s, 'direction'), { type: 'cancelProforma', id: 'PF-2026-0148', reason: 'Commande remplacée' })).toBe(true);
});

test('journal : quantité réellement enregistrée (arrondie au colis) ; images des coloris au nom de « Système », arrêt après 3 échecs', () => {
  const s = as(load(), 'yzerah');
  const pf = s.proformas.find((p) => p.id === 'PF-2026-0146')!;
  const l = pf.lines[0];
  const pcb = s.products.find((p) => p.id === l.productId)!.pcb;
  const typed = l.qty + 1;
  const s1 = reducer(s, { type: 'setProformaLine', id: pf.id, productId: l.productId, qty: typed });
  const saved = s1.proformas.find((p) => p.id === pf.id)!.lines[0].qty;
  expect(saved % pcb).toBe(0);
  expect(s1.journal![0].text).toContain(`qté ${l.qty} → ${saved} (saisi ${typed}, arrondi au colis de ${pcb})`);

  // Produit avec un conseil marketing : 3 essais qui échouent, puis plus rien
  const p0 = s.products[0];
  const at = '2026-11-14T08:00:00.000Z';
  let st: State = { ...s, products: s.products.map((p) => (p.id === p0.id ? { ...p, marketing: { at, brand: 'JONAS', colorways: [], images: 'pending' } as never } : p)) };
  for (let i = 0; i < 3; i++) {
    st = reducer(st, { type: 'setColorwayImages', productId: p0.id, at, images: [], status: 'running' });
    st = reducer(st, { type: 'setColorwayImages', productId: p0.id, at, images: [], status: 'failed' });
  }
  const m = st.products.find((p) => p.id === p0.id)!.marketing!;
  expect(m.imagesTries).toBe(3);
  expect(m.images).toBe('failed');
  const entries = st.journal!.filter((e) => e.type === 'setColorwayImages');
  expect(entries).toHaveLength(3);
  expect(entries.every((e) => e.user === 'Système')).toBe(true);
  expect(entries[0].text).toContain('création impossible après 3 essais, arrêt');
});
