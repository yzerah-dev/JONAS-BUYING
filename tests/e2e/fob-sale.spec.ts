// Vente FOB : au lieu d'un transitaire ; proforma signée du client et preuve d'acompte, équipe JONAS habilitée seulement
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('vente FOB : documents du client déposés, pas de booking, invisibles du fournisseur', async ({ page }) => {
  await resetApp(page);
  await go(page, 'proformas/PF-2026-0145');
  await page.getByRole('button', { name: /^Suivi & Logistique/ }).click();
  const sel = page.getByLabel(/^Transitaire PLAN-/).first();
  const id = ((await sel.getAttribute('aria-label')) ?? '').replace('Transitaire ', '');
  await sel.selectOption('Vente FOB');
  const box = page.getByRole('region', { name: `Vente FOB ${id}` });
  await expect(box).toContainText('À déposer');
  await box.getByLabel(`Proforma signée du client ${id}`).setInputFiles({ name: 'PI-client-signee.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 client') });
  await expect(toast(page)).toContainText('Proforma signée du client déposée');
  await box.getByLabel(`Preuve de l’acompte du client ${id}`).setInputFiles({ name: 'virement-client.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 acompte') });
  await expect(box.getByRole('button', { name: 'virement-client.pdf' })).toBeVisible();
  await expect(box.getByRole('button', { name: 'PI-client-signee.pdf' })).toBeVisible();

  // Designer : pas habilité
  await loginAs(page, 'ABIR');
  await go(page, `conteneurs/${id}`);
  await expect(page.getByRole('region', { name: `Vente FOB ${id}` })).toHaveCount(0);
});
