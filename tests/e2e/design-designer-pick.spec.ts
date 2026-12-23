// Développement : nom du designer en clair sur chaque pack, changé directement dans la liste (droit « Affecter les packs »)
import { expect, go, loginAs, resetApp, test } from './fixtures';
import type { Page } from '@playwright/test';

const designerOf = (page: Page, ref: string) =>
  page.evaluate((ref) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!).products.find((p: { ref: string }) => p.ref === ref).pack.designer as string;
  }, ref);
const refOf = async (row: import('@playwright/test').Locator) => (await row.locator('.pk-id b').innerText()).split('\n')[0].trim();

test('liste : nom du designer sur chaque ligne, changé sur place sans ouvrir le pack', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'design');
  const row = page.locator('.pk-week.open .pk-row').first();
  const ref = await refOf(row);
  const before = await designerOf(page, ref);
  await expect(row.locator('.dpk-name')).toHaveText(before);

  const to = before === 'ROLAND' ? 'ABIR' : 'ROLAND';
  await row.getByLabel(`Designer ${ref}`).selectOption(to);
  await expect(page.locator('.toast').last()).toContainText(`${ref} : pack affecté à ${to}`);
  expect(await designerOf(page, ref)).toBe(to);
  await expect(page.locator('.pk-row', { hasText: ref }).first().locator('.dpk-name')).toHaveText(to);
  // Le pack ne s'est pas ouvert
  await expect(page.locator('.pk-row.active')).toHaveCount(0);

  // Remis « À attribuer » : pastille « ? »
  await page.locator('.pk-row', { hasText: ref }).first().getByLabel(`Designer ${ref}`).selectOption('À attribuer');
  expect(await designerOf(page, ref)).toBe('À attribuer');
  await expect(page.locator('.pk-row', { hasText: ref }).first().locator('.dpk.none .dev-avatar')).toHaveText('?');
});

test('galerie : nom du designer sur chaque carte, changé sur place', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'design');
  await page.getByRole('button', { name: 'Galerie' }).click();
  const card = page.locator('.pk-week.open .pk-gal .pk-card').first();
  const ref = (await card.locator('.pk-card-body b').innerText()).trim();
  const to = (await designerOf(page, ref)) === 'ALEX PANDA' ? 'ABIR' : 'ALEX PANDA';
  await card.getByLabel(`Designer ${ref}`).selectOption(to);
  expect(await designerOf(page, ref)).toBe(to);
  await expect(card.locator('.dpk-name')).toHaveText(to);
  await page.getByRole('button', { name: 'Liste' }).click();
});

test('sans le droit « Affecter les packs » : nom affiché, pas de choix', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'ROLAND');
  await go(page, 'design');
  const row = page.locator('.pk-row').first();
  await expect(row.locator('.dpk-name')).not.toHaveText('');
  await expect(row.locator('.dpk select')).toHaveCount(0);
});

test('règle : seuls Pilote, Direction et Acheteur changent le designer', async () => {
  const { isAllowed } = await import('../../src/data/store');
  const seed = await import('../../src/data/seed');
  const p = seed.products[0];
  const as = (role: string) => {
    const u = seed.users.find((x) => x.role === role && x.active !== false)!;
    return { ...seed, currentUserId: u.id } as unknown as Parameters<typeof isAllowed>[0];
  };
  for (const role of ['pilote', 'direction', 'acheteur']) expect(isAllowed(as(role), { type: 'reassignPack', productId: p.id, designer: 'ABIR' }), role).toBe(true);
  for (const role of ['designer', 'validateur', 'finance', 'logistique', 'fournisseur', 'transitaire'])
    expect(isAllowed(as(role), { type: 'reassignPack', productId: p.id, designer: 'ABIR' }), role).toBe(false);
});
