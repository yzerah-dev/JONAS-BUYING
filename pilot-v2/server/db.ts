/**
 * Accès base de données, indépendant du moteur :
 * - PostgreSQL (production, beta) via `pg`
 * - PGlite (PostgreSQL WebAssembly) pour les tests et l'aperçu local
 * Toujours des requêtes paramétrées ($1, $2…) : aucune concaténation de valeurs.
 */

export interface QueryResult<T> {
  rows: T[];
  rowCount?: number | null;
}

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** Transaction : tout ou rien */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
}

/**
 * Les colonnes « date » (OID 1082) sont rendues telles quelles (« AAAA-MM-JJ ») : jamais converties en Date JavaScript,
 * ce qui décalerait le jour selon le fuseau du serveur. À appliquer aux deux moteurs.
 */
export const DATE_OID = 1082;
export const pgliteOptions = { parsers: { [DATE_OID]: (v: string) => v } };

/** Adaptateur PGlite (tests, aperçu) */
export function pgliteDb(pg: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
  exec: (sql: string) => Promise<unknown>;
  transaction: <T>(fn: (tx: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>; exec: (sql: string) => Promise<unknown> }) => Promise<T>) => Promise<T>;
}): Db {
  const wrap = (q: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>; exec: (sql: string) => Promise<unknown> }, inTx: boolean): Db => ({
    async query<T>(sql: string, params?: unknown[]) {
      const r = await q.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.affectedRows ?? r.rows.length };
    },
    async exec(sql: string) {
      await q.exec(sql);
    },
    async tx<T>(fn: (db: Db) => Promise<T>) {
      if (inTx) return fn(wrap(q, true));
      return pg.transaction((t) => fn(wrap(t, true)));
    },
  });
  return wrap(pg, false);
}

/** Adaptateur node-postgres (production) */
export function pgPoolDb(pool: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>;
  connect: () => Promise<{ query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>; release: () => void }>;
}): Db {
  const make = (client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> }, inTx: boolean): Db => ({
    async query<T>(sql: string, params?: unknown[]) {
      const r = await client.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount };
    },
    async exec(sql: string) {
      await client.query(sql);
    },
    async tx<T>(fn: (db: Db) => Promise<T>) {
      if (inTx) return fn(make(client, true));
      const c = await pool.connect();
      try {
        await c.query('begin');
        const out = await fn(make(c, true));
        await c.query('commit');
        return out;
      } catch (e) {
        await c.query('rollback').catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },
  });
  return make(pool, false);
}

export interface Migration {
  version: string;
  sql: string;
}

/** Applique les migrations manquantes, dans l'ordre, chacune dans une transaction */
export async function migrate(db: Db, migrations: Migration[]): Promise<string[]> {
  await db.exec('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await db.query<{ version: string }>('select version from schema_migrations')).rows.map((r) => r.version));
  const applied: string[] = [];
  for (const m of [...migrations].sort((a, b) => a.version.localeCompare(b.version))) {
    if (done.has(m.version)) continue;
    await db.tx(async (t) => {
      await t.exec(m.sql);
      await t.query('insert into schema_migrations (version) values ($1)', [m.version]);
    });
    applied.push(m.version);
  }
  return applied;
}
