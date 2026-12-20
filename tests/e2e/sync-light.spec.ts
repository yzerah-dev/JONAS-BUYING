// Prix réservés, mode partagé : l'équipe sans accès Finance lit et enregistre par la base « sans prix » (0013) ;
// rien de réservé n'est envoyé ; les autres comptes enregistrent directement, comme avant. Faux client : aucun appel réseau.
import { expect, test } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { lightPolling, loadDocs, pollLight, pushDocs, seesPrices, setClientForTests, setLightWrites } from '../../src/data/supabaseSync';

type Call = { kind: string; table?: string; name?: string; args?: unknown; ops: [string, unknown[]][] };
function fakeClient(opts: { direct?: unknown[]; light?: Record<string, unknown>[]; rpcError?: { code: string; message: string } } = {}) {
  const calls: Call[] = [];
  const result = (c: Call) => {
    if (c.kind === 'rpc') {
      if (opts.rpcError) return { data: null, error: opts.rpcError };
      if (c.name === 'sees_prices') return { data: false, error: null };
      if (c.name === 'docs_light') {
        const a = c.args as { only_collection?: string; only_ids?: string[]; since?: string };
        const rows = (opts.light ?? []).filter((r) => (!a.only_collection || r.collection === a.only_collection) && (!a.only_ids || a.only_ids.includes(r.id as string)));
        return { data: rows, error: null };
      }
      return { data: null, error: null };
    }
    if (c.ops.some(([o]) => o === 'select')) return { data: c.ops.some(([o]) => o === 'range') ? (opts.direct ?? []) : [], error: null };
    return { data: null, error: null };
  };
  const chain = (c: Call): unknown =>
    new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then') {
            calls.push(c);
            const r = result(c);
            return (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok);
          }
          return (...args: unknown[]) => chain({ ...c, ops: [...c.ops, [prop, args]] });
        },
      },
    );
  const client = {
    from: (table: string) => chain({ kind: 'from', table, ops: [] }),
    rpc: (name: string, args?: unknown) => chain({ kind: 'rpc', name, args, ops: [] }),
  };
  return { client: client as unknown as SupabaseClient, calls };
}
const op = (c: Call) => c.ops.map(([o]) => o).find((o) => ['upsert', 'insert', 'delete', 'select'].includes(o));

test.afterEach(() => {
  setClientForTests(null);
  setLightWrites(false);
});

test('équipe sans accès Finance : produits, commandes, conteneurs, paramètres par save_docs / delete_docs ; rien de réservé envoyé', async () => {
  const { client, calls } = fakeClient({ light: [{ collection: 'products', id: 'P1', data: { id: 'P1', name: 'avant' }, updated_at: '2026-12-20T10:00:00Z' }] });
  setClientForTests(client);
  setLightWrites(true);
  await pushDocs(
    [
      { collection: 'products', id: 'P1', data: { id: 'P1', name: 'après' }, prev: { id: 'P1', name: 'avant' } },
      { collection: 'settings', id: 'main', data: { capacity: {} } },
      { collection: 'users', id: 'u1', data: { id: 'u1' } },
      { collection: 'private', id: 'products:P1', data: { priceGrid: {} } },
      { collection: 'journal', id: 'j1', data: { text: 'x' } },
    ],
    [
      { collection: 'proformas', id: 'PF-1' },
      { collection: 'private', id: 'products:P9' },
      { collection: 'users', id: 'u9' },
    ],
  );
  const save = calls.find((c) => c.name === 'save_docs')!;
  expect((save.args as { rows: { collection: string; id: string }[] }).rows.map((r) => `${r.collection}|${r.id}`)).toEqual(['products|P1', 'settings|main']);
  expect(calls.find((c) => c.name === 'docs_light' && (c.args as { only_collection?: string }).only_collection === 'products')).toBeTruthy();
  const upserts = calls.filter((c) => op(c) === 'upsert');
  expect(upserts).toHaveLength(1);
  expect((upserts[0].ops.find(([o]) => o === 'upsert')![1][0] as { collection: string }[]).map((d) => d.collection)).toEqual(['users']);
  expect(calls.filter((c) => op(c) === 'insert')).toHaveLength(1);
  expect((calls.find((c) => c.name === 'delete_docs')!.args as { keys: unknown }).keys).toEqual([{ collection: 'proformas', id: 'PF-1' }]);
  const directDeletes = calls.filter((c) => op(c) === 'delete');
  expect(directDeletes).toHaveLength(1);
  expect(JSON.stringify(directDeletes[0].ops)).toContain('u9');
  expect(JSON.stringify(calls)).not.toContain('private');
});

test('accès Finance (ou base avant 0013) : tout part directement, comme avant', async () => {
  const { client, calls } = fakeClient();
  setClientForTests(client);
  setLightWrites(false);
  await pushDocs(
    [
      { collection: 'products', id: 'P1', data: { id: 'P1' } },
      { collection: 'private', id: 'products:P1', data: { priceGrid: {} } },
    ],
    [{ collection: 'proformas', id: 'PF-1' }],
  );
  expect(calls.filter((c) => c.kind === 'rpc')).toHaveLength(0);
  expect(calls.filter((c) => op(c) === 'upsert')).toHaveLength(1);
  expect(calls.filter((c) => op(c) === 'delete')).toHaveLength(1);
});

test('chargement : lecture directe + documents sans prix ; relève depuis la dernière modification (2 min de recouvrement)', async () => {
  const { client, calls } = fakeClient({
    direct: [{ collection: 'users', id: 'u1', data: {} }],
    light: [
      { collection: 'products', id: 'P1', data: { id: 'P1' }, updated_at: '2026-12-20T10:00:00.000Z' },
      { collection: 'settings', id: 'main', data: {}, updated_at: '2026-12-20T11:00:00.000Z' },
    ],
  });
  setClientForTests(client);
  const docs = await loadDocs();
  expect(docs.map((d) => `${d.collection}|${d.id}`)).toEqual(['users|u1', 'products|P1', 'settings|main']);
  expect(Object.keys(docs[1])).toEqual(['collection', 'id', 'data']);
  expect(lightPolling()).toBe(true);
  await pollLight();
  const poll = calls.filter((c) => c.name === 'docs_light').pop()!;
  expect((poll.args as { since: string }).since).toBe('2026-12-20T10:58:00.000Z');
});

test('base avant 0013 (fonctions absentes) : lecture directe seule, pas de relève, droits « comme avant »', async () => {
  const { client } = fakeClient({ direct: [{ collection: 'products', id: 'P1', data: {} }], rpcError: { code: 'PGRST202', message: 'Could not find the function' } });
  setClientForTests(client);
  expect(await seesPrices()).toBeNull();
  expect((await loadDocs()).length).toBe(1);
  expect(lightPolling()).toBe(false);
});
