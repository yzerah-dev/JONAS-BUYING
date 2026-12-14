// Fiche conteneur, onglet Lots : quels lots sont dans le conteneur ; un lot saisi ici apparaît dans le suivi des lots du produit
import { expect, go, resetApp, test, toast } from './fixtures';

test('conteneur : onglet Lots, ajout d’un lot pour un produit du conteneur, visible sur la fiche produit', async ({ page }) => {
  await resetApp(page);
  await go(page, 'conteneurs?c=PLAN-031');
  await page.getByRole('button', { name: /^Lots \(0\)/ }).click();
  const box = page.getByRole('region', { name: 'Lots du conteneur' });
  await expect(box).toContainText('Aucun lot renseigné');
  await box.getByRole('button', { name: 'Ajouter un lot' }).click();
  const form = box.getByRole('group', { name: 'Ajouter un lot' });
  const sel = form.locator('select');
  const pid = await sel.locator('option').nth(1).getAttribute('value');
  await sel.selectOption(pid!);
  await form.locator('input').first().fill('LOT-CTN-01');
  await form.locator('input[inputmode="numeric"]').fill('500');
  await form.getByRole('button', { name: 'Enregistrer le lot' }).click();
  await expect(toast(page)).toContainText('Lot LOT-CTN-01 enregistré');
  await expect(page.getByRole('button', { name: /^Lots \(1\)/ })).toBeVisible();
  await expect(box.locator('tbody')).toContainText('LOT-CTN-01');

  await go(page, `produits/${pid}`);
  await page.locator('.tabs button', { hasText: 'Logistique & Conteneurs' }).click();
  const lots = page.locator('section.lots');
  await expect(lots.locator('tbody tr')).toContainText('LOT-CTN-01');
  await expect(lots.locator('tbody tr')).toContainText('PLAN-031');
});
