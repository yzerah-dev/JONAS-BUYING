// Directeur marketing de la marque : coloris conseillés, répartition par carton, envoi de l'assortiment au fournisseur
import { deflateSync } from 'node:zlib';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { fitCarton } from '../../src/lib/marketingAdvice';

test('répartition par carton : toujours exactement le colisage', () => {
  const c = (share: number) => ({ name: `c${share}`, hex: 'ff0000', share, perCarton: 0, why: '' });
  for (const pcb of [24, 36, 48, 12, 7]) {
    const out = fitCarton([c(40), c(35), c(25)], pcb);
    expect(out.reduce((t, x) => t + x.perCarton, 0)).toBe(pcb);
    expect(out[0].hex).toBe('#ff0000');
  }
  expect(fitCarton([c(50), c(30), c(20)], 24).map((x) => x.perCarton)).toEqual([12, 7, 5]);
});

test('onglet Marketing : conseil coloris affiché, assortiment envoyé au fournisseur', async ({ page }) => {
  await resetApp(page);
  // Conseil déjà rendu par le directeur marketing (Claude n'est pas joignable pendant les tests)
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!);
    const p = s.products.find((x: { id: string }) => x.id === 'CP-T001');
    p.marketing = {
      at: '2026-11-14T10:00:00.000Z',
      by: 'David',
      brand: 'CAMILLE',
      withPhoto: true,
      summary: 'Gardez le rose poudré en locomotive et ajoutez un nude pour élargir la cible.',
      target: 'Femme 25-45 ans, GMS et bazar, prix d’appel été.',
      colorways: [
        { name: 'Rose poudré', hex: '#E8A0B4', share: 50, perCarton: 12, why: 'Best-seller de la marque' },
        { name: 'Nude', hex: '#D9B8A0', share: 30, perCarton: 7, why: 'Neutre, se vend toute l’année' },
        { name: 'Noir', hex: '#222222', share: 20, perCarton: 5, why: 'Valeur sûre' },
      ],
      assortment: 'Carton mixte de 24, trois coloris.',
      trends: ['Tons poudrés'],
      avoid: ['Trop de coloris vifs'],
    };
    localStorage.setItem(k, JSON.stringify(s));
  });
  await page.reload();
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Marketing', exact: true }).click();
  const card = page.locator('.mk');
  await expect(card).toContainText('Directeur marketing · CAMILLE');
  await expect(card.locator('.mk-color')).toHaveCount(3);
  await expect(card.locator('.mk-color').first()).toContainText('12 pcs / ctn');
  await expect(card).toContainText('Assortiment · carton de 24 pcs');
  await expect(card.getByRole('img', { name: /Rose poudré 50 %/ })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Nouveau conseil' })).toBeVisible();

  await card.getByRole('button', { name: 'Envoyer l’assortiment au fournisseur' }).click();
  await toast(page, 'Assortiment envoyé au fournisseur');
  await page.getByRole('button', { name: /^Discussion fournisseur/ }).click();
  await expect(page.locator('.ch-bubble.mine').last()).toContainText('Rose poudré : 12 pcs / carton (50 %)');
});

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
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 8 }, () => Buffer.from([0, ...Array.from({ length: 8 }, () => [r, g, b]).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('images de chaque coloris créées automatiquement après le conseil, jointes à l’assortiment envoyé', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByLabel('Ajouter des photos CP-T001').setInputFiles({ name: 'face.png', mimeType: 'image/png', buffer: png(200, 200, 200) });
  await expect(page.locator('main .gal-kind').first()).toBeVisible();
  // Nouveau conseil (comme rendu par le directeur marketing) : images des coloris à créer
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!);
    const p = s.products.find((x: { id: string }) => x.id === 'CP-T001');
    p.marketing = {
      at: '2026-11-14T11:00:00.000Z',
      by: 'David',
      brand: 'CAMILLE',
      withPhoto: true,
      summary: 'Trois coloris.',
      target: 'Femme.',
      colorways: [
        { name: 'Rose poudré', hex: '#E8A0B4', share: 50, perCarton: 12, why: 'a' },
        { name: 'Nude', hex: '#D9B8A0', share: 30, perCarton: 7, why: 'b' },
        { name: 'Noir', hex: '#222222', share: 20, perCarton: 5, why: 'c' },
      ],
      assortment: 'Carton mixte.',
      trends: [],
      avoid: [],
      images: 'pending',
    };
    localStorage.setItem(k, JSON.stringify(s));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Marketing', exact: true }).click();
  const card = page.locator('.mk');
  await expect(card.locator('.mk-img img')).toHaveCount(3);
  await expect(card.locator('.mk-status')).toContainText('aperçu démo');
  await card.getByRole('button', { name: 'Voir le produit en Nude' }).click();
  await expect(page.locator('.lightbox img')).toBeVisible();
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: /Envoyer l’assortiment au fournisseur \(\+ 3 image\(s\)\)/ }).click();
  await toast(page, 'Assortiment envoyé au fournisseur');
  await page.getByRole('button', { name: /^Discussion fournisseur/ }).click();
  await expect(page.locator('.ch-bubble.mine').last().locator('img')).toHaveCount(3);
});
