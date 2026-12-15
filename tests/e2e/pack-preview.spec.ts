// « Visualiser » le pack : aperçu allégé à l'écran (JPEG léger créé au dépôt), sans téléchargement
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import { expect, go, loginAs, packRef, planCell, resetApp, STORAGE_KEY, test } from './fixtures';

let tmp: string;
test.beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'jb-pv-'));
});
test.afterAll(() => rmSync(tmp, { recursive: true, force: true }));

test('pack déposé en PDF : « Visualiser » ouvre un aperçu léger, sans téléchargement', async ({ page }) => {
  // PDF de pack réaliste (grand format), généré à la volée
  const doc = await PDFDocument.create();
  const pg = doc.addPage([1800, 1200]);
  pg.drawRectangle({ x: 100, y: 100, width: 1600, height: 1000, color: rgb(0.1, 0.5, 0.4) });
  pg.drawText('PACK TEST', { x: 300, y: 600, size: 120, color: rgb(1, 1, 1) });
  const file = join(tmp, 'pack_test_v1.pdf');
  writeFileSync(file, await doc.save());

  await resetApp(page);
  await loginAs(page, 'ABIR');
  await go(page, 'design');
  await (await planCell(page, 'ABIR', 'S48')).click();
  const row = page.locator('.pk-row').first();
  const ref = await packRef(row);
  await row.click();
  const panel = page.locator('.pf-files');
  await panel.getByLabel('Déposer : Pack', { exact: true }).setInputFiles(file);
  await expect(panel).toContainText('pack_test_v1.pdf');

  // Aperçu allégé enregistré avec le fichier
  await expect
    .poll(async () =>
      page.evaluate(
        ({ k, ref }) => {
          const s = JSON.parse(localStorage.getItem(k)!);
          const p = s.products.find((x: { ref: string }) => x.ref === ref);
          return p.pack.files.find((f: { kind: string }) => f.kind === 'pack')?.preview ? 'ok' : 'none';
        },
        { k: STORAGE_KEY, ref },
      ),
    )
    .toBe('ok');

  // Fiche produit › Design & Pack : « Visualiser » à côté de « Télécharger »
  const pid = await page.evaluate(({ k, ref }) => JSON.parse(localStorage.getItem(k)!).products.find((x: { ref: string }) => x.ref === ref).id, { k: STORAGE_KEY, ref });
  await go(page, `produits/${pid}`);
  await page.locator('.tabs').getByRole('button', { name: 'Design & Pack' }).click();
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: 'Visualiser : Pack' }).click();
  const dlg = page.getByRole('dialog', { name: /Aperçu : Pack/ });
  await expect(dlg.locator('img')).toBeVisible();
  await expect(dlg).toContainText('aperçu allégé');
  await dlg.locator('img').click();
  await expect(dlg.locator('img.on')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  expect(downloaded).toBe(false);
});
