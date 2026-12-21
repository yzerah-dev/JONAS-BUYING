/**
 * Application API de Pilot V2 (Hono, standard Web : tourne sous Node, dans les tests et dans l'aperçu navigateur).
 * Chaque requête : identification par session, contrôle CSRF, droits vérifiés côté serveur, journal d'audit.
 */
import { Hono, type Context } from 'hono';
import type { Db } from './db';
import { HttpError, loadPrincipal, type Principal } from './core';
import type { FileStore } from './files';
import { sha256Hex } from './security';
import { authRoutes } from './routes/auth';
import { productRoutes } from './routes/products';
import { assetRoutes } from './routes/assets';
import { orderRoutes } from './routes/orders';
import { designRoutes } from './routes/design';
import { portalRoutes } from './routes/portal';
import { dashboardRoutes } from './routes/dashboard';
import { miscRoutes } from './routes/misc';

export type PilotEnv = 'dev' | 'beta' | 'prod' | 'test' | 'preview';

export interface Deps {
  db: Db;
  files: FileStore;
  env: PilotEnv;
  /** Connexion « démo » (choix d'un profil) : jamais en production */
  demoLogin: boolean;
  publicUrl: string;
  google?: { clientId: string; clientSecret: string; hostedDomains: string[] };
  antivirus: boolean;
  /** Taux de change de référence (1 unité = x €) : à brancher sur la source validée par la Finance */
  fx: Record<string, number>;
  now?: () => Date;
}

export type AppEnv = { Variables: { deps: Deps; p: Principal | null } };
export type Ctx = Context<AppEnv>;

export const SESSION_COOKIE = 'pilot_session';
const IDLE_MINUTES = 120;

export function principal(c: Ctx): Principal {
  const p = c.get('p');
  if (!p) throw new HttpError(401, 'non_connecte', 'Votre session a expiré : reconnectez-vous.');
  return p;
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function createApp(deps: Deps) {
  if (deps.env === 'prod' && deps.demoLogin) throw new Error('Connexion démo interdite en production');
  const app = new Hono<AppEnv>().basePath('/api');

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.code, message: err.message, details: err.details }, err.status as 400);
    const msg = (err as Error)?.message ?? '';
    // Règles métier vérifiées par la base (déclencheurs « PILOT : … »)
    const m = /PILOT : (.+)/.exec(msg);
    if (m) return c.json({ error: 'regle_metier', message: m[1] }, 409);
    if (/duplicate key value/.test(msg)) return c.json({ error: 'doublon', message: 'Cet élément existe déjà (doublon refusé).' }, 409);
    if (/violates (check|foreign key|not-null) constraint/.test(msg)) return c.json({ error: 'invalide', message: 'Donnée incohérente refusée par le contrôle serveur.' }, 400);
    if ((err as { name?: string }).name === 'ZodError') return c.json({ error: 'invalide', message: 'Données invalides.', details: (err as { issues?: unknown }).issues }, 400);
    console.error('[api]', err);
    return c.json({ error: 'erreur', message: 'Erreur inattendue : elle a été enregistrée. Réessayez ou prévenez l’administrateur.' }, 500);
  });

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    c.set('p', null);
    // Protection CSRF : toute écriture doit porter l'en-tête X-Pilot (impossible à poser depuis un autre site sans CORS)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('x-pilot') !== '1') {
      return c.json({ error: 'csrf', message: 'Requête refusée (protection CSRF).' }, 403);
    }
    const auth = c.req.header('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : readCookie(c.req.header('cookie'), SESSION_COOKIE);
    if (token && token.length >= 32 && token.length <= 128) {
      const sid = await sha256Hex(token);
      const s = (
        await deps.db.query<{ user_id: string; expires_at: Date; last_seen_at: Date; revoked_at: Date | null }>('select user_id, expires_at, last_seen_at, revoked_at from sessions where id = $1', [sid])
      ).rows[0];
      const now = deps.now?.() ?? new Date();
      if (s && !s.revoked_at && new Date(s.expires_at) > now && now.getTime() - new Date(s.last_seen_at).getTime() < IDLE_MINUTES * 60_000) {
        const p = await loadPrincipal(deps.db, s.user_id);
        if (p) {
          p.sessionId = sid;
          p.ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? undefined;
          c.set('p', p);
          await deps.db.query('update sessions set last_seen_at = now() where id = $1', [sid]);
        }
      }
    }
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
  });

  app.get('/health', (c) => c.json({ ok: true, env: deps.env }));
  app.route('/auth', authRoutes());
  app.route('/', productRoutes());
  app.route('/', assetRoutes());
  app.route('/', orderRoutes());
  app.route('/', designRoutes());
  app.route('/portal', portalRoutes());
  app.route('/', dashboardRoutes());
  app.route('/', miscRoutes());
  app.notFound((c) => c.json({ error: 'introuvable', message: 'Adresse inconnue.' }, 404));
  return app;
}

export type PilotApp = ReturnType<typeof createApp>;
