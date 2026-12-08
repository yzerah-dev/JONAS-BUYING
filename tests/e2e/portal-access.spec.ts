// Accès plateforme donné directement au fournisseur : identifiant + mot de passe générés par JONAS
import type { State } from '../../src/data/store';
import { expect, go, loginAs, resetApp, STORAGE_KEY, test, toast } from './fixtures';

const state = (page: import('@playwright/test').Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), STORAGE_KEY) as Promise<State>;

test('fiche fournisseur : créer un identifiant et un mot de passe, message à transmettre, nouveau mot de passe', async ({ page }) => {
  await resetApp(page);
  // Depuis Paramètres : liste des fournisseurs → onglet « Accès plateforme » de la fiche
  await go(page, 'parametres');
  await page
    .getByRole('link', { name: /aucun accès/ })
    .filter({ hasText: /tide/i })
    .first()
    .click();
  await expect(page).toHaveURL(/fournisseurs\/tide/);
  await expect(page.getByRole('button', { name: /^Accès plateforme \(0\)/ })).toBeVisible();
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
  // E-mail d'accès envoyé depuis la plateforme (démo : préparé), avec les codes dans l'e-mail
  await expect(shown.getByLabel('E-mail du destinataire')).toHaveValue('chen@tideliving.com');
  await shown.getByLabel('E-mail du destinataire').fill('lily@tideliving.example');
  await shown.getByRole('button', { name: 'Voir l’e-mail' }).click();
  const mail = shown.frameLocator('iframe[title="Aperçu de l’e-mail d’accès"]');
  await expect(mail.locator('body')).toContainText('lilytide');
  await expect(mail.locator('body')).toContainText(pw1);
  await expect(mail.locator('body')).toContainText('CE QUE NOUS ATTENDONS DE VOUS');
  await expect(mail.locator('body')).toContainText('您的账号');
  await shown.getByRole('button', { name: 'Envoyer les accès par e-mail' }).click();
  await expect(toast(page)).toContainText('Démo : e-mail préparé pour lily@tideliving.example');
  await expect(shown.locator('[data-k=sent]')).toContainText('lily@tideliving.example');
  // Le mot de passe ne va jamais dans l'état partagé (ni dans le journal des e-mails)
  const s = await state(page);
  const u = s.users.find((x) => x.login === 'lilytide')!;
  // Le contact existant (sans mot de passe) reçoit l'accès : pas de doublon
  expect(u).toMatchObject({ id: 'sup-tide', role: 'fournisseur', supplierId: 'tide', name: 'Lily Wang', active: true });
  expect(s.users.filter((x) => x.supplierId === 'tide')).toHaveLength(1);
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
  await loginAs(page, 'Lily Wang');
  await go(page, 'portail');
  await expect(page.getByRole('region', { name: 'Accès plateforme' })).toHaveCount(0);
});
