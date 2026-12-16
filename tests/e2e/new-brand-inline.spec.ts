import { expect, go, resetApp, STORAGE_KEY, test, toast } from './fixtures';

test('proforma : « + Nouvelle marque… » dans la liste des marques d’une ligne crée la marque et l’attribue', async ({ page }) => {
  await resetApp(page);
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: 'Liste' }).click();
  const sel = page.locator('tr', { hasText: 'CP-B110' }).getByLabel('Marque CP-B110');
  await expect(sel).toBeVisible();
  page.once('dialog', (d) => d.accept('Zéphyr Maison'));
  await sel.selectOption('__new_brand__');
  await expect(toast(page)).toContainText('ZÉPHYR MAISON');
  await expect.poll(() => page.evaluate((key) => (JSON.parse(localStorage.getItem(key)!).brands as { name: string }[]).some((b) => b.name === 'ZÉPHYR MAISON'), STORAGE_KEY)).toBe(true);
});
