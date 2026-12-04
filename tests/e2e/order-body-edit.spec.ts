// Corps de la commande (onglet Produits, liste) : prix, quantité (arrondie au colis), marque et designer modifiables
import { expect, go, resetApp, test, toast } from './fixtures';

test('commande : prix, quantité, marque et designer modifiables dans le tableau des produits', async ({ page }) => {
  await resetApp(page);
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: 'Liste' }).click();
  const row = page.locator('tr', { hasText: 'CP-B110' });

  // Quantité : arrondie au colis supérieur (PCB 48), sans quitter la page
  const qty = row.getByLabel('Quantité CP-B110');
  await qty.fill('1000');
  await qty.press('Enter');
  await expect(toast(page)).toContainText('1 008 pcs (arrondi au colis de 48)');
  await expect(qty).toHaveValue('1008');
  await expect(page).toHaveURL(/proformas\/PF-2026-0146/);

  // Prix d'achat (virgule acceptée) → montant de la ligne
  const price = row.getByLabel('Prix d’achat CP-B110');
  await price.fill('70,5');
  await price.press('Tab');
  await expect(price).toHaveValue('70.5');
  await expect(row).toContainText('71 064,00');

  // Échap annule la saisie
  await qty.fill('5');
  await qty.press('Escape');
  await expect(qty).toHaveValue('1008');

  // Marque et designer
  const brand = row.getByLabel('Marque CP-B110');
  const before = await brand.inputValue();
  const other = await brand.locator('option').evaluateAll((os, b) => (os as HTMLOptionElement[]).map((o) => o.value).find((v) => v !== b)!, before);
  await brand.selectOption(other);
  await expect(toast(page)).toContainText('CP-B110 : marque');
  await expect(brand).toHaveValue(other);
  const designer = row.getByLabel('Designer CP-B110');
  await designer.selectOption('ROLAND');
  await expect(toast(page)).toContainText('pack affecté à ROLAND');
  await expect(designer).toHaveValue('ROLAND');

  // Journal de la proforma
  await page.getByRole('button', { name: /Historique/ }).click();
  await expect(page.getByText(/Produit CP-B110 modifié : qté \d+ → 1008 pcs/)).toBeVisible();

  // Commande signée, pas encore partie : quantité toujours modifiable, avec avertissement
  await go(page, 'proformas/PF-2026-0148');
  await page.getByRole('button', { name: /^Produits/ }).click();
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.getByText(/Commande signée : toute modification/)).toBeVisible();
  const q2 = page.getByLabel('Quantité JO-J201');
  await q2.fill('2000');
  await q2.press('Enter');
  await expect(toast(page)).toContainText('prévenez le fournisseur');

  // Proforma partie : prix et quantités figés
  await go(page, 'proformas/PF-2026-0139');
  await page.getByRole('button', { name: /^Produits/ }).click();
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.getByLabel('Quantité AB-M026')).toHaveCount(0);
  await expect(page.locator('tr', { hasText: 'AB-M026' })).toContainText('40 000');
});
