// Intitulé d'une proforma modifiable (acheteur / pilote) avec trace ; « Valider la création auto » retire la mention et note qui / quand
import { expect, resetApp, setUser, test, toast } from './fixtures';
import { TITLE_MAX, isAllowed, isAutoToValidate, load, reducer, withoutAutoMark } from '../../src/data/store';
import type { State } from '../../src/data/store';

const ID = 'PF-2026-0141';
const as = (s: State, userId: string): State => ({ ...s, currentUserId: userId });
const pfOf = (s: State) => s.proformas.find((p) => p.id === ID)!;
const autoState = () => {
  const s = load();
  return { ...s, proformas: s.proformas.map((p) => (p.id === ID ? { ...p, title: 'PI PRIX26141 · création auto – à valider' } : p)) };
};

test('règle : mention « création auto – à valider » reconnue et retirée', () => {
  expect(isAutoToValidate({ title: 'PI PRIX26141 · création auto – à valider' })).toBe(true);
  expect(isAutoToValidate({ title: 'PI X · Création auto - à valider ' })).toBe(true);
  expect(isAutoToValidate({ title: 'Brumes corps' })).toBe(false);
  expect(isAutoToValidate({ title: undefined })).toBe(false);
  expect(withoutAutoMark('PI PRIX26141 · création auto – à valider')).toBe('PI PRIX26141');
  expect(withoutAutoMark('création auto – à valider')).toBe('');
});

test('droits : intitulé modifiable par acheteur et pilote seulement ; vide, trop long ou identique refusé', () => {
  const s = load();
  const title = 'Brumes corps – Été 2027';
  for (const u of ['david', 'yzerah']) expect(isAllowed(as(s, u), { type: 'renameProforma', id: ID, title }), u).toBe(true);
  for (const u of ['direction', 'logistique', 'hugo', 'sup-tide', 'fwd-logfret']) expect(isAllowed(as(s, u), { type: 'renameProforma', id: ID, title }), u).toBe(false);
  const d = as(s, 'david');
  expect(isAllowed(d, { type: 'renameProforma', id: ID, title: '   ' })).toBe(false);
  expect(isAllowed(d, { type: 'renameProforma', id: ID, title: 'x'.repeat(TITLE_MAX + 1) })).toBe(false);
  expect(isAllowed(d, { type: 'renameProforma', id: ID, title: pfOf(s).title ?? '' })).toBe(false);
  expect(isAllowed(d, { type: 'renameProforma', id: 'PF-INCONNUE', title })).toBe(false);
});

test('renommer : intitulé nettoyé, ligne d’historique ancien → nouveau, rien d’autre ne change', () => {
  const s = as(load(), 'david');
  const before = pfOf(s);
  const after = pfOf(reducer(s, { type: 'renameProforma', id: ID, title: '  Brumes corps – Été 2027  ' }));
  expect(after.title).toBe('Brumes corps – Été 2027');
  expect(after.history.at(-1)).toMatchObject({ user: 'David', text: `Intitulé modifié : « ${before.title} » → « Brumes corps – Été 2027 »` });
  const { title: _a, history: _b, ...restAfter } = after;
  const { title: _c, history: _d, ...restBefore } = before;
  expect(restAfter).toEqual(restBefore);
});

test('valider la création auto : mention retirée, qui et quand notés ; réservé acheteur / pilote ; une seule fois', () => {
  const s = autoState();
  for (const u of ['direction', 'logistique', 'sup-tide']) expect(isAllowed(as(s, u), { type: 'validateAutoCreation', id: ID }), u).toBe(false);
  expect(isAllowed(as(s, 'yzerah'), { type: 'validateAutoCreation', id: ID })).toBe(true);
  const d = as(s, 'david');
  expect(isAllowed(d, { type: 'validateAutoCreation', id: ID })).toBe(true);
  const next = reducer(d, { type: 'validateAutoCreation', id: ID });
  const pf = pfOf(next);
  expect(pf.title).toBe('PI PRIX26141');
  expect(pf.autoValidated?.by).toBe('David');
  expect(pf.autoValidated?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  expect(pf.history.at(-1)!.text).toBe('Création auto validée : intitulé « PI PRIX26141 · création auto – à valider » → « PI PRIX26141 »');
  expect(pf.balanceDue).toBe(pfOf(s).balanceDue);
  expect(pf.eta).toBe(pfOf(s).eta);
  // Déjà validée : plus de bouton
  expect(isAllowed(next, { type: 'validateAutoCreation', id: ID })).toBe(false);
  // Proforma normale : rien à valider
  expect(isAllowed(as(load(), 'david'), { type: 'validateAutoCreation', id: ID })).toBe(false);
});

test('écran : l’acheteur modifie l’intitulé, puis valide une création auto ; la Logistique ne voit que le texte', async ({ page }) => {
  await resetApp(page);
  await page.evaluate((id) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    st.proformas.find((p: { id: string }) => p.id === id).title = 'PI PRIX26141 · création auto – à valider';
    localStorage.setItem(k, JSON.stringify(st));
  }, ID);

  // Logistique : intitulé et bandeau visibles, aucun bouton
  await setUser(page, 'logistique', `proformas/${ID}`);
  await expect(page.getByTestId('pf-title')).toHaveText('PI PRIX26141 · création auto – à valider');
  await expect(page.getByRole('button', { name: 'Modifier l’intitulé' })).toHaveCount(0);
  const banner = page.getByRole('region', { name: 'Création auto à valider' });
  await expect(banner).toContainText('Validation : acheteur, pilote ou personne autorisée.');
  await expect(banner.getByRole('button')).toHaveCount(0);

  // Acheteur : valide la création auto
  await setUser(page, 'david', `proformas/${ID}`);
  await banner.getByRole('button', { name: 'Valider la création auto' }).click();
  await expect(toast(page)).toContainText('Création auto validée');
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId('pf-title')).toHaveText('PI PRIX26141');
  await expect(page.locator('.pf-name')).toContainText('Création auto validée par David le');

  // Puis modifie l'intitulé (Échap annule, Enregistrer garde)
  await page.getByRole('button', { name: 'Modifier l’intitulé' }).click();
  const input = page.getByRole('textbox', { name: 'Intitulé de la proforma' });
  await input.fill('Ne pas garder');
  await input.press('Escape');
  await expect(page.getByTestId('pf-title')).toHaveText('PI PRIX26141');
  await page.getByRole('button', { name: 'Modifier l’intitulé' }).click();
  await input.fill('Brumes corps – Été 2027');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(toast(page)).toContainText('Intitulé enregistré');
  await expect(page.getByTestId('pf-title')).toHaveText('Brumes corps – Été 2027');

  // Historique : les deux lignes
  await page.locator('main').getByRole('button', { name: 'Historique', exact: true }).click();
  await expect(page.locator('main')).toContainText('Création auto validée : intitulé « PI PRIX26141 · création auto – à valider » → « PI PRIX26141 »');
  await expect(page.locator('main')).toContainText('Intitulé modifié : « PI PRIX26141 » → « Brumes corps – Été 2027 »');

  // Liste : le nouvel intitulé
  await setUser(page, 'david', 'proformas');
  await expect(page.locator('main')).toContainText('Brumes corps – Été 2027');
});

test('droit en plus « Valider les créations auto » (ex. Logistique) : valide, mais ne renomme pas', async ({ page }) => {
  const base = autoState();
  const s = { ...base, users: base.users.map((u) => (u.id === 'logistique' ? { ...u, extraPerms: ['proforma.autovalidate' as const] } : u)) };
  const eric = as(s, 'logistique');
  expect(isAllowed(eric, { type: 'validateAutoCreation', id: ID })).toBe(true);
  expect(isAllowed(eric, { type: 'renameProforma', id: ID, title: 'Autre intitulé' })).toBe(false);
  expect(isAllowed(eric, { type: 'setProformaNumbers', id: ID, piNumber: 'X' })).toBe(false);
  const pf = pfOf(reducer(eric, { type: 'validateAutoCreation', id: ID }));
  expect(pf.title).toBe('PI PRIX26141');
  expect(pf.autoValidated?.by).toBe('ERIC JALLON');
  // Compte désactivé : plus rien ; fournisseur avec le droit inscrit : non
  expect(isAllowed({ ...eric, users: eric.users.map((u) => (u.id === 'logistique' ? { ...u, active: false } : u)) }, { type: 'validateAutoCreation', id: ID })).toBe(false);
  const sup = { ...s, users: s.users.map((u) => (u.id === 'sup-tide' ? { ...u, extraPerms: ['proforma.autovalidate' as const] } : u)) };
  expect(isAllowed(as(sup, 'sup-tide'), { type: 'validateAutoCreation', id: ID })).toBe(false);

  // Écran : bouton présent, pas de crayon
  await resetApp(page);
  await page.evaluate((id) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('jonas-buying-state'))!;
    const st = JSON.parse(localStorage.getItem(k)!);
    st.proformas.find((p: { id: string }) => p.id === id).title = 'PI PRIX26141 · création auto – à valider';
    st.users.find((u: { id: string }) => u.id === 'logistique').extraPerms = ['proforma.autovalidate'];
    localStorage.setItem(k, JSON.stringify(st));
  }, ID);
  await setUser(page, 'logistique', `proformas/${ID}`);
  await expect(page.getByRole('button', { name: 'Modifier l’intitulé' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Valider la création auto' }).click();
  await expect(page.getByTestId('pf-title')).toHaveText('PI PRIX26141');
  await expect(page.locator('.pf-name')).toContainText('Création auto validée par ERIC JALLON le');
});
