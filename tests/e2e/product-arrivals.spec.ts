// Fiche produit : « Prochain arrivage » ouvre les arrivages (conteneur, facture, date exacte, quantité)
import { expect, go, resetApp, test } from './fixtures';

test('prochain arrivage : conteneurs avec facture, date d’arrivée exacte et quantité', async ({ page }) => {
  await resetApp(page);
  await go(page, 'produits/JO-J201');
  await page.getByRole('button', { name: /Voir les arrivages/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Arrivages JO-J201' });
  await expect(dlg.locator('thead')).toContainText('Facture');
  await expect(dlg.locator('thead')).toContainText('Arrivée');
  await expect(dlg.locator('tbody tr').first()).toContainText(/\d{2}\/\d{2}\/\d{4}/);
  await expect(dlg).toContainText('pcs à venir');
  await dlg.getByRole('button', { name: 'Fermer' }).click();
  await expect(dlg).toHaveCount(0);
});

test('état du pack cliquable : ouvre l’onglet Design & Pack', async ({ page }) => {
  await resetApp(page);
  await go(page, 'produits/JO-J201');
  await page.getByRole('button', { name: 'Voir le pack : onglet Design & Pack' }).click();
  await expect(page.locator('main .tabs button.active')).toContainText('Design & Pack');
});
