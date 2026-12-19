// Données réservées à JONAS (prix de revient, grille de vente, clients) : rangées à part, jamais dans le document que lit un fournisseur
import { expect, test } from './fixtures';
import { load, type State } from '../../src/data/store';
import { applyRemoteChange, diffState, fromDocs, toDocs, PRIVATE_KEYS, type Doc } from '../../src/data/remote';

test('produits et conteneurs : prix de revient, grille de vente et client rangés dans « private », réunis au chargement', () => {
  const s0 = load();
  const p0 = s0.products[0];
  const c0 = s0.containers[0];
  const s: State = {
    ...s0,
    products: s0.products.map((p) => (p.id === p0.id ? { ...p, customs: { hs: '3924', duty: 6.5 } as never, priceGrid: { pr: 1.2 } as never } : p)),
    containers: s0.containers.map((c) => (c.id === c0.id ? { ...c, client: 'RAVATE', label: 'RAVATE Fos' } : c)),
  };
  const docs = toDocs(s);
  const pub = docs.find((d) => d.collection === 'products' && d.id === p0.id)!.data as Record<string, unknown>;
  for (const k of PRIVATE_KEYS.products) expect(pub[k]).toBeUndefined();
  expect(docs.find((d) => d.collection === 'private' && d.id === `products:${p0.id}`)!.data).toEqual({ customs: { hs: '3924', duty: 6.5 }, priceGrid: { pr: 1.2 } });
  const cpub = docs.find((d) => d.collection === 'containers' && d.id === c0.id)!.data as Record<string, unknown>;
  expect(cpub.client).toBeUndefined();
  expect(cpub.label).toBeUndefined();
  // Équipe JONAS : tout est réuni
  const team = fromDocs(docs, s0);
  expect(team.products.find((p) => p.id === p0.id)!.customs).toEqual({ hs: '3924', duty: 6.5 });
  expect(team.containers.find((c) => c.id === c0.id)!.client).toBe('RAVATE');
  // Fournisseur : la base ne lui envoie pas la collection « private »
  const supplier = fromDocs(
    docs.filter((d) => d.collection !== 'private'),
    s0,
  );
  expect(supplier.products.find((p) => p.id === p0.id)!.customs).toBeUndefined();
  expect(supplier.containers.find((c) => c.id === c0.id)!.client).toBeUndefined();
});

test('envois : une modification du prix de revient part dans « private » seulement ; un fournisseur n’envoie jamais de données réservées', () => {
  const s0 = load();
  const p0 = s0.products[0];
  const s1: State = { ...s0, products: s0.products.map((p) => (p.id === p0.id ? { ...p, customs: { hs: '1' } as never } : p)) };
  const d1 = diffState(s0, s1);
  expect(d1.upserts.map((u) => `${u.collection}|${u.id}`)).toEqual([`private|products:${p0.id}`]);
  // Une modification ordinaire (nom) : seul le document principal, sans la partie réservée
  const s2: State = { ...s1, products: s1.products.map((p) => (p.id === p0.id ? { ...p, name: 'Nouveau nom' } : p)) };
  const d2 = diffState(s1, s2);
  expect(d2.upserts.map((u) => `${u.collection}|${u.id}`)).toEqual([`products|${p0.id}`]);
  expect((d2.upserts[0].data as Record<string, unknown>).customs).toBeUndefined();
  // Côté fournisseur (pas de partie réservée) : une modification n'envoie rien dans « private »
  const s3: State = { ...s0, products: s0.products.map((p) => (p.id === p0.id ? { ...p, weight: 2 } : p)) };
  expect(diffState(s0, s3).upserts.some((u) => u.collection === 'private')).toBe(false);
});

test('temps réel : un document principal reçu garde la partie réservée connue ; une partie réservée reçue est fusionnée', () => {
  const s0 = load();
  const p0 = s0.products[0];
  const s: State = { ...s0, products: s0.products.map((p) => (p.id === p0.id ? { ...p, customs: { hs: '1' } as never } : p)) };
  const pub = toDocs(s).find((d: Doc) => d.collection === 'products' && d.id === p0.id)!.data as Record<string, unknown>;
  const s1 = applyRemoteChange(s, { collection: 'products', id: p0.id, data: { ...pub, name: 'Renommé' } });
  expect(s1.products.find((p) => p.id === p0.id)).toMatchObject({ name: 'Renommé', customs: { hs: '1' } });
  const s2 = applyRemoteChange(s1, { collection: 'private', id: `products:${p0.id}`, data: { customs: { hs: '2' } } });
  expect(s2.products.find((p) => p.id === p0.id)!.customs).toEqual({ hs: '2' });
});
