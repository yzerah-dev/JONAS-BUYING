// Consignes ChatGPT des visuels, rédigées à l'avance : Paramètres (3 consignes) et consigne propre à une marque
import { expect, go, loginAs, resetApp, test, toast } from './fixtures';
import { promptsFor, DEFAULT_PROMPTS } from '../../src/lib/visualPrompts';
import { load } from '../../src/data/store';

test('champs automatiques remplacés, consigne de la marque ajoutée au mockup', () => {
  const s = load();
  const p = s.products.find((x) => x.id === 'CP-T001')!;
  const brand = { ...s.brands.find((b) => b.id === p.brandId)!, mockupPrompt: 'Logo en haut, fond rose poudré pour {produit}.' };
  const settings = { ...s.settings, visualPrompts: { ambiance: 'Le produit {produit} de la marque {marque}, rayon {rayon}, {decor}.' } };
  const out = promptsFor(p, settings, brand);
  expect(out.blanc).toBe(DEFAULT_PROMPTS.blanc.replace('{produit}', p.name));
  expect(out.ambiance).toContain(`Le produit ${p.name} de la marque ${brand.name}, rayon ${p.rayon}, posé sur un parquet`);
  expect(out.mockup).toContain(`marque ${brand.name}`);
  expect(out.mockup).toContain(`Consignes de la marque ${brand.name} : Logo en haut, fond rose poudré pour ${p.name}.`);
  expect(out.mockup).not.toMatch(/\{(produit|marque|rayon|pack|decor)\}/);
});

test('Paramètres : consignes modifiables avec aperçu ; espace marque : consigne de la marque', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'David');
  await go(page, 'parametres');
  const card = page.getByLabel('Visuels automatiques');
  const amb = card.getByLabel('Consigne ChatGPT Ambiance');
  await expect(amb).toHaveValue(DEFAULT_PROMPTS.ambiance);
  await amb.fill('Photo du produit {produit} sur une plage de sable blanc au coucher du soleil.');
  await amb.blur();
  await toast(page, 'Consigne « Ambiance » enregistrée');
  await expect(card.getByText('Consigne personnalisée')).toBeVisible();
  await card
    .getByRole('button', { name: /Aperçu pour/ })
    .nth(1)
    .click();
  await expect(card.locator('.vp-preview')).toContainText('sur une plage de sable blanc');
  await expect(card.locator('.vp-preview')).not.toContainText('{produit}');
  // Retour au texte par défaut
  await card.getByRole('button', { name: 'Texte par défaut' }).click();
  await expect(amb).toHaveValue(DEFAULT_PROMPTS.ambiance);

  await go(page, 'marques/camille');
  const bp = page.getByLabel('Consigne ChatGPT CAMILLE');
  await bp.fill('Toujours le logo CAMILLE en haut, fond rose poudré.');
  await bp.blur();
  await toast(page, 'Consigne CAMILLE enregistrée');
  // Enregistrée dans la marque (ajoutée au mockup de ses produits)
  await go(page, 'marques/camille');
  await expect(page.getByLabel('Consigne ChatGPT CAMILLE')).toHaveValue('Toujours le logo CAMILLE en haut, fond rose poudré.');
});
