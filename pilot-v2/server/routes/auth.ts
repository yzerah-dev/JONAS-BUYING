/**
 * Connexion : Google Workspace (équipe), e-mail + mot de passe + code TOTP (partenaires),
 * profil de démonstration (aperçu / développement uniquement, jamais en production).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { principal, SESSION_COOKIE, type AppEnv, type Ctx } from '../app';
import { audit, badRequest, forbidden, HttpError, loadPrincipal } from '../core';
import { b64url, randomToken, sha256Hex, verifyGoogleIdToken, verifyPassword, verifyTotp, type Jwk } from '../security';
import { ROLES } from '../../shared/permissions';

const SESSION_HOURS_INTERNAL = 12;
const SESSION_HOURS_EXTERNAL = 8;
const MAX_FAILURES = 5;
const WINDOW_MIN = 15;

async function openSession(c: Ctx, userId: string, mfaOk: boolean) {
  const { db, env } = c.get('deps');
  const p = await loadPrincipal(db, userId);
  if (!p) throw forbidden('Compte désactivé.');
  const token = randomToken(32);
  const hours = p.external ? SESSION_HOURS_EXTERNAL : SESSION_HOURS_INTERNAL;
  await db.query("insert into sessions (id, user_id, expires_at, mfa_ok, ip, user_agent) values ($1,$2, now() + ($3 || ' hours')::interval, $4, $5, $6)", [
    await sha256Hex(token),
    userId,
    String(hours),
    mfaOk,
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    (c.req.header('user-agent') ?? '').slice(0, 200),
  ]);
  await db.query('update users set last_login_at = now() where id = $1', [userId]);
  await audit(db, p, 'connexion', { type: 'user', id: userId, label: p.name });
  const secure = env === 'prod' || env === 'beta';
  c.header('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${hours * 3600}${secure ? '; Secure' : ''}`);
  return { token, expiresInHours: hours };
}

async function tooManyFailures(c: Ctx, email: string): Promise<boolean> {
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  const r = (
    await c
      .get('deps')
      .db.query<{ n: number }>(`select count(*)::int n from login_attempts where not success and at > now() - interval '${WINDOW_MIN} minutes' and (lower(email) = lower($1) or ($2 <> '' and ip = $2))`, [email, ip])
  ).rows[0];
  return r.n >= MAX_FAILURES;
}

const pendingMfa = new Map<string, { userId: string; exp: number }>();
const pendingGoogle = new Map<string, { nonce: string; verifier: string; exp: number }>();

export function authRoutes() {
  const r = new Hono<AppEnv>();

  r.get('/config', (c) => {
    const d = c.get('deps');
    return c.json({ env: d.env, demo: d.demoLogin, google: !!d.google, passwordLogin: true });
  });

  r.get('/demo-users', async (c) => {
    const d = c.get('deps');
    if (!d.demoLogin) throw forbidden('Connexion démo désactivée.');
    const rows = (
      await d.db.query<{ id: string; display_name: string; title: string | null; org_name: string; roles: string[]; avatar_color: string | null }>(
        `select u.id, u.display_name, u.title, o.name as org_name, u.avatar_color, array_agg(ur.role_code order by ur.role_code) as roles
         from users u join organizations o on o.id = u.org_id join user_roles ur on ur.user_id = u.id
         where u.is_demo and u.is_active group by u.id, o.name order by min(ur.role_code)`,
      )
    ).rows;
    const label = new Map(ROLES.map((x) => [x.code, x.label]));
    return c.json(rows.map((u) => ({ ...u, roleLabels: u.roles.map((x) => label.get(x) ?? x) })));
  });

  r.post('/demo', async (c) => {
    const d = c.get('deps');
    if (!d.demoLogin || d.env === 'prod') throw forbidden('Connexion démo désactivée.');
    const { userId } = z.object({ userId: z.string().uuid() }).parse(await c.req.json());
    const u = (await d.db.query<{ is_demo: boolean }>('select is_demo from users where id = $1 and is_active', [userId])).rows[0];
    if (!u?.is_demo) throw forbidden('Seuls les profils de démonstration sont accessibles ainsi.');
    return c.json(await openSession(c, userId, true));
  });

  r.post('/password', async (c) => {
    const d = c.get('deps');
    const body = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }).parse(await c.req.json());
    if (await tooManyFailures(c, body.email)) throw new HttpError(429, 'trop_de_tentatives', `Trop de tentatives : réessayez dans ${WINDOW_MIN} minutes.`);
    const row = (
      await d.db.query<{ user_id: string; secret: string; is_active: boolean }>(
        "select ai.user_id, ai.secret, u.is_active from auth_identities ai join users u on u.id = ai.user_id where ai.provider = 'password' and lower(ai.subject) = lower($1)",
        [body.email],
      )
    ).rows[0];
    // Même délai et même message que le compte existe ou non (pas d'énumération des comptes)
    const ok = row ? await verifyPassword(body.password, row.secret) : await verifyPassword(body.password, 'pbkdf2-sha256$600000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
    if (!row || !ok || !row.is_active) {
      await d.db.query('insert into login_attempts (email, ip, success, reason) values ($1,$2,false,$3)', [body.email, ip, 'mot de passe']);
      throw new HttpError(401, 'identifiants', 'E-mail ou mot de passe incorrect.');
    }
    const totp = (await d.db.query<{ id: string }>("select id from auth_identities where provider = 'totp' and user_id = $1", [row.user_id])).rows[0];
    if (!totp) {
      await d.db.query('insert into login_attempts (email, ip, success, reason) values ($1,$2,false,$3)', [body.email, ip, 'double authentification non configurée']);
      throw forbidden("Double authentification non configurée : demandez une invitation à l'administrateur.");
    }
    const challenge = randomToken(24);
    pendingMfa.set(challenge, { userId: row.user_id, exp: Date.now() + 5 * 60_000 });
    return c.json({ mfaRequired: true, challenge });
  });

  r.post('/totp', async (c) => {
    const d = c.get('deps');
    const body = z.object({ challenge: z.string().min(10).max(100), code: z.string().regex(/^\d{6}$/) }).parse(await c.req.json());
    const ch = pendingMfa.get(body.challenge);
    if (!ch || ch.exp < Date.now()) throw new HttpError(401, 'expire', 'Délai dépassé : recommencez la connexion.');
    const sec = (await d.db.query<{ secret: string }>("select secret from auth_identities where provider = 'totp' and user_id = $1", [ch.userId])).rows[0];
    if (!sec || !(await verifyTotp(sec.secret, body.code, d.now?.().getTime() ?? Date.now()))) {
      await d.db.query("insert into login_attempts (email, success, reason) values ((select email from users where id = $1), false, 'code TOTP')", [ch.userId]);
      throw new HttpError(401, 'code', 'Code de vérification incorrect.');
    }
    pendingMfa.delete(body.challenge);
    await d.db.query("insert into login_attempts (email, success) values ((select email from users where id = $1), true)", [ch.userId]);
    return c.json(await openSession(c, ch.userId, true));
  });

  // Google Workspace (OpenID Connect + PKCE). Nécessite un identifiant client OAuth créé par Jonas France.
  r.get('/google/start', async (c) => {
    const d = c.get('deps');
    if (!d.google) throw new HttpError(501, 'non_configure', 'Connexion Google non configurée (identifiant OAuth à créer dans Google Cloud).');
    const state = randomToken(24);
    const nonce = randomToken(24);
    // PKCE (RFC 7636, méthode S256) : le code d'autorisation est inutilisable sans ce vérificateur gardé côté serveur
    const verifier = randomToken(32);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    pendingGoogle.set(state, { nonce, verifier, exp: Date.now() + 10 * 60_000 });
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.searchParams.set('client_id', d.google.clientId);
    u.searchParams.set('redirect_uri', `${d.publicUrl}/api/auth/google/callback`);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('scope', 'openid email profile');
    u.searchParams.set('state', state);
    u.searchParams.set('nonce', nonce);
    u.searchParams.set('prompt', 'select_account');
    u.searchParams.set('code_challenge', challenge);
    u.searchParams.set('code_challenge_method', 'S256');
    if (d.google.hostedDomains[0]) u.searchParams.set('hd', d.google.hostedDomains[0]);
    return c.redirect(u.toString());
  });

  r.get('/google/callback', async (c) => {
    const d = c.get('deps');
    if (!d.google) throw new HttpError(501, 'non_configure', 'Connexion Google non configurée.');
    const state = c.req.query('state') ?? '';
    const code = c.req.query('code') ?? '';
    const st = pendingGoogle.get(state);
    if (!st || st.exp < Date.now() || !code) throw badRequest('Connexion Google expirée : recommencez.');
    pendingGoogle.delete(state);
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: d.google.clientId, client_secret: d.google.clientSecret, redirect_uri: `${d.publicUrl}/api/auth/google/callback`, grant_type: 'authorization_code', code_verifier: st.verifier }),
    });
    if (!tokenRes.ok) throw badRequest('Google a refusé la connexion.');
    const { id_token } = (await tokenRes.json()) as { id_token: string };
    const jwks = (await (await fetch('https://www.googleapis.com/oauth2/v3/certs')).json()) as { keys: Jwk[] };
    const claims = await verifyGoogleIdToken(id_token, { clientId: d.google.clientId, hostedDomains: d.google.hostedDomains, nonce: st.nonce, jwks: jwks.keys });
    // Le compte doit avoir été créé par l'administrateur (pas de création automatique)
    const u = (await d.db.query<{ id: string }>('select id from users where lower(email) = lower($1) and is_active', [claims.email])).rows[0];
    if (!u) {
      await d.db.query("insert into login_attempts (email, success, reason) values ($1, false, 'compte Google inconnu')", [claims.email]);
      throw forbidden("Ce compte Google n'a pas d'accès à Pilot : demandez-le à l'administrateur.");
    }
    await d.db.query("insert into auth_identities (user_id, provider, subject) values ($1, 'google', $2) on conflict (provider, subject) do update set last_used_at = now()", [u.id, claims.sub]);
    // Double authentification : imposée par la politique Google Workspace de Jonas France (validation en 2 étapes)
    await openSession(c, u.id, true);
    return c.redirect('/');
  });

  r.post('/logout', async (c) => {
    const p = c.get('p');
    if (p?.sessionId) {
      await c.get('deps').db.query('update sessions set revoked_at = now() where id = $1', [p.sessionId]);
      await audit(c.get('deps').db, p, 'deconnexion', { type: 'user', id: p.userId, label: p.name });
    }
    c.header('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return c.json({ ok: true });
  });

  r.get('/me', (c) => {
    const p = principal(c);
    const label = new Map(ROLES.map((x) => [x.code, x.label]));
    return c.json({
      id: p.userId,
      name: p.name,
      email: p.email,
      locale: p.locale,
      org: { id: p.orgId, kind: p.orgKind, name: p.orgName },
      supplierId: p.supplierId,
      forwarderId: p.forwarderId,
      roles: p.roles,
      roleLabels: p.roles.map((x) => label.get(x) ?? x),
      perms: [...p.perms].sort(),
      external: p.external,
      isDemo: p.isDemo,
    });
  });

  return r;
}
