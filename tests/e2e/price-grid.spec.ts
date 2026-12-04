// Grille tarifaire : pavé repliable de la fiche produit (calcul 1MGSA → 8DILY, BOM25, PV MIN) et import de l'Excel des prix
import * as XLSX from 'xlsx';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('fiche produit : grille tarifaire repliable, calculée depuis le PR et le PVP', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits/CP-T001');
  const card = page.getByRole('region', { name: 'Grille tarifaire' });
  const toggle = card.getByRole('button', { name: /Grille tarifaire/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await card.getByLabel('PR arrivage').fill('0,2415');
  await card.getByLabel('PVP ERP TTC').fill('0,99');
  const row = (g: string) => card.locator('tr', { hasText: g }).locator('td').nth(1);
  await expect(row('1MGSA')).toHaveText(/0,58/);
  await expect(row('2CGSA')).toHaveText(/0,55/);
  await expect(row('6CDST')).toHaveText(/0,40/);
  await expect(row('7GROS')).toHaveText(/0,39/);
  await expect(row('8DILY')).toHaveText(/0,34/);
  await expect(row('BOM25')).toHaveText(/0,66/);
  await expect(card).toContainText('ERP conservé');
  await card.getByRole('button', { name: 'Enregistrer la grille' }).click();
  await expect(toast(page)).toContainText('Grille tarifaire enregistrée');
  // Repliée : le résumé reste visible
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('1MGSA 0,58');
  await expect(card.locator('table')).toHaveCount(0);
});

test('liste produits : import des grilles tarifaires depuis l’Excel des prix', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits');
  const rows = [
    ['Références bookées – grilles tarifaires'],
    [],
    ['Photo', 'Réf.', 'Désignation', 'EAN', 'PR arrivage €', 'TVA', 'Type', 'Coef cible 1MGSA', 'PVP ERP TTC', 'PVP retenu TTC', '1MGSA ERP', '7GROS ERP'],
    ['', 'CP-T001', 'Produit test', '', 0.2415, 0.2, 'import', null, 0.99, null, 0.6, 0.4],
    ['', 'XX-404', 'Inconnu', '', 1, 0.2, 'import', null, 2.99, null, null, null],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Prix');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  await page.getByRole('button', { name: 'Grilles tarifaires' }).click();
  const dlg = page.getByRole('dialog', { name: 'Grilles tarifaires' });
  await dlg.getByLabel('Fichier des grilles tarifaires').setInputFiles({ name: 'prix.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  await expect(dlg).toContainText('2 réf. lue(s) · 1 produit(s) trouvé(s)');
  await expect(dlg).toContainText('XX-404');
  await dlg.getByRole('button', { name: /Importer 1 grille/ }).click();
  await expect(toast(page)).toContainText('Grilles tarifaires importées : 1 produit');
  await go(page, 'produits/CP-T001');
  const card = page.getByRole('region', { name: 'Grille tarifaire' });
  await card.getByRole('button', { name: /Grille tarifaire/ }).click();
  await expect(card.locator('tr', { hasText: '1MGSA' })).toContainText('-0,02 €');
  await expect(card).toContainText('Source : prix.xlsx');
});
