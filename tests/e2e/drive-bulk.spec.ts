// Listes de produits › sélection › « Rechercher die cut, pack, photos, docs » : une recherche Google Drive (simulée) pour tous
// les produits cochés, résultats produit par produit, import groupé (mêmes règles que la recherche d'un produit)
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import type { Page } from '@playwright/test';

const GIS = `window.google = { accounts: { oauth2: { initTokenClient: (c) => ({ requestAccessToken: () => setTimeout(() => c.callback({ access_token: 'tok-test' }), 10) }) } } };`;

/** Drive simulé : fichiers au nom de CP-T001 ; rien pour les autres. delay : temps de réponse d'une recherche */
async function mockDrive(page: Page, delay = 0) {
  const queries: string[] = [];
  await page.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS }));
  await page.route('https://www.googleapis.com/drive/v3/files**', async (r) => {
    const url = new URL(r.request().url());
    expect(r.request().headers()['authorization']).toBe('Bearer tok-test');
    if (url.searchParams.get('alt') === 'media')
      return url.pathname.endsWith('/b3')
        ? r.fulfill({ contentType: 'image/jpeg', body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) })
        : r.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4 test' });
    const q = url.searchParams.get('q') ?? '';
    queries.push(q);
    if (delay) await new Promise((res) => setTimeout(res, delay));
    const files = q.includes("name contains 'CP-T001'")
      ? [
          { id: 'b1', name: 'CP-T001 die cut 2025.pdf', mimeType: 'application/pdf', size: '1200', webViewLink: 'https://drive.google.com/b1' },
          { id: 'b2', name: 'CP-T001 ancien pack.ai', mimeType: 'application/postscript', size: '5400' },
          { id: 'b3', name: 'CP-T001.jpg', mimeType: 'image/jpeg', size: '2400' },
          { id: 'b4', name: 'CP-T001 MSDS.pdf', mimeType: 'application/pdf', size: '800' },
        ]
      : [];
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ files }) });
  });
  return queries;
}

async function connectDrive(page: Page) {
  await go(page, 'parametres');
  await page.getByLabel('Identifiant client Google').fill('123-abc.apps.googleusercontent.com');
  await page.getByRole('region', { name: 'Google Drive' }).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Google Drive connecté');
}

const packOf = (page: Page, id: string) =>
  page.evaluate((id) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const p = JSON.parse(localStorage.getItem(k)!).products.find((x: { id: string }) => x.id === id);
    return {
      files: (p.pack.files ?? []).map((f: { kind: string; name: string }) => `${f.kind}|${f.name}`).sort() as string[],
      photos: [p.photo, ...(p.photos ?? [])].filter(Boolean).length as number,
    };
  }, id);

test('Total – Produits : 2 produits cochés → une recherche, résultats par produit, import groupé', async ({ page }) => {
  await resetApp(page);
  await connectDrive(page);
  const queries = await mockDrive(page);
  await loginAs(page, 'David');
  await go(page, 'produits');
  const search = page.getByPlaceholder('Réf., désignation, EAN…');
  for (const ref of ['CP-T001', 'ORA-C006']) {
    await search.fill(ref);
    await page.getByLabel(`Sélectionner ${ref}`).first().check();
  }
  const bar = page.getByRole('region', { name: 'Produits sélectionnés' });
  await bar.getByRole('button', { name: 'Rechercher die cut, pack, photos, docs (2)' }).click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants de la sélection' });
  await expect(dlg.getByRole('status')).toHaveText('2 produit(s) à chercher');
  await dlg.getByRole('button', { name: 'Rechercher dans Google Drive' }).click();
  // Les deux produits cherchés (réf. et EAN), résultats groupés par produit
  await expect(dlg.getByRole('status')).toHaveText('4 fichier(s) trouvé(s) pour 1 produit(s) · 4 à importer');
  expect(queries.some((q) => q.includes("name contains 'CP-T001'"))).toBe(true);
  expect(queries.some((q) => q.includes("name contains 'ORA-C006'"))).toBe(true);
  const cp = dlg.getByRole('region', { name: 'Fichiers de CP-T001' });
  await expect(cp.getByLabel('Type de CP-T001 die cut 2025.pdf')).toHaveValue('diecut');
  await expect(cp.getByLabel('Type de CP-T001 ancien pack.ai')).toHaveValue('oldpack');
  await expect(cp.getByLabel('Type de CP-T001.jpg')).toHaveValue('photo');
  await expect(cp.getByLabel('Type de CP-T001 MSDS.pdf')).toHaveValue('fds');
  await expect(cp).toContainText('photo principale');
  await expect(dlg).toContainText('Rien trouvé dans Google Drive pour : ORA-C006');
  // On ne garde pas l'ancien pack ; « tout importer » du produit se décoche
  await cp.getByLabel('Importer CP-T001 ancien pack.ai').uncheck();
  await expect(cp.getByLabel('Tout importer pour CP-T001')).not.toBeChecked();
  await dlg.getByRole('button', { name: 'Importer (3)' }).click();
  await expect(toast(page)).toContainText('3 fichier(s) ajouté(s) depuis Google Drive pour 1 produit(s) dont 1 photo(s)');
  await expect(dlg).toHaveCount(0);
  const cpPack = await packOf(page, 'CP-T001');
  expect(cpPack.files).toEqual(['diecut|CP-T001 die cut 2025.pdf', 'quality|CP-T001 MSDS.pdf']);
  expect(cpPack.photos).toBeGreaterThan(0);
  expect((await packOf(page, 'ORA-C006')).files.some((f) => f.includes('CP-T001'))).toBe(false);
});

test('Développement (designer) : seuls ses produits sont cherchés ; les autres de la sélection sont signalés', async ({ page }) => {
  await resetApp(page);
  await connectDrive(page);
  const queries = await mockDrive(page);
  // CP-T001 : pack d'ABIR ; ORA-C006 : pack de ROLAND
  await loginAs(page, 'ABIR');
  await go(page, 'design');
  // Toute l'équipe : les packs d'ABIR et ceux de ROLAND
  await page.getByRole('button', { name: /^Toute l’équipe/ }).click();
  const search = page.getByPlaceholder('Réf., produit, fournisseur, marque…');
  for (const ref of ['CP-T001', 'ORA-C006']) {
    await search.fill(ref);
    await page.getByLabel(`Sélectionner ${ref}`).first().check();
  }
  await search.fill('');
  const bulk = page.locator('.pk-bulk');
  await expect(bulk).toContainText('2 sélectionnés');
  await bulk.getByRole('button', { name: 'Rechercher die cut, pack, photos, docs (1)' }).click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants de la sélection' });
  await expect(dlg).toContainText('1 produit(s) de la sélection ignoré(s) : pas de droit d’import pour ces produits.');
  await dlg.getByRole('button', { name: 'Rechercher dans Google Drive' }).click();
  await expect(dlg.getByRole('region', { name: 'Fichiers de CP-T001' })).toBeVisible();
  expect(queries.some((q) => q.includes("name contains 'ORA-C006'"))).toBe(false);
});

test('fiche proforma : produits cochés → bouton de recherche groupée ; Arrêter interrompt la recherche', async ({ page }) => {
  await resetApp(page);
  await connectDrive(page);
  // Recherches lentes : on arrête avant la fin
  const queries = await mockDrive(page, 700);
  await loginAs(page, 'David');
  await go(page, 'proformas/PF-2026-0131');
  await page.getByLabel('Tout sélectionner').check();
  const bulk = page.locator('.pfp-bulk');
  await bulk.getByRole('button', { name: /^Rechercher die cut, pack, photos, docs \(\d+\)$/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants de la sélection' });
  await dlg.getByRole('button', { name: 'Rechercher dans Google Drive' }).click();
  await expect(dlg.getByRole('status')).toContainText('Recherche : 0 / 2');
  await dlg.getByRole('button', { name: 'Arrêter' }).click();
  // Les recherches déjà lancées se terminent, aucune autre ne part
  await expect(dlg.getByRole('button', { name: /^Importer/ })).toBeVisible({ timeout: 10_000 });
  const n = queries.length;
  await page.waitForTimeout(1500);
  expect(queries.length).toBe(n);
});

test('sans Google Drive connecté : message, recherche impossible', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas/PF-2026-0131');
  await page.getByLabel('Tout sélectionner').check();
  await page
    .locator('.pfp-bulk')
    .getByRole('button', { name: /^Rechercher die cut, pack, photos, docs/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants de la sélection' });
  await expect(dlg).toContainText('Google Drive n’est pas encore connecté');
  await expect(dlg.getByRole('button', { name: 'Rechercher dans Google Drive' })).toBeDisabled();
});
