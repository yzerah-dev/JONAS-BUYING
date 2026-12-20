// Fiche avec une étape de validation inconnue (donnée réelle à corriger) : la page Validation s'ouvre quand même ;
// tableau de bord : pas de montants pour un rôle sans accès finance
import { expect, go, resetApp, setUser, STORAGE_KEY, test } from './fixtures';

test('étape de validation inconnue : page Validation ouverte sans erreur', async ({ page }) => {
  await resetApp(page);
  await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const u = s.users.find((x: { role: string }) => x.role === 'acheteur');
    u.validationStep = 'david';
    localStorage.setItem(key, JSON.stringify(s));
  }, STORAGE_KEY);
  const id = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).users.find((x: { role: string }) => x.role === 'acheteur').id, STORAGE_KEY);
  await setUser(page, id, 'validation');
  await go(page, 'validation');
  await expect(page.locator('.vp-app')).toBeVisible();
});

test('tableau de bord : un designer ne voit aucun montant', async ({ page }) => {
  await resetApp(page);
  const id = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).users.find((x: { role: string }) => x.role === 'designer').id, STORAGE_KEY);
  await setUser(page, id, 'tableau-de-bord');
  await go(page, 'tableau-de-bord');
  await expect(page.locator('.db-tiles')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/\d\s?(USD|€)/);
});
