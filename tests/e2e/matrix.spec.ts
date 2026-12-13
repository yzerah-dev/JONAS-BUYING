// Référencement produit (matrice JONAS) : remplissage bloc par bloc, blocs selon les régimes, part JONAS / fournisseur, suivi des lots
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('référencement : régimes → seuls les blocs concernés ; JONAS remplit sa part, le fournisseur la sienne et un lot, JONAS valide le code douanier', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Référencement' }).click();
  const mx = page.getByRole('region', { name: 'Référencement produit' });
  const steps = mx.getByRole('navigation', { name: 'Étapes' });

  // Régime choisi par JONAS : Textile uniquement
  await mx.getByRole('button', { name: 'Modifier les régimes' }).click();
  const pick = mx.getByRole('group', { name: 'Régimes' });
  await pick.getByRole('button', { name: 'Textile / chaussure' }).click();
  await pick.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(mx.locator('.mx-rg')).toHaveText(['Textile / chaussure']);

  // Vue simple : uniquement la part JONAS, bloc par bloc
  await steps.getByRole('button', { name: /Identification/ }).click();
  await mx.getByLabel('ID09 Acheteur').fill('David');
  await mx.getByRole('button', { name: 'Enregistrer et continuer' }).click();
  await expect(toast(page)).toContainText('Référencement');
  await expect(mx.getByLabel('ID03 Réf. fournisseur')).toHaveCount(0);

  // Vue complète : le bloc Textile est là, pas Cosmétique ni Jouets ; Display n'a que sa question
  await mx.getByRole('button', { name: 'Vue complète' }).click();
  await expect(steps).toContainText('Textile / chaussure / maroquinerie');
  await expect(steps).not.toContainText('Cosmétique');
  await expect(steps).not.toContainText('Jouets');
  await steps.getByRole('button', { name: /Display/ }).click();
  await expect(mx.locator('.mx-q')).toHaveCount(1);

  // Fournisseur : sa part, les champs JONAS en lecture ; Display = Oui ouvre les questions du présentoir
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/produits/CP-T001');
  const sup = page.locator('section.mx');
  await sup.locator('.mx-seg button').nth(1).click();
  await sup.locator('.mx-step', { hasText: /Identification/ }).click();
  await expect(sup.getByLabel(/^ID09 /)).toHaveText('David');
  await sup.locator('.mx-step', { hasText: /Produit|Product/ }).click();
  await sup.getByLabel(/^PR20 /).fill('63014000');
  await sup.locator('.mx-step', { hasText: 'Display' }).click();
  await sup
    .getByRole('radiogroup', { name: /^DP01 / })
    .getByRole('radio')
    .first()
    .click();
  await sup.locator('.mx-form-f .btn').nth(1).click();
  await expect(sup.locator('.mx-q')).toHaveCount(12);

  // Lot saisi par le fournisseur
  const lots = page.locator('section.lots');
  await lots.locator('.btn.primary').click();
  await lots.locator('.lot-form input').first().fill('L2611-A');
  await lots.locator('.lot-form input[inputmode="numeric"]').fill('1200');
  await lots.locator('.lot-form .btn.primary').click();
  await expect(lots.locator('tbody tr')).toHaveCount(1);
  await expect(lots.locator('tbody tr')).toContainText('L2611-A');

  // JONAS : la valeur du fournisseur est à valider dans sa vue simple ; le lot est visible
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Référencement' }).click();
  await steps.getByRole('button', { name: /Produit \(unité de vente\)/ }).click();
  const row = mx.locator('.mx-q', { has: page.getByLabel('PR20 Code douanier NC (8 chiffres)') });
  await expect(mx.getByLabel('PR20 Code douanier NC (8 chiffres)')).toHaveValue('63014000');
  await row.getByRole('button', { name: 'Valider' }).click();
  await expect(mx.getByLabel('PR20 Code douanier NC (8 chiffres)')).toHaveCount(0);
  await mx.getByRole('button', { name: 'Vue complète' }).click();
  await steps.getByRole('button', { name: /Produit \(unité de vente\)/ }).click();
  await expect(mx.locator('.mx-q', { has: page.getByLabel('PR20 Code douanier NC (8 chiffres)') })).toContainText('validé JONAS');
  await expect(page.locator('section.lots tbody tr')).toContainText('1 200');
});
