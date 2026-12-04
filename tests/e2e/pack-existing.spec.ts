// « Déjà développé · pack existant » : une case saute toutes les étapes pack (et se décoche)
import { expect, go, resetApp, test, toast } from './fixtures';

test('déjà développé : pack existant, étapes pack sautées depuis la commande, réversible depuis la fiche', async ({ page }) => {
  await resetApp(page);
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: 'Liste' }).click();
  const row = page.locator('tr', { hasText: 'CP-B110' });
  await expect(row).not.toContainText('Pack existant');
  await row.getByLabel('Déjà développé, pack existant CP-B110').check();
  await expect(toast(page)).toContainText('étapes pack sautées');
  await expect(row).toContainText('Pack existant');
  await expect(page).toHaveURL(/proformas\/PF-2026-0146/);
  // Filtre « Pack OK » : le produit y est
  await page.getByRole('button', { name: /^Pack OK/ }).click();
  await expect(page.locator('tr', { hasText: 'CP-B110' })).toBeVisible();

  // Fiche produit : case cochée, on peut la décocher
  await go(page, 'produits/CP-B110');
  const box = page.getByLabel('Déjà développé, pack existant CP-B110');
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(toast(page)).toContainText('étapes pack rétablies');
  await expect(box).not.toBeChecked();
  await expect(page.getByText(/Pack existant/)).toHaveCount(0);
});
