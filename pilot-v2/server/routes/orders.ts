/**
 * Commandes : suivi (quantités commandées / produites / expédiées / reçues), validation (déclenche le workflow),
 * rétroplanning, paiements avec séparation des responsabilités (demande ≠ validation ≠ confirmation).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { principal, type AppEnv } from '../app';
import { assertUuid, audit, badRequest, can, conflict, containerScopeSql, forbidden, isSupplierSide, notFound, orderScopeSql, requirePerm, sees, type Principal } from '../core';
import type { Db } from '../db';
import { depositDue, orderAmount, todayParis, toEur } from '../../shared/calc';
import { emit } from '../workflow';

export const ORDER_STATUS_LABEL: Record<string, string> = {
  brouillon: 'Brouillon',
  a_valider: 'À valider',
  valide: 'Validée',
  envoye: 'Envoyée au fournisseur',
  confirme: 'Confirmée',
  en_production: 'En production',
  pret: 'Prête',
  charge: 'Chargée',
  en_transit: 'En transit',
  arrive: 'Arrivée',
  receptionne: 'Réceptionnée',
  cloture: 'Clôturée',
  annule: 'Annulée',
};

export async function visibleOrder(db: Db, p: Principal, id: string) {
  assertUuid(id, 'Commande');
  const params: unknown[] = [id];
  const o = (await db.query<Record<string, unknown>>(`select o.* from purchase_orders o where o.id = $1 and ${orderScopeSql(p, params)}`, params)).rows[0];
  if (!o) throw notFound('Commande');
  return o;
}

export function orderRoutes() {
  const r = new Hono<AppEnv>();

  r.get('/orders', async (c) => {
    const p = principal(c);
    const { db, fx } = c.get('deps');
    const q = c.req.query();
    const params: unknown[] = [];
    const where = [orderScopeSql(p, params)];
    if (q.status) {
      params.push(q.status.split(','));
      where.push(`o.status = any($${params.length}::text[])`);
    }
    if (q.active === '1') where.push("o.status not in ('cloture','annule','receptionne')");
    // Paiements à venir sous 30 jours (lien du cockpit) : information financière, réservée
    if (q.payments === '1') {
      if (!can(p, 'finance.read')) throw forbidden('Paiements réservés à la Finance et à la direction.');
      where.push("exists (select 1 from payments py where py.order_id = o.id and py.status in ('prevu','demande','valide') and (py.due_on is null or py.due_on <= current_date + 30))");
    }
    if (q.supplier) {
      params.push(assertUuid(q.supplier));
      where.push(`o.supplier_id = $${params.length}`);
    }
    if (q.q) {
      params.push(`%${q.q.toLowerCase()}%`);
      where.push(`(lower(o.code) like $${params.length} or lower(coalesce(o.title,'')) like $${params.length} or lower(coalesce(o.pi_number,'')) like $${params.length} or lower(s.name) like $${params.length})`);
    }
    const showAmounts = sees(p, 'prix_achat') || isSupplierSide(p);
    const rows = (
      await db.query<Record<string, unknown>>(
        `select o.id, o.code, o.title, o.status, o.currency, o.incoterm, o.order_date::text, o.etd::text, o.eta::text, o.pi_number, o.supplier_order, o.tci_order, o.is_demo, s.id as supplier_id, s.name as supplier_name, s.country as supplier_country,
           u.display_name as buyer_name,
           (select coalesce(sum(qty_ordered),0)::int from order_lines l where l.order_id = o.id) as qty_ordered,
           (select coalesce(sum(qty_produced),0)::int from order_lines l where l.order_id = o.id) as qty_produced,
           (select coalesce(sum(qty_shipped),0)::int from order_lines l where l.order_id = o.id) as qty_shipped,
           (select coalesce(sum(qty_received),0)::int from order_lines l where l.order_id = o.id) as qty_received,
           (select count(*)::int from order_lines l where l.order_id = o.id) as lines,
           (select case when bool_or(l.cbm is null) then null else sum(l.cbm) end from order_lines l where l.order_id = o.id) as cbm,
           -- Photo du premier article (visuel principal ; côté fournisseur, seulement un visuel officiel, comme pour le fichier lui-même)
           (select mv.file_id from order_lines l join media_links ml on ml.entity_type = 'product' and ml.entity_id = l.product_id join media_assets ma on ma.id = ml.asset_id
              join media_versions mv on mv.asset_id = ma.id and mv.version = ma.current_version
             where l.order_id = o.id and ma.status <> 'corbeille' ${p.external ? 'and ma.is_official' : ''} order by l.sort_order, (ml.role = 'principale') desc limit 1) as photo_file_id,
           (select json_agg(json_build_object('code', ps.code, 'label', ps.label, 'status', ps.status, 'planned_on', ps.planned_on, 'actual_on', ps.actual_on) order by ps.sort_order) from production_steps ps where ps.order_id = o.id) as steps
           ${showAmounts ? `, (select sum(l.qty_ordered * l.unit_price) from order_lines l where l.order_id = o.id) as amount, (select bool_or(l.unit_price is null) from order_lines l where l.order_id = o.id) as amount_incomplete,
              o.deposit_pct, o.deposit_amount, exists (select 1 from payments py where py.order_id = o.id and py.kind = 'acompte' and py.status = 'paye') as deposit_paid` : ''}
         from purchase_orders o join suppliers s on s.id = o.supplier_id left join users u on u.id = o.buyer_id
         where ${where.join(' and ')} order by coalesce(o.etd, o.order_date, o.created_at::date) desc limit 500`,
        params,
      )
    ).rows;
    const today = todayParis();
    return c.json(
      rows.map((o) => {
        const steps = (o.steps as { status: string; planned_on: string | null; actual_on: string | null; label: string }[] | null) ?? [];
        const late = steps.filter((s) => !s.actual_on && s.planned_on && s.planned_on < today && s.status !== 'sans_objet');
        const next = steps.find((s) => !s.actual_on && s.status !== 'sans_objet');
        const amount = o.amount == null || o.amount_incomplete ? null : Number(o.amount);
        return {
          ...o,
          steps: undefined,
          status_label: ORDER_STATUS_LABEL[o.status as string],
          amount,
          // Conversion en € aux taux de référence JONAS : information interne, jamais envoyée à un partenaire
          amount_eur: amount == null || p.external ? null : (toEur(amount, o.currency as string, fx) ?? null),
          next_step: next ? { label: next.label, planned_on: next.planned_on } : null,
          late_steps: late.map((s) => s.label),
          progress: steps.length ? Math.round((steps.filter((s) => s.actual_on || s.status === 'fait').length / steps.length) * 100) : null,
        };
      }),
    );
  });

  r.get('/orders/:id', async (c) => {
    const p = principal(c);
    const { db, fx } = c.get('deps');
    const o = await visibleOrder(db, p, c.req.param('id'));
    const supplierSide = isSupplierSide(p);
    const showPa = sees(p, 'prix_achat') || supplierSide;
    const lines = (
      await db.query<{ unit_price?: number | null; qty_ordered: number }>(
        `select l.id, l.product_id, pr.ref, pr.ean, pr.name, l.qty_ordered, l.qty_produced, l.qty_shipped, l.qty_received, l.cbm ${showPa ? ', l.unit_price' : ''},
           (select mv.file_id from media_links ml join media_assets ma on ma.id = ml.asset_id join media_versions mv on mv.asset_id = ma.id and mv.version = ma.current_version where ml.entity_type = 'product' and ml.entity_id = pr.id order by (ml.role = 'principale') desc limit 1) as photo_file_id
         from order_lines l join products pr on pr.id = l.product_id where l.order_id = $1 order by l.sort_order, pr.ref`,
        [o.id],
      )
    ).rows.map((l) => ({ ...l, unit_price: l.unit_price == null ? l.unit_price : Number(l.unit_price) }));
    const supplier = (await db.query('select id, code, name, country, currency, incoterm, payment_terms from suppliers where id = $1', [o.supplier_id])).rows[0];
    const steps = p.external && !supplierSide ? [] : (await db.query('select ps.id, ps.code, ps.label, ps.planned_on::text, ps.actual_on::text, ps.status, ps.delay_reason, ps.owner_role, ps.depends_on, u.display_name as owner_name from production_steps ps left join users u on u.id = ps.owner_id where ps.order_id = $1 order by ps.sort_order', [o.id])).rows;
    const cParams: unknown[] = [o.id];
    const containers = (await db.query(`select c.id, c.code, c.number, c.size, c.status, c.etd::text, c.eta::text, c.pod, c.booking_no, c.carrier from container_orders co join containers c on c.id = co.container_id where co.order_id = $1 and ${containerScopeSql(p, cParams)}`, cParams)).rows;
    const payments = can(p, 'finance.read') || can(p, 'paiements.request')
      ? (await db.query('select py.id, py.kind, py.amount, py.currency, py.due_on::text, py.status, py.requested_at, py.approved_at, py.paid_at, ru.display_name as requested_by_name, au.display_name as approved_by_name, cu.display_name as confirmed_by_name from payments py left join users ru on ru.id = py.requested_by left join users au on au.id = py.approved_by left join users cu on cu.id = py.paid_confirmed_by where py.order_id = $1 order by py.due_on nulls last', [o.id])).rows
      : [];
    const total = showPa ? orderAmount(lines as { qty_ordered: number; unit_price?: number | null }[]) : undefined;
    const history = p.external ? [] : (await db.query("select at, user_label, action, changes from audit_log where entity_type = 'order' and entity_id = $1 order by at desc limit 60", [o.id])).rows;
    return c.json({
      order: { ...o, status_label: ORDER_STATUS_LABEL[o.status as string], v1_status: p.external ? undefined : o.v1_status },
      supplier,
      lines,
      steps,
      containers,
      payments,
      totals: showPa
        ? {
            amount: total ?? null,
            currency: o.currency,
            amount_eur: total == null || p.external ? null : (toEur(total, o.currency as string, fx) ?? null),
            deposit: depositDue(total, o.deposit_pct as number | null, o.deposit_amount == null ? null : Number(o.deposit_amount)) ?? null,
            deposit_pct: o.deposit_pct == null ? null : Number(o.deposit_pct),
            // Acompte payé = paiement « acompte » confirmé par la Finance
            deposit_paid: (await db.query("select 1 from payments where order_id = $1 and kind = 'acompte' and status = 'paye' limit 1", [o.id])).rows.length > 0,
          }
        : null,
      history,
      perms: { validate: can(p, 'commandes.validate') && !p.external, planning: can(p, 'production.write') && !p.external, requestPayment: can(p, 'paiements.request'), approvePayment: can(p, 'paiements.approve'), confirmPayment: can(p, 'paiements.confirm') },
    });
  });

  // Validation : déclenche automatiquement les tâches des équipes et le rétroplanning
  r.post('/orders/:id/validate', async (c) => {
    const p = principal(c);
    requirePerm(p, 'commandes.validate');
    const { db } = c.get('deps');
    const o = await visibleOrder(db, p, c.req.param('id'));
    if (!['brouillon', 'a_valider'].includes(o.status as string)) throw conflict(`Commande déjà ${ORDER_STATUS_LABEL[o.status as string]?.toLowerCase()}.`);
    const lines = (await db.query<{ product_id: string; qty_ordered: number; unit_price: string | null }>('select product_id, qty_ordered, unit_price from order_lines where order_id = $1', [o.id])).rows;
    if (!lines.length) throw badRequest('Commande sans ligne : rien à valider.');
    if (lines.some((l) => l.unit_price == null)) throw badRequest('Prix manquant sur au moins une ligne : la commande ne peut pas être validée.');
    const out = await db.tx(async (t) => {
      await t.query("update purchase_orders set status = 'valide', signed_at = now(), signed_by = $2, updated_by = $2 where id = $1", [o.id, p.userId]);
      await audit(t, p, 'commande.validation', { type: 'order', id: o.id as string, label: o.code as string }, { statut: { avant: o.status, apres: 'valide' } });
      return emit(t, 'order.validated', { entityType: 'order', entityId: o.id as string, label: o.code as string, productIds: lines.map((l) => l.product_id), buyerId: o.buyer_id as string | null, supplierId: o.supplier_id as string, loadingDate: (o.etd as string | null) ? String(o.etd).slice(0, 10) : null }, p);
    });
    return c.json({ ok: true, ...out });
  });

  // Mise à jour d'une étape du rétroplanning (date réelle, statut, motif de retard)
  r.patch('/orders/:id/steps/:code', async (c) => {
    const p = principal(c);
    requirePerm(p, 'production.write');
    const { db } = c.get('deps');
    const o = await visibleOrder(db, p, c.req.param('id'));
    const b = z.object({ actual_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), planned_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), status: z.enum(['a_venir', 'en_cours', 'fait', 'en_retard', 'bloque', 'sans_objet']), delay_reason: z.string().max(500).nullable(), owner_id: z.string().uuid().nullable() }).partial().parse(await c.req.json());
    if (b.status === 'en_retard' && !b.delay_reason) throw badRequest('Indiquez le motif du retard.');
    const before = (await db.query<Record<string, unknown>>('select * from production_steps where order_id = $1 and code = $2', [o.id, c.req.param('code')])).rows[0];
    if (!before) throw notFound('Étape');
    const f = Object.keys(b);
    if (!f.length) throw badRequest('Aucune modification.');
    await db.query(`update production_steps set ${f.map((k, i) => `${k} = $${i + 3}`).join(', ')} where order_id = $1 and code = $2`, [o.id, c.req.param('code'), ...f.map((k) => (b as Record<string, unknown>)[k])]);
    await audit(db, p, 'commande.planning', { type: 'order', id: o.id as string, label: o.code as string }, { etape: before.label, ...b });
    return c.json({ ok: true });
  });

  // Paiements : demande → validation (autre personne) → confirmation (autre personne). Aucun virement n'est émis par Pilot.
  r.post('/orders/:id/payments', async (c) => {
    const p = principal(c);
    requirePerm(p, 'paiements.request');
    const { db } = c.get('deps');
    const o = await visibleOrder(db, p, c.req.param('id'));
    const b = z.object({ kind: z.enum(['acompte', 'solde', 'autre']), amount: z.number().positive().max(10_000_000), due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().max(500).optional() }).parse(await c.req.json());
    const row = (await db.query<{ id: string }>("insert into payments (order_id, kind, amount, currency, due_on, status, requested_by, requested_at, note) values ($1,$2,$3,$4,$5,'demande',$6, now(), $7) returning id", [o.id, b.kind, b.amount, o.currency, b.due_on ?? null, p.userId, b.note ?? null])).rows[0];
    await audit(db, p, 'paiement.demande', { type: 'order', id: o.id as string, label: o.code as string }, { type: b.kind });
    return c.json({ id: row.id }, 201);
  });

  r.post('/payments/:id/:action', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const action = z.enum(['approve', 'confirm', 'cancel']).parse(c.req.param('action'));
    const id = assertUuid(c.req.param('id'), 'Paiement');
    const py = (await db.query<{ id: string; order_id: string; status: string; requested_by: string | null; approved_by: string | null; kind: string }>('select * from payments where id = $1', [id])).rows[0];
    if (!py) throw notFound('Paiement');
    const o = await visibleOrder(db, p, py.order_id);
    if (action === 'approve') {
      requirePerm(p, 'paiements.approve');
      if (py.status !== 'demande') throw conflict('Ce paiement n’est pas en attente de validation.');
      if (py.requested_by === p.userId) throw forbidden('Séparation des responsabilités : la personne qui demande un paiement ne peut pas le valider.');
      await db.query("update payments set status = 'valide', approved_by = $2, approved_at = now() where id = $1", [id, p.userId]);
    } else if (action === 'confirm') {
      requirePerm(p, 'paiements.confirm');
      if (py.status !== 'valide') throw conflict('Le paiement doit être validé avant d’être confirmé.');
      if (py.approved_by === p.userId) throw forbidden('Séparation des responsabilités : la personne qui valide ne peut pas confirmer le paiement.');
      await db.query("update payments set status = 'paye', paid_confirmed_by = $2, paid_at = now() where id = $1", [id, p.userId]);
    } else {
      if (!can(p, 'paiements.approve') && py.requested_by !== p.userId) throw forbidden();
      if (py.status === 'paye') throw conflict('Paiement déjà confirmé : il ne peut plus être annulé.');
      await db.query("update payments set status = 'annule' where id = $1", [id]);
    }
    await audit(db, p, `paiement.${action}`, { type: 'order', id: o.id as string, label: o.code as string }, { paiement: id, type: py.kind });
    return c.json({ ok: true });
  });

  return r;
}
