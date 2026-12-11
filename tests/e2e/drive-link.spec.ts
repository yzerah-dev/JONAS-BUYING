// Fichier trop lourd laissé dans Google Drive : enregistré comme lien, ouvert dans Drive ; suppression d'un fichier déposé par erreur
import type { State } from '../../src/data/store';
import { expect, go, resetApp, STORAGE_KEY, test, toast } from './fixtures';

test('lien Google Drive dans les fichiers du pack : ouverture dans Drive, liste complète, suppression d’une erreur', async ({ page }) => {
  await resetApp(page);
  const id = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k)!) as State;
    const p = s.products.find((x) => x.pack.validations.fournisseur.state !== 'done')!;
    p.pack.files = [
      ...(p.pack.files ?? []),
      {
        id: 'drive:1AbcDEF',
        kind: 'oldpack',
        name: 'ANCIEN PACK 25X10.ai',
        path: 'ANCIEN PACK 25X10.ai',
        size: 113_400_000,
        type: 'application/postscript',
        uploadedAt: '2026-12-09T10:00',
        uploadedBy: 'Yoni Zerah',
      },
    ];
    localStorage.setItem(k, JSON.stringify(s));
    return p.id;
  }, STORAGE_KEY);
  await page.reload();
  await go(page, `produits/${id}`);
  await page.getByRole('button', { name: 'Design & Pack' }).click();
  const all = page.locator('details.pf-all');
  await all.locator('summary').click();
  const row = all.locator('.pf-file', { hasText: 'ANCIEN PACK 25X10.ai' });
  await expect(row).toContainText('Lien Google Drive');
  const [popup] = await Promise.all([page.waitForEvent('popup'), row.getByRole('button', { name: 'Voir ANCIEN PACK 25X10.ai' }).click()]);
  expect(popup.url()).toContain('drive.google.com/file/d/1AbcDEF');
  await popup.close();
  page.once('dialog', (d) => d.accept());
  await row.getByRole('button', { name: 'Supprimer ANCIEN PACK 25X10.ai' }).click();
  await expect(toast(page)).toContainText('ANCIEN PACK 25X10.ai supprimé');
  await expect(all.locator('.pf-file', { hasText: 'ANCIEN PACK 25X10.ai' })).toHaveCount(0);
});

test('page Développement : « Rechercher docs existants » sur chaque ligne de pack et dans l’onglet Fichiers', async ({ page }) => {
  await resetApp(page);
  await go(page, 'design');
  const btn = page.getByRole('button', { name: /^Rechercher docs existants : / }).first();
  await expect(btn).toBeVisible();
  await btn.click();
  const dlg = page.getByRole('dialog', { name: 'Rechercher les docs existants' });
  await expect(dlg).toBeVisible();
  // La fiche du pack ne s'ouvre pas derrière
  await expect(page.locator('.pk-sheet')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(dlg).toHaveCount(0);
});
