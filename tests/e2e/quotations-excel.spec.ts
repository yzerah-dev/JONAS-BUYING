// Offres de prix › Demande de prix : import d'un Excel de plusieurs produits → une demande par produit et par fournisseur
import * as XLSX from 'xlsx';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import type { Page } from '@playwright/test';

function excel() {
  const rows = [
    ['Demande de prix JONAS – Noël 2027'],
    [],
    ['Réf.', 'EAN', 'Désignation', 'Quantité', 'Prix cible'],
    ['', '', 'Bougie parfumée cannelle 200 g', 3000, 0.85],
    ['', '', 'Guirlande lumineuse 10 m LED', 1200, ''],
    ['CP-T001', '', 'Tong femme paillettes', '', 1.2],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Produits');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}
const quotes = (page: Page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!).quotations as { name: string; supplierId: string; qty?: number; targetPrice?: number; sourceProductId?: string; status: string }[];
  });

test('demande de prix : import Excel de 3 produits, envoyée à 2 fournisseurs → 6 demandes', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'offres');
  const before = (await quotes(page)).length;
  await page.getByRole('button', { name: 'Demande de prix' }).click();
  const dlg = page.getByRole('dialog', { name: 'Demande de prix' });
  await dlg.getByLabel('Importer un Excel de produits').setInputFiles({ name: 'noel.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excel() });
  await expect(toast(page)).toContainText('3 produit(s) importé(s)');
  const table = dlg.getByRole('table', { name: 'Produits importés' });
  await expect(table.getByLabel('Désignation 1')).toHaveValue('Bougie parfumée cannelle 200 g');
  await expect(table.getByLabel('Quantité 1')).toHaveValue('3000');
  await expect(table.getByLabel('Prix cible 1')).toHaveValue('0,85');
  // CP-T001 reconnu au catalogue (sa fiche, ses photos)
  await expect(table).toContainText('au catalogue');
  // Correction d'une quantité
  await table.getByLabel('Quantité 2').fill('1500');
  await dlg.getByRole('button', { name: /Tide Living/ }).click();
  await dlg.getByRole('button', { name: /Horizon Home/ }).click();
  await dlg.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(toast(page)).toContainText('Demande de prix envoyée : 3 produits à 2 fournisseur(s)');

  const all = await quotes(page);
  expect(all.length - before).toBe(6);
  const guirlande = all.filter((q) => q.name === 'Guirlande lumineuse 10 m LED');
  expect(guirlande.map((q) => q.supplierId).sort()).toEqual(['horizon', 'tide']);
  expect(guirlande[0].qty).toBe(1500);
  expect(all.find((q) => q.name === 'Bougie parfumée cannelle 200 g')?.targetPrice).toBe(0.85);
  expect(all.filter((q) => q.sourceProductId === 'CP-T001' && q.qty === undefined)).toHaveLength(2);
});
