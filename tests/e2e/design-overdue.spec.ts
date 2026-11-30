// Développement : un pack en retard (échéance passée depuis des semaines) et pas encore validé reste visible
import { expect, go, resetApp, test } from './fixtures';

test('pack en retard de plusieurs semaines, pas fait : toujours dans Développement et le planning', async ({ page }) => {
  await resetApp(page);
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!);
    const p = s.products.find((x: { id: string }) => x.id === 'CP-T001');
    // Échéance artwork très ancienne, pack pas commencé (comme PF-2026-0006 : échéance 01/11, packs à faire)
    p.pack.artworkDeadline = '2026-01-05';
    for (const st of ['direction', 'moinard', 'fournisseur']) p.pack.validations[st] = { state: 'todo' };
    p.pack.sentToSupplier = false;
    localStorage.setItem(k, JSON.stringify(s));
  });
  await page.reload();
  await go(page, 'design');
  await page.getByPlaceholder('Réf., produit, fournisseur, marque…').fill('CP-T001');
  await expect(page.locator('.pk-row', { hasText: 'CP-T001' }).first()).toBeVisible();
  // Le planning a une colonne pour cette semaine en retard
  await page.getByRole('button', { name: 'Planning de charge' }).click();
  const heads = await page.locator('.pk-plan thead th').allInnerTexts();
  expect(heads.some((h) => h.includes('S02'))).toBe(true);
});
