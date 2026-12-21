/**
 * Fonctions transverses : recherche globale, tâches, notifications, commentaires, favoris,
 * fournisseurs, conteneurs (transitaire compris), utilisateurs assignables, intégrations, historique.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { principal, type AppEnv } from '../app';
import {
  assertUuid,
  audit,
  badRequest,
  can,
  conflict,
  containerScopeSql,
  diff,
  documentScopeSql,
  forbidden,
  isForwarder,
  notFound,
  orderScopeSql,
  productScopeSql,
  requirePerm,
  type Principal,
} from '../core';
import type { Db } from '../db';
import { notifyUsers } from '../workflow';
import { CURRENCIES, loadFx } from '../settings';
import { visibleProduct } from './products';
import { visibleOrder } from './orders';
import { visibleProject } from './design';

const ENTITY_TYPES = ['product', 'order', 'container', 'document', 'design_project', 'supplier', 'dispute'] as const;
type EntityType = (typeof ENTITY_TYPES)[number];

export async function visibleContainer(db: Db, p: Principal, id: string) {
  assertUuid(id, 'Conteneur');
  const params: unknown[] = [id];
  const c = (await db.query<Record<string, unknown>>(`select c.* from containers c where c.id = $1 and ${containerScopeSql(p, params)}`, params)).rows[0];
  if (!c) throw notFound('Conteneur');
  return c;
}

/** Vérifie qu'une personne voit l'élément (sinon 404 : on ne révèle pas son existence) et renvoie son libellé */
export async function assertVisible(db: Db, p: Principal, type: EntityType, id: string): Promise<string> {
  assertUuid(id);
  switch (type) {
    case 'product': {
      const x = await visibleProduct(db, p, id);
      return `${x.ref ?? ''} ${x.name}`.trim();
    }
    case 'order':
      return (await visibleOrder(db, p, id)).code as string;
    case 'container':
      return (await visibleContainer(db, p, id)).code as string;
    case 'design_project': {
      const x = await visibleProject(db, p, id);
      return `${x.code} ${x.title}`;
    }
    case 'document': {
      const params: unknown[] = [id];
      const d = (await db.query<{ title: string }>(`select d.title from documents d where d.id = $1 and ${documentScopeSql(p, params)}`, params)).rows[0];
      if (!d) throw notFound('Document');
      return d.title;
    }
    case 'supplier': {
      if (p.external ? p.supplierId !== id : !can(p, 'fournisseurs.read')) throw notFound('Fournisseur');
      const s = (await db.query<{ name: string }>('select name from suppliers where id = $1', [id])).rows[0];
      if (!s) throw notFound('Fournisseur');
      return s.name;
    }
    case 'dispute': {
      if (p.external || !can(p, 'litiges.read')) throw notFound('Litige');
      const d = (await db.query<{ code: string }>('select code from disputes where id = $1', [id])).rows[0];
      if (!d) throw notFound('Litige');
      return d.code;
    }
  }
}

const like = (q: string) => `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;

export function miscRoutes() {
  const r = new Hono<AppEnv>();

  // ---------- Recherche globale (Cmd+K) : chaque groupe respecte les droits ----------
  r.get('/search', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const q = (c.req.query('q') ?? '').trim();
    if (q.length < 2) return c.json({ q, groups: [] });
    const n = (await db.query<{ n: string }>('select pilot_norm($1) as n', [q])).rows[0].n;
    const groups: { type: string; label: string; items: { id: string; title: string; subtitle?: string | null; link: string }[] }[] = [];

    const pp: unknown[] = [like(n)];
    const prods = (
      await db.query<{ id: string; ref: string | null; name: string; ean: string | null; status: string }>(
        `select p.id, p.ref, p.name, p.ean, p.status from products p where p.archived_at is null and p.search_text like $1 and ${productScopeSql(p, pp)} order by (p.ref ilike $1) desc, p.name limit 8`,
        pp,
      )
    ).rows;
    if (prods.length) groups.push({ type: 'product', label: 'Articles', items: prods.map((x) => ({ id: x.id, title: `${x.ref ?? '—'} · ${x.name}`, subtitle: x.ean, link: `/catalogue/${x.id}` })) });

    const op: unknown[] = [like(q)];
    const orders = (
      await db.query<{ id: string; code: string; title: string | null; supplier: string; status: string }>(
        `select o.id, o.code, o.title, s.name as supplier, o.status from purchase_orders o join suppliers s on s.id = o.supplier_id
         where (o.code ilike $1 or o.po_number ilike $1 or o.pi_number ilike $1 or o.tci_order ilike $1 or o.supplier_order ilike $1 or o.title ilike $1) and ${orderScopeSql(p, op)}
         order by o.created_at desc limit 6`,
        op,
      )
    ).rows;
    if (orders.length) groups.push({ type: 'order', label: 'Commandes', items: orders.map((x) => ({ id: x.id, title: x.code, subtitle: [x.supplier, x.title].filter(Boolean).join(' · '), link: p.external ? `/portail/commandes/${x.id}` : `/commandes/${x.id}` })) });

    const cp: unknown[] = [like(q)];
    const conts = (
      await db.query<{ id: string; code: string; number: string | null; eta: string | null }>(
        `select c.id, c.code, c.number, c.eta::text from containers c where (c.code ilike $1 or c.number ilike $1 or c.booking_no ilike $1) and ${containerScopeSql(p, cp)} order by c.eta desc nulls last limit 5`,
        cp,
      )
    ).rows;
    if (conts.length) groups.push({ type: 'container', label: 'Conteneurs', items: conts.map((x) => ({ id: x.id, title: x.code, subtitle: [x.number, x.eta && `ETA ${x.eta}`].filter(Boolean).join(' · '), link: `/logistique?c=${x.id}` })) });

    if (!p.external && can(p, 'fournisseurs.read')) {
      const sups = (await db.query<{ id: string; code: string; name: string; country: string | null }>('select id, code, name, country from suppliers where name ilike $1 or code ilike $1 order by name limit 5', [like(q)])).rows;
      if (sups.length) groups.push({ type: 'supplier', label: 'Fournisseurs', items: sups.map((x) => ({ id: x.id, title: x.name, subtitle: [x.code, x.country].filter(Boolean).join(' · '), link: `/fournisseurs/${x.id}` })) });
    }
    const dp: unknown[] = [like(q)];
    const docs = (
      await db.query<{ id: string; title: string; type_code: string; type_label: string | null; status: string }>(
        `select d.id, d.title, d.type_code, dt.label as type_label, d.status from documents d left join document_types dt on dt.code = d.type_code
         where (d.title ilike $1 or exists (select 1 from document_versions v join files f on f.id = v.file_id where v.document_id = d.id and v.version = d.current_version and f.ocr_text ilike $1))
           and ${documentScopeSql(p, dp)} order by d.updated_at desc limit 6`,
        dp,
      )
    ).rows;
    if (docs.length) groups.push({ type: 'document', label: 'Documents', items: docs.map((x) => ({ id: x.id, title: x.title, subtitle: x.type_label ?? x.type_code, link: p.external ? '/portail/documents' : `/documents?d=${x.id}` })) });

    if (!p.external && can(p, 'design.read')) {
      const des = (await db.query<{ id: string; code: string; title: string; status: string }>('select id, code, title, status from design_projects where code ilike $1 or title ilike $1 order by updated_at desc limit 5', [like(q)])).rows;
      if (des.length) groups.push({ type: 'design_project', label: 'Projets design', items: des.map((x) => ({ id: x.id, title: x.title, subtitle: x.code, link: `/design/${x.id}` })) });
    }
    return c.json({ q, groups });
  });

  // ---------- Tâches ----------
  r.get('/tasks', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const view = c.req.query('view') ?? 'mine';
    const params: unknown[] = [];
    const conds: string[] = [];
    if (p.external) {
      params.push(p.userId);
      conds.push(`t.assignee_id = $${params.length}`);
    } else if (view === 'all') {
      if (!can(p, 'taches.manage')) throw forbidden('Vue « toutes les tâches » réservée aux responsables.');
    } else if (view === 'created') {
      params.push(p.userId);
      conds.push(`t.created_by = $${params.length}`);
    } else {
      params.push(p.userId, p.roles);
      conds.push(`(t.assignee_id = $${params.length - 1} or (t.assignee_id is null and t.role_code = any($${params.length}::text[])))`);
    }
    const status = c.req.query('status');
    if (status === 'open') conds.push("t.status not in ('fait','annule')");
    else if (status) {
      params.push(status);
      conds.push(`t.status = $${params.length}`);
    }
    const rows = (
      await db.query(
        `select t.id, t.title, t.description, t.entity_type, t.entity_id, t.assignee_id, u.display_name as assignee, t.role_code, t.due_on::text, t.priority, t.status, t.source, t.rule_code, t.created_at,
           (t.due_on < current_date and t.status not in ('fait','annule')) as late
         from tasks t left join users u on u.id = t.assignee_id where ${conds.length ? conds.join(' and ') : 'true'}
         order by (t.status in ('fait','annule')), case t.priority when 'critique' then 0 when 'haute' then 1 when 'normale' then 2 else 3 end, t.due_on nulls last limit 300`,
        params,
      )
    ).rows;
    return c.json({ tasks: rows });
  });

  const taskSchema = z.object({
    title: z.string().trim().min(2).max(300),
    description: z.string().max(4000).optional(),
    entity_type: z.enum(ENTITY_TYPES).optional(),
    entity_id: z.string().uuid().optional(),
    assignee_id: z.string().uuid().optional(),
    role_code: z.string().max(60).optional(),
    due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    priority: z.enum(['basse', 'normale', 'haute', 'critique']).default('normale'),
  });
  r.post('/tasks', async (c) => {
    const p = principal(c);
    if (p.external) throw forbidden();
    const { db } = c.get('deps');
    const b = taskSchema.parse(await c.req.json());
    if (!b.assignee_id && !b.role_code) throw badRequest('Choisissez une personne ou une équipe.');
    // Tout interne peut confier une tâche à un collègue interne, jamais à un partenaire externe
    if (b.assignee_id) {
      const u = (await db.query<{ kind: string; is_active: boolean }>('select o.kind, u.is_active from users u join organizations o on o.id = u.org_id where u.id = $1', [b.assignee_id])).rows[0];
      if (!u || !u.is_active) throw badRequest('Personne introuvable ou désactivée.');
      if (u.kind !== 'jonas') throw forbidden('Une tâche interne ne peut pas être confiée à un partenaire externe.');
    }
    let label: string | null = null;
    if (b.entity_type && b.entity_id) label = await assertVisible(db, p, b.entity_type, b.entity_id);
    const t = await db.tx(async (t) => {
      const row = (
        await t.query<{ id: string }>(
          "insert into tasks (title, description, entity_type, entity_id, assignee_id, role_code, due_on, priority, source, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,'manuel',$9) returning id",
          [b.title, b.description ?? null, b.entity_type ?? null, b.entity_id ?? null, b.assignee_id ?? null, b.role_code ?? null, b.due_on ?? null, b.priority, p.userId],
        )
      ).rows[0];
      if (b.assignee_id && b.assignee_id !== p.userId)
        await notifyUsers(t, [b.assignee_id], { kind: 'tache', title: `Nouvelle tâche : ${b.title}`, body: label ?? undefined, entityType: 'task', entityId: row.id, link: '/taches', dedupe: `task:${row.id}` });
      await audit(t, p, 'tache.creee', { type: 'task', id: row.id, label: b.title });
      return row;
    });
    return c.json(t, 201);
  });

  const taskPatch = z.object({
    status: z.enum(['a_faire', 'en_cours', 'bloque', 'fait', 'annule']).optional(),
    assignee_id: z.string().uuid().nullable().optional(),
    due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    priority: z.enum(['basse', 'normale', 'haute', 'critique']).optional(),
  });
  r.patch('/tasks/:id', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Tâche');
    const b = taskPatch.parse(await c.req.json());
    const t0 = (await db.query<Record<string, unknown>>('select * from tasks where id = $1', [id])).rows[0];
    if (!t0) throw notFound('Tâche');
    const mine = t0.assignee_id === p.userId || t0.created_by === p.userId || (!t0.assignee_id && p.roles.includes(t0.role_code as string));
    if (!mine && !can(p, 'taches.manage')) throw notFound('Tâche');
    if (p.external && (b.assignee_id !== undefined || b.due_on !== undefined || b.priority)) throw forbidden();
    if (b.assignee_id) {
      const u = (await db.query<{ kind: string; is_active: boolean }>('select o.kind, u.is_active from users u join organizations o on o.id = u.org_id where u.id = $1', [b.assignee_id])).rows[0];
      if (!u?.is_active || u.kind !== 'jonas') throw badRequest('Personne interne active requise.');
    }
    const next = { ...t0, ...b };
    // Prendre une tâche d'équipe : elle devient nominative
    if (!t0.assignee_id && b.status === 'en_cours' && b.assignee_id === undefined) next.assignee_id = p.userId;
    await db.tx(async (t) => {
      await t.query(
        `update tasks set status = $2, assignee_id = $3, due_on = $4, priority = $5,
           completed_at = case when $2 = 'fait' and status <> 'fait' then now() when $2 <> 'fait' then null else completed_at end,
           completed_by = case when $2 = 'fait' and status <> 'fait' then $6::uuid when $2 <> 'fait' then null else completed_by end
         where id = $1`,
        [id, next.status, next.assignee_id ?? null, next.due_on ?? null, next.priority, p.userId],
      );
      if (b.assignee_id && b.assignee_id !== p.userId && b.assignee_id !== t0.assignee_id)
        await notifyUsers(t, [b.assignee_id], { kind: 'tache', title: `Tâche confiée : ${t0.title}`, entityType: 'task', entityId: id, link: '/taches', dedupe: `task:${id}:${b.assignee_id}` });
      await audit(t, p, 'tache.modifiee', { type: 'task', id, label: t0.title as string }, diff(t0, next));
    });
    return c.json({ ok: true });
  });

  // ---------- Notifications ----------
  r.get('/notifications', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const rows = (await db.query('select id, kind, title, body, entity_type, entity_id, link, created_at, read_at from notifications where user_id = $1 order by created_at desc limit 100', [p.userId])).rows;
    return c.json({ notifications: rows, unread: rows.filter((x) => !x.read_at).length });
  });
  r.post('/notifications/read', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const b = z.object({ ids: z.array(z.string().uuid()).max(500).optional() }).parse(await c.req.json().catch(() => ({})));
    if (b.ids?.length) await db.query('update notifications set read_at = now() where user_id = $1 and id = any($2::uuid[]) and read_at is null', [p.userId, b.ids]);
    else await db.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [p.userId]);
    return c.json({ ok: true });
  });

  // ---------- Commentaires (fil par élément ; les partenaires ne voient que les messages « partenaire ») ----------
  r.get('/comments', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const type = z.enum(ENTITY_TYPES).parse(c.req.query('entity_type'));
    const id = assertUuid(c.req.query('entity_id'));
    await assertVisible(db, p, type, id);
    const rows = (
      await db.query(
        `select cm.id, cm.body, cm.visibility, cm.created_at, cm.edited_at, u.display_name as author, o.kind <> 'jonas' as author_external, o.name as author_org
         from comments cm join users u on u.id = cm.author_id join organizations o on o.id = u.org_id
         where cm.entity_type = $1 and cm.entity_id = $2 ${p.external ? "and cm.visibility = 'partenaire'" : ''} order by cm.created_at`,
        [type, id],
      )
    ).rows;
    return c.json({ comments: rows });
  });
  r.post('/comments', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const b = z
      .object({ entity_type: z.enum(ENTITY_TYPES), entity_id: z.string().uuid(), body: z.string().trim().min(1).max(8000), visibility: z.enum(['interne', 'partenaire']).default('interne'), mentions: z.array(z.string().uuid()).max(20).default([]) })
      .parse(await c.req.json());
    const label = await assertVisible(db, p, b.entity_type, b.entity_id);
    const visibility = p.external ? 'partenaire' : b.visibility;
    const row = await db.tx(async (t) => {
      const r0 = (
        await t.query<{ id: string }>('insert into comments (entity_type, entity_id, author_id, body, visibility, mentions) values ($1,$2,$3,$4,$5,$6) returning id', [b.entity_type, b.entity_id, p.userId, b.body, visibility, b.mentions])
      ).rows[0];
      if (b.mentions.length) {
        // Une mention ne peut viser qu'un interne (ou un partenaire si le message lui est destiné)
        const ok = (
          await t.query<{ id: string }>(`select u.id from users u join organizations o on o.id = u.org_id where u.id = any($1::uuid[]) and u.is_active ${visibility === 'interne' ? "and o.kind = 'jonas'" : ''}`, [b.mentions])
        ).rows.map((x) => x.id);
        await notifyUsers(t, ok.filter((x) => x !== p.userId), { kind: 'mention', title: `${p.name} vous a mentionné`, body: `${label} : ${b.body.slice(0, 140)}`, entityType: b.entity_type, entityId: b.entity_id, dedupe: `comment:${r0.id}` });
      }
      await audit(t, p, 'commentaire', { type: b.entity_type, id: b.entity_id, label }, { visibilite: visibility });
      return r0;
    });
    return c.json(row, 201);
  });

  // ---------- Favoris ----------
  r.post('/favorites', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const b = z.object({ entity_type: z.enum(ENTITY_TYPES), entity_id: z.string().uuid(), on: z.boolean() }).parse(await c.req.json());
    await assertVisible(db, p, b.entity_type, b.entity_id);
    if (b.on) await db.query('insert into favorites (user_id, entity_type, entity_id) values ($1,$2,$3) on conflict do nothing', [p.userId, b.entity_type, b.entity_id]);
    else await db.query('delete from favorites where user_id = $1 and entity_type = $2 and entity_id = $3', [p.userId, b.entity_type, b.entity_id]);
    return c.json({ ok: true });
  });

  // ---------- Référentiels pour les formulaires ----------
  r.get('/refs', async (c) => {
    const p = principal(c);
    if (p.external) throw forbidden();
    const { db } = c.get('deps');
    const [brands, warehouses, docTypes, roles, users] = await Promise.all([
      db.query('select id, code, name, kind, color from brands order by name'),
      db.query('select id, code, name, city from warehouses order by code'),
      db.query('select code, label, family from document_types order by family, label'),
      db.query('select code, label, kind from roles order by sort'),
      db.query("select u.id, u.display_name, u.title, array(select ur.role_code from user_roles ur where ur.user_id = u.id) as roles from users u join organizations o on o.id = u.org_id where o.kind = 'jonas' and u.is_active order by u.display_name"),
    ]);
    return c.json({ brands: brands.rows, warehouses: warehouses.rows, documentTypes: docTypes.rows, roles: roles.rows, users: users.rows });
  });

  // ---------- Fournisseurs ----------
  r.get('/suppliers', async (c) => {
    const p = principal(c);
    requirePerm(p, 'fournisseurs.read');
    const { db } = c.get('deps');
    const rows = (
      await db.query(
        `select s.id, s.code, s.name, s.country, s.city, s.currency, s.incoterm, s.status, s.families, s.certifications,
           (select count(*)::int from product_suppliers ps where ps.supplier_id = s.id) as products,
           (select count(*)::int from purchase_orders o where o.supplier_id = s.id and o.status not in ('cloture','annule','brouillon')) as active_orders,
           (select count(*)::int from disputes d where d.supplier_id = s.id and d.status not in ('resolu','clos')) as open_disputes
         from suppliers s where s.status <> 'archive' order by s.name`,
      )
    ).rows;
    return c.json({ suppliers: rows });
  });
  r.get('/suppliers/:id', async (c) => {
    const p = principal(c);
    requirePerm(p, 'fournisseurs.read');
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Fournisseur');
    const s = (await db.query('select * from suppliers where id = $1', [id])).rows[0];
    if (!s) throw notFound('Fournisseur');
    const contacts = (await db.query('select id, name, role, email, phone, wechat, is_main from supplier_contacts where supplier_id = $1 order by is_main desc, name', [id])).rows;
    const factories = (await db.query('select id, name, country, address, audit_status from factories where supplier_id = $1 order by name', [id])).rows;
    // Coordonnées bancaires : réservées, et toujours masquées (4 derniers caractères)
    const bank = can(p, 'fournisseurs.banque.read')
      ? (await db.query<{ id: string; iban_or_account: string; swift: string | null; bank_name: string | null; beneficiary: string | null; status: string; verified_at: string | null }>(
          "select id, iban_or_account, swift, bank_name, beneficiary, status, verified_at from supplier_bank_accounts where supplier_id = $1 and status <> 'remplace' order by created_at desc",
          [id],
        )).rows.map((b) => ({ ...b, iban_or_account: `•••• ${b.iban_or_account.replace(/\s/g, '').slice(-4)}` }))
      : null;
    const oParams: unknown[] = [id];
    const orders = (await db.query(`select o.id, o.code, o.status, o.etd::text, o.eta::text from purchase_orders o where o.supplier_id = $1 and ${orderScopeSql(p, oParams)} order by o.created_at desc limit 30`, oParams)).rows;
    const dParams: unknown[] = [id];
    const documents = (await db.query(`select d.id, d.title, d.type_code, d.status, d.expires_on::text from documents d where d.supplier_id = $1 and ${documentScopeSql(p, dParams)} order by d.updated_at desc limit 50`, dParams)).rows;
    // Encours de crédit : donnée financière, réservée à la Finance
    if (!can(p, 'finance.read')) delete s.credit_limit;
    return c.json({ supplier: s, contacts, factories, bank, orders, documents });
  });

  // ---------- Conteneurs (logistique ; le transitaire ne voit que ses dossiers) ----------
  r.get('/containers', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const params: unknown[] = [];
    const rows = (
      await db.query(
        `select c.id, c.code, c.number, c.size, c.status, c.booking_no, c.carrier, c.vessel, c.pol, c.pod, c.loading_on::text, c.etd::text, c.eta::text, c.etd_actual::text, c.eta_actual::text,
           w.name as warehouse, f.name as forwarder, c.row_version,
           (select string_agg(o.code, ', ' order by o.code) from container_orders co join purchase_orders o on o.id = co.order_id where co.container_id = c.id) as orders,
           (select coalesce(sum(cl.qty), 0)::int from container_lines cl where cl.container_id = c.id) as qty
         from containers c left join warehouses w on w.id = c.warehouse_id left join forwarders f on f.id = c.forwarder_id
         where ${containerScopeSql(p, params)} order by coalesce(c.eta, c.loading_on) desc nulls last limit 500`,
        params,
      )
    ).rows;
    return c.json({ containers: rows });
  });
  r.get('/containers/:id', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const ct = await visibleContainer(db, p, c.req.param('id'));
    const lines = (
      await db.query(
        `select cl.qty, cl.cartons, o.code as order_code, o.id as order_id, pr.ref, pr.name, pr.id as product_id from container_lines cl join order_lines l on l.id = cl.order_line_id
         join purchase_orders o on o.id = l.order_id join products pr on pr.id = l.product_id where cl.container_id = $1 order by o.code, pr.ref`,
        [ct.id],
      )
    ).rows;
    const events = (await db.query('select id, at, code, label, location, source from shipment_events where container_id = $1 order by at', [ct.id])).rows;
    const canEdit = can(p, 'logistique.write') || (isForwarder(p) && ct.forwarder_id === p.forwarderId);
    // Coûts de transport : internes uniquement (Finance ou logistique), jamais envoyés à un partenaire
    const container: Record<string, unknown> = { ...ct };
    if (p.external || !(can(p, 'finance.read') || can(p, 'logistique.write'))) for (const k of ['cost_planned', 'cost_actual', 'cost_currency']) delete container[k];
    return c.json({ container, lines, events, canEdit });
  });
  const contPatch = z.object({
    row_version: z.number().int(),
    number: z.string().trim().max(20).nullable().optional(),
    booking_no: z.string().max(60).nullable().optional(),
    carrier: z.string().max(80).nullable().optional(),
    vessel: z.string().max(80).nullable().optional(),
    pol: z.string().max(80).nullable().optional(),
    pod: z.string().max(80).nullable().optional(),
    loading_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    etd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    eta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    etd_actual: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    eta_actual: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    status: z.enum(['a_planifier', 'a_booker', 'booke', 'charge', 'en_transit', 'arrive', 'dedouane', 'livre', 'receptionne']).optional(),
  });
  r.patch('/containers/:id', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const ct = await visibleContainer(db, p, c.req.param('id'));
    if (!(can(p, 'logistique.write') || (isForwarder(p) && ct.forwarder_id === p.forwarderId))) throw forbidden();
    const b = contPatch.parse(await c.req.json());
    // La réception entrepôt est une décision interne (contrôle des quantités) : jamais par le transitaire
    if (b.status === 'receptionne' && p.external) throw forbidden('La réception est validée par l’entrepôt JONAS.');
    if (b.number && !/^[A-Z]{4}\d{7}$/.test(b.number.replace(/\s/g, '').toUpperCase())) throw badRequest('Numéro de conteneur invalide (4 lettres + 7 chiffres, ex. TLLU5924359).');
    const { row_version, ...fields } = b;
    if (fields.number) fields.number = fields.number.replace(/\s/g, '').toUpperCase();
    const keys = Object.keys(fields) as (keyof typeof fields)[];
    if (!keys.length) return c.json({ ok: true, row_version: ct.row_version });
    const sets = keys.map((k, i) => `${k} = $${i + 3}`).join(', ');
    const res = await db.tx(async (t) => {
      const u = (await t.query<{ row_version: number }>(`update containers set ${sets} where id = $1 and row_version = $2 returning row_version`, [ct.id, row_version, ...keys.map((k) => fields[k] ?? null)])).rows[0];
      if (!u) throw conflict('Ce conteneur a été modifié entre-temps : rechargez la page.');
      if (fields.status && fields.status !== ct.status)
        await t.query("insert into shipment_events (container_id, at, code, label, source, created_by) values ($1, now(), $2, $3, $4, $5)", [ct.id, fields.status, `Statut : ${fields.status}`, p.external ? 'transitaire' : 'manuel', p.userId]);
      await audit(t, p, 'conteneur.modifie', { type: 'container', id: ct.id as string, label: ct.code as string }, diff(ct, { ...ct, ...fields }));
      return u;
    });
    return c.json({ ok: true, row_version: res.row_version });
  });

  // ---------- Intégrations : état réel, jamais simulé ----------
  r.get('/integrations', async (c) => {
    const p = principal(c);
    if (p.external) throw forbidden();
    const { db, google } = c.get('deps');
    const rows = (await db.query<{ code: string; label: string; status: string; last_sync_at: string | null; last_error: string | null }>('select code, label, status, last_sync_at, last_error from integrations order by code')).rows;
    return c.json({ integrations: rows.map((x) => (x.code === 'google_auth' ? { ...x, status: google ? 'configure' : 'non_connecte' } : x)) });
  });

  // ---------- Taux de change de référence (Finance) ----------
  r.get('/settings/fx', async (c) => {
    const p = principal(c);
    if (p.external || !(can(p, 'finance.taux') || can(p, 'finance.read') || can(p, 'admin.settings'))) throw forbidden();
    const { db, fx } = c.get('deps');
    const row = (await db.query<{ updated_at: string; name: string | null; value: { example?: boolean } }>("select s.updated_at, s.value, u.display_name as name from app_settings s left join users u on u.id = s.updated_by where s.key = 'fx'")).rows[0];
    // « example » : taux fictifs de l'aperçu, jamais validés par la Finance (disparaît dès le premier enregistrement réel)
    return c.json({ rates: fx, currencies: CURRENCIES, updatedAt: row?.updated_at ?? null, updatedBy: row?.name ?? null, example: !!row?.value?.example, canEdit: can(p, 'finance.taux') });
  });
  r.put('/settings/fx', async (c) => {
    const p = principal(c);
    requirePerm(p, 'finance.taux');
    const { db, fx } = c.get('deps');
    const b = z.object({ rates: z.record(z.enum(CURRENCIES), z.number().positive().max(1000)) }).parse(await c.req.json());
    const before = { ...fx };
    await db.tx(async (t) => {
      await t.query("insert into app_settings (key, value, updated_at, updated_by) values ('fx', $1, now(), $2) on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by", [JSON.stringify({ rates: b.rates }), p.userId]);
      await audit(t, p, 'parametres.taux_change', { type: 'settings', label: 'Taux de change de référence' }, { avant: before, apres: b.rates });
    });
    await loadFx(db, fx);
    return c.json({ ok: true, rates: fx });
  });

  // ---------- Historique d'un élément ----------
  r.get('/history', async (c) => {
    const p = principal(c);
    if (p.external) throw forbidden();
    const { db } = c.get('deps');
    const type = z.enum(ENTITY_TYPES).parse(c.req.query('entity_type'));
    const id = assertUuid(c.req.query('entity_id'));
    await assertVisible(db, p, type, id);
    const rows = (await db.query<{ at: string; user_label: string; action: string; changes: Record<string, unknown> | null }>('select at, user_label, action, changes from audit_log where entity_type = $1 and entity_id = $2 order by at desc limit 200', [type, id])).rows;
    // Les montants ne figurent jamais dans le journal ; on retire tout de même les champs sensibles si la personne ne les voit pas
    const hidden = can(p, 'prix.achat.read') ? [] : ['unit_price', 'amount', 'deposit_amount', 'pa', 'prix'];
    return c.json({ history: rows.map((r0) => ({ ...r0, changes: r0.changes && hidden.length ? Object.fromEntries(Object.entries(r0.changes).filter(([k]) => !hidden.includes(k))) : r0.changes })) });
  });

  return r;
}
