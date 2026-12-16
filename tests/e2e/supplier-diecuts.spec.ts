import { expect, go, resetApp, STORAGE_KEY, test } from './fixtures';

test('fiche fournisseur : onglet « Packs & die cuts » avec les die cuts demandés ; filtre dans Développement', async ({ page }) => {
  await resetApp(page);
  const { sid, ref } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const p = s.products.find((x: { pack: { dieCut: string } }) => x.pack.dieCut === 'none');
    p.pack.dieCut = 'requested';
    localStorage.setItem(key, JSON.stringify(s));
    return { sid: p.supplierId as string, ref: p.ref as string };
  }, STORAGE_KEY);
  await page.reload();
  await go(page, `fournisseurs/${sid}`);
  await page
    .getByRole('button', { name: /Packs & die cuts \(\d+\)/ })
    .or(page.getByRole('tab', { name: /Packs & die cuts/ }))
    .first()
    .click();
  await expect(page.locator('.card', { hasText: 'Die cuts demandés au fournisseur' }).locator('tbody')).toContainText(ref);

  await go(page, 'design');
  await expect(page.getByRole('button', { name: /Die cut demandé \(attente fournisseur\) \(\d+\)/ })).toBeVisible();
});
