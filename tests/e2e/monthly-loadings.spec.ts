// Performance › Achats : montant de chargement attendu par mois (ETD), en USD par défaut, détail des proformas du mois
import { expect, go, loginAs, resetApp, test } from './fixtures';
import { loadingsByMonth } from '../../src/lib/cockpit';
import { load, proformaTotals } from '../../src/data/store';

test('calcul : somme des proformas par mois d’ETD, convertie en USD', () => {
  const s = load();
  const { months } = loadingsByMonth(s, '2026-11-14', 'USD');
  const dec = months.find((m) => m.key === '2026-12')!;
  const expected = s.proformas.filter((p) => p.etd.startsWith('2026-12')).reduce((t, p) => t + proformaTotals(s, p).amount / s.settings.fx.USD, 0);
  expect(dec.total).toBeCloseTo(expected, 2);
  expect(dec.shipped + dec.confirmed + dec.toSign).toBeCloseTo(dec.total, 2);
  expect(months[0].key).toBe('2026-08');
});

test('Performance › Achats : tableau mensuel en USD, bascule EUR, détail du mois', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'performance?vue=achats');
  const panel = page.getByRole('region', { name: 'Montant de chargement attendu par mois' });
  await expect(panel).toContainText('Ce mois-ci');
  await expect(panel.locator('.ml-kpi b').first()).toContainText('USD');
  // Clic sur décembre : proformas du mois
  await panel.getByRole('row', { name: /^décembre 2026/ }).click();
  const detail = panel.getByLabel('Détail décembre 2026');
  await expect(detail).toContainText('PF-2026-');
  await panel.getByRole('button', { name: 'EUR' }).click();
  await expect(panel.locator('.ml-kpi b').first()).toContainText('€');
});
