// Tag « Mettre à jour ERP » : la fiche suit la facture / packing list, l'écart est à reporter dans l'ERP
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('tag « Mettre à jour ERP » : filtre de la liste, détail sur la fiche, « ERP mis à jour » retire le tag', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    const pr = st.products.find((x: { id: string }) => x.id === 'CP-B110');
    pr.erpUpdate = { at: '2026-12-12', source: 'packing list 1292#007', fields: [{ label: 'PCB', erp: '36', doc: '48' }] };
    localStorage.setItem(k, JSON.stringify(st));
  });
  await page.reload();
  await go(page, 'produits');
  const chip = page.getByRole('button', { name: /Mettre à jour ERP \(1\)/ });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('main .erp-tag')).toHaveCount(1);
  await expect(page.locator('main')).toContainText('CP-B110');
  await go(page, 'produits/CP-B110');
  const box = page.getByRole('note', { name: 'Mettre à jour ERP CP-B110' });
  await expect(box).toContainText('PCB : 36 → 48');
  await expect(box).toContainText('packing list 1292#007');
  await box.getByRole('button', { name: 'ERP mis à jour' }).click();
  await expect(toast(page)).toContainText('CP-B110 : ERP mis à jour');
  await expect(box).toHaveCount(0);
  await expect(page.locator('.erp-tag')).toHaveCount(0);
});
