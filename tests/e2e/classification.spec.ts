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

test('rayon › famille › sous-famille : la fiche ne propose que les familles du rayon, puis les sous-familles de la famille', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  // Listes produit : arborescence (famille sous CONSERVATION, sous-famille sous la famille)
  await go(page, 'listes');
  const tree = page.getByRole('region', { name: 'Rayon › Famille › Sous-famille' });
  await tree.getByLabel('Rayon de l’arborescence').selectOption('CONSERVATION');
  await tree.getByLabel('Nouvelle famille pour CONSERVATION').fill('Boîtes hermétiques');
  await tree.getByRole('button', { name: 'Ajouter la famille' }).click();
  await expect(toast(page)).toContainText('Famille « Boîtes hermétiques » ajoutée au rayon CONSERVATION');
  await tree.getByLabel('Nouvelle sous-famille pour Boîtes hermétiques').fill('Boîtes verre');
  await tree.getByRole('button', { name: 'Ajouter la sous-famille' }).click();
  await tree.getByLabel('Rayon de l’arborescence').selectOption('CUISSON');
  await tree.getByLabel('Nouvelle famille pour CUISSON').fill('Poêles');
  await tree.getByRole('button', { name: 'Ajouter la famille' }).click();

  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Vue d’ensemble' }).click();
  await page.getByRole('button', { name: 'Modifier la fiche' }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Modifier la fiche CP-T001' });
  await dlg.locator('#pe-rayon').selectOption('CONSERVATION');
  const fam = dlg.locator('#pe-famille');
  await expect(fam.locator('option')).toContainText(['Boîtes hermétiques']);
  await expect(fam.locator('option', { hasText: 'Poêles' })).toHaveCount(0);
  await fam.selectOption('Boîtes hermétiques');
  await expect(dlg.locator('#pe-sousFamille option', { hasText: 'Boîtes verre' })).toHaveCount(1);
  await dlg.locator('#pe-sousFamille').selectOption('Boîtes verre');
  // Autre rayon : seules ses familles ; famille et sous-famille remises à « À classer »
  await dlg.locator('#pe-rayon').selectOption('CUISSON');
  await expect(dlg.locator('#pe-famille')).toHaveValue('');
  await expect(dlg.locator('#pe-famille option', { hasText: 'Poêles' })).toHaveCount(1);
  await expect(dlg.locator('#pe-famille option', { hasText: 'Boîtes hermétiques' })).toHaveCount(0);
  await expect(dlg.locator('#pe-sousFamille')).toHaveValue('');
  await dlg.locator('#pe-rayon').selectOption('CONSERVATION');
  await dlg.locator('#pe-famille').selectOption('Boîtes hermétiques');
  await dlg.locator('#pe-sousFamille').selectOption('Boîtes verre');
  await dlg.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('enregistr');

  // Catalogue : filtre Rayon puis Famille puis Sous-famille
  await go(page, 'produits');
  await page.getByRole('button', { name: /^Rayon/ }).click();
  await page.getByRole('option', { name: 'CONSERVATION', exact: true }).click();
  await page.getByRole('button', { name: /^Famille/ }).click();
  await page.getByRole('option', { name: 'Boîtes hermétiques', exact: true }).click();
  await page.getByRole('button', { name: /^Sous-famille/ }).click();
  await page.getByRole('option', { name: 'Boîtes verre', exact: true }).click();
  await expect(page.locator('main')).toContainText('CP-T001');
});
