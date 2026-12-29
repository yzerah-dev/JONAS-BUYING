// Commande signée par erreur : « Retirer la signature » (Direction / Pilote, motif) ; avenant : « Accord du fournisseur reçu » hors portail
import { canEditLines, isAllowed, load, pfLocked, reducer } from '../../src/data/store';
import { expect, resetApp, setUser, test } from './fixtures';

const PF = 'PF-2026-0141';
const get = (s: ReturnType<typeof load>) => s.proformas.find((p) => p.id === PF)!;

test('règle : retirer la signature — Direction / Pilote avec un motif ; la commande repasse « À signer » et se modifie sans avenant', () => {
  const s0 = load();
  const sup = s0.users.find((u) => u.role === 'fournisseur' && u.supplierId === get(s0).supplierId)!.id;
  const a = { type: 'unsignProforma' as const, id: PF, reason: 'Signée par erreur par le traitement automatique' };
  expect(pfLocked(get(s0))).toBe(true);
  for (const u of ['yzerah', 'direction']) expect(isAllowed({ ...s0, currentUserId: u }, a), u).toBe(true);
  for (const u of ['david', 'logistique', sup]) expect(isAllowed({ ...s0, currentUserId: u }, a), u).toBe(false);
  expect(isAllowed({ ...s0, currentUserId: 'yzerah' }, { ...a, reason: 'oups' })).toBe(false);
  // Avenant en attente : clos par le retrait
  let s = reducer({ ...s0, currentUserId: 'david' }, { type: 'requestLineChange', id: PF, productId: get(s0).lines[0].productId, qty: 9000, reason: 'MOQ' });
  const sig = get(s).versions!.find((v) => v.status === 'signee')!.signature!;
  s = reducer({ ...s, currentUserId: 'yzerah' }, a);
  const pf = get(s);
  expect(pf.status).toBe('a_signer');
  expect(pfLocked(pf)).toBe(false);
  const v = pf.versions!.find((x) => x.unsigned)!;
  expect(v.status).toBe('a_signer');
  expect(v.signature).toBeUndefined();
  expect(v.unsigned).toMatchObject({ by: 'Yoni Zerah', reason: a.reason, signature: sig });
  expect(pf.changeRequests!.every((r) => r.status !== 'pending')).toBe(true);
  expect(pf.history.at(-1)!.text).toMatch(/^Signature de la v\d retirée \(signée par .+\) : Signée par erreur par le traitement automatique · statut Booké → À signer · 1 avenant/);
  // Ensuite : l'acheteur change la quantité directement
  const david = { ...s, currentUserId: 'david' };
  expect(
    canEditLines(
      david.users.find((u) => u.id === 'david'),
      pf,
    ),
  ).toBe(true);
  s = reducer(david, { type: 'setProformaLine', id: PF, productId: pf.lines[0].productId, qty: 9000 });
  expect(get(s).lines[0].qty).toBe(9000);
  // Plus rien à retirer
  expect(isAllowed({ ...s, currentUserId: 'yzerah' }, a)).toBe(false);
});

test('règle : accord du fournisseur reçu hors portail — enregistré par la Direction / le Pilote en disant comment, appliqué à la ligne', () => {
  const s0 = load();
  const line = get(s0).lines[0];
  let s = reducer({ ...s0, currentUserId: 'david' }, { type: 'requestLineChange', id: PF, productId: line.productId, qty: 21600, reason: 'MOQ 18*1200' });
  const req = get(s).changeRequests!.at(-1)!;
  const acc = { type: 'decideLineChange' as const, id: PF, requestId: req.id, accept: true, forSupplier: 'e-mail de Pearl du 29/12' };
  // Acheteur : ni pour lui-même, ni « pour le fournisseur »
  expect(isAllowed({ ...s, currentUserId: 'david' }, acc)).toBe(false);
  expect(isAllowed({ ...s, currentUserId: 'david' }, { ...acc, forSupplier: undefined })).toBe(false);
  // Pilote : seulement en disant comment l'accord a été reçu
  expect(isAllowed({ ...s, currentUserId: 'yzerah' }, { ...acc, forSupplier: undefined })).toBe(false);
  expect(isAllowed({ ...s, currentUserId: 'yzerah' }, { ...acc, forSupplier: 'ok' })).toBe(false);
  expect(isAllowed({ ...s, currentUserId: 'direction' }, acc)).toBe(true);
  // Le fournisseur dans son portail : comme avant, sans « pour le fournisseur »
  const sup = s.users.find((u) => u.role === 'fournisseur' && u.supplierId === get(s).supplierId)!.id;
  expect(isAllowed({ ...s, currentUserId: sup }, { ...acc, forSupplier: undefined })).toBe(true);
  expect(isAllowed({ ...s, currentUserId: sup }, acc)).toBe(false);
  // Refus du fournisseur enregistré : ligne inchangée
  const refused = reducer({ ...s, currentUserId: 'yzerah' }, { ...acc, accept: false });
  expect(get(refused).lines[0].qty).toBe(line.qty);
  expect(get(refused).changeRequests!.at(-1)).toMatchObject({ status: 'refused', forSupplier: 'e-mail de Pearl du 29/12' });
  // Accord : appliqué, tracé
  s = reducer({ ...s, currentUserId: 'yzerah' }, acc);
  expect(get(s).lines[0].qty).toBe(21600);
  expect(get(s).changeRequests!.at(-1)).toMatchObject({ status: 'accepted', decidedBy: 'Yoni Zerah', forSupplier: 'e-mail de Pearl du 29/12' });
  expect(get(s).history.some((h) => h.text === `Avenant accepté par le fournisseur (${line.productId}), enregistré par Yoni Zerah : e-mail de Pearl du 29/12`)).toBe(true);
});

test('écran : avenant → « Accord du fournisseur reçu » appliqué ; puis « Retirer la signature » déverrouille la commande', async ({ page }) => {
  await resetApp(page);
  const s = load();
  const ref = s.products.find((p) => p.id === get(s).lines[0].productId)!.ref;
  // Acheteur : pas de bouton de retrait
  await setUser(page, 'david', `proformas/${PF}`);
  await expect(page.getByText('Commande signée : prix et quantités verrouillés')).toBeVisible();
  await expect(page.getByTestId('pf-unsign-btn')).toHaveCount(0);

  await setUser(page, 'yzerah', `proformas/${PF}`);
  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  const row = page.locator('tr', { hasText: ref }).first();
  await row.getByRole('button', { name: 'Proposer un avenant' }).click();
  await row.getByLabel(new RegExp(`^Qté ${ref}$`)).fill('9000');
  await row.getByLabel(new RegExp(`^Motif ${ref}$`)).fill('MOQ 1200*12');
  await row.getByRole('button', { name: 'Envoyer' }).click();
  const waiting = page.getByRole('region', { name: 'Avenants en attente du fournisseur' });
  await expect(waiting).toContainText('1 avenant(s)');
  await waiting.getByTestId('pf-agreement-btn').click();
  const dlg = page.getByRole('dialog', { name: `Accord du fournisseur reçu pour ${PF}` });
  await expect(dlg.getByRole('button', { name: 'Accepté par le fournisseur' })).toBeDisabled();
  await dlg.getByLabel('Comment l’accord a été reçu').or(dlg.getByLabel("Comment l'accord a été reçu")).fill('e-mail du fournisseur du 29/12');
  await dlg.getByRole('button', { name: 'Accepté par le fournisseur' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(waiting).toHaveCount(0);
  await expect(row).toContainText('9 000');

  // Retirer la signature
  await page.getByTestId('pf-unsign-btn').click();
  const un = page.getByRole('dialog', { name: `Retirer la signature de ${PF}` });
  await expect(un).toContainText('Rien n');
  await expect(un.getByRole('button', { name: 'Retirer la signature' })).toBeDisabled();
  await un.getByLabel('Motif du retrait de la signature').fill('Signée par erreur par le traitement automatique');
  await un.getByRole('button', { name: 'Retirer la signature' }).click();
  await expect(un).toHaveCount(0);
  await expect(page.getByText('Commande signée : prix et quantités verrouillés')).toHaveCount(0);
  await expect(page.locator('.page-head')).toContainText('À signer');
});
