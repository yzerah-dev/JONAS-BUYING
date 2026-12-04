// Statut de proforma : automatique ; seuls la Direction et le Pilote le forcent (sans motif)
import { expect, go, loginAs, resetApp, test } from './fixtures';

test('forcer le statut : interdit à l’acheteur, permis à la Direction', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: /^Détails/ }).click();
  await expect(page.getByLabel('Forcer le statut')).toBeDisabled();
  await expect(page.getByText(/Statut automatique/)).toBeVisible();

  await loginAs(page, 'Rudy Zerah');
  await go(page, 'proformas/PF-2026-0146');
  await page.getByRole('button', { name: /^Détails/ }).click();
  const sel = page.getByLabel('Forcer le statut');
  await expect(sel).toBeEnabled();
  await sel.selectOption('en_dev');
  await expect(sel).toHaveValue('en_dev');
});
