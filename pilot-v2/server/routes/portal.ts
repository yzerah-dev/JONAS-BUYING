/**
 * Portail fournisseur (FR / EN / ZH) : uniquement ses propres dossiers.
 * Actions prioritaires, commandes à confirmer, production (quantités produites, retards), RFQ, BAT officiels.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { principal, type AppEnv } from '../app';
import { assertUuid, audit, badRequest, conflict, forbidden, isSupplierSide, notFound, type Principal } from '../core';
import { emit, notifyUsers } from '../workflow';
import { todayParis } from '../../shared/calc';
import { lateOrders, type PortalAction } from '../../shared/portal';
import { visibleOrder, ORDER_STATUS_LABEL } from './orders';

function requireSupplier(p: Principal) {
  if (!isSupplierSide(p) || !p.perms.has('portail.fournisseur')) throw forbidden('Espace réservé aux fournisseurs.');
}

export function portalRoutes() {
  const r = new Hono<AppEnv>();

  r.get('/home', async (c) => {
    const p = principal(c);
    requireSupplier(p);
    const { db } = c.get('deps');
    const sup = [p.supplierId!, ...p.scopes.supplier];
    const orders = (
      await db.query<{ id: string; code: string; title: string | null; status: string; etd: string | null; eta: string | null; currency: string; qty_ordered: number; qty_produced: number; lines: number; confirmed: boolean }>(
        `select o.id, o.code, o.title, o.status, o.etd::text, o.eta::text, o.currency,
           (select coalesce(sum(qty_ordered),0)::int from order_lines l where l.order_id = o.id) as qty_ordered,
           (select coalesce(sum(qty_produced),0)::int from order_lines l where l.order_id = o.id) as qty_produced,
           (select count(*)::int from order_lines l where l.order_id = o.id) as lines,
           o.status not in ('valide','envoye') as confirmed
         from purchase_orders o where o.supplier_id = any($1::uuid[]) and o.status not in ('brouillon','a_valider','annule','cloture') order by o.etd nulls last`,
        [sup],
      )
    ).rows;
    const rfqs = (
      await db.query<{ id: string; status: string; due_on: string | null; title: string | null; target_qty: number | null }>(
        `select r.id, r.status, r.due_on::text, sp.title, sp.target_qty from rfqs r left join sourcing_projects sp on sp.id = r.project_id
         where r.supplier_id = any($1::uuid[]) and r.status in ('envoyee','relancee') order by r.due_on nulls last`,
        [sup],
      )
    ).rows;
    const bats = (
      await db.query(
        `select dp.id, dp.code, dp.title, dp.status, pr.ref, pr.name from design_projects dp join products pr on pr.id = dp.product_id
         where dp.status in ('transmis_fournisseur','bat_usine_valide') and exists (select 1 from product_suppliers ps where ps.product_id = pr.id and ps.supplier_id = any($1::uuid[])) order by dp.updated_at desc`,
        [sup],
      )
    ).rows;
    // Documents attendus : packing list pour les commandes prêtes / chargées, facture pour les commandes chargées
    const docs = (await db.query<{ order_id: string; type_code: string }>("select l.entity_id as order_id, d.type_code from documents d join document_links l on l.document_id = d.id and l.entity_type = 'order' where d.supplier_id = any($1::uuid[]) and d.deleted_at is null", [sup])).rows;
    const today = todayParis();
    const actions: PortalAction[] = [];
    // Dates de chargement dépassées : une seule action pour toutes les commandes concernées (V1, 21/12/2026)
    const late = lateOrders(orders, today);
    if (late.length)
      actions.push({
        kind: 'dates',
        label: late.length > 1 ? `Mettre à jour les dates (${late.length} commandes)` : `Mettre à jour la date de chargement ${late[0].code}`,
        id: late[0].id,
        ids: late.map((o) => o.id),
        order: late.length === 1 ? late[0].code : undefined,
        due: late[0].etd,
        level: 'urgent',
      });
    for (const o of orders) {
      if (!o.confirmed) actions.push({ kind: 'confirmer', label: `Confirmer la commande ${o.code}`, id: o.id, order: o.code, due: null, level: 'urgent' });
      if (['en_production', 'confirme'].includes(o.status) && o.etd && o.etd >= today) actions.push({ kind: 'production', label: `Mettre à jour la production ${o.code}`, id: o.id, order: o.code, due: o.etd, level: 'normal' });
      if (['pret', 'charge', 'en_production'].includes(o.status) && !docs.some((d) => d.order_id === o.id && d.type_code === 'packing_list'))
        actions.push({ kind: 'document', label: `Déposer la packing list ${o.code}`, id: o.id, order: o.code, due: o.etd, level: o.status === 'en_production' ? 'normal' : 'urgent' });
    }
    for (const rf of rfqs) actions.push({ kind: 'rfq', label: `Répondre à la demande de prix ${rf.title ?? ''}`.trim(), id: rf.id, due: rf.due_on, level: rf.due_on && rf.due_on < today ? 'urgent' : 'normal' });
    for (const b of bats as { id: string; status: string; title: string }[]) if (b.status === 'transmis_fournisseur') actions.push({ kind: 'bat', label: `Appliquer et confirmer le BAT ${b.title}`, id: b.id, level: 'urgent' });
    return c.json({ supplier: (await db.query('select id, name, country from suppliers where id = $1', [p.supplierId])).rows[0], actions, orders: orders.map((o) => ({ ...o, status_label: ORDER_STATUS_LABEL[o.status] })), rfqs, bats });
  });

  r.post('/orders/:id/confirm', async (c) => {
    const p = principal(c);
    requireSupplier(p);
    const { db } = c.get('deps');
    const o = await visibleOrder(db, p, c.req.param('id'));
    if (!['valide', 'envoye'].includes(o.status as string)) throw conflict('Commande déjà confirmée.');
    const b = z.object({ etd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), comment: z.string().max(2000).optional() }).parse(await c.req.json());
    await db.tx(async (t) => {
      await t.query("update purchase_orders set status = 'confirme' where id = $1", [o.id]);
      if (b.etd && b.etd !== String(o.etd ?? '').slice(0, 10)) {
        // Une date différente n'est pas appliquée d'office : elle est proposée à l'acheteur
        await t.query("insert into comments (entity_type, entity_id, author_id, body, visibility) values ('order', $1, $2, $3, 'partenaire')", [o.id, p.userId, `Date de chargement proposée par le fournisseur : ${b.etd}${b.comment ? ` — ${b.comment}` : ''}`]);
        if (o.buyer_id) await notifyUsers(t, [o.buyer_id as string], { kind: 'commande', title: `${o.code} : nouvelle date proposée (${b.etd})`, entityType: 'order', entityId: o.id as string, link: `/commandes/${o.id}` });
      } else if (b.comment) await t.query("insert into comments (entity_type, entity_id, author_id, body, visibility) values ('order', $1, $2, $3, 'partenaire')", [o.id, p.userId, b.comment]);
      await audit(t, p, 'portail.commande_confirmee', { type: 'order', id: o.id as string, label: o.code as string }, b);
    });
    return c.json({ ok: true });
  });

  r.post('/orders/:id/production', async (c) => {
    const p = principal(c);
    requireSupplier(p);
    const { db } = c.get('deps');
    const o = await visibleOrder(db, p, c.req.param('id'));
    if (['brouillon', 'a_valider', 'valide', 'annule', 'cloture'].includes(o.status as string)) throw conflict('Confirmez d’abord la commande.');
    const b = z
      .object({ lines: z.array(z.object({ line_id: z.string().uuid(), qty_produced: z.number().int().min(0) })).max(500), delay: z.object({ reason: z.string().min(5).max(1000), new_etd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional() })
      .parse(await c.req.json());
    await db.tx(async (t) => {
      for (const l of b.lines) {
        const line = (await t.query<{ qty_ordered: number }>('select qty_ordered from order_lines where id = $1 and order_id = $2', [l.line_id, o.id])).rows[0];
        if (!line) throw notFound('Ligne de commande');
        if (l.qty_produced > Math.ceil(line.qty_ordered * 1.1)) throw badRequest(`Quantité produite (${l.qty_produced}) très supérieure à la quantité commandée (${line.qty_ordered}).`);
        await t.query('update order_lines set qty_produced = $2 where id = $1', [l.line_id, l.qty_produced]);
      }
      if (o.status === 'confirme' && b.lines.some((l) => l.qty_produced > 0)) await t.query("update purchase_orders set status = 'en_production' where id = $1", [o.id]);
      if (b.delay) {
        await t.query("insert into comments (entity_type, entity_id, author_id, body, visibility) values ('order', $1, $2, $3, 'partenaire')", [o.id, p.userId, `Retard signalé : ${b.delay.reason} — nouvelle date de chargement proposée : ${b.delay.new_etd}`]);
        await t.query("update production_steps set status = 'en_retard', delay_reason = $2 where order_id = $1 and code = 'fin_production' and actual_on is null", [o.id, b.delay.reason]);
        await emit(t, 'production.delay', { entityType: 'order', entityId: o.id as string, label: `${o.code} : ${b.delay.reason}`, buyerId: o.buyer_id as string | null }, p);
      }
      await audit(t, p, 'portail.production', { type: 'order', id: o.id as string, label: o.code as string }, { lignes: b.lines.length, retard: b.delay ?? null });
    });
    return c.json({ ok: true });
  });

  r.post('/rfqs/:id/offer', async (c) => {
    const p = principal(c);
    requireSupplier(p);
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Demande de prix');
    const rfq = (await db.query<{ id: string; project_id: string | null; supplier_id: string; status: string }>('select * from rfqs where id = $1 and supplier_id = any($2::uuid[])', [id, [p.supplierId!, ...p.scopes.supplier]])).rows[0];
    if (!rfq) throw notFound('Demande de prix');
    if (!['envoyee', 'relancee'].includes(rfq.status)) throw conflict('Demande de prix close.');
    const b = z.object({ price: z.number().positive().max(1_000_000), currency: z.string().length(3), incoterm: z.string().max(10).default('FOB'), moq: z.number().int().positive().optional(), lead_time_days: z.number().int().positive().max(720).optional(), payment_terms: z.string().max(200).optional(), designation: z.string().max(300).optional() }).parse(await c.req.json());
    await db.tx(async (t) => {
      await t.query("insert into offers (rfq_id, project_id, supplier_id, designation, price, currency, incoterm, moq, lead_time_days, payment_terms, status, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'recue',$11)", [
        rfq.id,
        rfq.project_id,
        rfq.supplier_id,
        b.designation ?? null,
        b.price,
        b.currency.toUpperCase(),
        b.incoterm,
        b.moq ?? null,
        b.lead_time_days ?? null,
        b.payment_terms ?? null,
        p.userId,
      ]);
      await t.query("update rfqs set status = 'repondue' where id = $1", [rfq.id]);
      await audit(t, p, 'portail.offre', { type: 'rfq', id: rfq.id }, { devise: b.currency, incoterm: b.incoterm });
    });
    return c.json({ ok: true }, 201);
  });

  return r;
}
