// Référencement produit (matrice JONAS) remis à plat : chaque information à sa place dans la fiche (une seule fois),
// jaune = fournisseur (portail « À compléter »), vert = JONAS, calculé = auto ; l'onglet Référencement = tableau de suivi
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';

test('référencement : suivi par onglet, champs à leur place, calculs auto, part du fournisseur dans le portail, lots en logistique', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  const tabs = page.locator('.tabs');

  // Onglet Référencement : tableau de suivi, plus de formulaire ni de champs barrés
  await tabs.getByRole('button', { name: 'Référencement' }).click();
  const dash = page.getByRole('region', { name: 'Référencement produit' });
  const table = dash.getByRole('table', { name: 'Avancement par onglet' });
  await expect(table).toContainText('Informations produit');
  await expect(table).toContainText('Conformité');
  for (const gone of ['Statut cycle de vie', 'Incoterm', 'Garantie', 'Accrochable', 'Titre web', 'Usine – nom', 'Date de création']) await expect(dash).not.toContainText(gone);

  // « Ouvrir » mène à l'onglet où se remplit l'information : Type d'assortiment (JONAS) dans Informations produit
  await table
    .getByRole('row', { name: /Informations produit/ })
    .getByRole('button', { name: 'Ouvrir' })
    .click();
  const info = page.getByRole('region', { name: 'Informations produit' }).filter({ has: page.locator('.mx-qs') });
  // Type d'assortiment retiré (doublon avec la Collection de la fiche) ; Âge / public cible = JONAS
  await expect(info.getByLabel(/^CL07 /)).toHaveCount(0);
  // Piles / produit à assembler : seulement pour les produits concernés (pas un plaid textile)
  await expect(info.getByLabel(/^PR17 /)).toHaveCount(0);
  await expect(info.getByLabel(/^PR18 /)).toHaveCount(0);
  await info.getByLabel(/^PR13 /).fill('Adulte');
  await expect(info.locator('.mx-q.who-j', { has: page.getByLabel(/^PR13 /) })).toHaveCount(1);
  await expect(info.locator('.mx-q.who-f', { has: page.getByLabel(/^PR05 /) })).toHaveCount(1);
  await info.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Référencement');

  // Conformité : régimes (JONAS), personne responsable UE en liste avec KOMPASS
  await tabs.getByRole('button', { name: 'Conformité' }).click();
  const conf = page.getByRole('region', { name: 'Conformité' }).filter({ has: page.locator('.mx-reg') });
  await conf.getByRole('button', { name: 'Modifier les régimes' }).click();
  await conf.getByRole('group', { name: 'Régimes' }).getByRole('button', { name: 'Textile / chaussure' }).click();
  await conf.getByRole('group', { name: 'Régimes' }).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(conf.locator('.mx-rg')).toHaveText(['Textile / chaussure']);
  await expect(conf.getByRole('heading', { name: /Textile/ })).toBeVisible();
  await expect(conf.getByRole('heading', { name: /Cosmétique/ })).toHaveCount(0);
  const resp = conf.getByLabel('GE02 Personne responsable UE');
  await expect(resp).toHaveValue('KOMPASS');
  await resp.selectOption('+');
  await conf.getByLabel('GE02 Personne responsable UE').fill('EU REP SARL, 1 rue de Paris');
  await conf.locator('.mxp-foot').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(conf.getByLabel('GE02 Personne responsable UE')).toHaveValue('EU REP SARL, 1 rue de Paris');

  // Logistique : carton (une seule valeur, celle de la fiche), palettisation et ITF-14 calculés
  await tabs.getByRole('button', { name: 'Logistique & Conteneurs' }).click();
  const log = page.getByRole('region', { name: 'Inner, carton & palettisation' });
  await log.getByLabel(/^CT03 /).fill('60');
  await log.getByLabel(/^CT04 /).fill('40');
  await log.getByLabel(/^CT05 /).fill('40');
  await log.getByLabel(/^CT07 /).fill('12');
  await log.getByLabel(/^PA01 /).selectOption('EUR 80×120');
  // Volume carton changé de plus de 5 % : confirmation demandée (effet sur les commandes et le plan de chargement)
  page.once('dialog', (d) => d.accept());
  await log.locator('.mxp-foot').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(log.getByLabel(/^PA02 /)).toHaveValue('4');
  await expect(log.getByLabel(/^PA03 /)).toHaveValue('4');
  await expect(log.getByLabel(/^PA04 /)).toHaveText('16');
  await expect(log.getByLabel(/^CT10 /)).toHaveText(/^\d{14}$/);
  await expect(log.getByLabel(/^CT02 /)).toHaveCount(0);

  // Fournisseur : une seule page « À compléter » avec sa part (jaune), pas les champs JONAS
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail/produits/CP-T001');
  const sup = page.locator('section.mxp');
  await expect(sup.getByLabel(/^PR13 /)).toHaveCount(0);
  await expect(sup.getByLabel(/^GE02 /)).toHaveCount(0);
  // Champs en 5 étapes : la saisie est gardée d'une étape à l'autre jusqu'à l'enregistrement
  const step = (name: RegExp) => sup.locator('.mxs-steps').getByRole('button', { name }).click();
  await step(/^\d\. Conditions/);
  await sup.getByLabel(/^CO05 /).fill('4800');
  await step(/^\d\. Produit/);
  await sup.getByLabel(/^PR05 /).fill('2');
  await expect(sup.getByRole('table', { name: /^PR24 / }).locator('tbody tr')).toHaveCount(2);
  await sup.getByRole('textbox', { name: 'Pièce 2 Longueur' }).fill('12');
  await step(/^\d\. Pack et carton/);
  await sup
    .getByRole('radiogroup', { name: /^IN01 / })
    .getByRole('radio')
    .first()
    .click();
  await expect(sup.getByLabel(/^IN06 Poids net inner/)).toBeVisible();
  await expect(sup.getByLabel(/^CT03 /)).toHaveValue('60');
  await sup.locator('.mxp-foot').getByRole('button').click();
  await expect(toast(page)).toBeVisible();

  // Lot saisi par le fournisseur
  const lots = page.locator('section.lots');
  await lots.locator('.btn.primary').click();
  await lots.locator('.lot-form input').first().fill('L2611-A');
  await lots.locator('.lot-form input[inputmode="numeric"]').fill('1200');
  await lots.locator('.lot-form .btn.primary').click();
  await expect(lots.locator('tbody tr')).toContainText('L2611-A');

  // JONAS : la valeur du fournisseur est à sa place (Commandes), le lot en Logistique
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  await tabs.getByRole('button', { name: 'Commandes' }).click();
  await expect(page.getByRole('region', { name: "Conditions d'achat" }).getByLabel(/^CO05 /)).toHaveValue('4800');
  await tabs.getByRole('button', { name: 'Logistique & Conteneurs' }).click();
  await expect(page.locator('section.lots tbody tr')).toContainText('1 200');
});

test('conditions & usine : le fournisseur renseigne incoterm, port et audits une fois ; JONAS les voit sur la fiche fournisseur', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Mr. Chen');
  await go(page, 'portail');
  const card = page.getByRole('region', { name: 'Conditions & usine' });
  await card.getByLabel('Incoterm').selectOption('FCA');
  await card.getByLabel('Port de chargement').fill('Ningbo');
  await card.getByLabel(/Audit social/).fill('BSCI B – 03/2026');
  await expect(card.getByLabel(/dernier audit usine JONAS/)).toBeDisabled();
  await card.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page)).toContainText('Conditions & usine');

  await loginAs(page, 'David');
  const sid = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const v = localStorage.getItem(localStorage.key(i)!) ?? '';
      if (v.includes('BSCI B – 03/2026')) return (JSON.parse(v).suppliers as { id: string; audit?: { social?: string } }[]).find((s) => s.audit?.social)?.id;
    }
  });
  await go(page, `fournisseurs/${sid}`);
  const jc = page.getByRole('region', { name: 'Conditions & usine' });
  await expect(jc.getByLabel('Incoterm')).toHaveValue('FCA');
  await expect(jc.getByLabel('Port de chargement')).toHaveValue('Ningbo');
  await expect(jc.getByLabel(/Audit social/)).toHaveValue('BSCI B – 03/2026');
});

test('conformité : « Remplir par IA » propose régimes et conformité générale, JONAS valide chaque proposition', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'produits/AB-M040');
  await page.locator('.tabs').getByRole('button', { name: 'Conformité' }).click();
  await page.getByRole('button', { name: 'Remplir par IA' }).click();
  const dlg = page.getByRole('dialog', { name: 'Remplissage automatique' });
  await expect(dlg).toContainText('Référencement');
  await dlg.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(dlg).toHaveCount(0);
  const conf = page.getByRole('region', { name: 'Conformité' }).filter({ has: page.locator('.mx-reg') });
  const row = conf.locator('.mx-q', { has: page.getByLabel(/^GE01 /) });
  await expect(row).toContainText('proposé automatiquement, à vérifier');
  await expect(conf.getByLabel(/^GE01 /)).not.toHaveValue('');
  await row.getByRole('button', { name: 'Valider' }).click();
  await expect(row).not.toContainText('proposé automatiquement');
  await page.locator('.tabs').getByRole('button', { name: 'Référencement' }).click();
  await expect(page.getByRole('region', { name: 'Référencement produit' })).toContainText('à vérifier');
});

test('référencement dans l’onglet : bloc repliable (Masquer / Afficher), mémorisé', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'produits/CP-T001');
  const panel = page.locator('section.mxp').first();
  await expect(panel.locator('.mx-qs').first()).toBeVisible();
  await panel.getByRole('button', { name: 'Masquer' }).click();
  await expect(panel.locator('.mx-qs')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('section.mxp').first().locator('.mx-qs')).toHaveCount(0);
  await page.locator('section.mxp').first().getByRole('button', { name: 'Afficher' }).click();
  await expect(page.locator('section.mxp').first().locator('.mx-qs').first()).toBeVisible();
});
