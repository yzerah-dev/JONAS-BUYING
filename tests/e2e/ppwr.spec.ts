// Onglet PPWR de la fiche produit (règlement UE 2025/40) et visualisation des pièces jointes
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

const tab = (page: import('@playwright/test').Page, name: string | RegExp) => page.locator('.tabs').getByRole('button', { name });

test('PPWR : rôle, composants, substances, check-list par échéance, documents, persistance, droits', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await tab(page, 'Conformité').click();
  const checklist = page.getByRole('region', { name: 'Check-list de conformité' });
  const row = (label: string | RegExp) => checklist.locator('.ppwr-row').filter({ hasText: label });

  // Rôle de JONAS
  await page.getByRole('radio', { name: /Fabricant/ }).click();
  await expect(toast(page)).toContainText('rôle : Fabricant');
  await expect(row('Rôle de JONAS défini')).toContainText('Conforme');

  // PFAS : non concerné sans contact alimentaire
  await expect(row('PFAS')).toContainText('Non concerné');
  await page.getByLabel('Emballage en contact avec des aliments').check();
  await expect(row('PFAS')).toContainText('À faire');

  // Composants : film plastique PEBD sous l'objectif de contenu recyclé (contact alimentaire, autre que PET : 10 %)
  await page.getByRole('button', { name: 'Film plastique' }).click();
  await page.getByLabel('Poids 1').fill('6,5');
  await page.getByLabel('Poids 1').press('Enter');
  await page.getByLabel('Recyclé 1').fill('5');
  await page.getByLabel('Recyclé 1').press('Enter');
  await expect(page.getByText('objectif 2030 : 10 %')).toBeVisible();
  await expect(row('Contenu recyclé minimum')).toContainText('Non conforme');
  await page.getByLabel('Recyclé 1').fill('12');
  await page.getByLabel('Recyclé 1').press('Enter');
  await expect(row('Contenu recyclé minimum')).toContainText('Conforme');
  await page.getByLabel('Classe 1').selectOption('E');
  await expect(row('Recyclable : classe A, B ou C')).toContainText('Non conforme');
  await page.getByLabel('Classe 1').selectOption('B');
  await expect(row('Recyclable : classe A, B ou C')).toContainText('Conforme');
  await expect(row('Composants d’emballage décrits')).toContainText('Conforme');
  await expect(page.getByLabel('Poids par matériau')).toContainText('6,5 g');

  // Métaux lourds au-dessus de 100 mg/kg : non conforme
  await page.getByLabel('Métaux lourds mesurés').fill('150');
  await page.getByLabel('Métaux lourds mesurés').press('Enter');
  await expect(row('Métaux lourds')).toContainText('Non conforme');
  await expect(page.locator('.ppwr-hero h2')).toContainText('1 point non conforme');
  await page.getByLabel('Métaux lourds mesurés').fill('40');
  await page.getByLabel('Métaux lourds mesurés').press('Enter');
  await expect(row('Métaux lourds')).toContainText('Conforme');

  // Producteur REP (commun) + marquage
  await page.getByLabel('Identifiant unique (UID) emballages').fill('FR123456_01ABCD');
  await page.getByLabel('Identifiant unique (UID) emballages').press('Enter');
  await page.getByLabel('Éco-organisme emballages').fill('Citeo');
  await page.getByLabel('Éco-organisme emballages').press('Enter');
  await expect(row('Producteur enregistré')).toContainText('Conforme');
  await page.getByLabel('Logo Triman').check();
  await page.getByLabel('Info-tri (consigne de tri)').check();
  await expect(row('Logo Triman et Info-tri')).toContainText('Conforme');
  await page.getByLabel('Taux d’espace vide').fill('62');
  await page.getByLabel('Taux d’espace vide').press('Enter');
  await expect(row('Taux d’espace vide')).toContainText('Non conforme');

  // Document : joint, visible à l'écran sans téléchargement
  await page.getByLabel('Type de document PPWR').selectOption('Déclaration UE de conformité');
  await page.getByLabel('Fichier PPWR').setInputFiles({ name: 'DoC-CP-T001.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await expect(toast(page)).toContainText('Déclaration UE de conformité');
  await expect(row('Déclaration UE de conformité')).toContainText('Conforme');
  await page.getByRole('button', { name: 'Voir DoC-CP-T001.pdf' }).click();
  await expect(page.getByRole('dialog').locator('iframe')).toBeVisible();
  await page.getByRole('dialog').getByLabel('Fermer').click();

  // Export du dossier
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter le dossier PPWR' }).click();
  expect((await dl).suggestedFilename()).toBe('CP-T001_PPWR.xlsx');

  // Persistance
  await page.reload();
  await tab(page, 'Conformité').click();
  await expect(page.getByLabel('Recyclé 1')).toHaveValue('12');
  await expect(page.getByLabel('Identifiant unique (UID) emballages')).toHaveValue('FR123456_01ABCD');
  await expect(row('Déclaration UE de conformité')).toContainText('Conforme');

  // La pièce jointe PPWR apparaît aussi dans « Documents & Historique »
  await tab(page, 'Documents & Historique').click();
  await expect(page.locator('.docs-list')).toContainText('DoC-CP-T001.pdf');

  // Designer : lecture seule
  await loginAs(page, 'ABIR');
  await go(page, 'produits/CP-T001');
  await tab(page, 'Conformité').click();
  await expect(page.getByLabel('Recyclé 1')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Film plastique' })).toHaveCount(0);
});

test('Documents & Historique : vraies pièces jointes, visualisées sans téléchargement', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await tab(page, 'Documents & Historique').click();
  const docs = page.locator('.docs-list');
  await expect(docs).toContainText('Proformas');
  await expect(docs).not.toContainText('Fiche technique.pdf');
  await docs
    .getByRole('button', { name: /^Voir PF-/ })
    .first()
    .click();
  await expect(page.getByRole('dialog').locator('iframe')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Télécharger' })).toBeVisible();
});
