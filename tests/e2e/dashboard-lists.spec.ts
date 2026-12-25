// Tableau de bord : listes détaillées (arrivées, conteneurs en mer, commandes en cours, paiements, à décider / retards / données à corriger)
import { containerEta, depositDue, load, type State } from '../../src/data/store';
import type { Container, Proforma } from '../../src/data/types';
import { dashboard } from '../../src/lib/dashboard';
import { orderRows, paymentRows, seaRows } from '../../src/lib/dashboardLists';
import { ctnShipped, pfLate, pfStage } from '../../src/portal/supplierActions';
import { expect, go, loginAs, resetApp, STORAGE_KEY, test } from './fixtures';

// Date « aujourd'hui » de la démo : 14/11/2026
const TODAY = '2026-11-14';

/** Conteneur PLAN-036 : arrive dans 3 jours, BL manquant, dédouanement en cours, pas de rendez-vous ; PLAN-035 : arrivée dépassée de 2 jours, livraison prévue */
function scenario(s0: State) {
  const get = (id: string) => s0.containers.find((c) => c.id === id)!;
  const a: Container = {
    ...get('PLAN-036'),
    etaReal: undefined,
    etaRevised: '2026-11-17',
    documents: ['Invoice.pdf', 'Packing List.xlsx'],
    docFiles: {},
    bl: undefined,
    customs: 'en_cours',
    deliveryDate: undefined,
  };
  const b: Container = { ...get('PLAN-035'), etaReal: undefined, etaRevised: '2026-11-12', deliveryDate: '2026-11-20' };
  // Acompte de PF-2026-0145 pas payé : dû le 16/10/2026
  const pf: Proforma = { ...s0.proformas.find((p) => p.id === 'PF-2026-0145')!, depositPaid: false };
  const s: State = { ...s0, containers: s0.containers.map((c) => (c.id === a.id ? a : c.id === b.id ? b : c)), proformas: s0.proformas.map((p) => (p.id === pf.id ? pf : p)) };
  return { s, a, b, pf };
}
async function inject(page: import('@playwright/test').Page, sc: ReturnType<typeof scenario>) {
  await page.evaluate(
    ([key, ctns, pf]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.containers = s.containers.map((x: { id: string }) => ctns.find((c) => c.id === x.id) ?? x);
      s.proformas = s.proformas.map((x: { id: string }) => (x.id === pf.id ? pf : x));
      localStorage.setItem(key, JSON.stringify(s));
    },
    [STORAGE_KEY, [sc.a, sc.b], sc.pf] as const,
  );
  await page.reload();
}

test('règles : conteneurs en mer / arrivées, commandes en cours, paiements, type et fournisseur de chaque point', () => {
  const { s, a, b, pf } = scenario(load());
  // En mer : tous les conteneurs partis pas arrivés, triés par arrivée ; arrivées : de J à J+7 seulement
  const sea = seaRows(s, TODAY, 'mer');
  expect(sea.map((r) => r.id)).toEqual(
    s.containers
      .filter((c) => c.status !== 'arrive' && ctnShipped(c, TODAY))
      .sort((x, y) => containerEta(x).localeCompare(containerEta(y)) || x.id.localeCompare(y.id, 'fr', { numeric: true }))
      .map((c) => c.id),
  );
  const ra = sea.find((r) => r.id === a.id)!;
  expect(ra).toMatchObject({ eta: '2026-11-17', etaKind: 'revisee', inDays: 3, customs: 'en_cours', deliveryDate: undefined });
  expect(ra.docs).toEqual([
    { label: 'BL', ok: false },
    { label: 'Invoice', ok: true },
    { label: 'Packing list', ok: true },
  ]);
  expect(ra.alerts.map((x) => x.k)).toEqual(['docs', 'delivery']);
  expect(ra.alerts[0].text).toBe('Documents manquants : BL');
  const rb = sea.find((r) => r.id === b.id)!;
  expect(rb.inDays).toBe(-2);
  // Livraison prévue le 20/11 : pas d'alerte « rendez-vous »
  expect(rb.alerts.map((x) => x.k)).toEqual(['eta_passed']);
  expect(rb.alerts[0].text).toBe('Arrivée dépassée de 2 j : conteneur pas encore marqué arrivé');
  expect(seaRows(s, TODAY, 'arrivees').map((r) => r.id)).toEqual([a.id]);

  // Commandes en cours : pas annulées, pas brouillon, pas arrivées ; étape et retard calculés comme le portail
  const orders = orderRows(s, TODAY);
  expect(orders.map((r) => r.id).sort()).toEqual(
    s.proformas
      .filter((p) => !p.cancelled && !p.order?.draft && p.status !== 'arrive')
      .map((p) => p.id)
      .sort(),
  );
  for (const r of orders) {
    expect(r.stage).toBe(pfStage(s, r.pf, TODAY).stage);
    expect(r.late).toBe(pfLate(s, r.pf, TODAY));
  }
  expect(orders.find((r) => r.id === pf.id)).toMatchObject({ deposit: 'en_retard', depositDue: depositDue(pf) });
  expect(orders.find((r) => r.pf.depositPct === 0)?.deposit ?? 'aucun').toBe('aucun');

  // Paiements : acompte en retard, montants identiques au chiffre du tableau de bord
  const pay = paymentRows(s, TODAY);
  const dep = pay.find((r) => r.pf.id === pf.id && r.kind === 'Acompte')!;
  expect(dep).toMatchObject({ due: '2026-10-16', overdue: true, inDays: -29, id: `pay-${pf.id}-Acompte--2026-10-16` });
  const d = dashboard(s, TODAY);
  expect(d.payLate.items.map((i) => i.id)).toEqual(d.payLateRows.map((r) => r.id));
  expect(d.payLateRows.every((r) => r.overdue)).toBe(true);
  expect(d.payWeekRows.every((r) => !r.overdue && r.due <= '2026-11-21')).toBe(true);
  const sum = d.payLateRows.filter((r) => r.cur === dep.cur).reduce((n, r) => n + r.v, 0);
  expect(d.payLate.amounts![dep.cur]).toBeCloseTo(sum, 6);

  // À décider, retards, données à corriger : chaque point a un type et un fournisseur
  for (const g of [d.decide, d.late, d.data]) for (const i of g.items) expect([g.key, i.kind, i.supplier]).toEqual([g.key, expect.any(String), expect.any(String)]);
  expect(d.atSea.note).toBe('dont 1 arrivée dépassée');
  expect(d.arrivals.note).toBe('dont 1 sans rendez-vous de livraison');
});

test('écran : arrivées et conteneurs en mer (arrivée, dédouanement, livraison, documents) avec filtres', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 900 });
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  const sc = scenario(load());
  await inject(page, sc);
  await go(page, 'tableau-de-bord');

  await page.getByRole('tab', { name: /Arrivées sous 7 jours/ }).click();
  const arr = page.getByRole('table', { name: 'Arrivées sous 7 jours' });
  for (const h of ['Transitaire', 'Compagnie · navire', 'Trajet · départ', 'Arrivée (ETA)', 'Dédouanement', 'Livraison entrepôt', 'Documents', 'Remplissage'])
    await expect(arr.locator('thead')).toContainText(h);
  await expect(arr.locator('tbody tr')).toHaveCount(1);
  const ra = arr.locator(`tbody tr[data-id="${sc.a.id}"]`);
  await expect(ra).toContainText('mar. 17/11/2026');
  await expect(ra).toContainText('Dans 3 jours · révisée');
  await expect(ra).toContainText('Dédouanement en cours');
  await expect(ra).toContainText('Pas de rendez-vous');
  await expect(ra.getByTitle('BL manquant')).toBeVisible();
  await expect(ra.getByTitle('Invoice reçu')).toBeVisible();

  const tile = page.getByRole('tab', { name: /Conteneurs en mer/ });
  await expect(tile).toContainText('dont 1 arrivée dépassée');
  await tile.click();
  const sea = page.getByRole('table', { name: 'Conteneurs en mer' });
  const n = Number((await tile.locator('.db-n').innerText()).replace(/\s/g, ''));
  await expect(sea.locator('tbody tr')).toHaveCount(n);
  await expect(sea.locator(`tbody tr[data-id="${sc.b.id}"]`)).toContainText('Dépassée de 2 j');
  await expect(sea.locator(`tbody tr[data-id="${sc.b.id}"]`)).toHaveClass(/late/);
  const chips = page.getByRole('group', { name: 'Afficher' });
  await chips.getByRole('button', { name: /Arrivée dépassée/ }).click();
  await expect(sea.locator('tbody tr')).toHaveCount(1);
  await chips.getByRole('button', { name: /Documents manquants/ }).click();
  await expect(sea.locator('tbody tr')).toHaveCount(1);
  await expect(sea.locator(`tbody tr[data-id="${sc.a.id}"]`)).toBeVisible();
});

test('écran : commandes en cours (étape, départ, booking, conteneurs, acompte) ; sans accès Finance : pas de montant', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 900 });
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  const sc = scenario(load());
  await inject(page, sc);
  await go(page, 'tableau-de-bord');
  const tile = page.getByRole('tab', { name: /Commandes en cours/ });
  await tile.click();
  const tbl = page.getByRole('table', { name: 'Commandes en cours' });
  const n = Number((await tile.locator('.db-n').innerText()).replace(/\s/g, ''));
  await expect(tbl.locator('tbody tr')).toHaveCount(n);
  for (const h of ['Étape', 'Commandée le', 'Départ prévu (ETD)', 'Booking', 'Conteneurs', 'Arrivée prévue', 'Montant', 'Acompte'])
    await expect(tbl.locator('thead')).toContainText(h);
  await expect(tbl.locator(`tbody tr[data-id="${sc.pf.id}"]`)).toContainText('En retard (dû le 16/10/2026)');
  const chips = page.getByRole('group', { name: 'Afficher' });
  await chips.getByRole('button', { name: /Acompte à payer/ }).click();
  await expect(tbl.locator(`tbody tr[data-id="${sc.pf.id}"]`)).toBeVisible();
  await chips.getByRole('button', { name: /^Toutes/ }).click();
  await page.getByLabel('Filtrer la liste').fill('PF-2026-0148');
  await expect(tbl.locator('tbody tr')).toHaveCount(1);

  // Logistique : pas d'accès Finance, pas de montant ni d'acompte
  await loginAs(page, 'Logistique');
  await go(page, 'tableau-de-bord');
  await page.getByRole('tab', { name: /Commandes en cours/ }).click();
  const t2 = page.getByRole('table', { name: 'Commandes en cours' });
  await expect(t2.locator('thead')).toContainText('Étape');
  await expect(t2.locator('thead')).not.toContainText('Montant');
  await expect(t2.locator('thead')).not.toContainText('Acompte');
});

test('écran : paiements en retard (acompte / solde, montant en devise, retard) ; à décider : type, fournisseur, filtre par type', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 900 });
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  const sc = scenario(load());
  await inject(page, sc);
  await go(page, 'tableau-de-bord');
  await page.getByRole('tab', { name: /Paiements en retard/ }).click();
  const pay = page.getByRole('table', { name: 'Paiements en retard' });
  for (const h of ['Commande', 'Fournisseur', 'Type', 'Conteneur', 'Montant', 'Échéance', 'Retard / délai']) await expect(pay.locator('thead')).toContainText(h);
  const row = pay.locator(`tbody tr[data-id="pay-${sc.pf.id}-Acompte--2026-10-16"]`);
  await expect(row).toContainText('Acompte');
  await expect(row).toContainText('ven. 16/10/2026');
  await expect(row).toContainText('29 j de retard');

  await page.getByRole('tab', { name: /À décider/ }).click();
  const dec = page.getByRole('table', { name: 'À décider' });
  for (const h of ['Type', 'Fournisseur', 'Détail', 'Date', 'Retard / délai', 'Qui agit']) await expect(dec.locator('thead')).toContainText(h);
  const all = await dec.locator('tbody tr').count();
  const chips = page.getByRole('group', { name: 'Afficher' });
  await chips.getByRole('button', { name: /^Offre de prix/ }).click();
  const offers = await dec.locator('tbody tr').count();
  expect(offers).toBeGreaterThan(0);
  expect(offers).toBeLessThan(all);
  for (const t of await dec.locator('tbody tr td:nth-child(2)').allInnerTexts()) expect(t).toBe('Offre de prix');
});
