// Écran de validation des packs (Moinard) : liste + diaporama, zoom, valider ou refuser avec commentaire
import type { Page } from '@playwright/test';
import { STORAGE_KEY, expect, expectNoHorizontalOverflow, go, resetApp, setUser, test, toast } from './fixtures';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#e33"/><text x="20" y="160" font-size="40">PACK TEST</text></svg>';

/** Deux packs au tour de Moinard ; le premier a un vrai fichier image (dans le stockage du navigateur) */
async function seed(page: Page) {
  await page.evaluate(
    async ([key, svg]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const ps = s.products.filter((p: { pack: { validations: { moinard: { state: string } } } }) => p.pack.validations.moinard.state !== 'done').slice(0, 2);
      ps.forEach((p: Record<string, any>, i: number) => {
        p.pack.validations = { direction: { state: 'done', date: '2026-12-01' }, moinard: { state: 'pending' }, fournisseur: { state: 'todo' } };
        p.pack.rejection = undefined;
        p.pack.artworkVersions = 1;
        p.pack.artworkDeadline = `2026-01-0${i + 1}`; // en tête de liste
        p.pack.files =
          i === 0
            ? [
                {
                  id: 'internal/test-pack.svg',
                  kind: 'pack',
                  name: 'pack-v1.svg',
                  path: 'pack-v1.svg',
                  size: svg.length,
                  type: 'image/svg+xml',
                  version: 1,
                  uploadedAt: '2026-12-01',
                  uploadedBy: 'ABIR',
                },
              ]
            : [];
      });
      localStorage.setItem(key, JSON.stringify(s));
      await new Promise<void>((ok, ko) => {
        const req = indexedDB.open('jonas-buying-files', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('blobs');
        req.onsuccess = () => {
          const t = req.result.transaction('blobs', 'readwrite');
          t.objectStore('blobs').put(new Blob([svg], { type: 'image/svg+xml' }), 'internal/test-pack.svg');
          t.oncomplete = () => ok();
          t.onerror = () => ko(t.error);
        };
        req.onerror = () => ko(req.error);
      });
      return ps.map((p: { id: string; ref: string }) => p.ref);
    },
    [STORAGE_KEY, SVG] as const,
  );
}

const product = (page: Page, ref: string) => page.evaluate(([key, r]) => JSON.parse(localStorage.getItem(key)!).products.find((p: { ref: string }) => p.ref === r), [STORAGE_KEY, ref] as const);

test('Moinard : un seul écran, il zoome, refuse avec un commentaire ou valide', async ({ page }) => {
  await resetApp(page);
  await seed(page);
  await setUser(page, 'moinard', '');
  await expect(page).toHaveURL(/#\/validation/);
  // Pas de menu Développement / Performance / Produits / Marques
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await go(page, 'design');
  await expect(page).toHaveURL(/#\/validation/);

  const list = page.getByRole('navigation', { name: 'Packs à valider' });
  const n0 = await list.locator('.vp-item').count();
  const [r1, r2] = await list.locator('.vp-item b').evaluateAll((els) => els.slice(0, 2).map((e) => e.textContent!.trim()));

  // Le pack en grand, puis en plein écran d'un clic
  const slide = page.getByRole('region', { name: `Pack ${r1}` });
  await expect(slide.locator('.vp-visual img')).toBeVisible();
  await slide.getByRole('button', { name: /Agrandir/ }).click();
  const zoom = page.getByRole('dialog', { name: /Zoom/ });
  await expect(zoom.locator('img')).toBeVisible();
  await zoom.locator('img').click();
  await expect(zoom.locator('img.on')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(zoom).toHaveCount(0);

  // Refus : le commentaire est obligatoire et part au designer
  await slide.getByRole('button', { name: 'Refuser' }).click();
  await expect(slide.getByRole('button', { name: 'Envoyer le refus' })).toBeDisabled();
  await slide.getByLabel(/Pourquoi refusez-vous/).fill('Mention « Fabriqué en Chine » manquante.');
  await slide.getByRole('button', { name: 'Envoyer le refus' }).click();
  await expect(toast(page)).toContainText(`${r1} : refusé`);
  await expect(list.locator('.vp-item')).toHaveCount(n0 - 1);
  expect((await product(page, r1)).pack.rejection.reason).toBe('Mention « Fabriqué en Chine » manquante.');

  // Le suivant s'affiche tout seul : on le valide
  const next = page.getByRole('region', { name: `Pack ${r2}` });
  await next.getByRole('button', { name: 'Valider' }).click();
  await expect(toast(page)).toContainText(`${r2} : pack validé`);
  await expect(list.locator('.vp-item')).toHaveCount(n0 - 2);
  const p2 = await product(page, r2);
  expect(p2.pack.validations.moinard.state).toBe('done');
  expect(p2.pack.validations.fournisseur.state).toBe('pending');
});

test('Moinard sur téléphone : même écran, sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetApp(page);
  await seed(page);
  await setUser(page, 'moinard', 'validation');
  await expect(page.getByRole('button', { name: 'Valider' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
