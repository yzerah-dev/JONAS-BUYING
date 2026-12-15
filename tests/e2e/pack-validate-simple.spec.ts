// Validation de pack par la Direction : vue simple (le pack en grand, Valider / Refuser), le détail sur demande ; lien « Packs à valider »
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('Direction : la fiche produit montre la validation simple du pack, le détail sur demande', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Direction');
  await expect(page.locator('.sidebar').getByRole('link', { name: /Packs à valider/ })).toBeVisible();
  await go(page, 'produits/CP-C042');
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  const slide = page.getByRole('region', { name: 'Pack CP-C042' });
  await expect(slide.getByRole('button', { name: 'Valider' })).toBeVisible();
  await expect(slide.getByRole('button', { name: 'Refuser' })).toBeVisible();
  // Rien d'autre : planning, designer, fichiers cachés
  await expect(page.getByRole('region', { name: 'Prochaine action' })).toHaveCount(0);
  await page.getByRole('button', { name: /Voir le détail du pack/ }).click();
  await expect(page.getByRole('region', { name: 'Prochaine action' })).toBeVisible();
  await page.getByRole('button', { name: 'Revenir à la validation simple' }).click();
  await slide.getByRole('button', { name: 'Valider' }).click();
  await expect(toast(page)).toContainText('validé');
  // Validé : on passe tout seul au produit suivant à valider, toujours en vue simple
  await expect(page).not.toHaveURL(/CP-C042/);
  await expect(page.locator('.vp-slide')).toBeVisible();
  await expect(page.locator('.vp-slide')).not.toContainText('CP-C042');
});

test('Direction : dans Développement, la fenêtre du pack montre aussi la validation simple', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Direction');
  await go(page, 'design');
  await page.getByPlaceholder(/Réf\., produit, fournisseur/).fill('CP-C042');
  await page.locator('.pk-row', { hasText: 'CP-C042' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Pack CP-C042' });
  const slide = sheet.getByRole('region', { name: 'Pack CP-C042' });
  await expect(slide.getByRole('button', { name: 'Valider' })).toBeVisible();
  await expect(sheet.locator('.pack-space')).toHaveCount(0);
  await sheet.getByRole('button', { name: /Voir le détail du pack/ }).click();
  await expect(sheet.locator('.pack-space')).toBeVisible();
  await sheet.getByRole('button', { name: 'Revenir à la validation simple' }).click();
  // Valider : la fenêtre passe au pack suivant à valider
  await slide.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByRole('dialog', { name: 'Pack CP-C042' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: /^Pack / }).locator('.vp-slide')).toBeVisible();
});

test('écran « Packs à valider » : la Direction peut revenir au menu, la photo produit est à côté du pack', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Direction');
  await page
    .locator('.sidebar')
    .getByRole('link', { name: /Packs à valider/ })
    .click();
  await expect(page).toHaveURL(/#\/validation/);
  await expect(page.locator('.vp-slide').getByLabel('Photo produit')).toBeVisible();
  await page.getByRole('link', { name: 'Retour au menu' }).click();
  await expect(page).not.toHaveURL(/#\/validation/);
  await expect(page.locator('.sidebar')).toBeVisible();
  // Le valideur Moinard n'a que cet écran : pas de lien
  await loginAs(page, 'Moinard');
  await go(page, 'validation');
  await expect(page.getByRole('link', { name: 'Retour au menu' })).toHaveCount(0);
});
