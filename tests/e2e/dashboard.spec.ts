// Tableau de bord : chaque chiffre ouvre exactement la liste qui le compose
import { expect, go, loginAs, resetApp, test } from './fixtures';

test('tableau de bord : chiffres clés cliquables, liste correspondante, filtre', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'tableau-de-bord');
  await expect(page.locator('main h1')).toHaveText('Tableau de bord');
  const tile = page.getByRole('tab', { name: /Conteneurs en mer/ });
  const n = Number((await tile.locator('.db-n').innerText()).replace(/\s/g, ''));
  await tile.click();
  const list = page.getByRole('region', { name: 'Conteneurs en mer' });
  await expect(list.locator('tbody tr')).toHaveCount(n);
  await page.getByRole('tab', { name: /Retards/ }).click();
  await expect(page.getByRole('region', { name: 'Retards' })).toBeVisible();
  await page.getByRole('tab', { name: /Commandes en cours/ }).click();
  await page.getByLabel('Filtrer la liste').fill('PF-2026-0148');
  await expect(page.getByRole('region', { name: 'Commandes en cours' }).locator('tbody tr')).toHaveCount(1);
});
