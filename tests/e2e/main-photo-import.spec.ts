// Photo principale choisie automatiquement à l'import (Google Drive « Rechercher docs existants » et import de photos en lot),
// d'après le nom du fichier : « RÉF$all » (tous les coloris), sinon « RÉF » sans suffixe ; « RÉF$1 », « RÉF$2 »… restent secondaires.
import type { Page } from '@playwright/test';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { isAllowed, load, reducer } from '../../src/data/store';
import { mainPhotoRank, matchPhotoFiles, pickMainPhoto } from '../../src/lib/productPhotos';

const P = { ref: '34039', ean: '3303210938192', supplierRef: 'BM-60' };

test('règle : nom du fichier → photo principale', () => {
  const rank = (n: string) => mainPhotoRank(n, P);
  expect(rank('34039$all.jpg')).toBe(2);
  expect(rank('34039 ALL.png')).toBe(2);
  expect(rank('34039_all.jpeg')).toBe(2);
  expect(rank('34039.jpg')).toBe(1);
  expect(rank('3303210938192.jpg')).toBe(1);
  expect(rank('BM-60.webp')).toBe(1);
  for (const n of ['34039$1.jpg', '34039$9.jpg', '34039 BATH MAT.jpg', '34039 34039 PVC bath mat shipping mark.jpg', '340391.jpg', 'all.jpg', 'photo.jpg']) expect(rank(n), n).toBe(0);
  // « $all » passe devant la photo sans suffixe, quel que soit l'ordre ; rien à choisir sans nom adapté
  expect(pickMainPhoto(['34039$1.jpg', '34039.jpg', '34039$all.jpg', '34039$2.jpg'], (x) => x, P)).toBe('34039$all.jpg');
  expect(pickMainPhoto(['34039$1.jpg', '34039.jpg'], (x) => x, P)).toBe('34039.jpg');
  expect(pickMainPhoto(['34039$1.jpg', '34039$2.jpg'], (x) => x, P)).toBeUndefined();
  // Import en lot : les noms « RÉF$n » / « RÉF$all » sont reconnus
  const f = (name: string) => new File([new Uint8Array(10)], name, { type: 'image/jpeg' });
  const m = matchPhotoFiles([f('34039$all.jpg'), f('34039$1.jpg'), f('34039.jpg')], [{ id: '34039', ...P } as never]);
  expect(m.map((x) => [x.file.name, (x.product as { ref?: string } | undefined)?.ref])).toEqual([
    ['34039.jpg', '34039'],
    ['34039$1.jpg', '34039'],
    ['34039$all.jpg', '34039'],
  ]);
});

test('store : la photo désignée devient la principale (même si le produit en avait une) ; elle doit faire partie de l’import', () => {
  const s0 = load();
  const p = s0.products.find((x) => x.id === 'CP-T001')!;
  const s = { ...s0, products: s0.products.map((x) => (x.id === p.id ? { ...x, photo: { fileId: 'old-main', mime: 'image/jpeg' }, photos: undefined } : x)) };
  const photos = [
    { fileId: 'n1', mime: 'image/jpeg' },
    { fileId: 'n-all', mime: 'image/jpeg' },
  ];
  const a = { type: 'addProductPhotos' as const, items: [{ productId: p.id, photos, main: 'n-all' }] };
  expect(isAllowed(s, a)).toBe(true);
  const after = reducer(s, a).products.find((x) => x.id === p.id)!;
  expect([after.photo?.fileId, ...(after.photos ?? []).filter((x) => !x.kind).map((x) => x.fileId)]).toEqual(['n-all', 'old-main', 'n1']);
  // Sans photo désignée : la principale ne change pas
  const keep = reducer(s, { type: 'addProductPhotos', items: [{ productId: p.id, photos }] }).products.find((x) => x.id === p.id)!;
  expect(keep.photo?.fileId).toBe('old-main');
  // Photo désignée absente de l'import : refusé
  expect(isAllowed(s, { type: 'addProductPhotos', items: [{ productId: p.id, photos, main: 'autre' }] })).toBe(false);
});

const GIS = `window.google = { accounts: { oauth2: { initTokenClient: (c) => ({ requestAccessToken: () => setTimeout(() => c.callback({ access_token: 'tok-test' }), 10) }) } } };`;
async function mockDrive(page: Page) {
  await page.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS }));
  await page.route('https://www.googleapis.com/drive/v3/files**', async (r) => {
    const url = new URL(r.request().url());
    if (url.searchParams.get('alt') === 'media') return r.fulfill({ contentType: 'image/jpeg', body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
    const q = url.searchParams.get('q') ?? '';
    const files = q.includes("name contains 'CP-T001'")
      ? [
          { id: 'p1', name: 'CP-T001$1.jpg', mimeType: 'image/jpeg', size: '2400' },
          { id: 'p2', name: 'CP-T001$all.jpg', mimeType: 'image/jpeg', size: '2400' },
          { id: 'p3', name: 'CP-T001.jpg', mimeType: 'image/jpeg', size: '2400' },
        ]
      : [];
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ files }) });
  });
}
const mainPhotoId = (page: Page, id: string) =>
  page.evaluate((id) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return (JSON.parse(localStorage.getItem(k)!).products as { id: string; photo?: { fileId: string } }[]).find((x) => x.id === id)!.photo?.fileId ?? '';
  }, id);

test('Google Drive : la photo « RÉF$all » est annoncée puis devient la principale à l’import', async ({ page }) => {
  await resetApp(page);
  await go(page, 'parametres');
  await page.getByLabel('Identifiant client Google').fill('123-abc.apps.googleusercontent.com');
  await page.getByRole('region', { name: 'Google Drive' }).getByRole('button', { name: 'Enregistrer' }).click();
  await mockDrive(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Rechercher docs existants' }).click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants' });
  await dlg.getByRole('button', { name: 'Rechercher dans Google Drive' }).click();
  const list = dlg.getByRole('table', { name: 'Fichiers trouvés dans Google Drive' });
  await expect(list.getByRole('row').filter({ hasText: 'CP-T001$all.jpg' })).toContainText('photo principale');
  await expect(list.getByRole('row').filter({ hasText: 'photo principale' })).toHaveCount(1);
  // Sans « $all » cochée : la photo sans suffixe est annoncée à sa place
  await dlg.getByLabel('Importer CP-T001$all.jpg').uncheck();
  await expect(list.getByRole('row').filter({ hasText: 'photo principale' })).toHaveText(/CP-T001\.jpg/);
  await dlg.getByLabel('Importer CP-T001$all.jpg').check();
  await dlg.getByRole('button', { name: 'Importer (3)' }).click();
  await expect(toast(page)).toContainText('dont 3 photo(s) · photo principale : CP-T001$all.jpg');
  // 2e fichier importé (index 1) = « CP-T001$all.jpg »
  expect(await mainPhotoId(page, 'CP-T001')).toMatch(/\/CP-T001-photo-\d+-1-/);
});

test('import de photos en lot : « RÉF$all » devient la principale', async ({ page }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits');
  await page.getByRole('button', { name: 'Importer des photos' }).click();
  const dlg = page.getByRole('dialog', { name: 'Importer des photos en lot' });
  await dlg.getByLabel('Importer des photos en lot').setInputFiles([
    { name: 'CP-T001$1.png', mimeType: 'image/png', buffer: png },
    { name: 'CP-T001$all.png', mimeType: 'image/png', buffer: png },
  ]);
  await expect(dlg).toContainText('2 photo(s) reconnue(s) pour 1 produit(s)');
  await dlg.getByRole('button', { name: 'Importer 2 photo(s)' }).click();
  await expect(toast(page)).toContainText('2 photo(s) importée(s) pour 1 produit(s)');
  // Rangées par nom : « $1 » (index 0) puis « $all » (index 1)
  expect(await mainPhotoId(page, 'CP-T001')).toMatch(/\/photo-CP-T001-\d+-1-/);
});
