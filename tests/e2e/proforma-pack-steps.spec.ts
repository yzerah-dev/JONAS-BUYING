// Liste des commandes : colonne Packs détaillée en 3 étapes (die cut reçus, packs faits, packs validés)
import { expect, go, loginAs, resetApp, test } from './fixtures';

test('commandes : la colonne Packs montre die cut, packs faits et packs validés sur le total', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas');
  const steps = page.locator('table.pfx .pf-steps').first();
  await expect(steps).toBeVisible();
  const items = steps.locator('> span');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('Die cut');
  await expect(items.nth(1)).toContainText('Pack fait');
  await expect(items.nth(2)).toContainText('Validé');
  for (let i = 0; i < 3; i++) await expect(items.nth(i)).toContainText(/\d+\/\d+/);
});
