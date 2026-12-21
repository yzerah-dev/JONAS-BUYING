/**
 * Parcours des écrans de la V2 Beta, profil par profil, sur l'aperçu (API réelle + base de démonstration dans le navigateur).
 * Chaque test ouvre un onglet neuf : la base fictive est recréée à chaque fois.
 * Aucun test ne clique sur un envoi de commande ou de conteneur au fournisseur.
 */
import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, who: RegExp) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.getByRole('button', { name: who }).first().click({ timeout: 60_000 });
  await expect(page.locator('.topbar')).toBeVisible();
  return errors;
}
const go = (page: Page, path: string) => page.goto(`./#${path}`);

test('direction : cockpit, priorités cliquables, montants convertis', async ({ page }) => {
  const errors = await login(page, /Claire Martin/);
  await expect(page.getByRole('heading', { name: /Bonjour Claire/ })).toBeVisible();
  await expect(page.getByText('Achats engagés')).toBeVisible();
  await expect(page.getByText('Marge prévisionnelle')).toBeVisible();
  const prio = page.getByText(/DEMO-PF-0001 · BAT validé en retard/);
  await expect(prio).toBeVisible();
  await prio.click();
  await expect(page.getByRole('heading', { name: 'DEMO-PF-0001' })).toBeVisible();
  await expect(page.getByText('Rétroplanning')).toBeVisible();
  expect(errors).toEqual([]);
});

test('catalogue → fiche 360 : la direction voit le prix de revient, la designer non', async ({ browser }) => {
  const dg = await browser.newPage();
  await login(dg, /Claire Martin/);
  await go(dg, '/catalogue');
  await dg.getByText('Mug grès 35 cl', { exact: true }).first().click();
  await expect(dg.getByRole('heading', { name: 'Mug grès 35 cl' })).toBeVisible();
  await dg.getByRole('tab', { name: /Prix & marge/ }).click();
  await expect(dg.getByText('Prix de revient rendu entrepôt')).toBeVisible();
  await dg.close();

  const designer = await browser.newPage();
  await login(designer, /Sarah Lefèvre/);
  await go(designer, '/catalogue');
  await designer.getByText('Mug grès 35 cl', { exact: true }).first().click();
  await expect(designer.getByRole('heading', { name: 'Mug grès 35 cl' })).toBeVisible();
  await expect(designer.getByRole('tab', { name: /Prix & marge/ })).toHaveCount(0);
  await expect(designer.getByText('Prix de revient rendu entrepôt')).toHaveCount(0);
  await designer.close();
});

test('studio design : le marketing valide l’étape 1 du BAT, le circuit passe au juridique', async ({ page }) => {
  await login(page, /Julie Fournier/);
  await go(page, '/design');
  await page.getByText('Packaging Mug grès 35 cl').first().click();
  await expect(page.getByText('Circuit de validation')).toBeVisible();
  await page.getByRole('button', { name: /Valider l'étape/ }).click();
  await expect(page.getByText(/En attente : Juridique/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Valider l'étape/ })).toHaveCount(0);
});

test('commande à valider : la validation explique ses conséquences (sans envoi au fournisseur)', async ({ page }) => {
  await login(page, /Hugo Bernard/);
  await go(page, '/commandes');
  await page.getByText('DEMO-PF-0005').first().click();
  await expect(page.getByRole('heading', { name: 'DEMO-PF-0005' })).toBeVisible();
  await page.getByRole('button', { name: /Valider la commande/ }).click();
  await expect(page.getByRole('button', { name: /Confirmer la validation/ })).toBeVisible();
  await page.getByRole('button', { name: /Confirmer la validation/ }).click();
  await expect(page.getByText('Validée', { exact: true }).first()).toBeVisible();
});

test('recherche globale (Ctrl K) : trouve un article et ouvre sa fiche', async ({ page }) => {
  await login(page, /Léa Petit/);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('poêle');
  await page.getByText(/DEMO-0005 · Poêle 28 cm/).click();
  await expect(page.getByRole('heading', { name: /Poêle 28 cm/ })).toBeVisible();
});

test('tâches : une tâche confiée à un collègue apparaît dans « Créées par moi »', async ({ page }) => {
  await login(page, /Léa Petit/);
  await go(page, '/taches');
  await page.getByRole('button', { name: /Nouvelle tâche/ }).click();
  await page.getByLabel('Intitulé').fill('Relancer le transitaire pour DEMO-CTN-002');
  await page.getByLabel('Confier à une personne').selectOption({ label: 'Karim Haddad (démo)' });
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('button', { name: 'Créées par moi' }).click();
  await expect(page.getByText('Relancer le transitaire pour DEMO-CTN-002')).toBeVisible();
});

// Décision de la direction du 21/12/2026 : comme en V1, le fournisseur voit le montant et l'acompte de SES commandes,
// dans la devise de la commande ; jamais un montant converti en € (ses commandes sont ici en USD).
test('portail fournisseur (chinois) : ses commandes seulement, aucun brouillon, montants dans sa devise (jamais convertis en €)', async ({ page }) => {
  await login(page, /Wang Lei/);
  await expect(page.getByRole('link', { name: '我的订单' })).toBeVisible();
  await go(page, '/portail/commandes');
  await expect(page.getByText('DEMO-PF-0001').first()).toBeVisible();
  const text = await page.locator('main').innerText();
  for (const other of ['DEMO-PF-0002', 'DEMO-PF-0005', 'DEMO-PF-0007']) expect(text).not.toContain(other);
  expect(text).not.toMatch(/€/);
  // Pas d'accès aux écrans internes
  await go(page, '/catalogue');
  await expect(page).toHaveURL(/#\/portail/);
});

test('transitaire : ses conteneurs, pas de catalogue ni de prix', async ({ page }) => {
  await login(page, /Marie/);
  await go(page, '/logistique');
  await expect(page.getByText('DEMO-CTN-001').first()).toBeVisible();
  await expect(page.locator('.sidebar').getByText('Catalogue')).toHaveCount(0);
  expect(await page.locator('main').innerText()).not.toMatch(/€/);
});

test('paramètres : les taux de l’aperçu sont signalés comme exemples et réservés à la Finance', async ({ page }) => {
  await login(page, /Claire Martin/);
  await go(page, '/parametres');
  await expect(page.getByText(/Taux d’exemple de l’aperçu/)).toBeVisible();
  await expect(page.getByText('Modification réservée à la Finance.')).toBeVisible();
  await expect(page.getByText('Non connecté').first()).toBeVisible();
});
