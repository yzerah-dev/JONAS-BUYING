// Fournisseurs, vue liste : tri au clic sur chaque en-tête (▲ / ▼), filtre dans chaque en-tête, Top 5 / 10 / 20 en montant de commandes
import { load, proformaTotals, supplierAmountRanks, supplierRows, supplierStats, type State } from '../../src/data/store';
import { parseRange, rangeParam } from '../../src/components/ColumnHead';
import { expect, go, loginAs, resetApp, test } from './fixtures';
import type { Page } from '@playwright/test';

const names = (rows: ReturnType<typeof supplierRows>) => rows.map((r) => r.sup.name);
const byAmount = (s: State) =>
  s.suppliers
    .map((sup) => ({ sup, amount: supplierStats(s, sup.id).amount }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.sup.name.localeCompare(b.sup.name, 'fr', { sensitivity: 'base' }));

test('règle : tri dans les deux sens, filtres par colonne, Top N en montant (contre-valeur en euros)', () => {
  const s = load();
  const all = supplierRows(s, {});
  // Nom : A → Z, puis Z → A
  expect(names(all)).toEqual([...names(all)].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })));
  expect(names(supplierRows(s, { sort: 'nom', reverse: true }))).toEqual([...names(all)].reverse());
  // Montant : du plus gros au plus petit, puis l'inverse
  const desc = supplierRows(s, { sort: 'montant' }).map((r) => r.st.amount);
  expect(desc).toEqual([...desc].sort((a, b) => b - a));
  const asc = supplierRows(s, { sort: 'montant', reverse: true }).map((r) => r.st.amount);
  expect(asc).toEqual([...asc].sort((a, b) => a - b));
  // Conteneurs et statut
  const cs = supplierRows(s, { sort: 'conteneurs' }).map((r) => r.st.cs.length);
  expect(cs).toEqual([...cs].sort((a, b) => b - a));
  const st = supplierRows(s, { sort: 'statut' }).map((r) => !!r.sup.active);
  expect(st.indexOf(false) === -1 || st.lastIndexOf(true) < st.indexOf(false)).toBe(true);

  // Top 5 : les 5 plus gros montants, rien de plus ; même liste que le classement
  const ranked = byAmount(s);
  const top5 = supplierRows(s, { sort: 'montant', cols: { top: 5 } });
  expect(names(top5)).toEqual(ranked.slice(0, 5).map((r) => r.sup.name));
  const ranks = supplierAmountRanks(s);
  expect(ranks.size).toBe(Math.min(5, ranked.length));
  ranked.slice(0, 5).forEach((r, i) => expect(ranks.get(r.sup.id)).toBe(i + 1));
  // Un fournisseur sans commande n'entre jamais dans le top
  const none = s.suppliers.find((x) => supplierStats(s, x.id).amount === 0);
  if (none) expect(supplierRows(s, { cols: { top: 100 } }).some((r) => r.sup.id === none.id)).toBe(false);

  // Texte : nom, lieu, contact (sans accents ni majuscules)
  const one = s.suppliers.find((x) => x.contact?.email && x.city)!;
  expect(names(supplierRows(s, { cols: { nom: one.name.toUpperCase() } }))).toContain(one.name);
  const inCity = supplierRows(s, {
    cols: {
      lieu: one
        .city!.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase(),
    },
  });
  expect(names(inCity)).toContain(one.name);
  expect(inCity.every((r) => [r.sup.country, r.sup.city, r.sup.port].some((v) => v?.toLowerCase().includes(one.city!.toLowerCase())))).toBe(true);
  expect(names(supplierRows(s, { cols: { contact: one.contact.email } }))).toContain(one.name);
  expect(supplierRows(s, { cols: { contact: 'zzzz-introuvable' } })).toHaveLength(0);
  // Bornes comprises
  const max = Math.max(...all.map((r) => r.st.prods.length));
  const atLeast = supplierRows(s, { cols: { produits: { min: max } } });
  expect(atLeast.length).toBeGreaterThan(0);
  expect(atLeast.every((r) => r.st.prods.length === max)).toBe(true);
  expect(supplierRows(s, { cols: { produits: { max: max - 1 } } }).every((r) => r.st.prods.length <= max - 1)).toBe(true);
  // Statut
  expect(supplierRows(s, { cols: { statut: 'inactif' } }).every((r) => !r.sup.active)).toBe(true);
  expect(supplierRows(s, { cols: { statut: 'actif' } }).every((r) => r.sup.active)).toBe(true);
  // Plusieurs filtres se cumulent
  const topInactive = supplierRows(s, { cols: { top: 5, statut: 'inactif' } });
  expect(topInactive.length).toBeLessThanOrEqual(5);
  expect(topInactive.every((r) => !r.sup.active && r.st.amount > 0)).toBe(true);

  // Bornes dans l'adresse
  expect(parseRange('5~20')).toEqual({ min: 5, max: 20 });
  expect(parseRange('5~')).toEqual({ min: 5, max: undefined });
  expect(parseRange('~2,5')).toEqual({ min: undefined, max: 2.5 });
  expect(parseRange('abc~')).toBeUndefined();
  expect(parseRange(null)).toBeUndefined();
  expect(rangeParam({ min: 5 })).toBe('5~');
  expect(rangeParam({})).toBeNull();
});

test('montant commandes : une proforma annulée ne compte ni dans le montant, ni dans le reste à payer, ni dans le Top', () => {
  const s = load();
  const pf = s.proformas.find((p) => !p.cancelled && p.lines.length > 0 && supplierStats(s, p.supplierId).amount > 0)!;
  const before = supplierStats(s, pf.supplierId);
  const cancelled: State = {
    ...s,
    proformas: s.proformas.map((p) => (p.id === pf.id ? { ...p, cancelled: { at: '2026-12-24T10:00', by: 'Test', reason: 'Erreur de saisie' } } : p)),
  };
  const after = supplierStats(cancelled, pf.supplierId);
  const t = proformaTotals(s, pf);
  expect(after.amount).toBeCloseTo(before.amount - t.amount, 2);
  expect(after.amountCur[t.currency] ?? 0).toBeCloseTo((before.amountCur[t.currency] ?? 0) - t.amountCur, 2);
  expect(after.balanceOpen).toBeLessThanOrEqual(before.balanceOpen);
  // Toujours dans la liste du fournisseur (et dans le nombre de proformas)
  expect(after.pfs.map((p) => p.id)).toContain(pf.id);
  // Classement : sur le montant sans la proforma annulée
  const amounts = supplierRows(cancelled, { sort: 'montant' }).map((r) => r.st.amount);
  expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
});

type Sup = { id: string; name: string; active: boolean };
const suppliersOf = (page: Page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!).suppliers as Sup[];
  });

test('écran : clic sur l’en-tête = tri ▲ / ▼ ; entonnoir = filtre ; Top 5 en montant ; Effacer ; Retour garde tout', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  const sups = await suppliersOf(page);
  await go(page, 'fournisseurs');
  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  const table = page.getByRole('table', { name: 'Liste des fournisseurs' });
  const rowNames = () => table.locator('tbody tr td:first-child b').allInnerTexts();
  const head = (label: string) => table.locator('thead th', { hasText: label });

  // Nom : déjà trié A → Z ; un clic : Z → A ; encore un clic : retour A → Z
  await expect(table.locator('tbody tr')).toHaveCount(sups.length);
  const az = await rowNames();
  await expect(head('Fournisseur')).toHaveAttribute('aria-sort', 'ascending');
  await head('Fournisseur').locator('.colh-sort').click();
  await expect(head('Fournisseur')).toHaveAttribute('aria-sort', 'descending');
  await expect(page).toHaveURL(/tri=-nom/);
  await expect.poll(rowNames).toEqual([...az].reverse());
  await head('Fournisseur').locator('.colh-sort').click();
  await expect.poll(rowNames).toEqual(az);

  // Montant : du plus gros au plus petit au premier clic, badges Top 1 à Top 5
  await head('Montant commandes').locator('.colh-sort').click();
  await expect(head('Montant commandes')).toHaveAttribute('aria-sort', 'descending');
  await expect(page).toHaveURL(/tri=montant/);
  await expect(table.locator('tbody tr').first().locator('.sup-top')).toHaveText('Top 1');
  await expect(table.locator('.sup-top')).toHaveCount(5);

  // Filtre Montant : Top 5 → 5 lignes, Top 1 à Top 5 dans l'ordre
  await page.getByRole('button', { name: 'Filtrer la colonne Montant commandes' }).click();
  await page.getByRole('dialog', { name: 'Filtre Montant commandes' }).getByRole('option', { name: /Top 5/ }).click();
  await expect(page).toHaveURL(/c_top=5/);
  await expect(table.locator('tbody tr')).toHaveCount(5);
  await expect(table.locator('tbody .sup-top')).toHaveText(['Top 1', 'Top 2', 'Top 3', 'Top 4', 'Top 5']);
  await expect(page.locator('.page-head .pill')).toHaveText(`5 / ${sups.length} fournisseurs`);
  await expect(page.getByRole('button', { name: 'Filtrer la colonne Montant commandes' })).toHaveAttribute('aria-pressed', 'true');
  const top5 = await rowNames();

  // Retour depuis une fiche : tri et filtre gardés
  await table.locator('tbody tr').first().click();
  await expect(page).toHaveURL(/#\/fournisseurs\/[^?]+$/);
  await page.goBack();
  await expect(page.getByRole('table', { name: 'Liste des fournisseurs' }).locator('tbody tr')).toHaveCount(5);
  await expect.poll(rowNames).toEqual(top5);

  // Effacer les filtres : tous les fournisseurs
  await page.getByRole('button', { name: 'Effacer les filtres' }).click();
  await expect(table.locator('tbody tr')).toHaveCount(sups.length);

  // Filtre texte sur le fournisseur
  const target = sups[0];
  await page.getByRole('button', { name: 'Filtrer la colonne Fournisseur' }).click();
  await page.getByRole('dialog', { name: 'Filtre Fournisseur' }).getByLabel('Nom contient…').fill(target.name);
  await expect(table.locator('tbody tr').first()).toContainText(target.name);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Filtre Fournisseur' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Effacer les filtres' }).click();

  // Filtre numérique : au moins N produits
  await page.getByRole('button', { name: 'Filtrer la colonne Produits' }).click();
  await page.getByRole('dialog', { name: 'Filtre Produits' }).getByLabel('Minimum').fill('1');
  await expect(page).toHaveURL(/c_produits=1(~|%7E)/);
  await expect.poll(async () => (await table.locator('tbody tr td:nth-child(4)').allInnerTexts()).every((v) => Number(v) >= 1)).toBe(true);
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog', { name: 'Filtre Produits' })).toHaveCount(0);

  // Statut : inactifs seulement ; rien trouvé → message dans le tableau, en-têtes toujours là
  await page.getByRole('button', { name: 'Filtrer la colonne Statut' }).click();
  await page.getByRole('dialog', { name: 'Filtre Statut' }).getByRole('option', { name: 'Inactifs' }).click();
  const inactive = sups.filter((x) => !x.active).length;
  if (inactive) await expect(table.locator('tbody tr', { hasText: 'Inactif' }).first()).toBeVisible();
  else await expect(table).toContainText('Aucun fournisseur ne correspond à cette recherche.');
  await expect(page.getByRole('button', { name: 'Filtrer la colonne Statut' })).toBeVisible();

  // Le choix « Trier » suit les en-têtes
  await page.getByRole('button', { name: 'Effacer les filtres' }).click();
  await head('Conteneurs').locator('.colh-sort').click();
  await expect(page.getByRole('button', { name: 'Trier', exact: true })).toHaveText('Tri : nombre de conteneurs');
  await expect(page).toHaveURL(/tri=conteneurs/);
  await expect
    .poll(async () => {
      const cts = (await table.locator('tbody tr td:nth-child(6)').allInnerTexts()).map(Number);
      return cts.length === sups.length && cts.every((v, i) => i === 0 || cts[i - 1] >= v);
    })
    .toBe(true);
});

test('sans droit de voir les montants (Logistique) : pas de colonne montant, pas de Top, même avec l’adresse', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Logistique');
  const sups = await suppliersOf(page);
  await page.goto(page.url().replace(/#.*$/, '#/fournisseurs?vue=liste&c_top=5&tri=montant'));
  const table = page.getByRole('table', { name: 'Liste des fournisseurs' });
  await expect(table.locator('tbody tr')).toHaveCount(sups.length);
  await expect(table.locator('thead')).not.toContainText('Montant');
  await expect(page.locator('.sup-top')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Effacer les filtres' })).toHaveCount(0);
  // Les autres en-têtes trient et filtrent
  await expect(page.getByRole('button', { name: 'Filtrer la colonne Produits' })).toBeVisible();
});
