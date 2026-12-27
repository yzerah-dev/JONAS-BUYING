// Portail fournisseur : tableau de bord à icônes. 5 chiffres valorisés (commandes non validées, produits à compléter,
// conteneurs à booker, conteneurs sur l'eau, consolidation à valider) ; un clic affiche la liste ; « Toutes les demandes » garde l'ancienne liste.
import { load, proformaTotals, type State } from '../../src/data/store';
import type { Container, Proforma } from '../../src/data/types';
import { curSumLabel } from '../../src/lib/curr';
import { ctnGoodsValue, orderWait, productOrderValue, supplierDashboard } from '../../src/portal/supplierDashboard';
import { expect, go, resetApp, setUser, STORAGE_KEY, test } from './fixtures';

// Date « aujourd'hui » de la démo : 14/11/2026
const TODAY = '2026-11-14';

/**
 * Xiamen Tide Living : PF-2026-0152 redevient « proforma à déposer », PF-2026-0141 a un avenant JONAS à accepter,
 * PLAN-040 est à booker avec une date de chargement proposée par JONAS et un plan de chargement demandé.
 */
function scenario(s0: State) {
  const pfA: Proforma = { ...s0.proformas.find((p) => p.id === 'PF-2026-0152')!, status: 'a_signer', versions: undefined };
  const b0 = s0.proformas.find((p) => p.id === 'PF-2026-0141')!;
  const pfB: Proforma = {
    ...b0,
    changeRequests: [
      {
        id: 'cr-test',
        productId: b0.lines[0].productId,
        qty: b0.lines[0].qty + 100,
        qtyBefore: b0.lines[0].qty,
        priceBefore: b0.lines[0].price,
        reason: 'Test',
        at: '2026-11-10T09:00',
        by: 'JONAS',
        status: 'pending',
        side: 'jonas',
      },
    ],
  };
  const ctn: Container = {
    ...s0.containers.find((c) => c.id === 'PLAN-040')!,
    status: 'a_booker',
    loading: { date: '2026-11-25', status: 'proposed' },
    planRequested: true,
    planValidated: false,
  };
  const s: State = {
    ...s0,
    proformas: s0.proformas.map((p) => (p.id === pfA.id ? pfA : p.id === pfB.id ? pfB : p)),
    containers: s0.containers.map((c) => (c.id === ctn.id ? ctn : c)),
  };
  return { s, pfA, pfB, ctn };
}
async function inject(page: import('@playwright/test').Page, sc: ReturnType<typeof scenario>) {
  await page.evaluate(
    ([key, pfs, ctn]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.proformas = s.proformas.map((x: { id: string }) => pfs.find((p) => p.id === x.id) ?? x);
      s.containers = s.containers.map((x: { id: string }) => (x.id === ctn.id ? ctn : x));
      localStorage.setItem(key, JSON.stringify(s));
    },
    [STORAGE_KEY, [sc.pfA, sc.pfB], sc.ctn] as const,
  );
}

test('règles : chiffres, valeurs (devise des commandes) et listes du tableau de bord fournisseur', () => {
  const sc = scenario(load());
  const { s } = sc;
  // Où en est une commande pas encore validée, et qui doit agir
  expect(orderWait(sc.pfA)).toEqual({ wait: 'toUpload', who: 'you' });
  expect(orderWait(sc.pfB)).toEqual({ wait: 'amendment', who: 'you' });
  expect(orderWait({ ...sc.pfA, versions: [{ version: 1, status: 'a_signer' } as never] })).toEqual({ wait: 'toSign', who: 'jonas' });
  expect(orderWait({ ...sc.pfB, changeRequests: sc.pfB.changeRequests!.map((r) => ({ ...r, side: undefined })) })).toEqual({ wait: 'changeAsked', who: 'jonas' });
  expect(orderWait({ ...sc.pfB, changeRequests: [] })).toBeNull();

  const d = supplierDashboard(s, 'tide', undefined, TODAY);
  // 1. Commandes non validées : valeur = montant de chaque commande, dans sa devise
  expect(d.orders.map((r) => [r.id, r.wait, r.who])).toEqual([
    ['PF-2026-0141', 'amendment', 'you'],
    ['PF-2026-0152', 'toUpload', 'you'],
  ]);
  const amount = (pf: Proforma) => proformaTotals(s, pf).amountCur;
  expect(d.values.orders).toEqual({ EUR: amount(sc.pfA) + amount(sc.pfB) });
  expect(d.notes.orders).toBe(2);

  // 2. Produits à compléter : une ligne par produit, valeur = quantité × prix de ses lignes dans les commandes qui l'attendent
  expect(d.products.map((r) => r.id).sort()).toEqual(['CP-C042', 'CP-T001', 'YD-H008']);
  for (const r of d.products) {
    expect(r.fields).toBeGreaterThan(0);
    expect(r.value).toEqual(
      productOrderValue(
        s.proformas.filter((p) => r.pfIds.includes(p.id)),
        r.id,
      ),
    );
  }
  expect(curSumLabel(d.values.products)).toBe(curSumLabel(d.products.reduce((m, r) => ({ EUR: (m.EUR ?? 0) + (r.value.EUR ?? 0) }), {} as Record<string, number>)));

  // 3. Conteneurs à booker : date de chargement proposée par JONAS = à confirmer par le fournisseur
  expect(d.toBook.map((r) => [r.id, r.todo])).toEqual([['PLAN-040', 'confirmDate']]);
  expect(d.values.toBook).toEqual(ctnGoodsValue(s, sc.ctn));
  expect(d.notes.toBook).toBe(1);

  // 4. Conteneurs sur l'eau : partis, pas arrivés ; valeur des marchandises
  expect(d.atSea.map((r) => r.id)).toEqual(['PLAN-034']);
  expect(d.values.atSea).toEqual(ctnGoodsValue(s, s.containers.find((c) => c.id === 'PLAN-034')!));

  // 5. Consolidation à valider : plan demandé par JONAS, pas encore validé
  expect(d.plan.map((r) => [r.id, r.todo])).toEqual([['PLAN-040', 'plan']]);

  // Autres demandes : jamais celles déjà comptées dans les 5 chiffres
  expect(d.others.map((o) => o.kind)).not.toEqual(expect.arrayContaining(['pfUpload', 'amendment', 'fields', 'loadingDate', 'plan']));
  expect(d.others.find((o) => o.kind === 'docs')?.value).toEqual(ctnGoodsValue(s, s.containers.find((c) => c.id === 'PLAN-037')!));
});

test('écran : 5 chiffres à icônes valorisés, liste au clic, FR / EN, ancienne liste sur « Toutes les demandes »', async ({ page }) => {
  await resetApp(page);
  const sc = scenario(load());
  await inject(page, sc);
  const d = supplierDashboard(sc.s, 'tide', undefined, TODAY);
  await setUser(page, 'sup-tide', 'portail');

  // Menu : « Tableau de bord » en premier, sans pastille rouge
  const first = page.locator('nav.sidebar a').first();
  await expect(first).toHaveText('Tableau de bord');
  await expect(first.locator('.pill')).toHaveCount(0);

  const tiles = page.getByRole('tablist', { name: 'Vos chiffres clés' });
  const tile = (name: string) => tiles.getByRole('tab', { name: new RegExp(name) });
  await expect(tiles.getByRole('tab')).toHaveCount(5);
  await expect(tile('Commandes non validées')).toContainText('2');
  await expect(tile('Commandes non validées')).toContainText(curSumLabel(d.values.orders));
  await expect(tile('Commandes non validées')).toContainText('dont 2 à vous');
  await expect(tile('Produits à compléter')).toContainText(curSumLabel(d.values.products));
  await expect(tile('Conteneurs à booker')).toContainText('dont 1 date(s) de chargement à confirmer');
  await expect(tile('Conteneurs sur l’eau')).toContainText(curSumLabel(d.values.atSea));
  await expect(tile('Consolidation à valider')).toContainText('1');

  // Clic sur un chiffre : sa liste, avec la valeur de chaque ligne
  await tile('Commandes non validées').click();
  await expect(page).toHaveURL(/vue=orders/);
  const list = page.getByRole('region', { name: 'Commandes non validées' });
  await expect(list.locator('tbody tr')).toHaveCount(2);
  const rowA = list.locator('tbody tr', { hasText: 'PF-2026-0152' });
  await expect(rowA).toContainText('Proforma à déposer');
  await expect(rowA).toContainText(curSumLabel({ EUR: proformaTotals(sc.s, sc.pfA).amountCur }));
  await expect(rowA.getByRole('link', { name: 'Déposer la proforma' })).toHaveAttribute('href', '#/portail/proformas?pf=PF-2026-0152');
  await expect(list.locator('tbody tr', { hasText: 'PF-2026-0141' })).toContainText('Modification JONAS à accepter');

  await tile('Conteneurs à booker').click();
  const ctn = page.getByRole('region', { name: 'Conteneurs à booker' }).locator('tbody tr');
  await expect(ctn).toHaveCount(1);
  await expect(ctn).toContainText('25/11/2026');
  await expect(ctn).toContainText('Proposée par JONAS : à confirmer');
  await expect(ctn.getByRole('link', { name: 'Confirmer la date' })).toHaveAttribute('href', '#/portail/chargement?c=PLAN-040');

  await tile('Consolidation à valider').click();
  await expect(page.getByRole('region', { name: 'Consolidation à valider' }).getByRole('link', { name: 'Valider le plan' })).toBeVisible();

  // Autres demandes : raccourcis valorisés quand c'est possible
  const others = page.getByRole('region', { name: 'Autres demandes' });
  await expect(others.locator('[data-kind=docs]')).toContainText(curSumLabel(d.others.find((o) => o.kind === 'docs')!.value));
  await expect(others.locator('[data-kind=pack]')).toContainText('pack(s) à valider');

  // Anglais
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Your key figures' }).getByRole('tab', { name: /Orders not yet confirmed/ })).toContainText('2 waiting for you');

  // L'ancienne liste « À faire » reste accessible : lien et cloche
  await page.getByRole('button', { name: 'FR', exact: true }).click();
  await others.getByRole('link', { name: 'Toutes les demandes' }).click();
  await expect(page).toHaveURL(/#\/portail\/a-faire$/);
  await expect(page.locator('.ph-card[data-kind="pfUpload"]')).toBeVisible();
  await expect(page.locator('nav.sidebar a').first()).toHaveClass(/active/);
  await go(page, 'portail');
  await page.getByRole('link', { name: /Tâches en attente/ }).click();
  await expect(page).toHaveURL(/#\/portail\/a-faire$/);
});
