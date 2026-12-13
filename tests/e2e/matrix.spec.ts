// Référencement produit (matrice JONAS) : vue simple / complète, blocs selon les régimes, part JONAS et part fournisseur
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('référencement : régimes → seuls les blocs concernés ; JONAS remplit sa part, le fournisseur la sienne, JONAS valide le code douanier', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Référencement' }).click();
  const mx = page.getByRole('region', { name: 'Référencement produit' });
  await expect(mx).toContainText('Avancement par bloc');

  // Régime choisi par JONAS : Textile uniquement
  await mx.getByRole('button', { name: 'Modifier les régimes' }).click();
  const pick = mx.getByRole('group', { name: 'Régimes' });
  await pick.getByRole('button', { name: 'Textile / chaussure' }).click();
  await expect(mx.locator('.mx-rg')).toHaveText(['Textile / chaussure']);
  await mx.getByLabel('ID09 Acheteur').fill('David');
  await mx.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Référencement');

  // Vue complète : le bloc Textile est là, pas les blocs Cosmétique ni Jouets
  await mx.getByRole('button', { name: 'Vue complète' }).click();
  await expect(mx.locator('.mx-sec-h')).toContainText(['Textile / chaussure / maroquinerie']);
  await expect(mx.locator('.mx-sec-h', { hasText: 'Cosmétique' })).toHaveCount(0);
  await expect(mx.locator('.mx-sec-h', { hasText: 'Jouets' })).toHaveCount(0);
  // Le bloc Display n'a que sa question tant que le fournisseur n'a pas répondu OUI
  await mx.locator('.mx-sec-h', { hasText: 'Display' }).click();
  await expect(mx.locator('#mx-b-8 .mx-row')).toHaveCount(1);

  // Fournisseur : sa part seulement, les champs JONAS en lecture
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/produits/CP-T001');
  const sup = page.locator('section.mx');
  await sup.locator('.mx-seg button').nth(1).click();
  await sup.locator('.mx-sec-h').first().click();
  await expect(sup.getByLabel(/^ID09 /)).toBeDisabled();
  await expect(sup.getByLabel(/^ID09 /)).toHaveValue('David');
  await sup.locator('.mx-sec-h', { hasText: /Produit|Product/ }).click();
  await sup.getByLabel(/^PR20 /).fill('63014000');
  await sup.locator('.mx-sec-h', { hasText: 'Display' }).click();
  await sup.getByLabel(/^DP01 /).selectOption('OUI / YES');
  await sup.locator('.mx-save .primary').click();
  await expect(sup.locator('#mx-b-8 .mx-row')).toHaveCount(12);

  // JONAS valide le code douanier saisi par le fournisseur
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Référencement' }).click();
  await mx.getByRole('button', { name: 'Vue complète' }).click();
  await mx.locator('.mx-sec-h', { hasText: 'Produit (unité de vente)' }).click();
  await expect(mx.getByLabel('PR20 Code douanier NC (8 chiffres)')).toHaveValue('63014000');
  const row = mx.locator('.mx-row', { has: page.getByLabel('PR20 Code douanier NC (8 chiffres)') });
  await row.getByRole('button', { name: 'Valider' }).click();
  await expect(row).toContainText('validé JONAS');
});
