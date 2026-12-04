// CGA déposées dans Paramètres › Société : ajoutées à la fin de chaque bon de commande
import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, go, resetApp, test, toast } from './fixtures';

test('CGA (PDF) jointes à la fin du bon de commande', async ({ page }) => {
  await resetApp(page);
  const cga = await PDFDocument.create();
  const font = await cga.embedFont(StandardFonts.Helvetica);
  for (const t of ['CGA page 1', 'CGA page 2']) cga.addPage([595, 842]).drawText(t, { x: 50, y: 780, size: 14, font });
  await go(page, 'parametres');
  await page.getByLabel('Déposer les CGA').setInputFiles({ name: 'CGA-JONAS.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await cga.save()) });
  await expect(toast(page)).toContainText('CGA enregistrées');
  await expect(page.getByRole('button', { name: 'CGA-JONAS.pdf' })).toBeVisible();

  await go(page, 'proformas/PF-2026-0146');
  await page.locator('.page-head').getByRole('button', { name: 'Bon de commande' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('dialog', { name: /^Bon de commande/ })
      .getByRole('button', { name: 'Télécharger' })
      .click(),
  ]);
  const doc = await PDFDocument.load(readFileSync(await dl.path()));
  expect(doc.getPageCount()).toBe(3);
});
