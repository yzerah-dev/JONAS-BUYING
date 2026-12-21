/**
 * Moteur de workflows : un événement métier déclenche les règles actives (table workflow_rules,
 * modifiables par l'administrateur) qui créent les tâches, notifications et le rétroplanning.
 * Une règle ne crée jamais deux fois la même tâche ouverte (index unique).
 */
import type { Db } from './db';
import type { Principal } from './core';
import { retroplan, todayParis } from '../shared/calc';

export interface WorkflowContext {
  entityType: 'order' | 'product' | 'design_project' | 'document';
  entityId: string;
  label: string;
  productIds?: string[];
  buyerId?: string | null;
  designerId?: string | null;
  supplierId?: string | null;
  loadingDate?: string | null;
}

interface Action {
  type: 'task' | 'notify_supplier' | 'plan';
  role?: string;
  title?: string;
  due_days?: number;
  priority?: string;
  per?: 'product';
  assign?: 'buyer' | 'designer';
}

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export async function notifyUsers(db: Db, userIds: string[], n: { kind: string; title: string; body?: string; entityType?: string; entityId?: string; link?: string; dedupe?: string }) {
  for (const u of new Set(userIds)) {
    await db.query(
      `insert into notifications (user_id, kind, title, body, entity_type, entity_id, link, dedupe_key) values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing`,
      [u, n.kind, n.title, n.body ?? null, n.entityType ?? null, n.entityId ?? null, n.link ?? null, n.dedupe ?? null],
    );
  }
}

export async function usersWithRole(db: Db, role: string): Promise<string[]> {
  return (await db.query<{ user_id: string }>('select ur.user_id from user_roles ur join users u on u.id = ur.user_id where ur.role_code = $1 and u.is_active', [role])).rows.map((r) => r.user_id);
}

/** Lien vers l'écran interne d'un élément (mêmes routes que src/App.tsx) */
export const linkFor = (type: string, id: string) =>
  ({ order: `/commandes/${id}`, product: `/catalogue/${id}`, design_project: `/design/${id}`, document: `/documents?d=${id}`, container: `/logistique?c=${id}`, supplier: `/fournisseurs/${id}` } as Record<string, string>)[type] ?? '/';

export async function emit(db: Db, event: string, ctx: WorkflowContext, actor: Principal | null): Promise<{ tasks: number; notifications: number }> {
  const rules = (await db.query<{ code: string; actions: Action[] }>('select code, actions from workflow_rules where event = $1 and active', [event])).rows;
  let tasks = 0;
  let notifications = 0;
  const today = todayParis();
  for (const rule of rules) {
    for (const a of rule.actions) {
      if (a.type === 'task' && a.role && a.title) {
        const targets: { entityType: string; entityId: string; label: string }[] =
          a.per === 'product' && ctx.productIds?.length
            ? (await db.query<{ id: string; label: string }>("select id, coalesce(ref, '') || ' ' || name as label from products where id = any($1::uuid[])", [ctx.productIds])).rows.map((p) => ({
                entityType: 'product',
                entityId: p.id,
                label: p.label.trim(),
              }))
            : [{ entityType: ctx.entityType, entityId: ctx.entityId, label: ctx.label }];
        for (const t of targets) {
          let assignee: string | null = null;
          if (a.assign === 'buyer') assignee = ctx.buyerId ?? null;
          if (a.assign === 'designer') assignee = ctx.designerId ?? null;
          if (!assignee && a.role === 'designer' && t.entityType === 'product') {
            assignee = (await db.query<{ designer_id: string | null }>('select designer_id from products where id = $1', [t.entityId])).rows[0]?.designer_id ?? null;
          }
          const ins = await db.query<{ id: string }>(
            `insert into tasks (title, entity_type, entity_id, assignee_id, role_code, due_on, priority, source, rule_code, created_by)
             values ($1,$2,$3,$4,$5,$6,$7,'workflow',$8,$9)
             on conflict (rule_code, entity_type, entity_id, coalesce(role_code, '')) where rule_code is not null and status not in ('fait','annule') do nothing returning id`,
            [`${a.title} — ${t.label}`, t.entityType, t.entityId, assignee, a.role, addDays(today, a.due_days ?? 7), a.priority ?? 'normale', rule.code, actor?.userId ?? null],
          );
          if (ins.rows[0]) {
            tasks++;
            const who = assignee ? [assignee] : await usersWithRole(db, a.role);
            await notifyUsers(db, who, { kind: 'tache', title: `Nouvelle tâche : ${a.title}`, body: t.label, entityType: t.entityType, entityId: t.entityId, link: linkFor(t.entityType, t.entityId), dedupe: `task:${ins.rows[0].id}` });
            notifications += who.length;
          }
        }
      }
      if (a.type === 'notify_supplier' && ctx.supplierId) {
        const who = (
          await db.query<{ id: string }>("select u.id from users u join organizations o on o.id = u.org_id where o.supplier_id = $1 and u.is_active and o.kind in ('fournisseur','usine','agent')", [ctx.supplierId])
        ).rows.map((r) => r.id);
        await notifyUsers(db, who, { kind: 'commande', title: a.title ?? 'Nouvelle commande', body: ctx.label, entityType: ctx.entityType, entityId: ctx.entityId, link: `/portail/commandes/${ctx.entityId}`, dedupe: `${event}:${ctx.entityId}` });
        notifications += who.length;
      }
      if (a.type === 'plan' && ctx.entityType === 'order' && ctx.loadingDate) {
        for (const [i, s] of retroplan(ctx.loadingDate).entries()) {
          await db.query(
            `insert into production_steps (order_id, code, label, planned_on, owner_role, depends_on, sort_order) values ($1,$2,$3,$4,$5,$6,$7)
             on conflict (order_id, code) do nothing`,
            [ctx.entityId, s.code, s.label, s.due, s.role ?? null, s.depends, i],
          );
        }
        // L'étape « validation » est faite à cet instant
        await db.query("update production_steps set status = 'fait', actual_on = $2 where order_id = $1 and code = 'validation' and actual_on is null", [ctx.entityId, today]);
      }
    }
  }
  return { tasks, notifications };
}
