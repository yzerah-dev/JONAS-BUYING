// Visuels automatiques : une nouvelle photo principale donne, sans action, un visuel fond blanc et une image d'ambiance
import { deflateSync } from 'node:zlib';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

const PNG = (rgb: [number, number, number]) => {
  // PNG 8×8 uni (assez grand pour un vrai décodage d'image)
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 8 }, () => Buffer.from([0, ...Array.from({ length: 8 }, () => rgb).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};

test('nouvelle photo : fond blanc + ambiance créés automatiquement ; recréés quand la photo principale change', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByLabel('Ajouter des photos CP-T001').setInputFiles({ name: 'face.png', mimeType: 'image/png', buffer: PNG([230, 80, 140]) });
  await expect(toast(page)).toContainText('1 photo(s) ajoutée(s)');
  // Sans clic : les deux visuels arrivent dans la galerie
  await expect(page.locator('main .gal-kind')).toHaveText(['Fond blanc', 'Ambiance', 'Mockup marque']);
  await expect(page.locator('main .gal-vis')).toContainText('créés automatiquement (aperçu démo)');
  await expect(page.getByRole('button', { name: /Photo 2 · Fond blanc/ })).toBeVisible();

  // Nouvelle photo principale : les visuels sont recréés (toujours un seul fond blanc et une seule ambiance)
  await page.getByLabel('Ajouter des photos CP-T001').setInputFiles({ name: 'dos.png', mimeType: 'image/png', buffer: PNG([40, 120, 220]) });
  await page.getByRole('button', { name: 'Photo 5', exact: true }).click();
  await page.getByRole('button', { name: 'Photo principale' }).click();
  await expect(page.locator('main .gal-vis')).toContainText('créés automatiquement');
  await expect(page.locator('main .gal-kind')).toHaveCount(3);
  const n = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const p = JSON.parse(localStorage.getItem(k)!).products.find((x: { ref: string }) => x.ref === 'CP-T001');
    return { photos: 1 + (p.photos?.length ?? 0), source: p.visuals.source === p.photo.fileId, status: p.visuals.status };
  });
  expect(n).toEqual({ photos: 5, source: true, status: 'done' });

  // Choisir le fond blanc comme photo principale ne relance pas de création
  await page
    .getByRole('button', { name: /Fond blanc/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Photo principale' }).click();
  await expect(page.locator('main .gal-kind')).toHaveCount(3);

  // « Recréer les visuels » : nouvelle création (toujours 3 visuels, rien en double)
  await page.getByRole('button', { name: 'Recréer les visuels' }).click();
  await expect(page.locator('main .gal-vis')).toContainText('créés automatiquement');
  await expect(page.locator('main .gal-kind')).toHaveCount(3);
});
