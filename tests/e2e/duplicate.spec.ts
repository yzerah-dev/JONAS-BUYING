// Dupliquer un produit : nouvelle réf. JONAS et nouveau code-barres, fiche reprise, développement repris à zéro
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('dupliquer un produit : réf. et EAN suivants, contrôles, nouvelle fiche ouverte', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  const ean0 = (await page.locator('main').textContent())?.match(/\b\d{13}\b/)?.[0];
  await page.getByRole('button', { name: 'Dupliquer' }).click();
  const dlg = page.getByRole('dialog', { name: 'Dupliquer le produit' });
  const ref = dlg.getByLabel('Nouvelle réf. JONAS');
  const ean = dlg.getByLabel('Nouveau code-barres EAN-13');
  const newRef = await ref.inputValue();
  const newEan = await ean.inputValue();
  expect(newRef).toMatch(/^[A-Z]+-[A-Z]*\d+$/);
  expect(newRef).not.toBe('CP-T001');
  expect(newEan).toMatch(/^\d{13}$/);
  expect(newEan).not.toBe(ean0);
  await expect(dlg.getByLabel('Désignation')).toHaveValue(/\(copie\)$/);

  // Contrôles : réf. déjà prise, EAN invalide
  await ref.fill('CP-T001');
  await expect(dlg).toContainText('Référence déjà utilisée');
  await expect(dlg.getByRole('button', { name: 'Dupliquer' })).toBeDisabled();
  await ref.fill(newRef);
  await ean.fill('1234567890123');
  await expect(dlg).toContainText('EAN invalide');
  await ean.fill(newEan);
  await dlg.getByLabel('Désignation').fill('Trousse coloris bleu');
  await dlg.getByRole('button', { name: 'Dupliquer' }).click();

  await expect(toast(page)).toContainText(`${newRef} créé`);
  await expect(page).toHaveURL(new RegExp(`produits/${newRef}`));
  await expect(page.locator('main')).toContainText('Trousse coloris bleu');
  await expect(page.locator('main')).toContainText(newEan);

  // Le produit d'origine est intact, la copie est au catalogue
  await go(page, 'produits');
  await expect(page.locator('main')).toContainText(newRef);
  await go(page, 'produits/CP-T001');
  await expect(page.locator('main')).not.toContainText('Trousse coloris bleu');
});

test('un designer ne voit pas « Dupliquer »', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'ABIR');
  await go(page, 'produits/CP-T001');
  await expect(page.getByRole('heading', { name: 'Fiche produit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dupliquer' })).toHaveCount(0);
});
