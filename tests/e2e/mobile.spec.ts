// Vue téléphone : PI à signer, packs à valider, aperçu simplifié
import { devices } from '@playwright/test';
import type { State } from '../../src/data/store';
import { expect, expectNoHorizontalOverflow, go, resetApp, setUser, STORAGE_KEY, test, toast } from './fixtures';

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

const state = (page: import('@playwright/test').Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), STORAGE_KEY) as Promise<State>;

test('téléphone : la Direction ouvre la vue simplifiée, signe une PI et valide un pack', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'direction');
  // Démo : par le menu utilisateur (en ligne, le téléphone y arrive directement)
  await go(page, 'proformas');
  await page.locator('.role-btn').tap();
  await page.locator('.menu-row', { hasText: 'Vue téléphone' }).tap();
  await expect(page).toHaveURL(/#\/mobile$/);
  const tabs = page.getByRole('navigation', { name: 'Vue mobile' });
  await expect(tabs).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // PI à signer
  await tabs.getByRole('button', { name: /PI à signer/ }).tap();
  const pi = page.getByRole('article', { name: /^Proforma / }).first();
  await expect(pi).toBeVisible();
  const id = (await pi.getAttribute('aria-label'))!.replace('Proforma ', '');
  const before = (await state(page)).proformas.find((x) => x.id === id)!;
  if (await pi.getByRole('button', { name: 'Signer' }).count()) {
    await pi.getByRole('button', { name: 'Signer' }).tap();
    await page
      .getByRole('dialog', { name: `Signer ${id}` })
      .getByRole('button', { name: 'Signer et tamponner' })
      .tap();
    await expect(toast(page)).toContainText(id);
    const after = (await state(page)).proformas.find((x) => x.id === id)!;
    expect(after.versions?.some((v) => v.status === 'signee' && !before.versions?.some((b) => b.version === v.version && b.status === 'signee'))).toBe(true);
  }

  // Packs à valider
  await tabs.getByRole('button', { name: /Packs/ }).tap();
  const card = page.getByRole('article', { name: /^(Pack|Display) / }).first();
  await expect(card).toBeVisible();
  const label = (await card.getAttribute('aria-label'))!;
  await card.getByRole('button', { name: 'Valider' }).tap();
  await expect(toast(page)).toContainText('validé (Direction)');
  await expect(page.getByRole('article', { name: label, exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  // Demande de modification d'un pack
  const next = page.getByRole('article', { name: /^Pack / }).first();
  const ref = (await next.getAttribute('aria-label'))!.replace('Pack ', '');
  await next.getByRole('button', { name: 'Modifier' }).tap();
  await next.getByLabel('Modification demandée').fill('Logo plus grand');
  await next.getByRole('button', { name: 'Envoyer' }).tap();
  await expect(toast(page)).toContainText('modification demandée');
  const p = (await state(page)).products.find((x) => x.ref === ref)!;
  expect(p.pack.rejection?.reason).toBe('Logo plus grand');

  // Aperçu
  await tabs.getByRole('button', { name: 'Aperçu' }).tap();
  await expect(page.locator('.mb-tile')).toHaveCount(4);
  await expectNoHorizontalOverflow(page);
  // Retour à la version complète
  await page.getByRole('link', { name: 'Version complète' }).tap();
  await expect(page).not.toHaveURL(/#\/mobile$/);
});
