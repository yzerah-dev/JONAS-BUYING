// Bon de commande JONAS (PDF) : photo des produits, colisage, cartons et CBM par ligne, totaux
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex').toUpperCase();
/** Contenu des pages (flux décompressés) : le texte y est écrit en hexadécimal par pdf-lib */
function pageStreams(bytes: Buffer) {
  const raw = bytes.toString('latin1');
  let out = raw;
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const start = m.index! + m[0].length;
    const end = raw.indexOf('endstream', start);
    try {
      out += inflateSync(bytes.subarray(start, end)).toString('latin1');
    } catch {
      /* flux non compressé ou image */
    }
  }
  return out.toUpperCase();
}

test('bon de commande : photo du produit, PCB, cartons, CBM et totaux', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  // Une photo sur le produit de la proforma
  await go(page, 'produits/CP-B110');
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 300;
    c.height = 300;
    const g = c.getContext('2d')!;
    g.fillStyle = '#e83e8c';
    g.fillRect(0, 0, 300, 300);
    g.fillStyle = '#fff';
    g.fillRect(100, 60, 100, 180);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Ajouter des photos CP-B110').setInputFiles({ name: 'brume.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await expect(toast(page)).toContainText('photo(s) ajoutée(s)');

  // Bon de commande mis à jour (demande de nouvelle proforma)
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: 'Demander une nouvelle proforma' }).first().click();
  await page.getByPlaceholder(/2 produits ajoutés/).fill('Quantités revues');
  await page.getByRole('button', { name: 'Envoyer la demande au fournisseur' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.pv-asked').getByRole('button', { name: 'Bon de commande mis à jour' }).click()]);
  const bytes = readFileSync(await dl.path());
  if (process.env.PO_PDF_OUT) writeFileSync(process.env.PO_PDF_OUT, bytes);
  const raw = bytes.toString('latin1');
  expect(raw.startsWith('%PDF')).toBe(true);
  const text = pageStreams(bytes);
  // Image incrustée et colonnes / totaux CBM
  expect(raw).toContain('/Subtype /Image');
  for (const s of ['PURCHASE ORDER', 'PCS/CTN', 'COLIS', 'CP-B110', 'Volume / ', '68,50 m', 'RESTE ', 'CONDITIONS']) expect(text, s).toContain(hex(s));
  // Libellés chinois : police CJK incorporée
  expect(text).toContain('/FONTFILE2');
});
