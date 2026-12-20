// Paramètres : le Pilote et la Direction créent des utilisateurs et leur donnent un nouveau mot de passe (affiché une fois)
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { isAllowed, load, type State } from '../../src/data/store';

test('Direction : crée un utilisateur et lui donne un nouveau mot de passe', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'parametres');
  await expect(page.getByText('Lecture seule – réservé')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nouvel utilisateur' }).click();
  const form = page.getByRole('form', { name: 'Nouvel utilisateur' });
  await form.getByLabel('Nom *').fill('Eric Test');
  await form.getByLabel('E-mail (identifiant) *').fill('eric.test@jonas-france.com');
  await expect(form.getByLabel('Rôle *').locator('option', { hasText: 'Pilote' })).toHaveCount(0);
  await form.getByLabel('Rôle *').selectOption({ label: 'Logistique' });
  await form.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(toast(page)).toContainText('Eric Test créé(e)');
  const shown = page.getByRole('region', { name: 'Mot de passe à transmettre' });
  await expect(shown).toContainText('eric.test@jonas-france.com');
  await expect(shown.locator('[data-k="password"]')).toHaveText(/.{10,}/);
  await shown.getByRole('button', { name: 'Fermer' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Nouveau mot de passe pour Eric Test' }).click();
  await expect(page.getByRole('region', { name: 'Mot de passe à transmettre' })).toContainText('Eric Test');
});

test('règles : adresse fictive refusée, la Direction ne crée pas de Pilote ni ne modifie un Pilote', () => {
  const s0 = load();
  const dir: State = { ...s0, currentUserId: 'direction' };
  const add = (email: string, role: 'logistique' | 'pilote') => ({ type: 'addUser' as const, user: { id: 'x-test', name: 'X', email, title: '', role } });
  expect(isAllowed(dir, add('x@jonas-france.com', 'logistique'))).toBe(true);
  expect(isAllowed(dir, add('x@jonas.example', 'logistique'))).toBe(false);
  expect(isAllowed(dir, add('x@jonas-france.com', 'pilote'))).toBe(false);
  expect(isAllowed(dir, { type: 'setUserRole', userId: 'yzerah', role: 'acheteur' })).toBe(false);
  expect(isAllowed({ ...s0, currentUserId: 'yzerah' }, add('x@jonas-france.com', 'pilote'))).toBe(true);
  expect(isAllowed({ ...s0, currentUserId: 'david' }, add('x@jonas-france.com', 'logistique'))).toBe(false);
});
