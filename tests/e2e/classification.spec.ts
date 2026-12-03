// Classification produit : univers > rayon (base TCI) > famille > sous-famille, saison, gamme — fiche, filtres, listes, Excel
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('classification complète : saisie sur la fiche, filtres du catalogue, listes produit, export Excel', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Vue d’ensemble' }).click();
  await page.getByRole('button', { name: 'Modifier la fiche' }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Modifier la fiche CP-T001' });
  await expect(dlg).toContainText('Classification');
  await dlg.locator('#pe-univers').selectOption('Chaussures');
  // Rayons de la base TCI proposés
  await dlg.locator('#pe-rayon').selectOption('CHAUSSURE FEMME');
  await dlg.locator('#pe-famille').selectOption({ label: '➕ Autre… (nouvelle valeur)' });
  await dlg.locator('#pe-famille').fill('Tongs');
  await dlg.locator('#pe-sousFamille').selectOption({ label: '➕ Autre… (nouvelle valeur)' });
  await dlg.locator('#pe-sousFamille').fill('Tongs pailletées');
  await dlg.locator('#pe-saison').selectOption('Printemps-Été');
  await dlg.locator('#pe-gamme').selectOption('Cœur de gamme');
  await dlg.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('enregistr');

  // Fiche (onglet Infos) : les valeurs s'affichent
  await page.getByRole('button', { name: 'Informations produit' }).first().click();
  for (const v of ['Chaussures', 'CHAUSSURE FEMME', 'Tongs pailletées', 'Printemps-Été', 'Cœur de gamme']) await expect(page.locator('main')).toContainText(v);

  // Catalogue : filtres Univers / Famille / Saison / Gamme
  await go(page, 'produits');
  await page.getByRole('button', { name: /^Famille/ }).click();
  await page.getByRole('option', { name: 'Tongs', exact: true }).click();
  await expect(page.locator('main')).toContainText('CP-T001');
  await expect(page.locator('main')).not.toContainText('JO-J201');

  // Listes produit : nouvelles listes, valeur « Tongs » ajoutée
  await go(page, 'listes');
  for (const l of ['Univers', 'Familles', 'Sous-familles', 'Saisons', 'Gammes']) await expect(page.locator('main')).toContainText(l);
  await expect(page.locator('main')).toContainText('Tongs');

  // Export Excel des fiches : colonnes de classification
  await go(page, 'produits');
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: /Exporter/ })
      .first()
      .click(),
  ]);
  const wb = XLSX.read(readFileSync(await dl.path()));
  const rows = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[wb.SheetNames[0]]);
  const row = rows.find((r) => Object.values(r).includes('CP-T001'))!;
  expect(row).toMatchObject({ Univers: 'Chaussures', Famille: 'Tongs', 'Sous-famille': 'Tongs pailletées', Saison: 'Printemps-Été', Gamme: 'Cœur de gamme' });
});
