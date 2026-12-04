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
});
