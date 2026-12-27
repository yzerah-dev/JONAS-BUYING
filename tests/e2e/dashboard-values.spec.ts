// Tableau de bord : chaque chiffre et chaque ligne sont valorisés (valeur de la marchandise concernée), sans compter deux fois la même marchandise
import { containerValueCur, load, proformaTotals } from '../../src/data/store';
import type { Container, Proforma } from '../../src/data/types';
import { mergeCur, type CurSum } from '../../src/lib/curr';
import { dashboard } from '../../src/lib/dashboard';
import { ctnGoods, goodsValue, pfGoods, productGoods } from '../../src/lib/goods';
import { expect, go, loginAs, resetApp, test } from './fixtures';

const TODAY = '2026-11-14';

test('règle : valeur de la marchandise, sans doublon (ligne entière, parts de conteneurs, devises)', () => {
  const s = load();
  const pf: Proforma = {
    ...s.proformas[0],
    id: 'PF-T',
    currency: 'USD',
    lines: [
      { ...s.proformas[0].lines[0], productId: 'A', qty: 100, price: 2 },
      { ...s.proformas[0].lines[0], productId: 'B', qty: 10, price: 5 },
    ],
  };
  const pf2: Proforma = { ...pf, id: 'PF-E', currency: 'EUR', lines: [{ ...pf.lines[0], productId: 'A', qty: 1, price: 7 }] };
  const ctn = (id: string, qty: number): Container => ({ ...s.containers[0], id, allocations: [{ proformaId: 'PF-T', productId: 'A', qty }] });
  const st = { ...s, proformas: [pf, pf2] };
  // Une ligne entière : quantité × prix
  expect(goodsValue(pfGoods(pf))).toEqual({ USD: 250 });
  expect(goodsValue(pfGoods(pf, 'B'))).toEqual({ USD: 50 });
  expect(goodsValue(productGoods([pf, pf2], 'A'))).toEqual({ USD: 200, EUR: 7 });
  // Deux conteneurs qui se partagent la ligne A : leurs parts s'additionnent
  expect(goodsValue(ctnGoods(st, ctn('C1', 40)), ctnGoods(st, ctn('C2', 60)))).toEqual({ USD: 200 });
  // Le même conteneur deux fois : compté une fois
  expect(goodsValue(ctnGoods(st, ctn('C1', 40)), ctnGoods(st, ctn('C1', 40)))).toEqual({ USD: 80 });
  // La commande entière et un de ses conteneurs : la marchandise n'est comptée qu'une fois
  expect(goodsValue(pfGoods(pf), ctnGoods(st, ctn('C1', 40)))).toEqual({ USD: 250 });
  // Commande introuvable : ignorée (jamais inventée), l'écran ne plante pas
  expect(goodsValue(ctnGoods(st, { ...ctn('C3', 5), allocations: [{ proformaId: 'PF-ABSENTE', productId: 'A', qty: 5 }] }))).toEqual({});
  // Même règle que la valeur d'un conteneur partout ailleurs
  expect(containerValueCur(st, ctn('C1', 40))).toEqual({ USD: 80 });
});

test('règle : tuiles et lignes du tableau de bord valorisées (à décider, retards, en mer, données)', () => {
  const s = load();
  const d = dashboard(s, TODAY);
  // Conteneurs en mer : chaque ligne = valeur du conteneur, la tuile = leur somme
  expect(d.seaRows.length).toBeGreaterThan(0);
  const sum: CurSum = {};
  for (const r of d.seaRows) {
    const c = s.containers.find((x) => x.id === r.id)!;
    expect(r.value).toEqual(containerValueCur(s, c));
    expect(d.atSea.items.find((i) => i.id === r.id)?.value).toEqual(r.value);
    mergeCur(sum, r.value);
  }
  expect(d.atSea.amounts).toEqual(sum);
  // À décider : une PI à signer vaut le montant de la commande
  const sign = d.decide.items.filter((i) => i.id.startsWith('sign-'));
  expect(sign.length).toBeGreaterThan(0);
  for (const i of sign) {
    const pf = s.proformas.find((p) => p.id === i.label)!;
    const t = proformaTotals(s, pf);
    expect(i.value).toEqual({ [t.currency]: t.amountCur });
  }
  // Chaque tuile = la marchandise de ses lignes, sans doublon
  for (const g of [d.decide, d.late, d.atSea, d.data]) expect(g.amounts ?? {}).toEqual(goodsValue(...g.items.map((i) => i.goods)));
  // Commandes en cours : montant des commandes (inchangé)
  expect(Object.keys(d.inProgress.amounts ?? {}).length).toBeGreaterThan(0);
});

test('écran : valeur sur les tuiles et colonne « Valeur » des listes (Finance) ; sans accès Finance : aucun montant', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 900 });
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'tableau-de-bord');
  const sea = page.getByRole('tab', { name: /Conteneurs en mer/ });
  await expect(sea.locator('.db-amount')).toHaveText('210 000,00 €');
  await sea.click();
  const tbl = page.getByRole('table', { name: 'Conteneurs en mer' });
  await expect(tbl.locator('thead')).toContainText('Valeur');
  await expect(tbl.locator('tbody tr[data-id="PLAN-035"]')).toContainText('110 000 €');
  await expect(page.getByRole('region', { name: 'Conteneurs en mer' }).locator('.db-total')).toHaveText('210 000,00 €');
  const decide = page.getByRole('tab', { name: /À décider/ });
  await expect(decide.locator('.db-amount')).toHaveText('320 000,00 €');
  await decide.click();
  const t2 = page.getByRole('table', { name: 'À décider' });
  await expect(t2.locator('thead')).toContainText('Valeur');
  await expect(t2.locator('tbody tr[data-id="sign-PF-2026-0151"]')).toContainText('120 000 €');

  // Logistique : pas d'accès Finance
  await loginAs(page, 'Logistique');
  await go(page, 'tableau-de-bord');
  await expect(page.locator('.db-amount')).toHaveCount(0);
  await page.getByRole('tab', { name: /Conteneurs en mer/ }).click();
  await expect(page.getByRole('table', { name: 'Conteneurs en mer' }).locator('thead')).not.toContainText('Valeur');
  await page.getByRole('tab', { name: /À décider/ }).click();
  await expect(page.getByRole('table', { name: 'À décider' }).locator('thead')).not.toContainText('Valeur');
});
