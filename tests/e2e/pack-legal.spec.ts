// Contrôle IA du pack : demande de modifications au graphiste ; partie légale validée par l'IA ou forcée (au lieu de Moinard)
import type { Page } from '@playwright/test';
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

async function seed(page: Page, verdict: 'conforme' | 'a_corriger', moinardPending: boolean) {
  await page.evaluate(
    ([verdict, moinardPending]) => {
      const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
      const s = JSON.parse(localStorage.getItem(k)!);
      const p = s.products.find((x: { ref: string }) => x.ref === 'JO-N370');
      p.pack.files = [{ id: 'f1', kind: 'pack', name: 'pack-v1.pdf', path: 'pack-v1.pdf', size: 1000, type: 'application/pdf', version: 1, uploadedAt: '2026-11-27' }];
      p.pack.rejection = undefined;
      p.pack.existing = undefined;
      if (moinardPending) p.pack.validations = { direction: { state: 'done', date: '2026-12-02' }, moinard: { state: 'pending' }, fournisseur: { state: 'todo' } };
      p.packCheck = {
        at: '2026-12-03T10:00:00Z',
        by: 'Rudy Zerah',
        version: 1,
        files: ['pack-v1.pdf'],
        verdict,
        summary: verdict === 'conforme' ? 'Pack conforme.' : 'Textes à corriger.',
        checks: [],
        texts:
          verdict === 'conforme'
            ? []
            : [
                { found: 'MIROIR ONDULÉ', fix: 'MIROIR SUR PIED ONDULÉ' },
                { found: '160 × 60 cm', fix: '160 × 60 × 4 cm' },
              ],
      };
      localStorage.setItem(k, JSON.stringify(s));
    },
    [verdict, moinardPending] as const,
  );
  await go(page, 'produits/JO-N370');
  await page.reload();
  await page.getByRole('button', { name: 'Design & Pack' }).click();
}

test('textes à corriger : demande au graphiste en un clic, pack renvoyé avec la liste', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await seed(page, 'a_corriger', false);
  await page.getByRole('button', { name: 'Demander au graphiste de faire ces modifs' }).click();
  await expect(toast(page)).toContainText('Modifications demandées');
  const rej = page.locator('.pk-rejection');
  await expect(rej).toContainText('MIROIR ONDULÉ → MIROIR SUR PIED ONDULÉ');
  await expect(rej).toContainText('160 × 60 × 4 cm');
  // Déjà demandé pour cette version : le bouton disparaît
  await expect(page.getByRole('button', { name: 'Demander au graphiste de faire ces modifs' })).toHaveCount(0);
});

test('partie légale : validée par le contrôle IA (conforme) au lieu de Moinard, par une personne habilitée', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await seed(page, 'conforme', true);
  // Acheteur : pas habilité
  await expect(page.getByRole('button', { name: 'Valider par le contrôle IA' })).toHaveCount(0);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits/JO-N370');
  await page.getByRole('button', { name: 'Design & Pack' }).click();
  await page.getByRole('button', { name: 'Valider par le contrôle IA' }).click();
  await expect(toast(page)).toContainText('contrôle IA');
  const card = page.getByRole('region', { name: 'Validation du pack' });
  await expect(card).toContainText('Validé par le contrôle IA');
  await expect(card).toContainText('2 / 3 validé(s)');
});

test('partie légale : contrôle IA « à corriger » → seul le forçage est possible', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await seed(page, 'a_corriger', true);
  await expect(page.getByRole('button', { name: 'Valider par le contrôle IA' })).toBeDisabled();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Forcer la validation légale' }).click();
  await expect(toast(page)).toContainText('Validation légale forcée');
  await expect(page.getByRole('region', { name: 'Validation du pack' })).toContainText('Validation forcée par Rudy Zerah');
});

test('pack chez le fournisseur : renvoi en un clic, e-mail préparé et tracé', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const s = JSON.parse(localStorage.getItem(k)!);
    const p = s.products.find((x: { ref: string }) => x.ref === 'JO-N370');
    p.pack.existing = undefined;
    p.pack.validations = { direction: { state: 'done', date: '2026-12-02' }, moinard: { state: 'done', date: '2026-12-04', via: 'force', by: 'Rudy Zerah' }, fournisseur: { state: 'pending' } };
    p.pack.sentToSupplier = true;
    localStorage.setItem(k, JSON.stringify(s));
  });
  await go(page, 'produits/JO-N370');
  await page.reload();
  await page.getByRole('button', { name: 'Design & Pack' }).click();
  await page.getByRole('button', { name: 'Renvoyer le pack au fournisseur' }).click();
  await expect(toast(page)).toContainText('Pack renvoyé');
  await expect(page.locator('.mo-card').first()).toContainText('E-mail préparé');
  const card = page.getByRole('region', { name: 'Validation du pack' });
  await expect(card).toContainText('Renvoyé le');
  await expect(card).toContainText('Pack renvoyé au fournisseur');
});
