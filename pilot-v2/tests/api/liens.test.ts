/**
 * Aucun lien mort : chaque lien produit par le serveur (notifications, tâches, cockpit, recherche)
 * correspond à une route réellement déclarée dans les écrans (src/App.tsx).
 */
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoEnv } from './helpers';

const here = path.dirname(fileURLToPath(import.meta.url));
const appSrc = fs.readFileSync(path.resolve(here, '../../src/App.tsx'), 'utf8');
const routes = [...appSrc.matchAll(/<Route path="([^"*]+)"/g)].map((m) => m[1]);
const patterns = routes.map((r) => new RegExp(`^/${r.replace(/:[a-z]+/g, '[0-9a-f-]{36}')}$`));
const isRoute = (link: string) => {
  const [p] = link.split(/[?#]/);
  return p === '/' || patterns.some((re) => re.test(p));
};

type Env = Awaited<ReturnType<typeof demoEnv>>;
let env: Env;
before(async () => {
  env = await demoEnv();
});

test('les routes des écrans sont bien lues', () => {
  assert.ok(routes.includes('commandes/:id') && routes.includes('portail/bat/:id') && routes.includes('documents'));
});

test('notifications : liens vers des écrans existants', async () => {
  // Quelques actions qui génèrent des notifications réelles
  const claire = await env.login('claire.');
  const o5 = await env.idOf('purchase_orders', 'code', 'DEMO-PF-0005');
  await claire.post(`/orders/${o5}/validate`, {});
  const links = (await env.db.query<{ link: string | null }>('select link from notifications where link is not null')).rows.map((r) => r.link!);
  // (les tâches n'ont pas de lien stocké : l'écran le calcule depuis l'élément rattaché)
  const all = links;
  assert.ok(all.length > 0, 'des liens à vérifier');
  const bad = all.filter((l) => !isRoute(l));
  assert.deepEqual(bad, [], `liens sans écran : ${bad.join(', ')}`);
});

test('cockpit et recherche : liens vers des écrans existants', async () => {
  const claire = await env.login('claire.');
  const d = await claire.get('/dashboard/direction');
  const dashLinks = [
    ...d.body.priorities.map((x: { link: string }) => x.link),
    ...Object.values(d.body.kpis as Record<string, { link?: string } | null>).map((k) => k?.link).filter(Boolean),
  ] as string[];
  const search: string[] = [];
  for (const q of ['DEMO', 'mug', 'FDS', 'Ningbo']) {
    const r = await claire.get(`/search?q=${encodeURIComponent(q)}`);
    for (const g of r.body.groups) for (const it of g.items) search.push(it.link);
  }
  const nb = await env.login('nb.fournisseur');
  for (const q of ['DEMO', 'Proforma']) {
    const r = await nb.get(`/search?q=${encodeURIComponent(q)}`);
    for (const g of r.body.groups) for (const it of g.items) search.push(it.link);
  }
  const bad = [...dashLinks, ...search].filter((l) => !isRoute(l));
  assert.ok(dashLinks.length > 3 && search.length > 3);
  assert.deepEqual(bad, [], `liens sans écran : ${bad.join(', ')}`);
});

test('filtre « paiements à venir » du cockpit : réservé à la Finance', async () => {
  const claire = await env.login('claire.');
  const r = await claire.get('/orders?payments=1');
  assert.equal(r.status, 200);
  assert.ok(r.body.length >= 1);
  const paul = await env.login('paul.qualite');
  assert.equal((await paul.get('/orders?payments=1')).status, 403);
});
