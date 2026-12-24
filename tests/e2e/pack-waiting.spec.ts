// Pack « en attente de validation » : on dit qui doit valider (Direction ou fournisseur), et si le fournisseur ne peut pas être joint
import { load, reducer, supplierCanBeAsked, trackStatus, trackWaitingStep, packWaitingStep, type State } from '../../src/data/store';
import type { Product } from '../../src/data/types';
import { expect, go, loginAs, resetApp, STORAGE_KEY, test } from './fixtures';

const asUser = (s: State, role: string) => ({ ...s, currentUserId: s.users.find((u) => u.role === role && u.active)!.id });
/** Produit avec un pack déposé, pas encore validé ni refusé */
const withPack = (s: State) => s.products.find((p) => !p.display && !p.pack.newRequest && (p.pack.artworkVersions > 0 || (p.pack.files ?? []).some((f) => f.kind === 'pack')))!;
const atDirection = (p: Product): Product => ({
  ...p,
  pack: { ...p.pack, rejection: undefined, validations: { direction: { state: 'pending' }, moinard: { state: 'todo' }, fournisseur: { state: 'todo' } } },
});
const atSupplier = (p: Product): Product => ({
  ...p,
  pack: {
    ...p.pack,
    rejection: undefined,
    sentToSupplier: true,
    validations: {
      direction: { state: 'done', date: '2026-12-21' },
      moinard: { state: 'done', date: '2026-12-21', via: 'off', by: 'Rudy Zerah' },
      fournisseur: { state: 'pending' },
    },
  },
});
const put = (s: State, p: Product): State => ({ ...s, products: s.products.map((x) => (x.id === p.id ? p : x)) });

test('règle : l’étape attendue (Direction, puis fournisseur une fois validé par la Direction) ; pack à refaire : personne ; fournisseur joignable ?', () => {
  const s0 = asUser(load(), 'direction');
  const p = atDirection(withPack(s0));
  const s = put(s0, p);
  expect(trackStatus(p).status).toBe('attente');
  expect(trackWaitingStep(p)).toBe('direction');
  expect(packWaitingStep(p)).toBe('direction');
  // La Direction valide : Moinard désactivé, le pack part chez le fournisseur → c'est à lui
  const s2 = reducer(s, { type: 'validatePack', productId: p.id });
  const p2 = s2.products.find((x) => x.id === p.id)!;
  expect(trackStatus(p2).status).toBe('attente');
  expect(trackWaitingStep(p2)).toBe('fournisseur');
  // Modification demandée sur la dernière version : « à refaire », personne n'a à valider
  const last = Math.max(p.pack.artworkVersions, ...(p.pack.files ?? []).map((f) => f.version ?? 0));
  const refused: Product = { ...p, pack: { ...p.pack, rejection: { at: '2026-12-21T12:00', by: 'Rudy Zerah', step: 'Direction', reason: 'À changer', version: last } } };
  expect(trackStatus(refused).status).toBe('a_refaire');
  expect(trackWaitingStep(refused)).toBeNull();
  // Fournisseur joignable : accès à son espace ou e-mail
  const sup = s.suppliers.find((x) => x.id === p.supplierId)!;
  const mute: State = {
    ...s,
    suppliers: s.suppliers.map((x) => (x.id === sup.id ? { ...x, contact: { ...x.contact, email: '' }, contacts: [] } : x)),
    users: s.users.map((u) => (u.supplierId === sup.id ? { ...u, active: false } : u)),
  };
  expect(supplierCanBeAsked(mute, sup.id)).toEqual({ account: false, email: false });
  const withMail: State = { ...mute, suppliers: mute.suppliers.map((x) => (x.id === sup.id ? { ...x, contact: { ...x.contact, email: 'achat@exemple-fournisseur.com' } } : x)) };
  expect(supplierCanBeAsked(withMail, sup.id).email).toBe(true);
});

test('écran : « Attente validation fournisseur » (rien à valider côté JONAS) ; fournisseur sans accès ni e-mail : signalé en rouge', async ({ page }) => {
  await resetApp(page);
  await loginAs(page, 'Rudy Zerah');
  const s0 = load();
  const p = atSupplier(withPack(s0));
  // Le pack attend le fournisseur
  await page.evaluate(
    ([key, prod]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.products = s.products.map((x: { id: string }) => (x.id === prod.id ? prod : x));
      localStorage.setItem(key, JSON.stringify(s));
    },
    [STORAGE_KEY, p] as const,
  );
  await page.reload();
  await go(page, 'produits');
  await page.getByPlaceholder('Réf., désignation, EAN…').fill(p.ref);
  const badge = page.locator('.trk[data-k="attente"]').first();
  await expect(badge).toContainText('Attente validation fournisseur');
  await expect(badge).toHaveAttribute('title', /Validé par la Direction le 21\/12\/2026\. À valider par .* dans son espace fournisseur\. Rien à valider côté JONAS\./);
  await expect(page.locator('main')).not.toContainText('En attente de validation');

  // Fournisseur sans accès ni e-mail : il ne peut pas valider
  await page.evaluate(
    ([key, supplierId]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.suppliers = s.suppliers.map((x: { id: string; contact: object }) => (x.id === supplierId ? { ...x, contact: { ...x.contact, email: '' }, contacts: [] } : x));
      s.users = s.users.map((u: { supplierId?: string }) => (u.supplierId === supplierId ? { ...u, active: false } : u));
      localStorage.setItem(key, JSON.stringify(s));
    },
    [STORAGE_KEY, p.supplierId] as const,
  );
  await page.reload();
  await page.getByPlaceholder('Réf., désignation, EAN…').fill(p.ref);
  const red = page.locator('.trk[data-k="attente"]').first();
  await expect(red).toContainText('Attente fournisseur · sans accès');
  await expect(red).toHaveClass(/red/);
  await expect(red).toHaveAttribute('title', /ni accès à son espace ni adresse e-mail/);
});
