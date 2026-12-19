// Lot 7 : écran de contrôle avant signature, nouvelle commande sans fournisseur présélectionné et récapitulatif
import { expect, go, loginAs, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

test('contrôle avant signature : écart ligne par ligne, « Signer » désactivé, forçage par la Direction avec motif', async ({ page }) => {
  await resetApp(page);
  // PF-2026-0146 à signer : lignes lues sur le fichier, puis 24 pièces de plus sur la commande
  await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const pf = s.proformas.find((p: { id: string }) => p.id === 'PF-2026-0146');
    const file = pf.lines.map((l: object) => ({ ...l }));
    pf.versions = pf.versions.map((v: { status: string }) => (v.status === 'a_signer' ? { ...v, lines: file } : v));
    pf.lines[0].qty += 24;
    localStorage.setItem(key, JSON.stringify(s));
  }, STORAGE_KEY);
  // Pilote : peut ouvrir l'écran de contrôle, mais pas forcer
  await setUser(page, 'yzerah', 'proformas/PF-2026-0146');
  await page
    .locator('.page-head')
    .getByRole('button', { name: /^Signer · 1 contrôle\(s\) bloquant\(s\)/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Signer PF-2026-0146' });
  await expect(dlg.getByRole('region', { name: 'Contrôles avant signature' })).toContainText('Bloquant 1 écart(s) entre les lignes et le fichier de la PI');
  await expect(dlg.getByRole('region', { name: 'Comparaison fichier et commande' }).locator('tr.sg-diff')).toHaveCount(1);
  await expect(dlg.getByRole('button', { name: 'Signer et tamponner' })).toHaveCount(0);
  await expect(dlg).toContainText('Seule la Direction peut forcer la signature');
  await expect(dlg.locator('#sg-force')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Fermer' }).click();

  // Direction : force avec un motif, noté dans l'historique de la commande
  await setUser(page, 'direction', 'proformas/PF-2026-0146');
  await page
    .locator('.page-head')
    .getByRole('button', { name: /^Signer/ })
    .click();
  await expect(dlg.getByRole('button', { name: 'Forcer la signature' })).toBeDisabled();
  await dlg.locator('#sg-force').fill('Accord téléphonique de l’usine, v2 du fichier à venir');
  await dlg.getByRole('button', { name: 'Forcer la signature' }).click();
  await expect(toast(page)).toContainText('PF-2026-0146 signée (signature forcée, motif noté au journal)');
  const hist = await page.evaluate(
    (key) =>
      JSON.parse(localStorage.getItem(key)!)
        .proformas.find((p: { id: string }) => p.id === 'PF-2026-0146')
        .history.map((h: { text: string }) => h.text) as string[],
    STORAGE_KEY,
  );
  expect(hist.some((h) => h.includes('Signature FORCÉE par la Direction') && h.includes('Accord téléphonique'))).toBe(true);
});

test('nouvelle commande : aucun fournisseur présélectionné, puis récapitulatif à confirmer avant de la passer', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas');
  await page.getByRole('button', { name: 'Nouvelle commande' }).click();
  const dlg = page.getByRole('dialog');
  await expect(page.locator('#np-sup')).toHaveValue('');
  await page.locator('#np-title').fill('Tasses');
  await dlg.getByRole('button', { name: 'Passer la commande' }).click();
  await expect(toast(page)).toContainText('Choisissez le fournisseur de la commande');
  await page.locator('#np-sup').fill('tide');
  await page.getByRole('option', { name: /Xiamen Tide Living/ }).click();
  await page.locator('#ln-prod-0').click();
  await page.getByRole('option').nth(1).click();
  await dlg.getByLabel('Quantité 1').fill('5000');
  await dlg.getByLabel('Prix unitaire 1').fill('2');
  await dlg.getByRole('button', { name: 'Passer la commande' }).click();
  const recap = dlg.getByRole('region', { name: 'Récapitulatif de la commande' });
  await expect(recap).toContainText('Xiamen Tide Living');
  await expect(recap).toContainText('1 ligne(s)');
  await expect(page).toHaveURL(/#\/proformas$/);
  await dlg.getByRole('button', { name: 'Confirmer et passer la commande' }).click();
  await expect(page).toHaveURL(/proformas\/PF-2026-0154$/);
});

test('lignes différentes du fichier : JONAS génère la PI depuis les lignes, la signature n’est plus bloquée', async ({ page }) => {
  await resetApp(page);
  await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    const pf = s.proformas.find((p: { id: string }) => p.id === 'PF-2026-0146');
    const file = pf.lines.map((l: object) => ({ ...l }));
    pf.versions = pf.versions.map((v: { status: string }) => (v.status === 'a_signer' ? { ...v, lines: file } : v));
    pf.lines[0].qty += 24;
    localStorage.setItem(key, JSON.stringify(s));
  }, STORAGE_KEY);
  await setUser(page, 'yzerah', 'proformas/PF-2026-0146');
  const banner = page.getByRole('region', { name: 'Écarts entre les lignes et le fichier de la PI' });
  await banner.getByRole('button', { name: 'Générer la PI depuis les lignes' }).click();
  await expect(toast(page)).toContainText('générée depuis les lignes');
  await expect(banner).toHaveCount(0);
  const versions = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).proformas.find((p: { id: string }) => p.id === 'PF-2026-0146').versions as { version: number; status: string; generated?: object }[],
    STORAGE_KEY,
  );
  expect(versions.at(-2)!.status).toBe('refusee');
  expect(versions.at(-1)).toMatchObject({ status: 'a_signer', generated: { by: 'Yoni Zerah' } });
  await page
    .locator('.page-head')
    .getByRole('button', { name: /^Signer/ })
    .click();
  await expect(page.getByRole('dialog', { name: 'Signer PF-2026-0146' }).getByRole('button', { name: 'Signer et tamponner' })).toBeVisible();
});
