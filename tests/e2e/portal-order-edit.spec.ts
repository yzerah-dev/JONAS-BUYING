import { expect, go, loginAs, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('portail : commande en production — pas de dépôt de PI ni de paiements, quantités modifiables (JONAS prévenu), infos à compléter par produit', async ({ page }) => {
  await resetApp(page);
  const { pfId, ref, qty } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const me = s.users.find((u: { id: string }) => u.id === 'sup-tide');
    const pf = s.proformas.find((p: { supplierId: string; status: string; lines: unknown[] }) => p.supplierId === me.supplierId && p.status === 'en_production' && p.lines.length);
    const p = s.products.find((x: { id: string }) => x.id === pf.lines[0].productId);
    return { pfId: pf.id as string, ref: p.ref as string, qty: pf.lines[0].qty as number };
  }, STORAGE_KEY);
  await loginAs(page, 'Mr. Chen');
  await go(page, `portail/proformas?pf=${pfId}`);
  await expect(page.locator('main')).toContainText(ref);
  await expect(page.getByLabel('Déposer la proforma')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Paiements de JONAS' })).toHaveCount(0);
  // Quantité corrigée par le fournisseur
  const cell = page.getByLabel(`Quantité ${ref}`);
  await cell.fill(String(qty + 1000));
  await cell.press('Enter');
  await expect(toast(page)).toContainText(ref);
  // Lien vers la fiche produit : infos à fournir
  const row = page.locator('main tbody tr', { hasText: ref });
  await expect(row.getByRole('link', { name: /à compléter|Complet/ })).toBeVisible();
  // JONAS : notification « modification faite par des fournisseurs »
  await setUser(page, 'yzerah', 'proformas');
  await page.getByRole('button', { name: 'Notifications' }).click();
  await expect(page.locator('.notif-row', { hasText: 'modification(s) faite(s) par des fournisseurs' })).toContainText(`qté ${qty} →`);
});
