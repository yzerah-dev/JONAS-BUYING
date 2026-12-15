// Conteneur : n° de conteneur + plomb, BL / Packing List / Facture / Telex release à déposer (4 ronds), recherche mails & Drive
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('détail du conteneur : saisir le n° de conteneur et déposer BL, Packing List et Facture', async ({ page }) => {
  await resetApp(page);
  await go(page, 'conteneurs?c=PLAN-031');
  const num = page.getByLabel('N° de conteneur');
  await num.fill('mscu12');
  await expect(page.locator('.ctp')).toContainText('4 lettres + 7 chiffres');
  await num.fill('MSCU1234567');
  await page.getByLabel('Plomb (scellé)').fill('sl400999');
  await page.locator('.ctp').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Conteneur MSCU1234567 enregistré');
  await expect(
    page
      .locator('.card')
      .filter({ has: page.locator('.ctp') })
      .first(),
  ).toContainText('MSCU1234567');

  for (const [doc, name] of [
    ['BL', 'BL.pdf'],
    ['Packing List', 'Packing List.xlsx'],
    ['Facture', 'Invoice.pdf'],
    ['Telex release', 'Telex Release.pdf'],
  ]) {
    await page
      .locator('.ctp-round', { hasText: doc })
      .locator('input[type=file]')
      .setInputFiles({ name: `${name}`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(toast(page)).toContainText(`${doc} déposé`);
  }
  await expect(page.locator('.ctp-round.done')).toHaveCount(4);
  await expect(page.locator('.ctp-round', { hasText: 'Facture' }).getByRole('button', { name: 'Télécharger Facture' })).toBeVisible();
  await expect(page.locator('.ctp-round', { hasText: 'Telex release' }).getByRole('button', { name: 'Télécharger Telex release' })).toBeVisible();

  // Recherche des documents dans les mails et le Drive (démo : connexion Google non configurée)
  await page.getByRole('button', { name: 'Rechercher docs (mails & Drive)' }).click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les documents du conteneur' });
  await expect(dlg).toContainText('MSCU1234567');
  await expect(dlg).toContainText(/connexion Google|Lancer la recherche/);
  await dlg.getByRole('button', { name: 'Fermer' }).first().click();
  await expect(dlg).toHaveCount(0);
});

test('acheteur : peut déposer les documents du conteneur (BL, Telex release…)', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'conteneurs?c=PLAN-031');
  await page
    .locator('.ctp-round', { hasText: 'Telex release' })
    .locator('input[type=file]')
    .setInputFiles({ name: 'Telex.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await expect(toast(page)).toContainText('Telex release déposé');
  await expect(page.locator('.ctp-round.done')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Rechercher docs (mails & Drive)' })).toBeVisible();
});
