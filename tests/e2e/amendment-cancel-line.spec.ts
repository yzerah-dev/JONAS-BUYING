// Commande signée : annuler un produit par avenant (quantité 0) ; accepté par le fournisseur → ligne « ANNULÉ »
import { isAllowed, load, reducer } from '../../src/data/store';
import { expect, resetApp, setUser, test } from './fixtures';

const PF = 'PF-2026-0141';

test('règle : avenant à quantité 0 possible (annulation), quantité négative refusée ; accepté → produit annulé, sorti des conteneurs', () => {
  let s = { ...load(), currentUserId: 'david' };
  const pf0 = s.proformas.find((p) => p.id === PF)!;
  const line = pf0.lines[0];
  const base = { type: 'requestLineChange' as const, id: PF, productId: line.productId, reason: 'EUDR' };
  expect(isAllowed(s, { ...base, qty: 0 })).toBe(true);
  expect(isAllowed(s, { ...base, qty: -5 })).toBe(false);
  expect(isAllowed(s, { ...base, qty: 0, reason: 'x' })).toBe(false);
  s = reducer(s, { ...base, qty: 0 });
  const req = s.proformas.find((p) => p.id === PF)!.changeRequests!.at(-1)!;
  expect(req).toMatchObject({ qty: 0, qtyBefore: line.qty, side: 'jonas', status: 'pending' });
  // JONAS ne décide pas de son propre avenant : le fournisseur l'accepte
  expect(isAllowed(s, { type: 'decideLineChange', id: PF, requestId: req.id, accept: true })).toBe(false);
  const sup = s.users.find((u) => u.role === 'fournisseur' && u.supplierId === pf0.supplierId)!.id;
  s = reducer({ ...s, currentUserId: sup }, { type: 'decideLineChange', id: PF, requestId: req.id, accept: true });
  const pf = s.proformas.find((p) => p.id === PF)!;
  expect(pf.lines.some((l) => l.productId === line.productId)).toBe(false);
  expect(pf.cancelledLines!.find((l) => l.productId === line.productId)).toMatchObject({ qty: line.qty, reason: 'Avenant accepté par le fournisseur : EUDR' });
  expect(pf.changeRequests!.find((r) => r.id === req.id)!.status).toBe('accepted');
  expect(s.containers.some((c) => c.allocations.some((a) => a.proformaId === PF && a.productId === line.productId))).toBe(false);
  // Les autres produits ne bougent pas
  expect(pf.lines.length).toBe(pf0.lines.length - 1);
});

test('règle : demande du fournisseur à quantité 0, acceptée par JONAS → produit annulé', () => {
  const s0 = load();
  const pf0 = s0.proformas.find((p) => p.id === PF)!;
  const sup = s0.users.find((u) => u.role === 'fournisseur' && u.supplierId === pf0.supplierId)!.id;
  const productId = pf0.lines[1].productId;
  let s = reducer({ ...s0, currentUserId: sup }, { type: 'requestLineChange', id: PF, productId, qty: 0, reason: 'Matière plus disponible' });
  const req = s.proformas.find((p) => p.id === PF)!.changeRequests!.at(-1)!;
  s = reducer({ ...s, currentUserId: 'david' }, { type: 'decideLineChange', id: PF, requestId: req.id, accept: true });
  const pf = s.proformas.find((p) => p.id === PF)!;
  expect(pf.lines.some((l) => l.productId === productId)).toBe(false);
  expect(pf.cancelledLines!.find((l) => l.productId === productId)!.reason).toBe('Demande du fournisseur acceptée : Matière plus disponible');
});

test('écran : « Proposer un avenant » avec quantité 0 et motif → envoyé (plus de message d’erreur)', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'david', `proformas/${PF}`);
  const s = load();
  const ref = s.products.find((p) => p.id === s.proformas.find((x) => x.id === PF)!.lines[0].productId)!.ref;
  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  const row = page.locator('tr', { hasText: ref }).first();
  await row.getByRole('button', { name: 'Proposer un avenant' }).click();
  await row.getByLabel(new RegExp(`^Qté ${ref}$`)).fill('0');
  await row.getByLabel(new RegExp(`^Motif ${ref}$`)).fill('EUDR');
  await row.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByText('Changez le prix ou la quantité')).toHaveCount(0);
  await expect(row.getByText('Avenant en attente du fournisseur')).toBeVisible();
  await expect(page.getByText(`Produit annulé (`).first()).toBeVisible();
});
