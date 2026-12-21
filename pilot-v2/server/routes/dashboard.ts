/**
 * Tableaux de bord : cockpit direction (valeurs calculées en base, jamais inventées) et espace personnel.
 * Chaque indicateur porte le lien vers la liste qui le justifie.
 */
import { Hono } from 'hono';
import { principal, type AppEnv } from '../app';
import { can, containerScopeSql, documentScopeSql, orderScopeSql, requirePerm, sees, type Principal } from '../core';
import type { Db } from '../db';
import { daysBetween, landedCost, todayParis, toEur } from '../../shared/calc';

const ACTIVE = ['valide', 'envoye', 'confirme', 'en_production', 'pret', 'charge', 'en_transit', 'arrive'];

async function myValidations(db: Db, p: Principal) {
  const rows = (
    await db.query<{ id: string; entity_type: string; entity_id: string; current_step: number; steps: { step: number; label: string; roles: string[] }[]; title: string | null; created_at: string }>(
      `select v.id, v.entity_type, v.entity_id, v.current_step, c.steps, d.title, v.created_at from validation_requests v join validation_circuits c on c.code = v.circuit_code
       left join documents d on v.entity_type = 'document' and d.id = v.entity_id where v.status = 'en_cours' order by v.created_at`,
    )
  ).rows;
  return rows
    .filter((v) => v.steps.find((s) => s.step === v.current_step)?.roles.some((r) => p.roles.includes(r)))
    .map((v) => ({ id: v.id, entity_type: v.entity_type, entity_id: v.entity_id, title: v.title, step: v.steps.find((s) => s.step === v.current_step)!.label, created_at: v.created_at }));
}

export function dashboardRoutes() {
  const r = new Hono<AppEnv>();

  r.get('/dashboard/direction', async (c) => {
    const p = principal(c);
    requirePerm(p, 'dashboard.direction');
    const { db, fx } = c.get('deps');
    const today = todayParis();
    const money = sees(p, 'prix_achat');
    const oParams: unknown[] = [ACTIVE];
    const oScope = orderScopeSql(p, oParams);
    const orders = (
      await db.query<{ id: string; code: string; status: string; currency: string; etd: string | null; eta: string | null; supplier_name: string; supplier_id: string; amount: string | null; incomplete: boolean; order_date: string | null }>(
        `select o.id, o.code, o.status, o.currency, o.etd::text, o.eta::text, o.order_date::text, s.name as supplier_name, s.id as supplier_id,
           (select sum(l.qty_ordered * l.unit_price) from order_lines l where l.order_id = o.id) as amount,
           (select bool_or(l.unit_price is null) from order_lines l where l.order_id = o.id) as incomplete
         from purchase_orders o join suppliers s on s.id = o.supplier_id where o.status = any($1::text[]) and ${oScope}`,
        oParams,
      )
    ).rows;
    // Achats engagés (en €) : uniquement les commandes dont tous les prix et le taux de change sont connus
    let engaged = 0;
    let engagedMissing = 0;
    for (const o of orders) {
      const eur = o.amount == null || o.incomplete ? undefined : toEur(Number(o.amount), o.currency, fx);
      if (eur == null) engagedMissing++;
      else engaged += eur;
    }
    // Marge prévisionnelle : lignes actives dont le prix de vente HT et le prix de revient sont calculables
    let margin: { amount: number; rate: number; coverage: number; lines: number } | null = null;
    if (sees(p, 'marge')) {
      const lines = (
        await db.query<{ qty: number; price: string | null; currency: string; incoterm: string | null; country: string | null; cbm: string | null; pcb: number | null; length_cm: string | null; width_cm: string | null; height_cm: string | null; duty: string | null; ad: string | null; sale: string | null }>(
          `select l.qty_ordered as qty, l.unit_price as price, o.currency, coalesce(o.incoterm, s.incoterm) as incoterm, s.country, pl.units_per as pcb, pl.length_cm, pl.width_cm, pl.height_cm, pr.duty_pct as duty, pr.antidumping_pct as ad,
             (select pp.amount from product_prices pp where pp.product_id = pr.id and pp.kind = 'vente_ht' order by pp.valid_from desc limit 1) as sale, null as cbm
           from order_lines l join purchase_orders o on o.id = l.order_id join suppliers s on s.id = o.supplier_id join products pr on pr.id = l.product_id
           left join packaging_levels pl on pl.product_id = pr.id and pl.level = 'master'
           where o.status = any($1::text[]) and ${oScope}`,
          oParams,
        )
      ).rows;
      let sales = 0;
      let cost = 0;
      let covered = 0;
      for (const l of lines) {
        if (l.sale == null || l.price == null) continue;
        const cbm = l.length_cm && l.width_cm && l.height_cm ? (Number(l.length_cm) * Number(l.width_cm) * Number(l.height_cm)) / 1e6 : null;
        const lc = landedCost({ price: Number(l.price), currency: l.currency, fx, incoterm: l.incoterm, supplierCountry: l.country, cbmCarton: cbm, pcb: l.pcb, dutyPct: l.duty == null ? null : Number(l.duty), antidumpingPct: l.ad == null ? null : Number(l.ad) });
        if (!lc) continue;
        covered++;
        sales += l.qty * Number(l.sale);
        cost += l.qty * lc.total;
      }
      margin = covered ? { amount: Math.round(sales - cost), rate: sales ? (sales - cost) / sales : 0, coverage: lines.length ? covered / lines.length : 0, lines: lines.length } : { amount: 0, rate: 0, coverage: 0, lines: lines.length };
    }
    const payments = can(p, 'finance.read')
      ? (
          await db.query<{ amount: string; currency: string; due_on: string | null; status: string; code: string; order_id: string; kind: string }>(
            "select py.amount, py.currency, py.due_on::text, py.status, o.code, o.id as order_id, py.kind from payments py join purchase_orders o on o.id = py.order_id where py.status in ('prevu','demande','valide') and (py.due_on is null or py.due_on <= current_date + 30) order by py.due_on nulls last",
          )
        ).rows
      : null;
    // Paiements à venir : total en € des seuls montants convertibles ; les autres sont comptés à part (jamais 0 € inventé)
    let paymentsTotal = 0;
    let paymentsUnconverted = 0;
    for (const x of payments ?? []) {
      const e = toEur(Number(x.amount), x.currency, fx);
      if (e == null) paymentsUnconverted++;
      else paymentsTotal += e;
    }

    // Actions prioritaires et blocages
    const priorities: { level: 'critique' | 'urgent'; text: string; link: string; date?: string | null }[] = [];
    const lateSteps = (
      await db.query<{ order_id: string; code: string; label: string; planned_on: string; delay_reason: string | null }>(
        `select ps.order_id, o.code, ps.label, ps.planned_on::text, ps.delay_reason from production_steps ps join purchase_orders o on o.id = ps.order_id
         where ps.actual_on is null and ps.status not in ('fait','sans_objet') and ps.planned_on < current_date and o.status = any($1::text[]) and ${oScope} order by ps.planned_on`,
        oParams,
      )
    ).rows;
    // Une seule alerte par commande : l'étape la plus en retard, et le nombre d'étapes concernées
    const byOrder = new Map<string, typeof lateSteps>();
    for (const s of lateSteps) byOrder.set(s.order_id, [...(byOrder.get(s.order_id) ?? []), s]);
    for (const [orderId, steps] of byOrder) {
      const s = steps[0];
      const late = daysBetween(s.planned_on, today);
      const more = steps.length > 1 ? ` (+ ${steps.length - 1} autre${steps.length > 2 ? 's' : ''} étape${steps.length > 2 ? 's' : ''})` : '';
      priorities.push({ level: late > 7 ? 'critique' : 'urgent', text: `${s.code} · ${s.label} en retard de ${late} j${s.delay_reason ? ` : ${s.delay_reason}` : ''}${more}`, link: `/commandes/${orderId}`, date: s.planned_on });
    }
    const lateDesign = (await db.query<{ id: string; code: string; title: string; due_on: string }>("select id, code, title, due_on::text from design_projects where due_on < current_date and status in ('a_creer','en_cours','a_corriger','a_valider') order by due_on")).rows;
    for (const d of lateDesign) priorities.push({ level: 'urgent', text: `Packaging en retard : ${d.title}`, link: `/design/${d.id}`, date: d.due_on });
    const cParams: unknown[] = [];
    const cScope = containerScopeSql(p, cParams);
    const lateContainers = (await db.query<{ id: string; code: string; eta: string }>(`select c.id, c.code, c.eta::text from containers c where c.eta < current_date and c.status in ('booke','charge','en_transit') and ${cScope}`, cParams)).rows;
    for (const x of lateContainers) priorities.push({ level: 'urgent', text: `Conteneur ${x.code} attendu le ${x.eta.split('-').reverse().join('/')} : pas encore arrivé`, link: `/logistique?c=${x.id}`, date: x.eta });
    const openDisputes = can(p, 'litiges.read') ? (await db.query<{ id: string; code: string; reason: string; severity: string; order_id: string | null; supplier_id: string | null }>("select id, code, reason, severity, order_id, supplier_id from disputes where status not in ('resolu','clos') order by created_at")).rows : [];
    for (const d of openDisputes) priorities.push({ level: d.severity === 'critique' ? 'critique' : 'urgent', text: `Litige ${d.code} : ${d.reason}`, link: d.order_id ? `/commandes/${d.order_id}` : d.supplier_id ? `/fournisseurs/${d.supplier_id}` : '/' });
    const dParams: unknown[] = [];
    const dScope = documentScopeSql(p, dParams);
    const expiring = (await db.query<{ id: string; title: string; expires_on: string }>(`select d.id, d.title, d.expires_on::text from documents d where d.deleted_at is null and d.expires_on is not null and d.expires_on <= current_date + 30 and ${dScope} order by d.expires_on limit 20`, dParams)).rows;
    for (const d of expiring) priorities.push({ level: d.expires_on < today ? 'critique' : 'urgent', text: `${d.expires_on < today ? 'Expiré' : 'Expire bientôt'} : ${d.title}`, link: `/documents?d=${d.id}`, date: d.expires_on });
    priorities.sort((a, b) => (a.level === b.level ? (a.date ?? '9').localeCompare(b.date ?? '9') : a.level === 'critique' ? -1 : 1));

    const activity = (
      await db.query("select a.at, a.user_label, a.action, a.entity_type, a.entity_id, a.entity_label from audit_log a where a.user_id is not null and a.action not in ('connexion','deconnexion','connexion_refusee') order by a.at desc limit 15")
    ).rows;
    const team = (
      await db.query("select a.user_label, count(*)::int as actions from audit_log a where a.at > now() - interval '7 days' and a.user_id is not null and a.action not in ('connexion','deconnexion') group by 1 order by 2 desc limit 8")
    ).rows;
    const production = orders
      .filter((o) => ['confirme', 'en_production', 'pret'].includes(o.status))
      .sort((a, b) => (a.etd ?? '9').localeCompare(b.etd ?? '9'))
      .slice(0, 8);
    const prodSteps = production.length
      ? (await db.query<{ order_id: string; label: string; status: string; actual_on: string | null; planned_on: string | null }>("select order_id, label, status, actual_on::text, planned_on::text from production_steps where order_id = any($1::uuid[]) order by sort_order", [production.map((o) => o.id)])).rows
      : [];
    const upcoming = (
      await db.query(
        `select c.id, c.code, c.number, c.status, c.size, c.loading_on::text, c.etd::text, c.eta::text, c.pod, w.name as warehouse,
           (select string_agg(o.code, ', ') from container_orders co join purchase_orders o on o.id = co.order_id where co.container_id = c.id) as orders
         from containers c left join warehouses w on w.id = c.warehouse_id
         where ${cScope} and c.status not in ('receptionne','livre') and (c.eta between current_date - 7 and current_date + 45 or c.loading_on between current_date - 7 and current_date + 45) order by coalesce(c.loading_on, c.eta)`,
        cParams,
      )
    ).rows;
    const supplierPerf = (
      await db.query<{ id: string; name: string; country: string | null; orders: number; disputes: number; late: number; steps: number }>(
        `select s.id, s.name, s.country, count(distinct o.id)::int as orders,
           (select count(*)::int from disputes d where d.supplier_id = s.id) as disputes,
           (select count(*)::int from production_steps ps join purchase_orders o2 on o2.id = ps.order_id where o2.supplier_id = s.id and ps.code = 'fin_production' and ((ps.actual_on is not null and ps.actual_on > ps.planned_on) or (ps.actual_on is null and ps.planned_on < current_date))) as late,
           (select count(*)::int from production_steps ps join purchase_orders o2 on o2.id = ps.order_id where o2.supplier_id = s.id and ps.code = 'fin_production' and (ps.actual_on is not null or ps.planned_on < current_date)) as steps
         from suppliers s join purchase_orders o on o.supplier_id = s.id where o.status <> 'annule' group by s.id order by count(distinct o.id) desc limit 8`,
      )
    ).rows.map((s) => ({ ...s, onTime: s.steps ? Math.round(((s.steps - s.late) / s.steps) * 100) : null }));
    const byMonth = (
      await db.query<{ month: string; n: number; amount: string | null; currency: string }>(
        `select to_char(coalesce(o.order_date, o.created_at::date), 'YYYY-MM') as month, o.currency, count(*)::int as n, sum((select sum(l.qty_ordered * l.unit_price) from order_lines l where l.order_id = o.id)) as amount
         from purchase_orders o where o.status <> 'annule' and coalesce(o.order_date, o.created_at::date) > current_date - 365 group by 1, 2 order by 1`,
      )
    ).rows;
    const months = new Map<string, { month: string; orders: number; amount: number | null }>();
    for (const m of byMonth) {
      const cur = months.get(m.month) ?? { month: m.month, orders: 0, amount: money ? 0 : null };
      cur.orders += m.n;
      if (money && cur.amount != null) {
        const e = m.amount == null ? undefined : toEur(Number(m.amount), m.currency, fx);
        cur.amount = e == null ? cur.amount : cur.amount + e;
      }
      months.set(m.month, cur);
    }
    const blocked = {
      packaging: (await db.query<{ n: number }>("select count(*)::int n from design_projects where status in ('a_creer','en_cours','a_corriger','a_valider')")).rows[0].n,
      validations: (await db.query<{ n: number }>("select count(*)::int n from validation_requests where status = 'en_cours'")).rows[0].n,
      inspections: (await db.query<{ n: number }>("select count(*)::int n from inspections where done_on is null and planned_on <= current_date + 14")).rows[0].n,
      disputes: openDisputes.length,
      documentsExpiring: expiring.length,
    };
    return c.json({
      kpis: {
        engaged: money ? { eur: Math.round(engaged), unconverted: engagedMissing, link: '/commandes?actives=1' } : null,
        activeOrders: { n: orders.length, link: '/commandes?actives=1' },
        margin,
        payments: payments ? { eur: Math.round(paymentsTotal), n: payments.length, unconverted: paymentsUnconverted, link: '/commandes?paiements=1' } : null,
      },
      priorities: priorities.slice(0, 25),
      activity,
      team,
      production: production.map((o) => ({ ...o, amount: undefined, steps: prodSteps.filter((s) => s.order_id === o.id) })),
      upcoming,
      supplierPerf,
      months: [...months.values()],
      blocked,
      payments: payments?.slice(0, 10) ?? null,
      today,
    });
  });

  r.get('/dashboard/me', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const tasks = (
      await db.query(
        `select t.id, t.title, t.status, t.priority, t.due_on::text, t.entity_type, t.entity_id, t.role_code, (t.assignee_id is null) as pool
         from tasks t where t.status not in ('fait','annule') and (t.assignee_id = $1 or (t.assignee_id is null and t.role_code = any($2::text[])))
         order by case t.priority when 'critique' then 0 when 'haute' then 1 when 'normale' then 2 else 3 end, t.due_on nulls last limit 100`,
        [p.userId, p.roles],
      )
    ).rows;
    const validations = p.external ? [] : await myValidations(db, p);
    const unread = (await db.query<{ n: number }>('select count(*)::int n from notifications where user_id = $1 and read_at is null', [p.userId])).rows[0].n;
    const design = can(p, 'design.read')
      ? (await db.query<{ status: string; n: number }>('select status, count(*)::int n from design_projects where designer_id = $1 group by 1', [p.userId])).rows
      : [];
    const recent = (
      await db.query(
        `select rv.entity_type, rv.entity_id, rv.viewed_at, pr.ref, pr.name from recent_views rv left join products pr on rv.entity_type = 'product' and pr.id = rv.entity_id
         where rv.user_id = $1 order by rv.viewed_at desc limit 8`,
        [p.userId],
      )
    ).rows;
    const favorites = (
      await db.query("select f.entity_type, f.entity_id, pr.ref, pr.name from favorites f left join products pr on f.entity_type = 'product' and pr.id = f.entity_id where f.user_id = $1 order by f.created_at desc limit 20", [p.userId])
    ).rows;
    return c.json({ tasks, validations, unread, design, recent, favorites, today: todayParis() });
  });

  return r;
}
