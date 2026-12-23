// Validation Moinard retirée pour le moment : son étape n'apparaît plus dans les circuits de validation (interne et fournisseur)
import { expect, go, loginAs, resetApp, setUser, test } from './fixtures';
import { MOINARD_OFF, shownSteps, type Validation, type ValidationStep } from '../../src/data/types';

const v = (moinard: Validation, direction: Validation['state'] = 'done', fournisseur: Validation['state'] = 'pending'): Record<ValidationStep, Validation> => ({
  direction: { state: direction },
  moinard,
  fournisseur: { state: fournisseur },
});

test('règle : étape Moinard masquée, sauf pack resté bloqué chez lui ou partie légale validée par le contrôle IA / forcée', () => {
  expect(MOINARD_OFF).toBe(true);
  expect(shownSteps(v({ state: 'todo' }, 'todo', 'todo'))).toEqual(['direction', 'fournisseur']);
  expect(shownSteps(v({ state: 'done', via: 'off' }))).toEqual(['direction', 'fournisseur']);
  expect(shownSteps(v({ state: 'done' }, 'done', 'done'))).toEqual(['direction', 'fournisseur']);
  expect(shownSteps(v({ state: 'pending' }, 'done', 'todo'))).toEqual(['direction', 'moinard', 'fournisseur']);
  expect(shownSteps(v({ state: 'done', via: 'ia' }))).toEqual(['direction', 'moinard', 'fournisseur']);
  expect(shownSteps(v({ state: 'done', via: 'force' }))).toEqual(['direction', 'moinard', 'fournisseur']);
});

test('écran Développement : circuit Direction → Fournisseur, sans Moinard', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  await go(page, 'design');
  await page
    .getByRole('button', { name: /^Ouvrir le pack / })
    .first()
    .click();
  const sheet = page.locator('.pk-sheet');
  await sheet.getByText('Voir le détail du pack').click();
  await expect(sheet).toContainText(/Circuit de validation \(2 étapes\)/);
  const circuit = sheet.locator('.stepper');
  await expect(circuit.locator('.step')).toHaveCount(2);
  await expect(circuit).toContainText('Direction');
  await expect(circuit).toContainText('Fournisseur');
  await expect(circuit).not.toContainText('Moinard');
  await expect(sheet).not.toContainText('(Direction, Moinard, fournisseur)');
});

test('espace fournisseur : pas d’étape « Compliance » dans le circuit du pack', async ({ page }) => {
  await resetApp(page);
  await setUser(page, 'sup-tide', 'portail/packs');
  const circuits = page.locator('.stepper');
  await expect(circuits.first()).toBeVisible();
  await expect(circuits.first().locator('.step')).toHaveCount(2);
  for (const c of await circuits.all()) await expect(c).not.toContainText(/Compliance|Moinard/);
});
