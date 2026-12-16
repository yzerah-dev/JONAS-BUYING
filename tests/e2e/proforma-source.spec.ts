import { expect, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('proforma reprise sans fichier : joindre la proforma du fournisseur (fichier source), visible dans Documents et en-tête', async ({ page }) => {
  await resetApp(page);
  // Proforma « importée » sans fichier : pas de version déposée
  const id = await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const pf = s.proformas.find((p: { versions?: unknown[]; status: string }) => !p.versions?.length && p.status !== 'a_signer');
    return pf.id as string;
  }, STORAGE_KEY);
  await setUser(page, 'yzerah', `proformas/${id}`);
  await go(page, `proformas/${id}`);
  await page.getByRole('button', { name: /^Documents/ }).click();
  const box = page.getByRole('region', { name: 'Proforma du fournisseur (fichier source)' });
  await expect(box).toContainText('Aucun fichier source');
  await box.getByLabel('Joindre la proforma du fournisseur').setInputFiles({ name: 'PI-WY262045.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await expect(toast(page)).toContainText('Proforma du fournisseur jointe : PI-WY262045.pdf');
  await expect(box).toContainText('PI-WY262045.pdf');
  await expect(page.getByRole('button', { name: 'Proforma fournisseur' }).first()).toBeVisible();
  await expect(box.getByRole('button', { name: 'Rechercher dans mails & Drive' })).toBeVisible();
});
