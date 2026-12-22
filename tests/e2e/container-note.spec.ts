import { expect, go, resetApp, setUser, STORAGE_KEY, test } from './fixtures';
import type { Page } from '@playwright/test';

type Ctn = { id: string; label?: string; note?: { text: string; by: string }; knownGaps?: string[] };
const ctn = (page: Page, id: string) => page.evaluate(([key, cid]) => (JSON.parse(localStorage.getItem(key)!).containers as Ctn[]).find((c) => c.id === cid), [STORAGE_KEY, id] as const);

/** Modifie un conteneur dans les données locales (démo) puis recharge la page */
async function patchContainer(page: Page, id: string, patch: Partial<Ctn>) {
  await page.evaluate(
    ([key, cid, p]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.containers = s.containers.map((c: Ctn) => (c.id === cid ? { ...c, ...p } : c));
      localStorage.setItem(key, JSON.stringify(s));
    },
    [STORAGE_KEY, id, patch] as const,
  );
  await page.reload();
}

test('note épinglée du conteneur : saisie, affichage sur la carte et le détail, retrait', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await go(page, 'conteneurs?c=PLAN-031');
  const detail = page.locator('.card.pad', { has: page.locator('.ctp') }).last();

  await detail.getByRole('button', { name: /Épingler une note/ }).click();
  await detail.getByLabel('Note épinglée').fill('Le BL du fournisseur contient DSL013 : version MAA, écart normal.');
  await detail.getByRole('button', { name: 'Enregistrer', exact: true }).first().click();
  await expect(detail.locator('.ct-note-text')).toHaveText('Le BL du fournisseur contient DSL013 : version MAA, écart normal.');
  await expect.poll(async () => (await ctn(page, 'PLAN-031'))?.note?.by ?? '').not.toBe('');

  // Carte de la liste des conteneurs : la note est visible sans ouvrir le détail
  const card = page.locator('.ct-card', { has: page.locator('.ct-pin') }).first();
  await expect(card.locator('.ct-pin')).toContainText('DSL013');

  // Retrait : texte vide
  await detail.getByRole('button', { name: 'Modifier la note épinglée' }).click();
  await detail.getByLabel('Note épinglée').fill('');
  await detail.getByRole('button', { name: 'Enregistrer', exact: true }).first().click();
  await expect(detail.getByRole('button', { name: /Épingler une note/ })).toBeVisible();
  await expect.poll(async () => (await ctn(page, 'PLAN-031'))?.note).toBeUndefined();
});

test('nom du conteneur visible dans la liste et le détail ; écarts normaux affichés et retirables', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'yzerah', 'conteneurs?c=PLAN-031');
  await patchContainer(page, 'PLAN-031', { label: 'MAA_ECO010 = version MAA de DSL013', knownGaps: ['DSL013'] });
  await go(page, 'conteneurs?c=PLAN-031');

  await expect(page.locator('.ct-card .ct-label', { hasText: 'MAA_ECO010 = version MAA de DSL013' })).toBeVisible();
  const detail = page.locator('.card.pad', { has: page.locator('.ctp') }).last();
  await expect(detail).toContainText('MAA_ECO010 = version MAA de DSL013');
  await expect(detail.locator('.ct-gap', { hasText: 'DSL013' })).toBeVisible();

  await detail.getByRole('button', { name: 'Ne plus considérer DSL013 comme un écart normal' }).click();
  await expect(detail.locator('.ct-gap')).toHaveCount(0);
  await expect.poll(async () => (await ctn(page, 'PLAN-031'))?.knownGaps).toBeUndefined();
});

test('règles : note et écarts normaux réservés à l’équipe JONAS ; réf. comparées sans casse ni espaces', async () => {
  const { isAllowed, splitGaps } = await import('../../src/data/store');
  const seed = await import('../../src/data/seed');
  const c = { ...seed.containers[0], knownGaps: ['DSL013'] };
  const as = (role: string) => {
    const u = seed.users.find((x) => x.role === role && x.active !== false)!;
    return { users: seed.users, containers: [c], products: seed.products, proformas: seed.proformas, suppliers: seed.suppliers, currentUserId: u.id } as unknown as Parameters<typeof isAllowed>[0];
  };
  for (const role of ['pilote', 'logistique']) {
    expect(isAllowed(as(role), { type: 'setContainerNote', containerId: c.id, text: 'écart normal' }), role).toBe(true);
    expect(isAllowed(as(role), { type: 'setKnownGap', containerId: c.id, ref: 'DSL014', on: true }), role).toBe(true);
    // Déjà connu (même écrit autrement) : rien à ajouter
    expect(isAllowed(as(role), { type: 'setKnownGap', containerId: c.id, ref: 'dsl 013', on: true }), role).toBe(false);
    expect(isAllowed(as(role), { type: 'setContainerNote', containerId: c.id, text: 'x'.repeat(1001) }), role).toBe(false);
  }
  for (const role of ['fournisseur', 'transitaire']) {
    expect(isAllowed(as(role), { type: 'setContainerNote', containerId: c.id, text: 'écart normal' }), role).toBe(false);
    expect(isAllowed(as(role), { type: 'setKnownGap', containerId: c.id, ref: 'DSL014', on: true }), role).toBe(false);
  }
  expect(splitGaps(c, ['DSL013', 'dsl 013', 'DSL014', ' DSL014 ', ''])).toEqual({ gaps: ['DSL014'], known: ['DSL013'] });
});
