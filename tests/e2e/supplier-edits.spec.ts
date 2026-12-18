import { expect, go, loginAs, resetApp, setUser, test, toast } from './fixtures';

test('modification faite par le fournisseur : JONAS est prévenu (notification) et voit l’ancienne et la nouvelle valeur', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/produits/CP-T001');
  const sup = page.locator('section.mxp');
  await sup
    .locator('.mxs-steps')
    .getByRole('button', { name: /^\d\. Conditions/ })
    .click();
  await sup.getByLabel(/^CO05 /).fill('4800');
  await sup.locator('.mxp-foot').getByRole('button').click();
  await expect(toast(page)).toBeVisible();

  await setUser(page, 'yzerah', 'proformas');
  await page.getByRole('button', { name: 'Notifications' }).click();
  const row = page.locator('.notif-row', { hasText: 'modification(s) faite(s) par des fournisseurs' });
  await expect(row).toContainText('→ 4800');
  await row.click();
  await expect(page).toHaveURL(/journal\?famille=fournisseurs/);
  await expect(page.locator('main')).toContainText('Modifié par le fournisseur');
  await expect(page.locator('main')).toContainText('→ 4800');
});
