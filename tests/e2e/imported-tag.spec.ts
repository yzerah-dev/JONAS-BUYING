// Tag « Importé » : proformas et produits repris de l'ancien tableau de suivi (filtre + badge)
import { expect, go, loginAs, resetApp, test } from './fixtures';

test('tag « Importé » : filtre des proformas, badge sur la proforma et le produit', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    const pf = st.proformas.find((x: { id: string }) => x.id === 'PF-2026-0150');
    pf.imported = { source: 'Suivi 2025-2026 · DECEMBRE', at: '2026-12-11' };
    const pr = st.products.find((x: { id: string }) => x.id === pf.lines[0].productId);
    pr.imported = { source: 'Suivi 2025-2026 · DECEMBRE', at: '2026-12-11' };
    localStorage.setItem(k, JSON.stringify(st));
  });
  await page.reload();
  await go(page, 'proformas');
  const chip = page.getByRole('button', { name: /^Importées/ });
  await expect(chip).toContainText('1');
  await chip.click();
  await expect(page).toHaveURL(/importees=1/);
  await page.getByRole('button', { name: 'Toutes', exact: true }).click();
  await expect(page.locator('main')).toContainText('PF-2026-0150');
  await expect(page.locator('main .imp-tag')).toHaveCount(1);
  await go(page, 'proformas/PF-2026-0150');
  await expect(page.locator('.page-head').getByLabel('Importé depuis Suivi 2025-2026 · DECEMBRE le 11/12/2026')).toBeVisible();
});
