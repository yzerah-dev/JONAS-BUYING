// Recherche des proformas par mot-clé et par n° de proforma fournisseur (liste et recherche rapide)
import { expect, resetApp, setUser, test } from './fixtures';
import type { Page } from '@playwright/test';
import { load, proformaSearchText } from '../../src/data/store';
import { matchesKeywords } from '../../src/lib/search';

test('règle : mots dans n’importe quel ordre, sans majuscules ni accents ; numéros avec ou sans séparateurs', () => {
  const text = 'PF-2026-0128\nPI PRIX26141 · création auto – à valider\nPRIX26141\nNingbo Home Sourcing\nCAM017 Claquettes été';
  for (const q of ['PRIX26141', 'prix26141', 'prix 26141', 'PRIX-26141', '26141', 'pf20260128', 'claquettes ete', 'ÉTÉ claquettes', 'ningbo cam017', '  prix26141  ', ''])
    expect(matchesKeywords(text, q), q).toBe(true);
  for (const q of ['PRIX26142', 'claquettes hiver', 'tide', 'prix26141 tide']) expect(matchesKeywords(text, q), q).toBe(false);
  // Sans séparateurs, mais jamais à cheval sur deux champs
  expect(matchesKeywords('AB\nCD', 'bc')).toBe(false);
  expect(matchesKeywords('AB 12\nCD', 'ab12')).toBe(true);
});

test('texte de recherche : n° JONAS, n° proforma fournisseur, commandes fournisseur / TCI, intitulé, fournisseur, produits, conteneurs', () => {
  const s = load();
  const pf = { ...s.proformas.find((p) => p.id === 'PF-2026-0141')!, piNumber: 'AJ20261023-1', supplierOrder: 'SO-998', tciOrder: '4500012345' };
  const prod = s.products.find((p) => p.id === pf.lines[0].productId)!;
  const ctn = s.containers.find((c) => c.allocations.some((a) => a.proformaId === pf.id));
  const text = proformaSearchText({ ...s, products: s.products.map((p) => (p.id === prod.id ? { ...p, supplierRef: 'SR-4455', ean: '3701571466123' } : p)) }, pf);
  for (const v of [
    'PF-2026-0141',
    'PO-JONAS-26839',
    'Claquettes été',
    'AJ20261023-1',
    'SO-998',
    '4500012345',
    'Xiamen Tide Living',
    prod.ref,
    prod.name,
    'SR-4455',
    '3701571466123',
    ctn?.number ?? ctn?.id ?? '',
  ])
    expect(text, v).toContain(v);
});

/** Données de démo : n° de proforma fournisseur et n° TCI sur PF-2026-0141 ; une proforma ancienne (semaine passée) avec son n° */
async function seed(page: Page) {
  return page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    const pf = st.proformas.find((p: { id: string }) => p.id === 'PF-2026-0141');
    pf.piNumber = 'AJ20261023-1';
    pf.tciOrder = '4500012345';
    // Départ d'une semaine passée (masquée par défaut dans la vue par semaine)
    const old = st.proformas.find((p: { id: string }) => p.id === 'PF-2026-0146');
    Object.assign(old, { etd: '2026-09-02', eta: '2026-10-07', piNumber: 'OLDPI-777' });
    localStorage.setItem(k, JSON.stringify(st));
    return old.id as string;
  });
}

test('liste Proformas : trouve par n° de proforma fournisseur, n° TCI et mots-clés ; aucune autre proforma', async ({ page }) => {
  await resetApp(page);
  const oldId = await seed(page);
  await setUser(page, 'david', 'proformas');
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Toutes' }).click();
  const search = page.getByLabel('Rechercher une proforma');
  const rows = page.locator('main tbody tr');
  for (const q of ['AJ20261023-1', 'aj20261023', 'AJ 20261023-1', '4500012345', 'claquettes tide']) {
    await search.fill(q);
    await expect(rows.filter({ hasText: 'PF-2026-0141' }), q).toHaveCount(1);
    if (q !== 'claquettes tide') await expect(rows, q).toHaveCount(1);
  }
  await search.fill('AJ20261023-1 nova');
  await expect(rows).toHaveCount(0);
  await expect(page.locator('main')).toContainText('0 proforma');

  // Vue par semaine : une proforma d'une semaine passée est trouvée aussi
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Par semaine' }).click();
  await search.fill('');
  await expect(page.locator('main')).not.toContainText(oldId); // semaine passée : masquée sans recherche
  await search.fill('OLDPI-777');
  await expect(page.locator('main')).toContainText(oldId);
});

test('recherche rapide (Ctrl K) : n° de proforma fournisseur', async ({ page }) => {
  await resetApp(page);
  await seed(page);
  await setUser(page, 'david', 'proformas');
  await page
    .getByRole('button', { name: /Rechercher/ })
    .first()
    .click();
  const dlg = page.getByRole('dialog', { name: 'Recherche' });
  await dlg.getByRole('textbox').fill('AJ20261023-1');
  await dlg.getByText('PF-2026-0141').click();
  await expect(page).toHaveURL(/#\/proformas\/PF-2026-0141$/);
});
