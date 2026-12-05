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
  const price = (g: string) => card.getByLabel(`Prix ${g}`, { exact: true });
  await expect(price('1MGSA')).toHaveValue('0,58');
  await expect(price('2CGSA')).toHaveValue('0,55');
  await expect(price('6CDST')).toHaveValue('0,40');
  await expect(price('7GROS')).toHaveValue('0,39');
  await expect(price('8DILY')).toHaveValue('0,34');
  await expect(price('BOM25')).toHaveValue('0,66');
  await expect(card).toContainText('ERP conservé');
  // Prix volume : palette, camion, conteneur (dégressifs)
  await expect(price('palette')).toHaveValue('0,39');
  await expect(price('camion')).toHaveValue('0,36');
  await expect(price('conteneur')).toHaveValue('0,35');
  await expect(card.locator('.pg-vol').nth(2)).toContainText('pcs');
  // Prix ↔ marge : changer l'un recalcule l'autre
  await card.getByLabel('Marge 2CGSA', { exact: true }).fill('60');
  await expect(price('2CGSA')).toHaveValue('0,60');
  await price('conteneur').fill('0,32');
  await card.getByLabel('Marge 3BAZR', { exact: true }).click();
  await expect(card.getByLabel('Marge conteneur', { exact: true })).toHaveValue('24,5');
  await expect(card.getByRole('button', { name: 'Revenir au prix calculé conteneur' })).toBeVisible();
  await card.getByRole('button', { name: 'Enregistrer la grille' }).click();
  await expect(toast(page)).toContainText('Grille tarifaire enregistrée');
  // En-tête : PV HT = prix de la grille 1MGSA avec sa marge, PVP TTC
  await expect(page.locator('.kpi', { hasText: 'PV HT' })).toContainText('0,58');
  await expect(page.locator('.kpi', { hasText: 'PV HT' })).toContainText('1MGSA · marge');
  await expect(page.locator('.kpi', { hasText: 'PVP TTC' })).toContainText('0,99');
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
  await expect(card.getByLabel('Prix 1MGSA', { exact: true })).toHaveValue('0,58');
  await expect(card).not.toContainText('ERP 0,60');
  await expect(card).toContainText('Source : prix.xlsx');
});

test('Paramètres : coefficients des grilles tarifaires appliqués à toutes les fiches', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'parametres');
  const box = page.getByRole('region', { name: 'Paramètres des grilles tarifaires' });
  await expect(box.getByLabel('Coef JONAS cible 7GROS (PR → 7GROS)')).toHaveAttribute('placeholder', '1,6');
  await box.getByLabel('Coef JONAS cible 7GROS (PR → 7GROS)').fill('1,8');
  await box.getByRole('button', { name: 'Enregistrer les coefficients' }).click();
  await expect(toast(page)).toContainText('Paramètres des grilles tarifaires enregistrés');
  await go(page, 'produits/CP-T001');
  const card = page.getByRole('region', { name: 'Grille tarifaire' });
  await card.getByRole('button', { name: /Grille tarifaire/ }).click();
  await card.getByLabel('PR arrivage').fill('0,2415');
  await card.getByLabel('PVP ERP TTC').fill('0,99');
  await expect(card.getByLabel('Coef cible 7GROS')).toHaveAttribute('placeholder', '1.8');
  await expect(card.getByLabel('Prix 7GROS', { exact: true })).toHaveValue('0,41');
  // Retour aux valeurs par défaut
  await go(page, 'parametres');
  await box.getByRole('button', { name: 'Valeurs par défaut' }).click();
  await expect(box.getByLabel('Coef JONAS cible 7GROS (PR → 7GROS)')).toHaveValue('');
});
