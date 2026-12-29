// Proforma : « Marquer livrée » avec la date de livraison (statut « Arrivé », gardé même si les conteneurs ne suivent pas)
import { deliveryDateError, isAllowed, load, reducer } from '../../src/data/store';
import { expect, go, resetApp, setUser, test } from './fixtures';

test('règle : date de livraison qui existe, pas dans le futur (heure de Paris)', () => {
  const today = '2026-11-14';
  expect(deliveryDateError('', today)).toBe('Date de livraison à saisir');
  expect(deliveryDateError('21/10/2026', today)).toBe('Date de livraison à saisir');
  expect(deliveryDateError('2026-02-30', today)).toBe('Date de livraison invalide');
  expect(deliveryDateError('2026-11-15', today)).toBe('La date de livraison ne peut pas être dans le futur');
  expect(deliveryDateError('2026-11-14', today)).toBeNull();
  expect(deliveryDateError('2026-10-21', today)).toBeNull();
});

test('droits : Logistique, Direction, Pilote ; pas l’acheteur, ni le fournisseur ; pas une proforma annulée', () => {
  const s = load();
  const a = { type: 'markProformaDelivered' as const, id: 'PF-2026-0141', date: '2026-10-21' };
  for (const u of ['logistique', 'direction', 'yzerah']) expect(isAllowed({ ...s, currentUserId: u }, a), u).toBe(true);
  expect(isAllowed({ ...s, currentUserId: 'david' }, a)).toBe(false);
  const sup = s.users.find((u) => u.role === 'fournisseur' && u.supplierId === 'tide')!.id;
  expect(isAllowed({ ...s, currentUserId: sup }, a)).toBe(false);
  // Date dans le futur ou invalide : refusée
  expect(isAllowed({ ...s, currentUserId: 'logistique' }, { ...a, date: '2099-01-01' })).toBe(false);
  expect(isAllowed({ ...s, currentUserId: 'logistique' }, { ...a, date: '2026-02-30' })).toBe(false);
  const cancelled = {
    ...s,
    currentUserId: 'logistique',
    proformas: s.proformas.map((p) => (p.id === a.id ? { ...p, cancelled: { at: '2026-11-01T10:00', by: 'X', reason: 'test' } } : p)),
  };
  expect(isAllowed(cancelled, a)).toBe(false);
});

test('livrée : statut « Arrivé » + date + historique ; ses conteneurs ne la font pas revenir en arrière ; statut forcé ailleurs : date retirée', () => {
  let s = { ...load(), currentUserId: 'logistique' };
  const before = s.proformas.find((p) => p.id === 'PF-2026-0141')!;
  expect(before.status).toBe('booke');
  const stock0 = JSON.stringify(s.products.map((p) => p.stock));
  s = reducer(s, { type: 'markProformaDelivered', id: 'PF-2026-0141', date: '2026-10-21' });
  let pf = s.proformas.find((p) => p.id === 'PF-2026-0141')!;
  expect(pf.status).toBe('arrive');
  expect(pf.delivered).toMatchObject({ on: '2026-10-21', by: 'ERIC JALLON' });
  expect(pf.history.at(-1)!.text).toBe('Marquée livrée le 21/10/2026 · statut Booké → Arrivé');
  // Pas de réception au stock, conteneur inchangé
  expect(JSON.stringify(s.products.map((p) => p.stock))).toBe(stock0);
  expect(s.containers.find((c) => c.id === 'PLAN-037')!.status).toBe('booke');
  // Le conteneur (booké) part : la proforma reste livrée
  s = reducer(s, { type: 'ship', containerId: 'PLAN-037' });
  expect(s.containers.find((c) => c.id === 'PLAN-037')!.status).toBe('en_transit');
  pf = s.proformas.find((p) => p.id === 'PF-2026-0141')!;
  expect(pf.status).toBe('arrive');
  // Nouvelle date : historique « avant → après »
  s = reducer(s, { type: 'markProformaDelivered', id: 'PF-2026-0141', date: '2026-10-22' });
  pf = s.proformas.find((p) => p.id === 'PF-2026-0141')!;
  expect(pf.delivered!.on).toBe('2026-10-22');
  expect(pf.history.at(-1)!.text).toBe('Date de livraison : 21/10/2026 → 22/10/2026');
  // Même date : rien à faire
  expect(isAllowed(s, { type: 'markProformaDelivered', id: 'PF-2026-0141', date: '2026-10-22' })).toBe(false);
  // Direction force « En transit » : la date de livraison ne vaut plus
  s = reducer({ ...s, currentUserId: 'direction' }, { type: 'setProformaStatus', id: 'PF-2026-0141', status: 'en_transit' });
  pf = s.proformas.find((p) => p.id === 'PF-2026-0141')!;
  expect(pf.status).toBe('en_transit');
  expect(pf.delivered).toBeUndefined();
});

test('écran : bouton « Marquer livrée » dans le suivi d’expédition, date, pastille « Livrée le » et étape Réception datée', async ({ page }) => {
  await resetApp(page);
  // Acheteur : pas de bouton
  await setUser(page, 'david', 'proformas/PF-2026-0141?onglet=logistique');
  await expect(page.getByText('Suivi d’expédition').or(page.getByText("Suivi d'expédition")).first()).toBeVisible();
  await expect(page.getByTestId('pf-delivered-btn')).toHaveCount(0);
  // Logistique
  await setUser(page, 'logistique', 'proformas/PF-2026-0141?onglet=logistique');
  const btn = page.getByTestId('pf-delivered-btn');
  await expect(btn).toHaveText(/Marquer livrée/);
  await btn.click();
  const dlg = page.getByRole('dialog', { name: 'Marquer PF-2026-0141 livrée' });
  await expect(dlg).toContainText('Booké → Arrivé');
  await expect(dlg).toContainText('inchangé');
  const date = dlg.getByLabel('Date de livraison');
  // Date dans le futur : bouton grisé
  await date.fill('2026-12-01');
  await expect(dlg.getByText('La date de livraison ne peut pas être dans le futur')).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Marquer livrée' })).toBeDisabled();
  await date.fill('2026-10-21');
  await dlg.getByRole('button', { name: 'Marquer livrée' }).click();
  await expect(dlg).toHaveCount(0);
  // En-tête : statut « Arrivé » + « Livrée le 21/10/2026 »
  await expect(page.locator('.page-head .pill', { hasText: 'Livrée le 21/10/2026' })).toBeVisible();
  await expect(page.locator('.page-head')).toContainText('Arrivé');
  // Suivi : toutes les étapes atteintes, Réception datée du jour de livraison
  await expect(page.locator('.stepper .step.done')).toHaveCount(8);
  await expect(page.locator('.stepper .step').last()).toContainText('21');
  await expect(page.getByTestId('pf-delivered-btn')).toHaveText(/Modifier la date de livraison/);
  // Rechargement : gardé
  await go(page, 'proformas/PF-2026-0141?onglet=logistique');
  await expect(page.locator('.page-head .pill', { hasText: 'Livrée le 21/10/2026' })).toBeVisible();
});
