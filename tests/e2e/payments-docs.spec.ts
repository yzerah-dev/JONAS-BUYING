// Règlements multiples (acompte en plusieurs virements) ; bon de commande + proforma signée envoyés au fournisseur
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('acompte réglé en deux virements : partiel puis payé, visible dans Finance', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Finance');
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: /^Détails/ }).click();
  const amount = page.getByLabel('Montant du règlement acompte');
  await amount.fill('5000');
  await page.getByRole('button', { name: 'Enregistrer un règlement' }).first().click();
  await expect(toast(page)).toContainText('règlement de');
  await expect(page.getByLabel('Règlements acompte')).toContainText('reste');

  await go(page, 'finance');
  const row = page.locator('tr', { hasText: 'PF-2026-0146' }).filter({ hasText: 'Acompte' });
  await expect(row).toContainText('Partiel');
  await expect(row).toContainText('déjà réglé');

  // Trop payé : refusé ; le reste exact solde l'acompte
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: /^Détails/ }).click();
  await amount.fill('99999999');
  await page.getByRole('button', { name: 'Enregistrer un règlement' }).first().click();
  await expect(toast(page)).toContainText('supérieur au reste');
  await amount.fill('15000');
  await page.getByRole('button', { name: 'Enregistrer un règlement' }).first().click();
  await expect(toast(page)).toContainText('acompte payé');
});

test('envoyer au fournisseur : bon de commande signé + proforma signée et tamponnée', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas/PF-2026-0148');
  const head = page.locator('.page-head');
  await expect(head.getByRole('button', { name: 'Bon de commande' })).toBeVisible();
  await expect(head.getByRole('button', { name: 'Proforma signée' })).toBeVisible();
  await head.getByRole('button', { name: 'Envoyer la commande' }).click();
  await expect(toast(page)).toContainText('bon de commande signé + proforma signée');
  const card = page.locator('.mo-card').first();
  await card.getByRole('button', { name: /Voir l’e-mail/ }).click();
  const files = page.getByRole('dialog', { name: 'Aperçu de l’e-mail' }).locator('.mo-file');
  await expect(files.first()).toContainText('bon-de-commande-signe.pdf');
  await expect(files).toHaveCount(3);
});
