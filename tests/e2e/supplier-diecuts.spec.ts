import { expect, go, resetApp, STORAGE_KEY, test } from './fixtures';

test('fiche fournisseur : onglet « Packs & die cuts » avec les die cuts demandés ; filtre dans Développement', async ({ page }) => {
  await resetApp(page);
  const { sid, ref, existingRef } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const p = s.products.find((x: { pack: { dieCut: string } }) => x.pack.dieCut === 'none');
    p.pack.dieCut = 'requested';
    // Même fournisseur, produit coché « pack existant » : le die cut n'est pas réclamé
    const q = s.products.find((x: { id: string; supplierId: string; pack: { dieCut: string } }) => x.supplierId === p.supplierId && x.id !== p.id && x.pack.dieCut === 'none');
    q.pack.dieCut = 'requested';
    q.pack.existing = { at: '2026-12-01T10:00', by: 'Test', prev: { validations: q.pack.validations, developed: false, devStage: 0, nextAction: '' } };
    localStorage.setItem(key, JSON.stringify(s));
    return { sid: p.supplierId as string, ref: p.ref as string, existingRef: q.ref as string };
  }, STORAGE_KEY);
  await page.reload();
  await go(page, `fournisseurs/${sid}`);
  await page
    .getByRole('button', { name: /Packs & die cuts \(\d+\)/ })
    .or(page.getByRole('tab', { name: /Packs & die cuts/ }))
    .first()
    .click();
  const box = page.locator('.card', { hasText: 'Die cuts demandés au fournisseur' }).locator('tbody');
  await expect(box).toContainText(ref);
  await expect(box).not.toContainText(existingRef);

  await go(page, 'design');
  await expect(page.getByRole('button', { name: /Die cut demandé \(attente fournisseur\) \(\d+\)/ })).toBeVisible();
});
