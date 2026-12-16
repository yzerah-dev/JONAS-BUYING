import { expect, go, resetApp, setUser, STORAGE_KEY, test } from './fixtures';

test('case « CTN contrôlé » sur la carte du conteneur (qui et quand gardés)', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  // Case du détail ouvert (PLAN-031)
  const box = page
    .locator('.card.pad', { has: page.locator('.ctp') })
    .last()
    .getByRole('checkbox', { name: 'CTN contrôlé' });
  await box.check();
  await expect(box).toBeChecked();
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).containers.find((c: { id: string }) => c.id === 'PLAN-031').checked?.by ?? '', STORAGE_KEY)).not.toBe('');
  await box.uncheck();
  await expect(box).not.toBeChecked();
});
