// Référencement produit (matrice JONAS) : remplissage bloc par bloc, blocs selon les régimes, part JONAS / fournisseur, suivi des lots
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('référencement : régimes → seuls les blocs concernés ; JONAS remplit sa part, le fournisseur la sienne et un lot, JONAS valide le titre web ; rien de ce que l’app a déjà n’est redemandé', async ({
  page,
}) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Référencement' }).click();
  const mx = page.getByRole('region', { name: 'Référencement produit' });
  const steps = mx.getByRole('navigation', { name: 'Étapes' });

  // Régime choisi par JONAS : Textile uniquement
  await mx.getByRole('button', { name: 'Modifier les régimes' }).click();
  const pick = mx.getByRole('group', { name: 'Régimes' });
  await pick.getByRole('button', { name: 'Textile / chaussure' }).click();
  await pick.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(mx.locator('.mx-rg')).toHaveText(['Textile / chaussure']);

  // Vue simple : uniquement la part JONAS, bloc par bloc
  await expect(steps).not.toContainText('Identification');
  await steps.getByRole('button', { name: /Classement JONAS/ }).click();
  await expect(mx.getByLabel('CL05 Saison')).toHaveCount(0);
  await mx.getByLabel("CL07 Type d'assortiment").selectOption('Saisonnier');
  await mx.getByRole('button', { name: 'Enregistrer et continuer' }).click();
  await expect(toast(page)).toContainText('Référencement');
  await expect(mx.getByLabel('ID03 Réf. fournisseur')).toHaveCount(0);

  // Vue complète : le bloc Textile est là, pas Cosmétique ni Jouets ; pas de blocs tenus ailleurs dans l'app (Identification, Display, Photos)
  await mx.getByRole('button', { name: 'Vue complète' }).click();
  await expect(steps).toContainText('Textile / chaussure / maroquinerie');
  await expect(steps).not.toContainText('Cosmétique');
  await expect(steps).not.toContainText('Jouets');
  await expect(steps).not.toContainText('Display');
  await expect(steps).not.toContainText('Photos');
  await expect(steps).not.toContainText('Identification');
  // Personne responsable UE : liste déroulante, KOMPASS déjà mis (donc rien à faire en vue simple), « + Ajouter » pour une autre
  await steps.getByRole('button', { name: /Conformité générale/ }).click();
  const resp = mx.getByLabel('GE02 Personne responsable UE');
  await expect(resp).toHaveValue('KOMPASS');
  await resp.selectOption('+');
  await mx.getByLabel('GE02 Personne responsable UE').fill('EU REP SARL, 1 rue de Paris');
  await mx.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(mx.getByLabel('GE02 Personne responsable UE')).toHaveValue('EU REP SARL, 1 rue de Paris');

  await steps.getByRole('button', { name: /Achat/ }).click();
  await expect(mx.getByLabel(/^CO11 /)).toHaveCount(0);
  await expect(mx.getByLabel(/^CO12 /)).toHaveCount(0);
  await steps.getByRole('button', { name: /Inner pack/ }).click();
  await expect(mx.locator('.mx-q')).toHaveCount(1);

  // Fournisseur : sa part, les champs JONAS en lecture ; Inner pack = Oui ouvre les questions du sous-colis
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/produits/CP-T001');
  const sup = page.locator('section.mx');
  await sup.locator('.mx-seg button').nth(1).click();
  await sup.locator('.mx-step', { hasText: /Classement|Classification/ }).click();
  await expect(sup.getByLabel(/^CL07 /)).toHaveText('Saisonnier');
  await expect(sup.getByLabel(/^ID09 /)).toHaveCount(0);
  await sup.locator('.mx-step', { hasText: /Textes de vente|Sales copy|Web/i }).click();
  await sup.getByLabel(/^TT01 /).fill('Plaid doux 130 x 170');
  await sup.locator('.mx-step', { hasText: /Inner pack/i }).click();
  await sup
    .getByRole('radiogroup', { name: /^IN01 / })
    .getByRole('radio')
    .first()
    .click();
  await sup.locator('.mx-form-f .btn').nth(1).click();
  await expect(sup.locator('.mx-q')).toHaveCount(8);

  // Lot saisi par le fournisseur
  const lots = page.locator('section.lots');
  await lots.locator('.btn.primary').click();
  await lots.locator('.lot-form input').first().fill('L2611-A');
  await lots.locator('.lot-form input[inputmode="numeric"]').fill('1200');
  await lots.locator('.lot-form .btn.primary').click();
  await expect(lots.locator('tbody tr')).toHaveCount(1);
  await expect(lots.locator('tbody tr')).toContainText('L2611-A');

  // JONAS : la valeur du fournisseur est à valider dans sa vue simple ; le lot est visible
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await page.getByRole('button', { name: 'Référencement' }).click();
  await steps.getByRole('button', { name: /Textes de vente/ }).click();
  const tt = 'TT01 Titre web FR (≤ 75 car.)';
  const row = mx.locator('.mx-q', { has: page.getByLabel(tt) });
  await expect(mx.getByLabel(tt)).toHaveValue('Plaid doux 130 x 170');
  await row.getByRole('button', { name: 'Valider' }).click();
  await expect(mx.getByLabel(tt)).toHaveCount(0);
  await mx.getByRole('button', { name: 'Vue complète' }).click();
  await steps.getByRole('button', { name: /Textes de vente/ }).click();
  await expect(mx.locator('.mx-q', { has: page.getByLabel(tt) })).toContainText('validé JONAS');
  await expect(page.locator('section.lots tbody tr')).toContainText('1 200');
});
