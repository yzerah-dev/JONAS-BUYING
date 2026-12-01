// Base partagée : modifications concurrentes fusionnées champ par champ, échos de nos propres envois reconnus
// (cas réel : un die cut déposé puis effacé par une copie plus ancienne de la fiche)
import { expect, test } from './fixtures';
import { canonical, merge3, SyncLedger } from '../../src/data/syncMerge';

const product = (extra: Record<string, unknown> = {}, pack: Record<string, unknown> = {}) => ({
  id: 'JO-N064',
  name: 'Miroir sur pied',
  pack: { designer: 'À attribuer', dieCut: 'requested', files: [] as unknown[], ...pack },
  ...extra,
});
const dieCut = { id: 'f1', kind: 'diecut', name: 'diecut.pdf' };

test('fusion à trois : un die cut ajouté n’est pas effacé par une copie qui change un autre champ', () => {
  const base = product();
  const local = product({}, { dieCut: 'received', files: [dieCut] }); // ce navigateur : die cut déposé
  const remote = product({}, { designer: 'ABIR' }); // autre copie : réaffecté au designer, sans le die cut
  const out = merge3(base, local, remote) as ReturnType<typeof product>;
  expect(out.pack.files).toEqual([dieCut]);
  expect(out.pack.dieCut).toBe('received');
  expect(out.pack.designer).toBe('ABIR');
});

test('listes identifiées : ajouts des deux côtés gardés, retrait local respecté', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  expect(merge3([a], [a, b], [a, c])).toEqual([a, c, b]);
  expect(merge3([a, b], [b], [a, b, c])).toEqual([b, c]);
  expect(canonical({ b: 1, a: { d: 2, c: [1, { y: 1, x: 2 }] } })).toBe(canonical({ a: { c: [1, { x: 2, y: 1 }], d: 2 }, b: 1 }));
});

test('écho d’un envoi plus ancien ignoré ; modification d’un autre utilisateur fusionnée avec nos changements non envoyés', () => {
  const key = 'products|JO-N064';
  const v0 = product();
  const ledger = new SyncLedger();
  ledger.reset([{ key, data: v0 }]);
  // Envoi A (désignations), puis envoi B (die cut) avant que l'écho de A n'arrive
  const vA = product({ designations: { status: 'done' } });
  const vB = product({ designations: { status: 'done' } }, { dieCut: 'received', files: [dieCut] });
  ledger.sent(key, vA, vA);
  ledger.sent(key, vB, vB);
  // L'écho de A (sans le die cut) arrive : ignoré, il n'efface pas le die cut
  expect(ledger.received(key, JSON.parse(JSON.stringify(vA)), vB)).toBeNull();
  // L'écho de B : appliqué tel quel
  expect(ledger.received(key, vB, vB)).toEqual({ apply: vB });
  // Un autre utilisateur réaffecte le pack pendant que nous ajoutons un 2e fichier (pas encore envoyé)
  const local = product({ designations: { status: 'done' } }, { dieCut: 'received', files: [dieCut, { id: 'f2', kind: 'diecut' }] });
  const other = product({ designations: { status: 'done' } }, { dieCut: 'received', files: [dieCut], designer: 'ABIR' });
  const r = ledger.received(key, other, local)!.apply as ReturnType<typeof product>;
  expect(r.pack.designer).toBe('ABIR');
  expect(r.pack.files).toHaveLength(2);
});
