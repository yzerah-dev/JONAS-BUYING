/**
 * Noyau serveur : erreurs compréhensibles, identité de la personne connectée (Principal),
 * contrôle des droits (RBAC + ABAC), masquage des données sensibles, journal d'audit.
 */
import type { Db } from './db';
import { EXTERNAL_ROLES, PRICE_KIND_GROUP, SENSITIVE_PERMISSION, type SensitiveGroup } from '../shared/permissions';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
export const notFound = (what = 'Élément') => new HttpError(404, 'introuvable', `${what} introuvable ou non accessible avec vos droits.`);
export const forbidden = (why = "Vous n'avez pas le droit de faire cette action.") => new HttpError(403, 'interdit', why);
export const badRequest = (why: string, details?: unknown) => new HttpError(400, 'invalide', why, details);
export const conflict = (why: string) => new HttpError(409, 'conflit', why);

export interface Scopes {
  brand: string[];
  classification: string[];
  supplier: string[];
  forwarder: string[];
  legal_entity: string[];
  order: string[];
  project: string[];
}

export interface Principal {
  userId: string;
  name: string;
  email: string;
  locale: 'fr' | 'en' | 'zh';
  orgId: string;
  orgKind: string;
  orgName: string;
  supplierId: string | null;
  forwarderId: string | null;
  roles: string[];
  perms: Set<string>;
  scopes: Scopes;
  external: boolean;
  isDemo: boolean;
  isAdminAccount: boolean;
  sessionId?: string;
  ip?: string;
}

export const can = (p: Principal, perm: string) => p.perms.has(perm);
export function requirePerm(p: Principal, ...perms: string[]) {
  for (const x of perms) if (!p.perms.has(x)) throw forbidden(`Droit nécessaire : ${x}.`);
}
export function requireAny(p: Principal, ...perms: string[]) {
  if (!perms.some((x) => p.perms.has(x))) throw forbidden(`Droit nécessaire : ${perms.join(' ou ')}.`);
}
export const sees = (p: Principal, g: SensitiveGroup) => p.perms.has(SENSITIVE_PERMISSION[g]);
export const seesPriceKind = (p: Principal, kind: string) => {
  const g = PRICE_KIND_GROUP[kind];
  return g ? sees(p, g) : false;
};
export const isSupplierSide = (p: Principal) => p.external && !!p.supplierId && !p.forwarderId;
export const isForwarder = (p: Principal) => p.external && !!p.forwarderId;

/** Charge la personne, ses rôles (multi-rôles), ses droits (rôles + exceptions non expirées) et ses périmètres */
export async function loadPrincipal(db: Db, userId: string): Promise<Principal | null> {
  const u = (
    await db.query<{
      id: string;
      email: string;
      display_name: string;
      locale: 'fr' | 'en' | 'zh';
      org_id: string;
      kind: string;
      org_name: string;
      supplier_id: string | null;
      forwarder_id: string | null;
      is_active: boolean;
      is_demo: boolean;
      is_admin_account: boolean;
    }>(
      `select u.id, u.email, u.display_name, u.locale, u.org_id, o.kind, o.name as org_name, o.supplier_id, o.forwarder_id, u.is_active, u.is_demo, u.is_admin_account
       from users u join organizations o on o.id = u.org_id where u.id = $1`,
      [userId],
    )
  ).rows[0];
  if (!u || !u.is_active) return null;
  const roles = (await db.query<{ role_code: string }>('select role_code from user_roles where user_id = $1 order by role_code', [userId])).rows.map((r) => r.role_code);
  const perms = new Set(
    (await db.query<{ permission_code: string }>('select distinct rp.permission_code from user_roles ur join role_permissions rp on rp.role_code = ur.role_code where ur.user_id = $1', [userId])).rows.map(
      (r) => r.permission_code,
    ),
  );
  for (const o of (
    await db.query<{ permission_code: string; granted: boolean }>('select permission_code, granted from user_permission_overrides where user_id = $1 and (expires_at is null or expires_at > now())', [userId])
  ).rows) {
    if (o.granted) perms.add(o.permission_code);
    else perms.delete(o.permission_code);
  }
  const scopes: Scopes = { brand: [], classification: [], supplier: [], forwarder: [], legal_entity: [], order: [], project: [] };
  for (const s of (await db.query<{ scope_type: keyof Scopes; scope_id: string }>('select scope_type, scope_id from user_scopes where user_id = $1', [userId])).rows) scopes[s.scope_type].push(s.scope_id);
  const external = u.kind !== 'jonas' || roles.some((r) => EXTERNAL_ROLES.has(r));
  // Sécurité : un compte externe ne reçoit jamais un droit interne, même par erreur de paramétrage
  if (external) for (const x of [...perms]) if (!x.startsWith('portail.')) perms.delete(x);
  return {
    userId: u.id,
    name: u.display_name,
    email: u.email,
    locale: u.locale,
    orgId: u.org_id,
    orgKind: u.kind,
    orgName: u.org_name,
    supplierId: u.supplier_id,
    forwarderId: u.forwarder_id,
    roles,
    perms,
    scopes,
    external,
    isDemo: u.is_demo,
    isAdminAccount: u.is_admin_account,
  };
}

/** Journal d'audit (ajout seul) */
export async function audit(db: Db, p: Principal | null, action: string, entity?: { type: string; id?: string | null; label?: string | null }, changes?: unknown) {
  await db.query('insert into audit_log (user_id, user_label, action, entity_type, entity_id, entity_label, changes, ip) values ($1,$2,$3,$4,$5,$6,$7,$8)', [
    p?.userId ?? null,
    p ? p.name : 'Système',
    action,
    entity?.type ?? null,
    entity?.id ?? null,
    entity?.label ?? null,
    changes === undefined ? null : JSON.stringify(changes),
    p?.ip ?? null,
  ]);
}

/** Différences entre deux objets (pour le journal) */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, { avant: unknown; apres: unknown }> {
  const out: Record<string, { avant: unknown; apres: unknown }> = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out[k] = { avant: before[k] ?? null, apres: after[k] ?? null };
  }
  return out;
}

/**
 * Condition SQL de visibilité des articles pour une personne (paramètres ajoutés à `params`).
 * Interne : droit pim.read + périmètres marque / classification. Fournisseur : ses articles seulement.
 * Transitaire, labo : aucun article en liste (ils voient les lignes de leurs dossiers).
 */
export function productScopeSql(p: Principal, params: unknown[], alias = 'p'): string {
  if (p.external) {
    if (isSupplierSide(p)) {
      const ids = [p.supplierId!, ...p.scopes.supplier];
      params.push(ids);
      return `exists (select 1 from product_suppliers ps where ps.product_id = ${alias}.id and ps.supplier_id = any($${params.length}::uuid[]))`;
    }
    return 'false';
  }
  if (!p.perms.has('pim.read')) return 'false';
  const conds: string[] = [];
  if (p.scopes.brand.length) {
    params.push(p.scopes.brand);
    conds.push(`${alias}.brand_id = any($${params.length}::uuid[])`);
  }
  if (p.scopes.classification.length) {
    params.push(p.scopes.classification);
    conds.push(`${alias}.classification_id in (select id from classification_subtree($${params.length}::uuid[]))`);
  }
  if (p.scopes.supplier.length) {
    params.push(p.scopes.supplier);
    conds.push(`exists (select 1 from product_suppliers ps where ps.product_id = ${alias}.id and ps.supplier_id = any($${params.length}::uuid[]))`);
  }
  return conds.length ? conds.join(' and ') : 'true';
}

/** Visibilité des commandes */
export function orderScopeSql(p: Principal, params: unknown[], alias = 'o'): string {
  if (p.external) {
    if (isSupplierSide(p)) {
      params.push([p.supplierId!, ...p.scopes.supplier]);
      return `${alias}.supplier_id = any($${params.length}::uuid[]) and ${alias}.status not in ('brouillon','a_valider')`;
    }
    if (isForwarder(p)) {
      params.push(p.forwarderId);
      return `exists (select 1 from container_orders co join containers c on c.id = co.container_id where co.order_id = ${alias}.id and c.forwarder_id = $${params.length}::uuid)`;
    }
    return 'false';
  }
  if (!p.perms.has('commandes.read')) return 'false';
  if (p.scopes.supplier.length) {
    params.push(p.scopes.supplier);
    return `${alias}.supplier_id = any($${params.length}::uuid[])`;
  }
  return 'true';
}

/** Visibilité des conteneurs */
export function containerScopeSql(p: Principal, params: unknown[], alias = 'c'): string {
  if (p.external) {
    if (isForwarder(p)) {
      params.push(p.forwarderId);
      return `${alias}.forwarder_id = $${params.length}::uuid`;
    }
    if (isSupplierSide(p)) {
      params.push([p.supplierId!, ...p.scopes.supplier]);
      return `exists (select 1 from container_orders co join purchase_orders o on o.id = co.order_id where co.container_id = ${alias}.id and o.supplier_id = any($${params.length}::uuid[]))`;
    }
    return 'false';
  }
  return p.perms.has('logistique.read') || p.perms.has('commandes.read') ? 'true' : 'false';
}

/** Visibilité des documents (confidentialité + organisation) */
export function documentScopeSql(p: Principal, params: unknown[], alias = 'd'): string {
  const base = `${alias}.deleted_at is null`;
  if (p.external) {
    params.push(p.orgId);
    const own = `${alias}.owner_org_id = $${params.length}::uuid`;
    const parts = [own];
    if (isSupplierSide(p)) {
      params.push([p.supplierId!, ...p.scopes.supplier]);
      parts.push(`(${alias}.confidentiality = 'partenaire' and ${alias}.supplier_id = any($${params.length}::uuid[]))`);
    }
    if (isForwarder(p)) {
      params.push(p.forwarderId);
      parts.push(`(${alias}.confidentiality = 'partenaire' and ${alias}.forwarder_id = $${params.length}::uuid)`);
    }
    return `${base} and (${parts.join(' or ')})`;
  }
  if (!p.perms.has('ged.read')) return 'false';
  const allowed = ['interne', 'partenaire'];
  if (p.perms.has('ged.read.finance')) allowed.push('finance');
  if (p.perms.has('ged.read.juridique')) allowed.push('juridique');
  params.push(allowed);
  return `${base} and ${alias}.confidentiality = any($${params.length}::text[])`;
}

/** Visibilité des médias */
export function mediaScopeSql(p: Principal, params: unknown[], alias = 'm'): string {
  const base = `${alias}.status <> 'corbeille'`;
  if (p.external) {
    if (!isSupplierSide(p)) return 'false';
    params.push([p.supplierId!, ...p.scopes.supplier]);
    return `${base} and ${alias}.is_official and exists (select 1 from media_links ml join product_suppliers ps on ps.product_id = ml.entity_id where ml.asset_id = ${alias}.id and ml.entity_type = 'product' and ps.supplier_id = any($${params.length}::uuid[]))`;
  }
  return p.perms.has('dam.read') ? base : 'false';
}

export function assertUuid(id: string | undefined, what = 'Identifiant'): string {
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw notFound(what);
  return id;
}
