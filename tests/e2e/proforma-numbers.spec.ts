import { expect, go, resetApp, setUser, test, toast } from './fixtures';

test('proformas : n° proforma, commande fournisseur et commande TCI en colonnes triables, modifiables dans Détails', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'proformas/PF-2026-0141');
  await go(page, 'proformas/PF-2026-0141');
  await page.getByRole('button', { name: 'Détails' }).click();
  await page.getByLabel('N° proforma (fournisseur)').fill('ZZ-PI-999');
  await page.getByLabel('N° commande TCI').fill('1000059999');
  await page.getByRole('button', { name: 'Enregistrer les n°' }).click();
  await expect(toast(page)).toContainText('Numéros enregistrés');
  // En-tête de la proforma : les 3 numéros
  await expect(page.getByLabel('Numéros de la commande')).toContainText('ZZ-PI-999');
  await expect(page.getByLabel('Numéros de la commande')).toContainText('1000059999');

  await go(page, 'proformas');
  const head = page.locator('table.pfx thead').first();
  await expect(head).toContainText('N° proforma');
  await expect(head).toContainText('Commande four.');
  await expect(head).toContainText('Commande TCI');
  const row = page.locator('table.pfx tbody tr', { hasText: 'ZZ-PI-999' });
  await expect(row).toContainText('1000059999');
  // Tri décroissant sur le n° de proforma : ZZ-PI-999 en tête de son groupe
  const table = row.locator('xpath=ancestor::table');
  // Bouton de tri de l'écran (l'entonnoir de filtre de la colonne porte aussi le nom de la colonne)
  const sortBtn = table.getByRole('button', { name: /^N° proforma/ });
  await sortBtn.click();
  await sortBtn.click();
  await expect(table.locator('tbody tr').first()).toContainText('ZZ-PI-999');
});
