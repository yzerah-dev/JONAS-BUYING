import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('commande reprise sans PI : JONAS dépose la PI du fournisseur depuis l’en-tête, la voit, la signe', async ({ page }) => {
  await resetApp(page);
  const id = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    // Commande en production reprise du suivi : aucune PI déposée
    const pf = s.proformas.find((p: { status: string; split?: unknown }) => ['en_production', 'en_dev'].includes(p.status) && !p.split);
    pf.versions = [];
    pf.priceReview = undefined;
    localStorage.setItem(key, JSON.stringify(s));
    return pf.id as string;
  }, STORAGE_KEY);
  await setUser(page, 'yzerah', `proformas/${id}`);
  await go(page, `proformas/${id}`);
  await page.getByLabel(`Déposer la PI du fournisseur (${id})`).setInputFiles({ name: 'PI-POLIN.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 PI') });
  await expect(toast(page)).toContainText(`PI du fournisseur déposée sur ${id}`);
  await expect(page.getByRole('button', { name: 'Proforma fournisseur' }).first()).toBeVisible();
  await page.locator('.page-head, header, main').getByRole('button', { name: 'Signer', exact: true }).first().click();
  await page
    .getByRole('dialog', { name: `Signer ${id}` })
    .getByRole('button', { name: /Signer et tamponner/ })
    .click();
  await expect(toast(page)).toContainText(`${id} signée et tamponnée`);
  await expect(page.getByRole('button', { name: 'Proforma signée' })).toBeVisible();
  // L'original du fournisseur reste consultable à côté de la version signée
  await expect(page.getByRole('button', { name: 'Proforma fournisseur' })).toBeVisible();
});
