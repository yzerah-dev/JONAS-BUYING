// Espace marque : charte graphique, images produit et packs déposés par marque
import { deflateSync } from 'node:zlib';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

function png(r: number, g: number, b: number) {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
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
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 4 }, () => Buffer.from([0, ...Array.from({ length: 4 }, () => [r, g, b]).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('marques : dépôt de la charte graphique, d’images produit et de packs ; lien depuis la fiche produit ; retrait', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'marques');
  await expect(page.locator('main h1')).toHaveText('Marques');
  await page.getByRole('link', { name: 'Marque CAMILLE' }).click();
  await expect(page.locator('main')).toContainText('Charte graphique');

  await page.getByLabel('Déposer Charte graphique CAMILLE').setInputFiles([
    { name: 'Charte CAMILLE 2027.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 charte') },
    { name: 'logo-camille.ai', mimeType: 'application/postscript', buffer: Buffer.from('%!PS logo') },
  ]);
  await toast(page, '2 fichier(s) ajouté(s) · Charte graphique CAMILLE');
  await page.getByLabel('Déposer Images produit CAMILLE').setInputFiles([{ name: 'tong-rose.png', mimeType: 'image/png', buffer: png(240, 120, 160) }]);
  await toast(page, '1 fichier(s) ajouté(s) · Images produit CAMILLE');
  await page.getByLabel('Déposer Packs CAMILLE').setInputFiles([{ name: 'pack-tong.png', mimeType: 'image/png', buffer: png(40, 120, 200) }]);
  await toast(page, '1 fichier(s) ajouté(s) · Packs CAMILLE');

  const charte = page.getByRole('region', { name: 'Charte graphique' });
  await expect(charte.locator('.br-file')).toHaveCount(2);
  await expect(charte).toContainText('Charte CAMILLE 2027.pdf');
  await expect(charte.locator('.br-ext').first()).toHaveText('PDF');
  await expect(page.getByRole('region', { name: 'Images produit' }).locator('.br-thumb img')).toHaveCount(1);
  // Image : clic = en grand
  await page.getByRole('button', { name: 'Voir tong-rose.png' }).click();
  await expect(page.locator('.lightbox img')).toBeVisible();
  await page.keyboard.press('Escape');

  // Retrait : 2 clics (confirmation)
  await charte.getByRole('button', { name: 'Retirer logo-camille.ai' }).click();
  await charte.getByRole('button', { name: 'Retirer logo-camille.ai' }).click();
  await toast(page, 'logo-camille.ai retiré');
  await expect(charte.locator('.br-file')).toHaveCount(1);

  // Liste des marques : compteurs et couverture ; fiche produit : lien vers l'espace marque
  await go(page, 'marques');
  await expect(page.getByRole('link', { name: 'Marque CAMILLE' }).locator('.br-cover img')).toBeVisible();
  await go(page, 'produits/CP-T001');
  await page.getByRole('link', { name: /Espace marque · 3 fichier\(s\)/ }).click();
  await expect(page).toHaveURL(/#\/marques\/camille/);
});

test('marques : un designer peut déposer dans l’espace d’une marque', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'ABIR');
  await go(page, 'marques/camille');
  await expect(page.getByRole('button', { name: 'Déposer' }).first()).toBeVisible();
});
