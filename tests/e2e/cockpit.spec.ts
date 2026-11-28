// Page Performance (cockpit) : phrase de synthèse, compteurs, onglets métier, globe des flux
import { expect, resetApp, setUser, test } from './fixtures';

test('cockpit : logistique (globe, départs), achats, fournisseurs, développement', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'direction', 'performance');
  await expect(page.locator('main h1')).toContainText('conteneur');
  await expect(page.locator('main').getByLabel(/^En mer : /)).toBeVisible();
  await expect(page.getByRole('img', { name: /Globe : \d+ conteneur\(s\) en mer vers Le Havre/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Départs' }).locator('.ck-dep').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Prochain départ' })).toContainText('% plein');
  // À traiter : raccourci vers les proformas à signer
  await expect(page.getByLabel('À traiter').getByRole('link', { name: /proforma\(s\) à signer/ })).toBeVisible();

  await page.getByRole('button', { name: 'Achats' }).click();
  await expect(page.locator('main h1')).toContainText('signature');
  await expect(page.getByRole('img', { name: 'Achats par semaine' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Engagé par fournisseur' }).locator('.ck-bar')).not.toHaveCount(0);

  await page.getByRole('button', { name: 'Fournisseurs' }).click();
  await expect(page.locator('.ck-card').first()).toContainText('Packs validés');
  await expect(page.getByRole('region', { name: 'Départs prévus par fournisseur' }).locator('.ck-cell').first()).toBeVisible();

  await page.getByRole('button', { name: 'Développement' }).click();
  await expect(page.locator('main h1')).toContainText('pack');
  await expect(page.getByRole('region', { name: 'Charge des designers' })).toContainText('ABIR');
});

test('cockpit : un designer ne voit que l’onglet Développement', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'lea', 'performance');
  await expect(page.locator('.ck-tabs button')).toHaveCount(1);
  await expect(page.locator('.ck-tabs button')).toHaveText(/Développement/);
});
