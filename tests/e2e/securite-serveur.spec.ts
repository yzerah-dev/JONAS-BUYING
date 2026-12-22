// Sécurité côté serveur (sans navigateur) : fonction d'envoi d'e-mails et en-têtes HTTP du site.
// Les appels réseau (Supabase, Resend) sont simulés : aucun e-mail n'est envoyé, aucune base n'est touchée.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { POST as envoiMail } from '../../api/envoi-mail';

type Member = { role: string; active?: boolean };
const MEMBERS: Record<string, Member> = {
  'tok-acheteur': { role: 'acheteur', active: true },
  'tok-desactive': { role: 'acheteur', active: false },
  'tok-fournisseur': { role: 'fournisseur', active: true },
  'tok-transitaire': { role: 'transitaire', active: true },
};
const SUPPLIER = { name: 'Fournisseur A', contacts: [{ email: 'ventes@fournisseur-a.example', mail: true }, { email: 'pas-de-mail@fournisseur-a.example', mail: false }] };

/** Simule Supabase et Resend ; renvoie les e-mails « envoyés » */
function fakeNetwork() {
  const sent: { to: string[]; subject: string }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const auth = new Headers(init?.headers).get('authorization') ?? '';
    const token = auth.replace(/^Bearer\s+/i, '');
    if (url.includes('/auth/v1/user')) return MEMBERS[token] ? Response.json({ id: `id-${token}` }) : new Response('{}', { status: 401 });
    if (url.includes('/rest/v1/members')) return Response.json(MEMBERS[token] ? [MEMBERS[token]] : []);
    if (url.includes('/rest/v1/docs')) return Response.json(MEMBERS[token]?.active ? [{ data: SUPPLIER }] : []);
    if (url.startsWith('https://api.resend.com/')) {
      const b = JSON.parse(String(init?.body));
      sent.push({ to: b.to, subject: b.subject });
      return Response.json({ id: 'mail-1' });
    }
    throw new Error(`appel réseau inattendu : ${url}`);
  }) as typeof fetch;
  return { sent, restore: () => (globalThis.fetch = real) };
}

const call = (token: string | null, body: object) =>
  envoiMail(new Request('https://jonas-buying.vercel.app/api/envoi-mail', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }));

test.describe('Envoi d’e-mails aux fournisseurs (serveur)', () => {
  test.beforeAll(() => {
    process.env.RESEND_API_KEY = 'test-sans-envoi';
    process.env.MAIL_FROM = 'JONAS <test@example.com>';
  });

  test('réservé à l’équipe JONAS active ; destinataires lus dans la base, jamais dans la demande', async () => {
    const net = fakeNetwork();
    try {
      const body = { supplierId: 'SUP-A', subject: 'Commande', html: '<p>Bonjour</p>', to: ['pirate@example.com'] };
      expect((await call(null, body)).status).toBe(401);
      expect((await call('tok-inconnu', body)).status).toBe(401);
      expect((await call('tok-desactive', body)).status).toBe(403);
      expect((await call('tok-fournisseur', body)).status).toBe(403);
      expect((await call('tok-transitaire', body)).status).toBe(403);
      expect(net.sent).toHaveLength(0);

      const ok = await call('tok-acheteur', body);
      expect(ok.status).toBe(200);
      expect(net.sent).toEqual([{ to: ['ventes@fournisseur-a.example'], subject: 'Commande' }]);
    } finally {
      net.restore();
    }
  });
});

test('En-têtes de sécurité du site (Vercel)', () => {
  const conf = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as { headers?: { source: string; headers: { key: string; value: string }[] }[] };
  const all = conf.headers?.find((h) => h.source === '/(.*)')?.headers ?? [];
  const get = (k: string) => all.find((h) => h.key.toLowerCase() === k.toLowerCase())?.value;
  expect(get('X-Content-Type-Options')).toBe('nosniff');
  expect(get('X-Frame-Options')).toBe('SAMEORIGIN');
  expect(get('Content-Security-Policy')).toContain("frame-ancestors 'self'");
  expect(get('Content-Security-Policy')).toContain("object-src 'none'");
  expect(get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  expect(get('Permissions-Policy')).toContain('camera=()');
});
