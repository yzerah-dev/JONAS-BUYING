// « Retour » depuis une proforma : la vraie page précédente, telle qu'on l'a laissée (vue, recherche, tri, semaines dépliées, position)
import { expect, go, resetApp, setUser, test } from './fixtures';

const back = (page: import('@playwright/test').Page) => page.locator('.page-head').getByRole('button', { name: 'Retour' }).click();

test('liste : vue « Toutes », recherche et tri retrouvés par la flèche Retour et par le bouton du navigateur', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'david', 'proformas');
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Toutes' }).click();
  await page.getByLabel('Rechercher une proforma').fill('claquettes');
  const table = page.locator('table.pfx').first();
  // Bouton de tri de l'écran (l'entonnoir de filtre de la colonne porte aussi le nom de la colonne)
  const sortBtn = table.getByRole('button', { name: /^N° proforma/ });
  await sortBtn.click();
  await sortBtn.click();
  await expect(page).toHaveURL(/vue=liste/);
  await expect(page).toHaveURL(/q=claquettes/);
  await expect(page).toHaveURL(/tri=-pi/);
  const ids = await table.locator('tbody tr td:first-child').allInnerTexts();

  for (const how of ['flèche', 'navigateur'] as const) {
    await table.locator('tbody tr').first().click();
    await expect(page).toHaveURL(/#\/proformas\/PF-/);
    if (how === 'flèche') await back(page);
    else await page.goBack();
    await expect(page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Toutes' }), how).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Rechercher une proforma'), how).toHaveValue('claquettes');
    await expect(table.locator('th[aria-sort="descending"]'), how).toHaveCount(1);
    expect(await table.locator('tbody tr td:first-child').allInnerTexts(), how).toEqual(ids);
  }
});

test('vue par semaine : une semaine dépliée le reste au retour ; la position dans la page est retrouvée', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'david', 'proformas');
  const weeks = page.locator('.pf-week');
  const second = weeks.nth(1);
  await second.getByRole('button', { name: /déplier$/ }).click();
  await expect(second).toHaveClass(/open/);
  const row = second.locator('tbody tr').first();
  await row.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(300);
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(100);
  await second.locator('tbody tr').first().click();
  await expect(page).toHaveURL(/#\/proformas\/PF-/);
  await back(page);
  await expect(weeks.nth(1)).toHaveClass(/open/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y - 40);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(y + 40);
});

test('les filtres de statut ne s’empilent pas dans l’historique : Retour, Retour ramène à la page d’avant la liste', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'david', 'design');
  await page.locator('.sidebar').getByRole('link', { name: 'Proformas' }).click();
  await expect(page).toHaveURL(/#\/proformas$/);
  await page
    .getByRole('group', { name: 'Statut' })
    .getByRole('button', { name: /^À signer/ })
    .click();
  await page
    .getByRole('group', { name: 'Statut' })
    .getByRole('button', { name: /^En production/ })
    .click();
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Toutes' }).click();
  await page.locator('table.pfx tbody tr').first().click();
  await back(page);
  await expect(page).toHaveURL(/statut=en_production/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/design$/);
});

test('liste → proforma → fiche produit (‹ ›) → « Retour à PF » → flèche Retour : la liste, pas la fiche produit', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'david', 'proformas');
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Toutes' }).click();
  await page.getByLabel('Rechercher une proforma').fill('PF-2026-0148');
  await page.locator('table.pfx tbody tr', { hasText: 'PF-2026-0148' }).click();
  await expect(page).toHaveURL(/#\/proformas\/PF-2026-0148$/);
  await page.locator('.pfp-card').first().click();
  await expect(page).toHaveURL(/#\/produits\//);
  await page.locator('.page-head .btn.ghost').nth(1).click();
  await expect(page.locator('.page-head')).toContainText('2 / 2');
  await page.getByRole('button', { name: 'Retour à PF-2026-0148' }).click();
  await expect(page).toHaveURL(/#\/proformas\/PF-2026-0148$/);
  await back(page);
  await expect(page).toHaveURL(/#\/proformas\?/);
  await expect(page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Toutes' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Rechercher une proforma')).toHaveValue('PF-2026-0148');
});

test('proforma ouverte directement (lien, nouvel onglet) : Retour mène à la liste des proformas', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'david', 'proformas/PF-2026-0141');
  await page.reload();
  await expect(page.getByRole('heading', { name: /Proforma PF-2026-0141/ })).toBeVisible();
  await back(page);
  await expect(page).toHaveURL(/#\/proformas$/);
  await go(page, 'proformas');
});
