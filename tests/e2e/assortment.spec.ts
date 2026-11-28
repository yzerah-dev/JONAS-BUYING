// Assortiment du colis : coloris / modèles et pièces de chacun par carton, contrôle du colisage, vu par le fournisseur
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('assortiment du colis : saisie, total contrôlé avec le colisage, enregistrement, vu dans le portail fournisseur', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  const card = page.getByRole('region', { name: 'Assortiment du colis' });
  await expect(card).toContainText('le colis contient un seul modèle');
  await card.getByRole('button', { name: 'Ajouter un coloris' }).click();
  await card.getByLabel('Coloris / modèle 1').fill('Rose');
  await card.getByLabel('Pcs / colis 1').fill('12');
  await card.getByRole('button', { name: 'Ajouter un coloris' }).click();
  await card.getByLabel('Coloris / modèle 2').fill('Noir');
  await card.getByLabel('Pcs / colis 2').fill('8');
  // Colisage de CP-T001 : 24 pièces
  await expect(card.locator('.as-total')).toContainText('Total : 20 / 24 pcs par colis');
  await expect(card.locator('.as-total')).toContainText('Il manque 4 pcs');
  await card.getByRole('button', { name: 'Ajouter un coloris' }).click();
  await card.getByLabel('Coloris / modèle 3').fill('Doré');
  await card.getByLabel('Pcs / colis 3').fill('4');
  await expect(card.locator('.as-total')).toContainText('Colis complet');
  await card.getByRole('button', { name: 'Enregistrer' }).click();
  await toast(page, 'Assortiment enregistré');
  await expect(card).toContainText(/colis · Rose .* · Noir .* · Doré/);

  // Colisage ajusté au total quand il diffère
  await card.getByLabel('Pcs / colis 3').fill('16');
  await expect(card.locator('.as-total')).toContainText('12 pcs de trop');
  await card.getByRole('button', { name: 'Colisage = 36 pcs' }).click();
  await expect(card.locator('.as-total')).toContainText('Colis complet');
  await card.getByRole('button', { name: 'Enregistrer' }).click();

  // Fournisseur (Tide) : assortiment en lecture
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/produits/CP-T001');
  const sup = page.locator('.as');
  await expect(sup.locator('.as-item')).toHaveCount(3);
  await expect(sup.locator('.as-item').nth(2)).toContainText('16');
  await expect(sup.locator('input')).toHaveCount(0);
});
