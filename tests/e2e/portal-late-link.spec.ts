// Portail › À faire : un groupe de commandes (ex. « commandes en retard → Mettre à jour les dates ») ouvre « Mes commandes »
// limitée à ces commandes, pas toute la liste. « Tout afficher » revient à la liste complète.
import { STORAGE_KEY, expect, resetApp, setUser, test } from './fixtures';
import { load } from '../../src/data/store';
import { addDays, TODAY } from '../../src/lib/format';
import { groupTo, pfLate, type SupplierAction } from '../../src/portal/supplierActions';

const act = (id: string, to: string, pfIds: string[]): SupplierAction => ({ id, kind: 'late', urgency: 'late', pfIds, productIds: [], n: 1, to }) as SupplierAction;

test('lien d’un groupe : une tâche → la sienne ; des commandes → seulement celles-ci ; autres listes → la page', () => {
  expect(groupTo([act('a', '/portail/proformas?pf=PF-1', ['PF-1'])])).toBe('/portail/proformas?pf=PF-1');
  expect(groupTo([act('a', '/portail/proformas?pf=PF-1', ['PF-1']), act('b', '/portail/proformas?pf=PF-2', ['PF-2'])])).toBe(
    `/portail/commandes?pfs=${encodeURIComponent('PF-1,PF-2')}&k=late`,
  );
  expect(groupTo([act('a', '/portail/conteneurs?c=C1', ['PF-1']), act('b', '/portail/conteneurs?c=C2', ['PF-2'])])).toBe('/portail/conteneurs');
});

test('« Mettre à jour les dates » : seulement les commandes en retard, puis « Tout afficher »', async ({ page }) => {
  // Deux commandes de Tide passent en retard (départ prévu il y a un mois, rien n'est parti)
  const s = load();
  const past = addDays(TODAY, -30);
  const late = s.proformas
    .filter((pf) => pf.supplierId === 'tide')
    .filter((pf) => pfLate({ ...s, proformas: s.proformas.map((x) => (x.id === pf.id ? { ...x, etd: past } : x)) }, { ...pf, etd: past }))
    .slice(0, 2)
    .map((pf) => pf.id);
  expect(late).toHaveLength(2);

  await resetApp(page);
  await page.evaluate(
    ([key, ids, etd]) => {
      const st = JSON.parse(localStorage.getItem(key as string)!);
      for (const pf of st.proformas) if ((ids as string[]).includes(pf.id)) pf.etd = etd;
      localStorage.setItem(key as string, JSON.stringify(st));
      localStorage.setItem('jonas-buying-lang', 'fr');
    },
    [STORAGE_KEY, late, past] as const,
  );
  await setUser(page, 'sup-tide', 'portail/a-faire');
  const row = page.locator('.ph-row[data-kind="late"]');
  await expect(row).toContainText('2 commande(s) en retard');
  await row.getByRole('link', { name: 'Mettre à jour les dates' }).click();

  await expect(page).toHaveURL(/#\/portail\/commandes\?pfs=/);
  const main = page.locator('main');
  await expect(main.locator('tr[data-pf]')).toHaveCount(2);
  expect((await main.locator('tr[data-pf]').evaluateAll((trs) => trs.map((t) => t.getAttribute('data-pf')))).sort()).toEqual([...late].sort());
  await expect(main.locator('.po-only')).toContainText('Commandes concernées 2');
  await expect(main.locator('tr.po-late')).toHaveCount(2);
  // Sur chaque ligne, l'action proposée est celle qui a mené ici
  for (const id of late) await expect(main.locator(`tr[data-pf="${id}"] .po-go`)).toHaveText('Mettre à jour les dates');
  await expect(main.locator('.pf-week-head')).toContainText('Commandes concernées');

  // Tout afficher : retour à la liste complète
  const total = s.proformas.filter((pf) => pf.supplierId === 'tide' && !pf.order?.draft && !pf.cancelled).length;
  await main.getByRole('button', { name: 'Tout afficher' }).click();
  await expect(page).not.toHaveURL(/pfs=/);
  await expect(main.locator('.po-only')).toHaveCount(0);
  await main.getByRole('button', { name: /^Toutes/ }).click();
  await expect(main.locator('tr[data-pf]')).toHaveCount(total);
});
