import { expect, go, resetApp, setUser, test } from './fixtures';

test('proforma : suivi conteneur par conteneur (booking, chargé, port, livré)', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  await page.getByRole('link', { name: 'Modifier le contenu' }).click();
  const box = page.locator('.ctk');
  await expect(box).toContainText('Suivi par conteneur');
  const row = box.locator('[data-ctn="PLAN-031"]');
  await expect(row).toBeVisible();
  for (const l of ['Booking demandé', 'Booké', 'Chargé', 'Arrivé port', 'Livré']) await expect(row).toContainText(l);
});
