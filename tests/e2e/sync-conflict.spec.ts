// Deux personnes modifient la même commande : la seconde n'écrase pas la première sur ce qui engage JONAS, et elle est prévenue
import { expect, test } from './fixtures';
import { conflictFields, mergeForSend } from '../../src/data/syncMerge';

const base = { id: 'PF-1', title: 'Tasses', etd: '2027-01-10', lines: [{ productId: 'P1', qty: 1000, price: 2 }] };

test('même champ engageant modifié des deux côtés : la version en base est gardée, conflit signalé', () => {
  const remote = { ...base, lines: [{ productId: 'P1', qty: 1000, price: 2.2 }] }; // Eric a changé le prix
  const local = { ...base, lines: [{ productId: 'P1', qty: 1000, price: 1.9 }], title: 'Tasses léopard' }; // Yoni aussi, et le titre
  const r = mergeForSend('proformas', base, local, remote);
  expect(r.conflicts).toEqual(['lines']);
  expect((r.data as typeof base).lines[0].price).toBe(2.2);
  // Les champs non engageants et les changements d'un seul côté sont gardés
  expect((r.data as typeof base).title).toBe('Tasses léopard');
});

test('champs différents, ou même valeur des deux côtés : pas de conflit, tout est fusionné', () => {
  const remote = { ...base, etd: '2027-01-17' };
  const local = { ...base, lines: [{ productId: 'P1', qty: 1200, price: 2 }] };
  const r = mergeForSend('proformas', base, local, remote);
  expect(r.conflicts).toEqual([]);
  expect(r.data).toMatchObject({ etd: '2027-01-17', lines: [{ qty: 1200 }] });
  expect(conflictFields('proformas', base, { ...base, etd: '2027-02-01' }, { ...base, etd: '2027-02-01' })).toEqual([]);
});
