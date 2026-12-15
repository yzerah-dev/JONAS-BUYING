// Droit « corriger un plan validé / en transit » : donné à une personne en plus de son rôle (ex. Appro)
import { expect, test } from './fixtures';
import { isAllowed, load } from '../../src/data/store';

test('acheteur : sans le droit, pas de correction d’un conteneur en transit ; avec le droit, retirer / ajouter / modifier une ligne et la proforma partie', () => {
  const s = load();
  const c = s.containers.find((x) => x.status === 'en_transit' && x.allocations.length)!;
  const a0 = c.allocations[0];
  const pf = s.proformas.find((p) => p.id === a0.proformaId)!;
  const base = s.users.find((u) => u.role === 'acheteur')!;
  const run = (extra: boolean) => {
    const u = { ...base, extraPerms: extra ? (['logistics.correct'] as const).slice() : undefined };
    const st = { ...s, users: s.users.map((x) => (x.id === u.id ? u : x)), currentUserId: u.id };
    return {
      dealloc: isAllowed(st, { type: 'deallocate', containerId: c.id, proformaId: a0.proformaId, productId: a0.productId }),
      line: isAllowed(st, { type: 'setProformaLine', id: pf.id, productId: pf.lines[0].productId, qty: pf.lines[0].qty }),
    };
  };
  expect(run(false)).toEqual({ dealloc: false, line: false });
  expect(run(true)).toEqual({ dealloc: true, line: true });
});
