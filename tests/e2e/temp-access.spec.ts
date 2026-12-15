// Accès temporaire : un utilisateur reçoit les droits d'un autre rôle (ex. Pilote) jusqu'à une date, puis revient à son rôle
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('Pilote : donner à un acheteur les droits du Pilote jusqu’au 31/12/2026, puis les retirer', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Yoni Zerah');
  await go(page, 'parametres');
  const row = page.locator('tr', { hasText: 'David' }).first();
  await row.getByRole('button', { name: '+ Accès temporaire' }).click();
  await row.getByLabel('Rôle temporaire de David').selectOption('pilote');
  await row.getByLabel('Jusqu’au (David)').fill('2026-12-31');
  await row.getByRole('button', { name: 'Donner' }).click();
  await expect(toast(page)).toContainText('David : Pilote jusqu’au 31/12/2026');
  await expect(row).toContainText('Accès temporaire : Pilote jusqu’au 31/12/2026');

  // David a maintenant les menus du Pilote (Finance)
  await loginAs(page, 'David');
  await expect(page.locator('.sidebar')).toContainText('Factures & Finance');

  // Retiré : retour aux droits d'acheteur
  await loginAs(page, 'Yoni Zerah');
  await go(page, 'parametres');
  await page.locator('tr', { hasText: 'David' }).first().getByRole('button', { name: 'Retirer' }).click();
  await loginAs(page, 'David');
  await expect(page.locator('.sidebar')).not.toContainText('Factures & Finance');
});
