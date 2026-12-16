import { expect, go, resetApp, setUser, test, toast } from './fixtures';

test('conteneur : n° de booking saisi à la main', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  await page.getByLabel('N° de booking').fill('shas00299840');
  await page.locator('.ctp-num').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('N° de booking enregistré : SHAS00299840');
  await expect(page.locator('main')).toContainText('Booking : SHAS00299840');
});
