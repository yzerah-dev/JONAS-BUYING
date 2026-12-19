// Proforma lue : les infos de la ligne complètent la fiche produit existante (réf. fournisseur, carton, CBM, poids, marque)
import * as XLSX from 'xlsx';
import { expect, go, loginAs, resetApp, STORAGE_KEY, test, toast } from './fixtures';

test('proforma lue : réf. fournisseur, dimensions carton, CBM, poids et marque complètent la fiche', async ({ page }) => {
  await resetApp(page);
  // Fiche incomplète (comme une fiche créée sans document) : pas de réf. fournisseur, CBM 0, poids par défaut, sans marque
  const { ref, brandName } = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const brand = s.brands.find((b: { name: string }) => b.name.trim().length >= 4);
    const p = s.products.find((x: { supplierId: string }) => x.supplierId === 'tide');
    Object.assign(p, { supplierRef: undefined, cbmCarton: 0, cartonL: undefined, cartonW: undefined, cartonH: undefined, cartonKg: undefined, weight: 0.5, pcb: 8, brandId: '' });
    p.name = `${p.name} - ${brand.name}`;
    localStorage.setItem(key, JSON.stringify(s));
    return { ref: p.ref as string, brandName: brand.name as string };
  }, STORAGE_KEY);
  await page.reload();
  const ws = XLSX.utils.aoa_to_sheet([
    ['PROFORMA INVOICE'],
    [],
    ['Buyer item', 'Supplier ref', 'Description', 'Qty', 'Unit price', 'PCS/CTN', 'MEAS/CTN', 'L', 'W', 'H', 'G.W', 'N.W'],
    [ref, 'MB33-JRZ-05', 'Electric chopper', 6160, 6, 8, 0.08808, 41, 41, 52.4, 11.4, 11],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PI');
  const buffer = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  await loginAs(page, 'David');
  await go(page, 'proformas');
  await page.getByRole('button', { name: 'Nouvelle commande' }).click();
  const dlg = page.getByRole('dialog');
  await page.locator('#np-sup').fill('tide');
  await page.getByRole('option', { name: /Tide/ }).click();
  await page.locator('#np-title').fill('Hachoirs');
  await dlg.getByLabel(/Proforma du fournisseur/).setInputFiles({ name: 'PI.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  await expect(dlg.locator('.np-line-wrap').first()).toContainText('Reconnu');
  await dlg.getByRole('button', { name: 'Créer la proforma' }).click();
  // Récapitulatif avant de passer la commande : confirmation
  await dlg.getByRole('button', { name: 'Confirmer et passer la commande' }).click();
  await expect(toast(page)).toContainText('créée');
  const p = await page.evaluate(
    ([key, r]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const x = s.products.find((y: { ref: string }) => y.ref === r);
      const b = s.brands.find((y: { id: string }) => y.id === x.brandId);
      return { supplierRef: x.supplierRef, cbm: x.cbmCarton, l: x.cartonL, h: x.cartonH, kg: x.cartonKg, weight: x.weight, brand: b?.name };
    },
    [STORAGE_KEY, ref] as const,
  );
  expect(p).toEqual({ supplierRef: 'MB33-JRZ-05', cbm: 0.08808, l: 41, h: 52.4, kg: 11.4, weight: 1.375, brand: brandName });
});
