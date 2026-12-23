// Proforma sans ETA (création automatique du 23/12) : jamais de page blanche ; ETA toujours calculée à la création (ETD + 35 j)
import { expect, resetApp, setUser, test } from './fixtures';
import type { Page } from '@playwright/test';
import { TRANSIT_DAYS, etaAfterEtd, etaFromEtd, isAllowed, load, reducer } from '../../src/data/store';
import { addDays, diffDays, fdate, fshort, isoWeek, monthKey, monthLabel, weekKey, weekLabel, weekRange, weekStart } from '../../src/lib/format';
import { FMT_EN, FMT_ZH } from '../../src/i18n/format';

test('dates vides : affichage « — », calculs null, jamais d’exception ; dates normales inchangées', () => {
  for (const d of [undefined, null, '', 'n/a'] as const) {
    expect(fdate(d)).toBe('—');
    expect(fshort(d)).toBe('—');
    expect(weekLabel(d)).toBe('—');
    expect(weekRange(d)).toBe('—');
    expect(FMT_EN.weekLabel(d)).toBe('—');
    expect(FMT_EN.fdate(d)).toBe('—');
    expect(FMT_ZH.weekLabel(d)).toBe('—');
    expect(FMT_ZH.fdate(d)).toBe('—');
    expect(addDays(d, 35)).toBeNull();
    expect(diffDays(d, '2027-02-15')).toBeNull();
    expect(diffDays('2027-02-15', d)).toBeNull();
    expect(isoWeek(d)).toBeNull();
    expect(weekStart(d)).toBeNull();
    expect(weekKey(d)).toBe('');
    expect(monthKey(d)).toBe('');
  }
  expect(monthLabel('')).toBe('—');
  expect(addDays('2027-02-15', 35)).toBe('2027-03-22');
  expect(diffDays('2027-03-22', '2027-02-15')).toBe(35);
  expect(fdate('2027-03-22')).toBe('22/03/2027');
  expect(weekLabel('2027-03-22')).toBe('S12');
  expect(weekKey('2027-03-22')).toBe('2027-12');
});

test('création : sans ETA fournie, ETA = ETD + 35 j ; ETA fournie gardée ; ETD décalé sans ETA : recalculée', () => {
  expect(TRANSIT_DAYS).toBe(35);
  expect(etaFromEtd('2027-02-15')).toBe('2027-03-22');
  const s = { ...load(), currentUserId: 'david' };
  const sup = s.suppliers.find((x) => x.active)!.id;
  const base = {
    type: 'createProforma' as const,
    supplierId: sup,
    title: 'Création auto – à valider',
    etd: '2027-02-15',
    lines: [{ newProduct: { name: 'Article test', pcb: 10, cbmCarton: 0.05 }, qty: 100, price: 1 }],
  };
  expect(isAllowed(s, { ...base, id: 'PF-T-ETA1' })).toBe(true);
  const s1 = reducer(s, { ...base, id: 'PF-T-ETA1' });
  const pf1 = s1.proformas.find((p) => p.id === 'PF-T-ETA1')!;
  expect(pf1.eta).toBe('2027-03-22');
  const s2 = reducer(s1, { ...base, id: 'PF-T-ETA2', eta: '2027-04-01' });
  expect(s2.proformas.find((p) => p.id === 'PF-T-ETA2')!.eta).toBe('2027-04-01');
  // ETD changé : ETA décalée d'autant ; absente : recalculée d'après le nouvel ETD
  expect(etaAfterEtd({ etd: '2027-02-15', eta: '2027-04-01' }, '2027-02-22')).toBe('2027-04-08');
  expect(etaAfterEtd({ etd: '2027-02-15', eta: undefined as unknown as string }, '2027-02-22')).toBe('2027-03-29');
  const noEta = { ...s1, proformas: s1.proformas.map((p) => (p.id === 'PF-T-ETA1' ? { ...p, eta: undefined as unknown as string } : p)) };
  const s3 = reducer(noEta, { type: 'setProformaEtd', id: 'PF-T-ETA1', etd: '2027-03-01' });
  const pf3 = s3.proformas.find((p) => p.id === 'PF-T-ETA1')!;
  expect(pf3.eta).toBe('2027-04-05');
  // L'échéance du solde suit sa propre règle, inchangée
  expect(pf3.balanceDue).toBe(reducer(s1, { type: 'setProformaEtd', id: 'PF-T-ETA1', etd: '2027-03-01' }).proformas.find((p) => p.id === 'PF-T-ETA1')!.balanceDue);
});

/** Toutes les proformas de démo sans ETA ni échéance de solde (cas des créations automatiques) */
async function dropDates(page: Page, fields: string[]) {
  await page.evaluate((fs) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    for (const p of st.proformas) for (const f of fs) delete p[f];
    localStorage.setItem(k, JSON.stringify(st));
  }, fields);
}

test('écrans : proformas sans ETA ni échéance de solde — détail, liste, conteneurs, booking, finance, tableaux de bord, portail : aucune erreur', async ({ page }) => {
  await resetApp(page);
  await dropDates(page, ['eta', 'balanceDue']);
  const broken: string[] = [];
  const visit = async (user: string, route: string) => {
    await setUser(page, user, route);
    await expect(page.locator('main')).toBeVisible();
    await page.waitForTimeout(300);
    const err = page.locator('.page-error');
    if (await err.count()) broken.push(`${route} : ${await err.locator('code').textContent()}`);
  };
  for (const route of [
    '',
    'proformas/PF-2026-0141',
    'proformas',
    'conteneurs',
    'booking',
    'finance',
    'tableau-de-bord',
    'performance',
    'design',
    'fournisseurs/sup-tide',
    'produits',
  ])
    await visit('direction', route);
  // Fiches produit commandés (tri des commandes par ETA)
  const pid = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    return JSON.parse(localStorage.getItem(k)!).proformas.find((p: { id: string }) => p.id === 'PF-2026-0141').lines[0].productId as string;
  });
  await visit('direction', `produits/${pid}`);
  for (const route of ['portail', 'portail/proformas', 'portail/finance', 'portail/booking', 'portail/chargement', 'portail/proformas?pf=PF-2026-0141'])
    await visit('sup-tide', route);
  for (const route of ['transitaire/a-booker', 'transitaire/en-mer']) await visit('fwd-logfret', route);
  await setUser(page, 'direction', 'mobile');
  await expect(page.locator('body')).not.toBeEmpty();
  expect(broken).toEqual([]);
  await setUser(page, 'direction', 'proformas/PF-2026-0141');
  await expect(page.getByRole('heading', { name: /Proforma PF-2026-0141/ })).toBeVisible();
});

test('une page qui plante affiche un message (pas de page blanche) ; les autres pages restent utilisables', async ({ page }) => {
  await resetApp(page);
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    st.proformas.find((p: { id: string }) => p.id === 'PF-2026-0141').history = 5; // donnée mal formée, lue par la seule page de détail
    localStorage.setItem(k, JSON.stringify(st));
  });
  await setUser(page, 'direction', 'proformas/PF-2026-0141');
  await expect(page.getByRole('heading', { name: /Proforma PF-2026-0141/ })).toBeVisible();
  await page.locator('main').getByRole('button', { name: 'Historique', exact: true }).click();
  const box = page.getByRole('alert', { name: 'Cette page n’a pas pu s’afficher' });
  await expect(box).toBeVisible();
  await expect(box).toContainText('Rien n’a été modifié');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.locator('.sidebar').getByRole('link', { name: 'Conteneurs' }).click();
  await expect(page.locator('main h1').first()).toBeVisible();
  await expect(box).toHaveCount(0);
});
