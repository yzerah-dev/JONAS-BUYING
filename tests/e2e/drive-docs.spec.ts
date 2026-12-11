// Fiche produit › « Rechercher docs existants » : Google Drive (simulé) — recherche par réf. / EAN, die cut reconnu, import dans le pack
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import type { Page } from '@playwright/test';

const shares: string[] = [];
const GIS = `window.google = { accounts: { oauth2: { initTokenClient: (c) => ({ requestAccessToken: () => setTimeout(() => c.callback({ access_token: 'tok-test' }), 10) }) } } };`;

async function mockDrive(page: Page) {
  const queries: string[] = [];

  await page.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS }));
  await page.route('https://www.googleapis.com/drive/v3/files**', async (r) => {
    const url = new URL(r.request().url());
    expect(r.request().headers()['authorization']).toBe('Bearer tok-test');
    if (r.request().method() === 'POST' && url.pathname.endsWith('/permissions')) {
      shares.push(`${url.pathname.split('/')[4]}:${JSON.stringify(r.request().postDataJSON())}`);
      return r.fulfill({ contentType: 'application/json', body: '{"id":"perm"}' });
    }
    if (url.searchParams.get('alt') === 'media')
      return url.pathname.endsWith('/f5')
        ? r.fulfill({ contentType: 'image/jpeg', body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) })
        : r.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4 test' });
    const q = url.searchParams.get('q') ?? '';
    queries.push(q);
    const files = q.includes("name contains 'CP-T001'")
      ? [
          { id: 'f1', name: 'CP-T001 die cut.pdf', mimeType: 'application/pdf', size: '1200', modifiedTime: '2025-03-01T10:00:00Z', webViewLink: 'https://drive.google.com/f1' },
          { id: 'f2', name: 'CP-T001 pack V3.ai', mimeType: 'application/postscript', size: '5400', modifiedTime: '2025-02-01T10:00:00Z' },
          { id: 'f3', name: 'CP-T001 brief', mimeType: 'application/vnd.google-apps.document' },
          { id: 'f5', name: 'CP-T001.jpg', mimeType: 'image/jpeg', size: '2400' },
          { id: 'f6', name: 'CP-T001 MSDS 2026.pdf', mimeType: 'application/pdf', size: '800' },
          { id: 'f7', name: 'CP-T001 SGS test report EN71.pdf', mimeType: 'application/pdf', size: '800' },
          // Trop lourd : ajouté comme lien Google Drive, partagé avec l'équipe et le fournisseur
          { id: 'f8', name: 'CP-T001 dieline 25X10.ai', mimeType: 'application/postscript', size: '113400000' },
          { id: 'd1', name: 'CP-T001 archives', mimeType: 'application/vnd.google-apps.folder' },
        ]
      : q.includes("'d1' in parents")
        ? [{ id: 'f4', name: 'dieline old.pdf', mimeType: 'application/pdf', size: '900' }]
        : [];
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ files }) });
  });
  return queries;
}

test('Rechercher docs existants : fichiers Drive trouvés par réf., die cut / ancien pack, import dans le pack', async ({ page }) => {
  await resetApp(page);
  // Identifiant client Google enregistré par le pilote
  await go(page, 'parametres');
  await page.getByLabel('Identifiant client Google').fill('123-abc.apps.googleusercontent.com');
  await page.getByRole('region', { name: 'Google Drive' }).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Google Drive connecté');

  const queries = await mockDrive(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Rechercher docs existants' }).click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants' });
  await dlg.getByRole('button', { name: 'Rechercher dans Google Drive' }).click();
  const list = dlg.getByRole('table', { name: 'Fichiers trouvés dans Google Drive' });
  await expect(list).toContainText('CP-T001 die cut.pdf');
  await expect(list).toContainText('dossier CP-T001 archives');
  await expect(list).not.toContainText('CP-T001 brief'); // document Google natif ignoré
  expect(queries.some((q) => q.includes("name contains 'CP-T001'"))).toBe(true);
  expect(queries.some((q) => /name contains '\d{13}'/.test(q))).toBe(true); // EAN aussi
  // Classement proposé
  await expect(dlg.getByLabel('Type de CP-T001 die cut.pdf')).toHaveValue('diecut');
  await expect(dlg.getByLabel('Type de CP-T001 pack V3.ai')).toHaveValue('oldpack');
  await expect(dlg.getByLabel('Type de dieline old.pdf')).toHaveValue('diecut');
  await expect(dlg.getByLabel('Type de CP-T001.jpg')).toHaveValue('photo');
  await expect(dlg.getByLabel('Type de CP-T001 MSDS 2026.pdf')).toHaveValue('fds');
  await expect(dlg.getByLabel('Type de CP-T001 SGS test report EN71.pdf')).toHaveValue('test');
  // Types proposés ; ce fichier est importé comme pack
  await expect(dlg.getByLabel('Type de CP-T001 pack V3.ai').locator('option')).toHaveText([
    'Pack',
    'Die cut',
    'Ancien pack',
    'Photo du produit',
    'FDS (fiche de sécurité)',
    'Certificat',
    'Rapport d’essai',
    'Document',
  ]);
  await dlg.getByLabel('Type de CP-T001 pack V3.ai').selectOption('pack');
  // On ne garde pas le vieux dieline
  await dlg.getByLabel('Importer dieline old.pdf').uncheck();
  await expect(dlg).toContainText('trop lourd : ajouté comme lien Google Drive');
  await expect(dlg.getByLabel('Importer CP-T001 dieline 25X10.ai')).toBeChecked();
  await dlg.getByRole('button', { name: 'Importer (6)' }).click();
  await expect(toast(page)).toContainText('6 fichier(s) ajouté(s) depuis Google Drive pour CP-T001 dont 1 photo(s) · 1 en lien Drive · accès donné à l’équipe JONAS');
  expect(shares.some((x) => x.startsWith('f8:') && x.includes('"type":"domain"') && x.includes('jonas-france.com'))).toBe(true);
  expect(shares.every((x) => x.startsWith('f8:'))).toBe(true);

  const files = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const p = JSON.parse(localStorage.getItem(k)!).products.find((p: { id: string }) => p.id === 'CP-T001');
    return { ...p.pack, photos: [p.photo, ...(p.photos ?? [])].filter(Boolean).length } as { files: { kind: string; name: string; docType?: string }[]; dieCut: string; photos: number };
  });
  expect(files.files.map((f) => [f.kind, f.name, f.docType ?? '']).sort()).toEqual([
    ['diecut', 'CP-T001 die cut.pdf', ''],
    ['diecut', 'CP-T001 dieline 25X10.ai', ''],
    ['pack', 'CP-T001 pack V3.ai', ''],
    ['quality', 'CP-T001 MSDS 2026.pdf', 'MSDS (fiche de sécurité)'],
    ['quality', 'CP-T001 SGS test report EN71.pdf', 'Rapport de test'],
  ]);
  expect(files.photos).toBeGreaterThan(0);
  expect(files.dieCut).toBe('received');
});

test('sans identifiant Google : message pour le pilote ; bouton pour le designer du pack seulement', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Rechercher docs existants' }).click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants' });
  await expect(dlg).toContainText('Google Drive n’est pas encore connecté');
  await expect(dlg.getByRole('button', { name: 'Rechercher dans Google Drive' })).toBeDisabled();
  await dlg.getByRole('button', { name: 'Fermer' }).last().click();
  // Vue designer : le designer du pack a le bouton (page Développement, onglet Fichiers, et fiche produit) ; un autre designer non
  const designer = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return (JSON.parse(localStorage.getItem(k)!).products as { id: string; pack: { designer: string } }[]).find((p) => p.id === 'CP-T001')!.pack.designer;
  });
  const other = ['ABIR', 'ALEX PANDA', 'ROLAND'].find((d) => d !== designer)!;
  await loginAs(page, designer);
  await go(page, 'produits/CP-T001');
  await expect(page.getByRole('heading', { name: 'Fiche produit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rechercher docs existants' })).toBeVisible();
  await loginAs(page, other);
  await go(page, 'produits/CP-T001');
  await expect(page.getByRole('heading', { name: 'Fiche produit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rechercher docs existants' })).toHaveCount(0);
});
