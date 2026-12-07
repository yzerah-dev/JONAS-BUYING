// Accès plateforme donné directement au fournisseur : identifiant + mot de passe générés par JONAS
import type { State } from '../../src/data/store';
import { expect, go, loginAs, resetApp, STORAGE_KEY, test, toast } from './fixtures';

const state = (page: import('@playwright/test').Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), STORAGE_KEY) as Promise<State>;

test('fiche fournisseur : créer un identifiant et un mot de passe, message à transmettre, nouveau mot de passe', async ({ page }) => {
  await resetApp(page);
  await go(page, 'fournisseurs/tide');
  await page.getByRole('button', { name: /^Contacts/ }).click();
  const card = page.getByRole('region', { name: 'Accès plateforme' });
  await card.getByRole('button', { name: 'Créer un accès' }).click();
  const form = card.getByRole('form', { name: 'Nouvel accès' });
  await form.getByLabel('Nom du contact').fill('Lily Wang');
  await form.getByLabel('Identifiant de connexion').fill('Lily Tide');
  await expect(form.getByLabel('Identifiant de connexion')).toHaveValue('lilytide');
  await form.getByRole('button', { name: 'Créer l’identifiant et le mot de passe' }).click();
  await expect(toast(page)).toContainText('Accès plateforme créé');
  const shown = card.getByRole('status', { name: 'Accès à transmettre' });
  await expect(shown.locator('[data-k=login]')).toHaveText('lilytide');
  const pw1 = (await shown.locator('[data-k=password]').textContent())!;
  expect(pw1).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
  // Le mot de passe ne va jamais dans l'état partagé
  const s = await state(page);
  const u = s.users.find((x) => x.login === 'lilytide')!;
  expect(u).toMatchObject({ role: 'fournisseur', supplierId: 'tide', name: 'Lily Wang', active: true });
  expect(JSON.stringify(s)).not.toContain(pw1);
  // Identifiant déjà pris : refusé
  await card.getByRole('button', { name: 'Créer un accès' }).click();
  await form.getByLabel('Identifiant de connexion').fill('lilytide');
  await form.getByRole('button', { name: 'Créer l’identifiant et le mot de passe' }).click();
  await expect(toast(page)).toContainText('déjà pris');
  await form.getByRole('button', { name: 'Annuler' }).click();
  // Nouveau mot de passe
  await card
    .getByRole('row', { name: /Lily Wang/ })
    .getByRole('button', { name: 'Nouveau mot de passe' })
    .click();
  await expect(toast(page)).toContainText('Nouveau mot de passe créé');
  await expect(shown.locator('[data-k=password]')).not.toHaveText(pw1);
  // Un fournisseur n'a pas ce bloc ; un acheteur sans droit non plus
  await loginAs(page, s.users.find((x) => x.role === 'fournisseur' && x.supplierId === 'tide' && x.id !== u.id)!.name);
  await go(page, 'portail');
  await expect(page.getByRole('region', { name: 'Accès plateforme' })).toHaveCount(0);
});
