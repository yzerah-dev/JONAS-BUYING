// Import de l'arborescence Rayon › Famille › Sous-famille depuis Excel (avec les codes TCI)
import * as XLSX from 'xlsx';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('arborescence importée d’Excel : rayons, familles, sous-familles et codes', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'listes');
  const rows = [
    ['Code rayon', 'Rayon', 'Code famille', 'Famille', 'Code sous-famille', 'Sous-famille'],
    ['2501', 'MAISON', '2501.01', 'DÉCORATION', '2501.01.01', 'Décoration murale & miroirs'],
    ['2501', 'MAISON', '2501.01', 'DÉCORATION', '2501.01.02', 'Luminaire'],
    ['2505', 'TEXTILE', '2505.01', 'VÊTEMENT HOMME', '2505.01.01', 'Doudounes & manteaux'],
  ];
  const rows4 = [
    ['Code rayon', 'Rayon', 'Code famille', 'Famille', 'Code sous-famille', 'Sous-famille', 'Code sous-sous-famille', 'Sous-sous-famille'],
    ['2501', 'MAISON & DÉCO', '2501.01', 'DÉCORATION', '2501.01.01', 'Décoration murale', '2501.01.01.01', 'Cadres photo & pêle-mêle'],
    ['2501', 'MAISON & DÉCO', '2501.01', 'DÉCORATION', '2501.01.01', 'Décoration murale', '2501.01.01.02', 'Miroirs'],
    ['2513', 'SPORT', '2513.01', 'FITNESS', '2513.01.01', 'Musculation', '2513.01.01.01', 'Haltères'],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Tableau (import)');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const tree = page.getByRole('region', { name: 'Rayon › Famille › Sous-famille' });
  page.once('dialog', (d) => {
    expect(d.message()).toContain('2 rayons, 2 familles, 3 sous-familles');
    void d.accept();
  });
  await tree.getByLabel('Importer une arborescence Excel').setInputFiles({ name: 'arbo.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  await expect(toast(page)).toContainText('Arborescence importée : 2 rayons');
  await expect(tree.getByLabel('Rayon de l’arborescence')).toHaveValue('MAISON');
  await tree.getByRole('button', { name: /^2501.01 DÉCORATION/ }).click();
  await expect(tree.getByLabel('Sous-familles de DÉCORATION')).toContainText('2501.01.02');
  await expect(tree.getByLabel('Sous-familles de DÉCORATION')).toContainText('Luminaire');
  await tree.getByLabel('Rayon de l’arborescence').selectOption('TEXTILE');
  await expect(tree.getByLabel('Familles de TEXTILE')).toContainText('VÊTEMENT HOMME');

  // Fiche produit : le rayon importé propose ses familles
  await go(page, 'journal');
  await expect(page.getByText('Arborescence importée : 2 rayons, 2 familles, 3 sous-familles')).toBeVisible();

  // Nouvelle arborescence en 4 niveaux : remplace la précédente (ses rayons quittent la liste)
  await go(page, 'listes');
  const wb4 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb4, XLSX.utils.aoa_to_sheet(rows4), 'Tableau (import)');
  page.once('dialog', (d) => {
    expect(d.message()).toContain('2 rayons, 2 familles, 2 sous-familles, 3 sous-sous-familles');
    void d.accept();
  });
  await tree.getByLabel('Importer une arborescence Excel').setInputFiles({
    name: 'arbo4.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(wb4, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
  });
  await expect(toast(page)).toContainText('3 sous-sous-familles');
  const rayonSel = tree.getByLabel('Rayon de l’arborescence');
  await expect(rayonSel).toHaveValue('MAISON & DÉCO');
  await expect(rayonSel.locator('option', { hasText: /^2505 · TEXTILE/ })).toHaveCount(0);
  await tree.getByRole('button', { name: /^2501.01 DÉCORATION/ }).click();
  await tree.getByRole('button', { name: /^2501.01.01 Décoration murale/ }).click();
  const leaves = tree.getByLabel('Sous-sous-familles de Décoration murale');
  await expect(leaves).toContainText('2501.01.01.02');
  await expect(leaves).toContainText('Miroirs');
  await tree.getByLabel('Nouvelle sous-sous-famille pour Décoration murale').fill('Horloges');
  await tree.getByRole('button', { name: 'Ajouter la sous-sous-famille' }).click();
  await expect(leaves).toContainText('Horloges');
});
