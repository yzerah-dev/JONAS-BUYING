// Offres de prix : demandes enregistrées sans e-mail, puis sélection multiple → un seul e-mail par fournisseur avec tous les articles
import { expect, go, loginAs, resetApp, STORAGE_KEY, test, toast } from './fixtures';
import type { Page } from '@playwright/test';

type Q = { id: string; name: string; supplierId: string; mailPending?: boolean };
const stored = (page: Page) =>
  page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k) || '{}');
    return { quotations: (s.quotations ?? []) as Q[], journal: ((s.journal ?? []) as { text: string }[]).map((j) => j.text) };
  }, STORAGE_KEY);
const mailsPrepared = (journal: string[]) => journal.filter((t) => t.startsWith('E-mail fournisseur préparé'));

async function rfqLater(page: Page, name: string) {
  await page.getByRole('button', { name: 'Demande de prix', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Demande de prix' });
  await dlg.getByLabel('Désignation').fill(name);
  await dlg.getByRole('button', { name: /Tide Living/ }).click();
  await dlg.getByRole('button', { name: /Horizon Home/ }).click();
  const now = dlg.getByLabel('E-mail au fournisseur maintenant');
  if (await now.isChecked()) await now.uncheck();
  await dlg.getByRole('button', { name: 'Enregistrer (e-mail groupé plus tard)' }).click();
  await expect(toast(page).last()).toContainText(/e-mail à envoyer depuis Offres de prix/);
}

test('demandes enregistrées sans e-mail puis envoyées ensemble : un seul e-mail par fournisseur', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'offres');
  const before = mailsPrepared((await stored(page)).journal).length;

  // Deux demandes à Tide et Horizon, sans e-mail (choix gardé pour la 2e)
  await rfqLater(page, 'Spray textile 250 ml');
  await rfqLater(page, 'Brume 250 ml');
  let st = await stored(page);
  expect(st.quotations.filter((q) => q.mailPending).map((q) => q.name).sort()).toEqual(['Brume 250 ml', 'Brume 250 ml', 'Spray textile 250 ml', 'Spray textile 250 ml']);
  await page.waitForTimeout(800); // délai de regroupement des e-mails automatiques : aucun ne doit partir
  expect(mailsPrepared((await stored(page)).journal).length).toBe(before);
  await expect(page.locator('.qtg-cell', { hasText: 'Spray textile 250 ml' }).locator('.pill.orange')).toHaveText('E-mail à envoyer');

  // Sélection : les 2 demandes « e-mail à envoyer » + la demande de démo encore sans prix chez Tide (rappel)
  await page.getByRole('button', { name: 'Sélectionner les e-mails à envoyer (2)' }).click();
  await page.getByLabel('Sélectionner Coussin extérieur déperlant 45 × 45').check();
  await expect(page.locator('.qtg-selbar')).toContainText('3 demandes sélectionnées');
  await page.getByRole('button', { name: 'Envoyer au fournisseur' }).click();

  const dlg = page.getByRole('dialog', { name: 'Envoyer les demandes de prix' });
  const tide = dlg.getByRole('region', { name: 'E-mail à Tide Living' });
  const horizon = dlg.getByRole('region', { name: 'E-mail à Horizon Home' });
  await expect(tide.locator('li')).toHaveCount(3); // Coussin (rappel, déjà demandé) + Spray + Brume
  await expect(tide.locator('li', { hasText: 'Coussin' })).toContainText('rappel');
  await expect(horizon.locator('li')).toHaveCount(2); // Coussin déjà chiffré par Horizon : pas renvoyé
  await expect(tide).toContainText('chen@tideliving.com');
  await dlg.getByRole('button', { name: 'Envoyer les 2 e-mails' }).click();
  await expect(toast(page).last()).toContainText(/2 e-mail\(s\) en cours d’envoi/);

  // Démo : e-mails préparés (jamais envoyés), un par fournisseur, avec tous les articles ; plus « à envoyer »
  await expect.poll(async () => mailsPrepared((await stored(page)).journal).length - before).toBe(2);
  st = await stored(page);
  const subjects = mailsPrepared(st.journal).slice(0, 2).join('\n');
  expect(subjects).toMatch(/3 (articles|items|个产品)/);
  expect(subjects).toMatch(/2 (articles|items|个产品)/);
  expect(st.quotations.filter((q) => q.mailPending)).toHaveLength(0);
  await expect(page.locator('.qtg-cell .pill.orange', { hasText: 'E-mail à envoyer' })).toHaveCount(0);
  await expect(page.locator('.qtg-cell.on')).toHaveCount(0);
});

test('e-mail coché (par défaut) : la demande part tout de suite, comme avant', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'offres');
  await page.getByRole('button', { name: 'Demande de prix', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Demande de prix' });
  await expect(dlg.getByLabel('E-mail au fournisseur maintenant')).toBeChecked();
  await dlg.getByLabel('Désignation').fill('Parfum stylo 35 ml');
  await dlg.getByRole('button', { name: /Tide Living/ }).click();
  await dlg.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(toast(page).last()).toContainText(/Demande de prix envoyée à 1 fournisseur/);
  await expect.poll(async () => mailsPrepared((await stored(page)).journal).some((t) => /Parfum stylo 35 ml/.test(t))).toBe(true);
  expect((await stored(page)).quotations.some((q) => q.mailPending)).toBe(false);
});

test('règles : envoi groupé par fournisseur, demandes sans prix seulement ; « e-mail parti » réservé aux acheteurs', async () => {
  const { isAllowed } = await import('../../src/data/store');
  const { rfqMailBatches } = await import('../../src/lib/quotes');
  const seed = await import('../../src/data/seed');
  const base = seed.quotations.find((q) => q.origin === 'rfq' && q.status === 'demande')!;
  const mk = (id: string, supplierId: string, extra: object = {}) => ({ ...base, id, supplierId, createdAt: `2026-12-22T10:0${id.slice(-1)}:00Z`, ...extra });
  const qs = [mk('Q1', 'tide', { mailPending: true }), mk('Q2', 'horizon', { mailPending: true }), mk('Q3', 'tide'), mk('Q4', 'tide', { status: 'en_attente', price: 1 }), mk('Q1', 'tide', { mailPending: true })];
  expect(rfqMailBatches(qs)).toEqual([
    { supplierId: 'tide', ids: ['Q1', 'Q3'], pending: 1 },
    { supplierId: 'horizon', ids: ['Q2'], pending: 1 },
  ]);
  const as = (role: string) => {
    const u = seed.users.find((x) => x.role === role && x.active !== false)!;
    return { ...seed, quotations: qs, currentUserId: u.id } as unknown as Parameters<typeof isAllowed>[0];
  };
  expect(isAllowed(as('acheteur'), { type: 'quotesMailed', ids: ['Q1', 'Q2'] })).toBe(true);
  // Déjà parti (pas « à envoyer ») ou inconnu : refusé
  expect(isAllowed(as('acheteur'), { type: 'quotesMailed', ids: ['Q3'] })).toBe(false);
  expect(isAllowed(as('acheteur'), { type: 'quotesMailed', ids: ['Q9'] })).toBe(false);
  for (const role of ['fournisseur', 'transitaire']) expect(isAllowed(as(role), { type: 'quotesMailed', ids: ['Q1'] }), role).toBe(false);
});
