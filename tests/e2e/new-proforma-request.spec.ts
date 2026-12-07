// Avant la signature : JONAS demande une nouvelle proforma (commande modifiée) ; e-mail + espace fournisseur ; le fournisseur la redépose
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, go, loginAs, resetApp, setUser, test, toast } from './fixtures';

async function pdf() {
  const doc = await PDFDocument.create();
  const p = doc.addPage([595, 842]);
  p.drawText('PROFORMA INVOICE NOVA v2', { x: 40, y: 790, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await doc.save());
}

test('demander une nouvelle proforma : e-mail avec bon de commande mis à jour, alerte fournisseur, redépôt', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas/PF-2026-0146');
  // Bouton visible dès l'ouverture de la proforma (en haut, et à côté de « Ajouter des produits »)
  await expect(page.getByRole('button', { name: 'Demander une nouvelle proforma' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Demander une nouvelle proforma' }).first().click();
  const form = page.getByRole('dialog', { name: 'Demander une nouvelle proforma' });
  await expect(form.getByRole('button', { name: 'Envoyer la demande au fournisseur' })).toBeDisabled();
  await form.getByPlaceholder(/2 produits ajoutés/).fill('Quantité CP-B110 passée à 80 000 pcs, PF-P014 ajouté');
  await form.getByRole('button', { name: 'Envoyer la demande au fournisseur' }).click();
  await expect(toast(page)).toContainText('Nouvelle proforma demandée');

  // Bandeau en haut de la proforma ; la version déposée ne peut plus être signée
  await expect(page.locator('.pv-asked')).toContainText('En attente du dépôt du fournisseur');
  await expect(page.locator('.pv-asked')).toContainText('Quantité CP-B110 passée à 80 000 pcs');
  await expect(page.getByRole('button', { name: 'Signer et tamponner' })).toHaveCount(0);

  // E-mail préparé (démo) : chinois + anglais, bon de commande mis à jour joint, lien vers la proforma du portail
  const card = page.locator('.mo-card', { hasText: 'Nova Beauty' });
  await expect(card).toContainText('lin@novabeauty.cn');
  await card.getByRole('button', { name: /Voir l’e-mail/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Aperçu de l’e-mail' });
  await expect(dlg.locator('h2')).toContainText('PF-2026-0146');
  await expect(dlg.locator('h2')).toContainText('please send a new proforma');
  await expect(dlg.locator('.mo-file').first()).toContainText('bon-de-commande-mis-a-jour.pdf');
  const frame = dlg.frameLocator('iframe');
  await expect(frame.locator('body')).toContainText('Quantité CP-B110 passée à 80 000 pcs');
  await expect(frame.getByRole('link', { name: /Upload the new proforma/ })).toHaveAttribute('href', /\/#\/portail\/proformas\?pf=PF-2026-0146/);
  await dlg.getByRole('button', { name: 'Fermer' }).click();

  // Historique de la proforma
  await page.getByRole('button', { name: /^Historique/ }).click();
  await expect(page.locator('main')).toContainText('Nouvelle proforma demandée au fournisseur');

  // Fournisseur : à lui de redéposer, consigne et bon de commande mis à jour
  await setUser(page, 'sup-nova', 'portail/proformas?pf=PF-2026-0146');
  await expect(page.locator('.pfl-stage').first()).toContainText('nouvelle proforma demandée');
  await expect(page.locator('.pv-asked')).toContainText('JONAS a modifié la commande');
  const [po] = await Promise.all([page.waitForEvent('download'), page.locator('.pv-asked').getByRole('button', { name: 'Bon de commande mis à jour' }).click()]);
  expect(po.suggestedFilename()).toMatch(/bon-de-commande-mis-a-jour\.pdf$/);
  await page.getByLabel('Déposer la proforma').setInputFiles({ name: 'PI-NOVA-v2.pdf', mimeType: 'application/pdf', buffer: await pdf() });
  const sans = page.getByRole('dialog').getByRole('button', { name: 'Déposer sans les lignes' });
  if (await sans.isVisible().catch(() => false)) await sans.click();
  await expect(toast(page)).toContainText('déposée');
  await expect(page.locator('.pv-asked')).toHaveCount(0);

  // JONAS : la nouvelle version est à signer
  await setUser(page, 'david', 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: /^Documents/ }).click();
  await expect(page.locator('.pv-asked')).toHaveCount(0);
  await expect(page.locator('.pv-row').first()).toContainText('PI-NOVA-v2.pdf');
});

test('proforma signée : pas de demande de nouvelle proforma ; designer : pas de bouton', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas/PF-2026-0148');
  await page.getByRole('button', { name: /^Documents/ }).click();
  await expect(page.getByRole('heading', { name: /Proforma PF-2026-0148/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Demander une nouvelle proforma' })).toHaveCount(0);
  await setUser(page, 'lea', 'proformas/PF-2026-0146');
  await expect(page.getByRole('button', { name: 'Demander une nouvelle proforma' })).toHaveCount(0);
});

test('nouvelle proforma demandée : JONAS dépose lui-même la proforma reçue et continue (signature)', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: 'Demander une nouvelle proforma' }).first().click();
  await page.getByPlaceholder(/2 produits ajoutés/).fill('Nouvelle PI par parfum');
  await page.getByRole('button', { name: 'Envoyer la demande au fournisseur' }).click();
  await page.locator('.pv-asked').getByRole('button', { name: 'Déposer la nouvelle proforma' }).click();
  await page.getByLabel('Déposer la proforma').setInputFiles({ name: 'PI-NOVA-v2.pdf', mimeType: 'application/pdf', buffer: await pdf() });
  const sans = page.getByRole('dialog').getByRole('button', { name: 'Déposer sans les lignes' });
  if (await sans.isVisible().catch(() => false)) await sans.click();
  await expect(toast(page)).toContainText('déposée');
  await expect(page.locator('.pv-asked')).toHaveCount(0);
  await expect(page.locator('.pv-row').first()).toContainText('PI-NOVA-v2.pdf');
  await expect(page.getByRole('button', { name: 'Signer et tamponner' }).first()).toBeVisible();
  await page.getByRole('button', { name: /^Historique/ }).click();
  await expect(page.locator('main')).toContainText('déposée par JONAS (reçue du fournisseur)');
});
