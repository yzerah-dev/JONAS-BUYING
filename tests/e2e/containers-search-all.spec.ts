// Conteneurs : la recherche porte sur toutes les dates (pas seulement le mois affiché)
import { expect, go, loginAs, resetApp, test } from './fixtures';

test('conteneurs : recherche sur toutes les dates', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'conteneurs');
  const main = page.locator('main');
  // PF-2026-0122 arrive bien après le mois affiché par défaut
  await expect(main).not.toContainText('PF-2026-0122');
  await page.getByPlaceholder('N° conteneur, booking, proforma, fournisseur…').fill('PF-2026-0122');
  await expect(main).toContainText('PF-2026-0122');
});
