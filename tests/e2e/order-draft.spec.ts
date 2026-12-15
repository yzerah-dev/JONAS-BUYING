// Commande en brouillon : travaillée en interne avant de demander la proforma ; le fournisseur ne la voit qu'une fois validée
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('panier → brouillon : modifiable, invisible pour le fournisseur ; validé → bon de commande envoyé et visible dans son portail', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits');
  await page.getByPlaceholder('Réf., désignation, EAN…').fill('CP-T001');
  await page.getByRole('button', { name: 'Ajouter un carton CP-T001' }).click();
  await page.getByRole('button', { name: /^Panier \(/ }).click();
  await page.getByRole('dialog', { name: 'Panier' }).getByRole('button', { name: 'Enregistrer en brouillon (à travailler)' }).click();
  await expect(toast(page)).toContainText('brouillon');
  const id = (await toast(page).innerText()).match(/PF-\d{4}-\d{4}/)![0];

  // Pas d'e-mail au fournisseur tant que c'est un brouillon
  await expect(page.locator('.mo-card', { hasText: 'Tide Living' })).toHaveCount(0);
  await go(page, `proformas/${id}`);
  const banner = page.getByRole('region', { name: 'Commande en brouillon' });
  await expect(banner).toContainText('pas encore envoyée');
  await expect(page.locator('.page-head')).toContainText('Brouillon');

  // Le fournisseur ne voit pas le brouillon
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/proformas');
  await expect(page.locator('main')).not.toContainText(id);

  // Validé : la proforma est demandée (e-mail préparé) et le fournisseur la voit
  await loginAs(page, 'David');
  await go(page, `proformas/${id}`);
  await page.getByRole('button', { name: 'Valider et demander la proforma' }).click();
  await expect(toast(page)).toContainText('validée');
  await expect(page.getByRole('region', { name: 'Commande en brouillon' })).toHaveCount(0);
  await expect(page.locator('.mo-card', { hasText: 'Tide Living' })).toContainText('E-mail préparé');
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/proformas');
  await expect(page.locator('main')).toContainText(id);
});
