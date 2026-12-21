/**
 * PIM : catalogue, fiche article à 360°, modification champ par champ, variantes, conditionnements,
 * attributs dynamiques, prix (données sensibles), actions groupées. Classification V1 en lecture.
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
  diff,
  documentScopeSql,
  forbidden,
  isSupplierSide,
  mediaScopeSql,
  notFound,
  orderScopeSql,
  containerScopeSql,
  productScopeSql,
  requirePerm,
  sees,
  seesPriceKind,
  type Principal,
} from '../core';
import type { Db } from '../db';
import { canWritePackaging } from '../../shared/permissions';
import { cbmFromDims, completeness, isValidEan13, landedCost, markupRate, marginOnCost, qtyPerContainer, todayParis } from '../../shared/calc';

const STATUSES = ['idee', 'sourcing', 'developpement', 'actif', 'arrete', 'archive'] as const;

/** Champs modifiables d'une fiche et droit requis */
const EDITABLE: Record<string, string> = {
  name: 'pim.write',
  name_long: 'pim.write',
  description_fr: 'pim.write',
  description_en: 'pim.write',
  marketing_pitch: 'pim.write',
  brand_id: 'pim.write',
  license_id: 'pim.write',
  classification_id: 'pim.write',
  univers: 'pim.write',
  collection: 'pim.write',
  saison: 'pim.write',
  gamme: 'pim.write',
  reappro: 'pim.write',
  gender: 'pim.write',
  material: 'pim.write',
  sizes: 'pim.write',
  color: 'pim.write',
  pantone: 'pim.write',
  color_hex: 'pim.write',
  country_of_origin: 'pim.write',
  hs_code: 'pim.write',
  duty_pct: 'pim.write',
  antidumping_pct: 'pim.write',
  status: 'pim.write',
  ean: 'pim.write',
  ref: 'pim.write',
  tci_ref: 'pim.write',
  buyer_id: 'pim.write',
  product_manager_id: 'pim.write',
  designer_id: 'pim.write',
  target_qty: 'pim.write',
  markets: 'pim.write',
  kind: 'pim.write',
};
/** Champs hérités du parent pour une variante lorsqu'ils sont vides */
const INHERITED = ['brand_id', 'classification_id', 'description_fr', 'description_en', 'marketing_pitch', 'collection', 'saison', 'gamme', 'material', 'hs_code', 'duty_pct', 'antidumping_pct', 'country_of_origin', 'buyer_id', 'designer_id'];

const patchSchema = z
  .object({
    row_version: z.number().int().positive(),
    name: z.string().trim().min(2).max(200),
    name_long: z.string().max(500).nullable(),
    description_fr: z.string().max(8000).nullable(),
    description_en: z.string().max(8000).nullable(),
    marketing_pitch: z.string().max(8000).nullable(),
    brand_id: z.string().uuid().nullable(),
    license_id: z.string().uuid().nullable(),
    classification_id: z.string().uuid().nullable(),
    univers: z.string().max(100).nullable(),
    collection: z.string().max(100).nullable(),
    saison: z.string().max(100).nullable(),
    gamme: z.string().max(100).nullable(),
    reappro: z.string().max(10).nullable(),
    gender: z.string().max(50).nullable(),
    material: z.string().max(200).nullable(),
    sizes: z.string().max(200).nullable(),
    color: z.string().max(100).nullable(),
    pantone: z.string().max(50).nullable(),
    color_hex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable(),
    country_of_origin: z.string().max(60).nullable(),
    hs_code: z.string().max(20).nullable(),
    duty_pct: z.number().min(0).max(100).nullable(),
    antidumping_pct: z.number().min(0).max(500).nullable(),
    status: z.enum(STATUSES),
    ean: z.string().max(14).nullable(),
    ref: z.string().trim().max(40).nullable(),
    tci_ref: z.string().max(40).nullable(),
    buyer_id: z.string().uuid().nullable(),
    product_manager_id: z.string().uuid().nullable(),
    designer_id: z.string().uuid().nullable(),
    target_qty: z.number().int().min(0).nullable(),
    markets: z.array(z.string().max(10)).max(30),
    kind: z.enum(['article', 'display', 'assortiment', 'multipack', 'coffret', 'lot']),
  })
  .partial()
  .required({ row_version: true });

async function photoOf(db: Db, ids: string[]): Promise<Map<string, { file_id: string; is_example: boolean; credit: string | null }>> {
  if (!ids.length) return new Map();
  const rows = (
    await db.query<{ entity_id: string; file_id: string; is_example: boolean; credit: string | null }>(
      `select distinct on (ml.entity_id) ml.entity_id, mv.file_id, ma.is_example, ma.credit
       from media_links ml join media_assets ma on ma.id = ml.asset_id and ma.status = 'actif' and ma.kind in ('photo','packshot','detouree','ambiance')
       join media_versions mv on mv.asset_id = ma.id and mv.version = ma.current_version
       where ml.entity_type = 'product' and ml.entity_id = any($1::uuid[])
       order by ml.entity_id, (ml.role = 'principale') desc, ml.sort_order, ma.created_at`,
      [ids],
    )
  ).rows;
  return new Map(rows.map((r) => [r.entity_id, r]));
}

/** Règles de complétude d'une fiche (pondérées) */
function completenessRules(p: Record<string, unknown>, extra: { photo: boolean; master: boolean; supplier: boolean; docsMissing: number }) {
  return completeness([
    { key: 'name', label: 'Désignation', ok: !!p.name, weight: 2 },
    { key: 'ref', label: 'Référence interne', ok: !!p.ref, weight: 2 },
    { key: 'ean', label: 'EAN valide', ok: isValidEan13(p.ean as string), weight: 2 },
    { key: 'brand', label: 'Marque', ok: !!p.brand_id, weight: 1 },
    { key: 'classification', label: 'Classification', ok: !!p.classification_id, weight: 2 },
    { key: 'photo', label: 'Photo principale', ok: extra.photo, weight: 2 },
    { key: 'desc', label: 'Description française', ok: !!p.description_fr, weight: 1 },
    { key: 'master', label: 'Carton (dimensions, PCB)', ok: extra.master, weight: 2 },
    { key: 'hs', label: 'Code douanier', ok: !!p.hs_code, weight: 1 },
    { key: 'origin', label: "Pays d'origine", ok: !!p.country_of_origin, weight: 1 },
    { key: 'supplier', label: 'Fournisseur', ok: extra.supplier, weight: 2 },
    { key: 'docs', label: 'Documents obligatoires', ok: extra.docsMissing === 0, weight: 2 },
  ]);
}

export async function visibleProduct(db: Db, p: Principal, id: string): Promise<Record<string, unknown>> {
  assertUuid(id, 'Article');
  const params: unknown[] = [id];
  const where = productScopeSql(p, params);
  const row = (await db.query<Record<string, unknown>>(`select p.* from products p where p.id = $1 and ${where}`, params)).rows[0];
  if (!row) throw notFound('Article');
  return row;
}

/** Pièces attendues pour l'article (classification + marchés) et leur présence */
async function docChecklist(db: Db, p: Principal, productId: string, classificationId: string | null) {
  const req = (
    await db.query<{ type_code: string; label: string; criticity: string; legal: boolean; note: string | null }>(
      `select distinct on (r.type_code) r.type_code, t.label, r.criticity, r.legal, r.note
       from document_requirements r join document_types t on t.code = r.type_code
       where r.classification_id is null or ($1::uuid is not null and $1::uuid in (select id from classification_subtree(array[r.classification_id])))
       order by r.type_code, r.legal desc`,
      [classificationId],
    )
  ).rows;
  if (!req.length) return [];
  const params: unknown[] = [productId];
  const scope = documentScopeSql(p, params);
  const have = (
    await db.query<{ type_code: string; status: string; expires_on: string | null }>(
      `select d.type_code, d.status, d.expires_on::text from documents d join document_links l on l.document_id = d.id and l.entity_type = 'product' and l.entity_id = $1 where ${scope}`,
      params,
    )
  ).rows;
  const today = todayParis();
  return req.map((r) => {
    const docs = have.filter((h) => h.type_code === r.type_code && h.status !== 'corbeille' && h.status !== 'refuse');
    const valid = docs.filter((h) => !h.expires_on || h.expires_on >= today);
    return { ...r, present: docs.length > 0, expired: docs.length > 0 && !valid.length, validated: valid.some((h) => h.status === 'valide') };
  });
}

export function productRoutes() {
  const r = new Hono<AppEnv>();

  // ---- Classification (arborescence V1) avec nombre d'articles visibles ----
  r.get('/classification', async (c) => {
    const p = principal(c);
    if (!can(p, 'pim.read') && !p.external) throw forbidden();
    const { db } = c.get('deps');
    const params: unknown[] = [];
    const scope = productScopeSql(p, params);
    const nodes = (
      await db.query<{ id: string; parent_id: string | null; level: number; label: string; code_tci: string | null; source: string; active: boolean; direct: number }>(
        `select n.id, n.parent_id, n.level, n.label, n.code_tci, n.source, n.active,
           (select count(*)::int from products p where p.classification_id = n.id and p.archived_at is null and ${scope}) as direct
         from classification_nodes n order by n.level, n.sort_order, n.label`,
        params,
      )
    ).rows;
    const lists = (await db.query<{ list_key: string; value: string }>('select list_key, value from classification_lists order by list_key, sort_order')).rows;
    return c.json({ nodes, lists });
  });

  // ---- Catalogue ----
  r.get('/products', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const q = c.req.query();
    const params: unknown[] = [];
    const where = [productScopeSql(p, params), 'p.archived_at is null'];
    if (q.q?.trim()) {
      params.push(`%${q.q.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}%`);
      where.push(`p.search_text like $${params.length}`);
    }
    if (q.classification) {
      params.push([assertUuid(q.classification, 'Classification')]);
      where.push(`p.classification_id in (select id from classification_subtree($${params.length}::uuid[]))`);
    }
    if (q.unclassified === '1') where.push('p.classification_id is null');
    if (q.brand) {
      params.push(assertUuid(q.brand, 'Marque'));
      where.push(`p.brand_id = $${params.length}`);
    }
    if (q.status && (STATUSES as readonly string[]).includes(q.status)) {
      params.push(q.status);
      where.push(`p.status = $${params.length}`);
    }
    if (q.supplier) {
      params.push(assertUuid(q.supplier, 'Fournisseur'));
      where.push(`exists (select 1 from product_suppliers ps where ps.product_id = p.id and ps.supplier_id = $${params.length})`);
    }
    if (q.designer === 'me') {
      params.push(p.userId);
      where.push(`p.designer_id = $${params.length}`);
    }
    if (q.parents === '1') where.push('p.parent_id is null');
    const size = Math.min(Math.max(Number(q.size) || 50, 1), 200);
    const page = Math.max(Number(q.page) || 1, 1);
    const sort =
      { ref: 'p.ref nulls last', name: 'p.name', updated: 'p.updated_at desc', status: 'p.status, p.name', brand: 'b.name nulls last, p.name' }[q.sort ?? 'updated'] ?? 'p.updated_at desc';
    const whereSql = where.join(' and ');
    const total = (await db.query<{ n: number }>(`select count(*)::int n from products p where ${whereSql}`, params)).rows[0].n;
    const showPa = sees(p, 'prix_achat');
    const rows = (
      await db.query<Record<string, unknown>>(
        `select p.id, p.ref, p.ean, p.name, p.status, p.kind, p.parent_id, p.updated_at, p.classification_id, p.brand_id, p.is_demo, p.hs_code, p.description_fr, p.country_of_origin,
           b.name as brand_name, b.color as brand_color,
           classification_labels(p.classification_id) as class_labels,
           (select s.name from product_suppliers ps join suppliers s on s.id = ps.supplier_id where ps.product_id = p.id order by ps.is_main desc limit 1) as supplier_name,
           (select count(*)::int from product_suppliers ps where ps.product_id = p.id) as supplier_count,
           (select count(*)::int from products v where v.parent_id = p.id) as variant_count,
           (select display_name from users u where u.id = p.buyer_id) as buyer_name,
           (select display_name from users u where u.id = p.designer_id) as designer_name,
           exists (select 1 from packaging_levels pl where pl.product_id = p.id and pl.level = 'master' and pl.units_per > 0 and pl.length_cm > 0) as has_master
           ${showPa ? `, (select pp.amount from product_prices pp where pp.product_id = p.id and pp.kind = 'achat' order by pp.valid_from desc, pp.created_at desc limit 1) as pa, (select pp.currency from product_prices pp where pp.product_id = p.id and pp.kind = 'achat' order by pp.valid_from desc, pp.created_at desc limit 1) as pa_currency` : ''}
         from products p left join brands b on b.id = p.brand_id
         where ${whereSql} order by ${sort} limit ${size} offset ${(page - 1) * size}`,
        params,
      )
    ).rows;
    const photos = await photoOf(
      db,
      rows.map((x) => x.id as string),
    );
    const out = rows.map((x) => {
      const ph = photos.get(x.id as string);
      const comp = completenessRules(x, { photo: !!ph, master: !!x.has_master, supplier: (x.supplier_count as number) > 0, docsMissing: 0 });
      return { ...x, photo: ph ?? null, completeness: comp.score };
    });
    const facets = {
      status: (await db.query<{ status: string; n: number }>(`select p.status, count(*)::int n from products p left join brands b on b.id = p.brand_id where ${whereSql} group by 1`, params)).rows,
      brands: (
        await db.query<{ id: string; name: string; n: number }>(
          `select b.id, b.name, count(*)::int n from products p join brands b on b.id = p.brand_id where ${whereSql} group by 1, 2 order by 3 desc limit 12`,
          params,
        )
      ).rows,
    };
    return c.json({ total, page, size, rows: out, facets, pricesVisible: showPa });
  });

  // ---- Fiche article à 360° ----
  r.get('/products/:id', async (c) => {
    const p = principal(c);
    const { db, fx } = c.get('deps');
    const prod = await visibleProduct(db, p, c.req.param('id'));
    const id = prod.id as string;
    const supplierSide = isSupplierSide(p);
    // Héritage des champs communs depuis l'article parent
    let parent: Record<string, unknown> | null = null;
    const inherited: string[] = [];
    if (prod.parent_id) {
      parent = (await db.query<Record<string, unknown>>('select * from products where id = $1', [prod.parent_id])).rows[0] ?? null;
      if (parent) for (const k of INHERITED) if (prod[k] == null && parent[k] != null) {
        prod[k] = parent[k];
        inherited.push(k);
      }
    }
    const brand = prod.brand_id ? (await db.query('select id, code, name, kind, color from brands where id = $1', [prod.brand_id])).rows[0] : null;
    const classification = prod.classification_id
      ? (await db.query<{ id: string; labels: string[]; code_tci: string | null; path: string }>('select id, classification_labels(id) as labels, code_tci, path from classification_nodes where id = $1', [prod.classification_id])).rows[0]
      : null;
    const people = (
      await db.query<{ id: string; display_name: string; avatar_color: string | null }>('select id, display_name, avatar_color from users where id = any($1::uuid[])', [
        [prod.buyer_id, prod.product_manager_id, prod.designer_id].filter(Boolean),
      ])
    ).rows;
    const person = (pid: unknown) => people.find((x) => x.id === pid) ?? null;
    const variants = (await db.query('select id, ref, ean, name, variant_axes, status from products where parent_id = $1 order by ref nulls last, name', [prod.parent_id ?? id])).rows.filter(
      (v) => (v as { id: string }).id !== id,
    );
    const components = (
      await db.query('select c.qty, p.id, p.ref, p.name, p.ean from product_components c join products p on p.id = c.component_product_id where c.parent_product_id = $1', [id])
    ).rows;
    // Palette : remplie par l'entrepôt JONAS, ni demandée ni montrée au fournisseur
    const packaging = (await db.query<Record<string, number | string | null>>(`select * from packaging_levels where product_id = $1${p.external ? " and level <> 'palette'" : ''}`, [id])).rows.map((l): Record<string, number | string | null> => ({
      ...l,
      cbm: cbmFromDims(Number(l.length_cm), Number(l.width_cm), Number(l.height_cm)) ?? null,
    }));
    const master = packaging.find((l) => l.level === 'master');
    const suppliers = (
      await db.query<{ id: string; name: string; country: string | null; currency: string; incoterm: string | null; supplier_ref: string | null; is_main: boolean; moq: number | null; lead_time_days: number | null }>(
        `select s.id, s.name, s.country, s.currency, s.incoterm, ps.supplier_ref, ps.is_main, ps.moq, ps.lead_time_days
         from product_suppliers ps join suppliers s on s.id = ps.supplier_id where ps.product_id = $1 ${supplierSide ? 'and s.id = $2' : ''} order by ps.is_main desc, s.name`,
        supplierSide ? [id, p.supplierId] : [id],
      )
    ).rows;

    // Médias (DAM)
    const mParams: unknown[] = [id];
    const mScope = mediaScopeSql(p, mParams);
    const media = (
      await db.query(
        `select m.id, m.title, m.kind, m.tags, m.is_official, m.is_example, m.credit, m.current_version, ml.role, mv.file_id, f.mime, f.size_bytes, f.original_name, m.created_at,
           (select count(*)::int from media_versions v where v.asset_id = m.id) as versions
         from media_links ml join media_assets m on m.id = ml.asset_id
         join media_versions mv on mv.asset_id = m.id and mv.version = m.current_version join files f on f.id = mv.file_id
         where ml.entity_type = 'product' and ml.entity_id = $1 and ${mScope} order by (ml.role = 'principale') desc, ml.sort_order, m.created_at`,
        mParams,
      )
    ).rows;

    // Documents (GED)
    const dParams: unknown[] = [id];
    const dScope = documentScopeSql(p, dParams);
    const documents = (
      await db.query(
        `select d.id, d.title, d.type_code, t.label as type_label, t.family, d.status, d.confidentiality, d.current_version, d.expires_on::text, d.doc_date::text, d.is_example, d.created_at, d.updated_at,
           dv.file_id, f.mime, f.original_name, f.size_bytes, f.scan_status, u.display_name as author
         from document_links l join documents d on d.id = l.document_id join document_types t on t.code = d.type_code
         join document_versions dv on dv.document_id = d.id and dv.version = d.current_version join files f on f.id = dv.file_id
         left join users u on u.id = dv.created_by
         where l.entity_type = 'product' and l.entity_id = $1 and ${dScope} order by d.updated_at desc`,
        dParams,
      )
    ).rows;
    const checklist = supplierSide ? [] : await docChecklist(db, p, id, (prod.classification_id as string) ?? null);
    const docsMissing = checklist.filter((x) => !x.present || x.expired).length;

    // Commandes et logistique
    const oParams: unknown[] = [id];
    const oScope = orderScopeSql(p, oParams);
    const showPa = sees(p, 'prix_achat') || supplierSide;
    const orders = (
      await db.query<Record<string, unknown>>(
        `select o.id, o.code, o.status, o.currency, o.etd::text, o.eta::text, o.order_date::text, s.name as supplier_name,
           l.qty_ordered, l.qty_produced, l.qty_shipped, l.qty_received ${showPa ? ', l.unit_price' : ''}
         from order_lines l join purchase_orders o on o.id = l.order_id join suppliers s on s.id = o.supplier_id
         where l.product_id = $1 and ${oScope} order by coalesce(o.order_date, o.created_at::date) desc`,
        oParams,
      )
    ).rows;
    const cParams: unknown[] = [id];
    const cScope = containerScopeSql(p, cParams);
    const containers = (
      await db.query(
        `select distinct c.id, c.code, c.number, c.size, c.status, c.etd::text, c.eta::text, c.eta_actual::text, c.pod, c.loading_on::text, o.code as order_code
         from order_lines l join purchase_orders o on o.id = l.order_id join container_orders co on co.order_id = o.id join containers c on c.id = co.container_id
         where l.product_id = $1 and ${cScope} order by 7 nulls last`,
        cParams,
      )
    ).rows;

    // Projets design / packaging
    const design =
      can(p, 'design.read') || supplierSide
        ? (
            await db.query(
              `select dp.id, dp.code, dp.kind, dp.title, dp.status, dp.due_on::text, dp.approved_version, u.display_name as designer_name, dp.updated_at
               from design_projects dp left join users u on u.id = dp.designer_id where dp.product_id = $1 ${supplierSide ? "and dp.status in ('transmis_fournisseur','bat_usine_valide')" : ''} order by dp.updated_at desc`,
              [id],
            )
          ).rows
        : [];

    // Offres fournisseurs (jamais les offres concurrentes pour un fournisseur)
    const offers =
      can(p, 'sourcing.read') && sees(p, 'prix_achat')
        ? (
            await db.query(
              `select o.id, o.price, o.currency, o.incoterm, o.moq, o.lead_time_days, o.status, o.valid_until::text, s.name as supplier_name, o.created_at
               from offers o join suppliers s on s.id = o.supplier_id where o.product_id = $1 order by o.created_at desc`,
              [id],
            )
          ).rows
        : [];

    // Prix (uniquement les types autorisés)
    const allPrices = (
      await db.query<{ id: string; kind: string; amount: string; currency: string; incoterm: string | null; valid_from: string; note: string | null; customer: string | null; supplier: string | null; created_at: string }>(
        `select pp.id, pp.kind, pp.amount, pp.currency, pp.incoterm, pp.valid_from::text, pp.note, cu.name as customer, s.name as supplier, pp.created_at
         from product_prices pp left join customers cu on cu.id = pp.customer_id left join suppliers s on s.id = pp.supplier_id
         where pp.product_id = $1 order by pp.valid_from desc, pp.created_at desc`,
        [id],
      )
    ).rows;
    const prices = supplierSide ? [] : allPrices.filter((x) => seesPriceKind(p, x.kind)).map((x) => ({ ...x, amount: Number(x.amount) }));
    const latest = (kind: string) => prices.find((x) => x.kind === kind);
    let finance: Record<string, unknown> | null = null;
    if (!supplierSide && (sees(p, 'prix_revient') || sees(p, 'prix_achat'))) {
      const pa = (allPrices.find((x) => x.kind === 'achat' && x.currency !== 'EUR') ?? allPrices.find((x) => x.kind === 'achat')) || null;
      const main = suppliers[0];
      const lc = pa
        ? landedCost({
            price: Number(pa.amount),
            currency: pa.currency,
            fx,
            incoterm: pa.incoterm ?? main?.incoterm,
            supplierCountry: main?.country,
            cbmCarton: master?.cbm as number | undefined,
            pcb: master?.units_per as number | undefined,
            dutyPct: prod.duty_pct == null ? null : Number(prod.duty_pct),
            antidumpingPct: prod.antidumping_pct == null ? null : Number(prod.antidumping_pct),
          })
        : undefined;
      const sale = latest('vente_ht');
      finance = {
        landed: sees(p, 'prix_revient') ? (lc ?? null) : null,
        landedMissing: !pa ? ["prix d'achat"] : lc ? lc.missing : ['taux de change'],
        markup: sees(p, 'marge') && sale && lc ? markupRate(sale.amount, lc.total) : null,
        marginOnCost: sees(p, 'marge') && sale && lc ? marginOnCost(sale.amount, lc.total) : null,
        qtyPer40HC: qtyPerContainer(master?.cbm as number, master?.units_per as number) ?? null,
      };
    }

    // Conformité, qualité, litiges, échantillons
    const inspections = can(p, 'qualite.read')
      ? (await db.query('select i.id, i.kind, i.planned_on::text, i.done_on::text, i.result, i.decision, o.code as order_code from inspections i left join purchase_orders o on o.id = i.order_id where i.product_id = $1 order by i.planned_on desc nulls last', [id])).rows
      : [];
    const disputes = can(p, 'litiges.read') ? (await db.query('select id, code, reason, severity, status, due_on::text from disputes where product_id = $1 order by created_at desc', [id])).rows : [];
    const samples = can(p, 'sourcing.read') ? (await db.query('select s.id, s.version, s.status, s.requested_on::text, s.expected_on::text, s.received_on::text, su.name as supplier_name from samples s left join suppliers su on su.id = s.supplier_id where s.product_id = $1 order by s.requested_on desc', [id])).rows : [];
    const validationsPending = (
      await db.query<{ n: number }>("select count(*)::int n from validation_requests v join document_links l on l.document_id = v.entity_id and l.entity_type = 'product' and l.entity_id = $1 where v.status = 'en_cours'", [id])
    ).rows[0].n;

    // Tâches, commentaires, historique
    const tasks = supplierSide
      ? []
      : (
          await db.query(
            `select t.id, t.title, t.status, t.priority, t.due_on::text, t.role_code, u.display_name as assignee_name, u.avatar_color
             from tasks t left join users u on u.id = t.assignee_id where t.entity_type = 'product' and t.entity_id = $1 and t.status not in ('fait','annule') order by t.due_on nulls last`,
            [id],
          )
        ).rows;
    const comments = (
      await db.query(
        `select cm.id, cm.body, cm.created_at, cm.visibility, u.display_name as author, u.avatar_color, o.kind as author_kind
         from comments cm join users u on u.id = cm.author_id join organizations o on o.id = u.org_id
         where cm.entity_type = 'product' and cm.entity_id = $1 ${p.external ? "and cm.visibility = 'partenaire'" : ''} order by cm.created_at`,
        [id],
      )
    ).rows;
    const history = p.external
      ? []
      : (await db.query("select at, user_label, action, changes from audit_log where entity_type = 'product' and entity_id = $1 order by at desc limit 80", [id])).rows;
    const attributes = (
      await db.query(
        `select d.id, d.code, d.label, d.data_type, d.unit, d.allowed_values, d.required, v.value
         from attribute_definitions d left join attribute_values v on v.attribute_id = d.id and v.product_id = $1 and v.lang = ''
         where d.classification_id is null or ($2::uuid is not null and $2::uuid in (select id from classification_subtree(array[d.classification_id])))
         order by d.sort_order, d.code`,
        [id, prod.classification_id ?? null],
      )
    ).rows;

    // En-tête : complétude, alertes, échéances
    const photo = (await photoOf(db, [id])).get(id) ?? null;
    const comp = completenessRules(prod, { photo: !!photo, master: !!(master && Number(master.units_per) > 0 && master.cbm), supplier: suppliers.length > 0, docsMissing });
    const alerts: { level: 'critique' | 'urgent' | 'info'; text: string; tab: string }[] = [];
    if (prod.ean && !isValidEan13(prod.ean as string)) alerts.push({ level: 'critique', text: 'Clé EAN invalide', tab: 'informations' });
    for (const x of checklist) if (x.legal && (!x.present || x.expired)) alerts.push({ level: 'critique', text: `${x.label} ${x.expired ? 'expiré' : 'manquant'} (obligation légale)`, tab: 'documents' });
    for (const x of checklist) if (!x.legal && x.criticity === 'bloquant' && (!x.present || x.expired)) alerts.push({ level: 'urgent', text: `${x.label} ${x.expired ? 'expiré' : 'manquant'}`, tab: 'documents' });
    if (!prod.classification_id) alerts.push({ level: 'urgent', text: 'Article non classé', tab: 'informations' });
    const lateTasks = (tasks as { due_on: string | null }[]).filter((t) => t.due_on && t.due_on < todayParis()).length;
    if (lateTasks) alerts.push({ level: 'urgent', text: `${lateTasks} tâche(s) en retard`, tab: 'vue' });
    for (const d of disputes as { status: string; code: string; severity: string }[]) if (!['resolu', 'clos'].includes(d.status)) alerts.push({ level: d.severity === 'critique' ? 'critique' : 'urgent', text: `Litige ${d.code} ouvert`, tab: 'qualite' });
    const deadlines = [
      ...(tasks as { due_on: string | null; title: string }[]).filter((t) => t.due_on).map((t) => ({ date: t.due_on!, label: t.title })),
      ...(design as { due_on: string | null; title: string; status: string }[]).filter((d) => d.due_on && !['valide', 'transmis_fournisseur', 'bat_usine_valide'].includes(d.status)).map((d) => ({ date: d.due_on!, label: d.title })),
      ...(containers as { loading_on: string | null; code: string }[]).filter((x) => x.loading_on && x.loading_on >= todayParis()).map((x) => ({ date: x.loading_on!, label: `Chargement ${x.code}` })),
    ].sort((a, b) => a.date.localeCompare(b.date));

    // Onglets visibles selon les droits
    const tabs = ['vue', 'informations', 'variantes', 'medias', 'documents', 'packaging'];
    if (!p.external) {
      if (can(p, 'commandes.read') || can(p, 'sourcing.read')) tabs.push('achats');
      if (can(p, 'conformite.read')) tabs.push('conformite');
      if (can(p, 'qualite.read')) tabs.push('qualite');
      if (can(p, 'production.read')) tabs.push('production');
      if (sees(p, 'prix_achat') || sees(p, 'prix_revient') || sees(p, 'prix_vente')) tabs.push('finance');
      if (can(p, 'logistique.read')) tabs.push('logistique');
      tabs.push('historique');
    } else tabs.push('achats', 'logistique');

    if (!p.external) await db.query('insert into recent_views (user_id, entity_type, entity_id) values ($1,$2,$3) on conflict (user_id, entity_type, entity_id) do update set viewed_at = now()', [p.userId, 'product', id]);
    const fav = (await db.query("select 1 from favorites where user_id = $1 and entity_type = 'product' and entity_id = $2", [p.userId, id])).rows.length > 0;

    return c.json({
      product: { ...prod, v1_classification: p.external ? undefined : prod.v1_classification, brand, classification, buyer: person(prod.buyer_id), product_manager: person(prod.product_manager_id), designer: person(prod.designer_id) },
      parent: parent ? { id: parent.id, ref: parent.ref, name: parent.name } : null,
      inherited,
      variants,
      components,
      packaging,
      suppliers,
      media,
      documents,
      checklist,
      design,
      orders,
      containers,
      offers,
      prices,
      finance,
      inspections,
      disputes,
      samples,
      tasks,
      comments,
      history,
      attributes,
      header: { photo, completeness: comp, alerts, tasksOpen: tasks.length, nextDeadline: deadlines[0] ?? null, favorite: fav },
      counts: {
        media: media.length,
        documents: documents.length,
        documentsMissing: docsMissing,
        packagingValidated: (design as { status: string; approved_version: number | null; title: string }[]).find((d) => ['valide', 'transmis_fournisseur', 'bat_usine_valide'].includes(d.status)) ?? null,
        ordersActive: (orders as { status: string }[]).filter((o) => !['cloture', 'annule', 'receptionne'].includes(o.status)).length,
        validationsPending,
        shipments: (containers as { status: string }[]).filter((x) => !['receptionne', 'livre'].includes(x.status)).length,
        qtyOrdered: (orders as { qty_ordered: number; status: string }[]).filter((o) => o.status !== 'annule').reduce((s, o) => s + o.qty_ordered, 0),
        qtyReceived: (orders as { qty_received: number }[]).reduce((s, o) => s + o.qty_received, 0),
      },
      tabs,
      perms: { edit: can(p, 'pim.write'), packaging: ['unite', 'inner', 'master', 'display', 'palette'].filter((lv) => canWritePackaging((x) => can(p, x), lv, p.external)), dam: can(p, 'dam.write'), ged: can(p, 'ged.write'), prixAchatWrite: can(p, 'prix.achat.write'), prixVenteWrite: can(p, 'prix.vente.write') },
    });
  });

  // ---- Modification d'une fiche (contrôle de version : pas d'écrasement silencieux) ----
  r.patch('/products/:id', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const body = patchSchema.parse(await c.req.json());
    const before = await visibleProduct(db, p, c.req.param('id'));
    const fields = Object.keys(body).filter((k) => k !== 'row_version');
    if (!fields.length) throw badRequest('Aucune modification.');
    for (const f of fields) if (!EDITABLE[f] || !can(p, EDITABLE[f])) throw forbidden(`Vous ne pouvez pas modifier « ${f} ».`);
    const b = body as Record<string, unknown>;
    if (typeof b.ean === 'string' && b.ean && !isValidEan13(b.ean)) throw badRequest('EAN invalide : 13 chiffres avec une clé de contrôle correcte.');
    if (b.reappro && !(await db.query('select 1 from reappro_types where code = $1', [b.reappro])).rows.length) throw badRequest('Type de réappro inconnu.');
    const sets = fields.map((f, i) => `${f} = $${i + 3}`);
    const res = await db.query<Record<string, unknown>>(`update products set ${sets.join(', ')}, updated_by = $2 where id = $1 and row_version = ${Number(body.row_version)} returning *`, [
      before.id,
      p.userId,
      ...fields.map((f) => (f === 'markets' ? b[f] : (b[f] ?? null))),
    ]);
    if (!res.rows[0]) throw conflict('La fiche a été modifiée par quelqu’un d’autre entre-temps : rechargez pour voir ses changements, puis refaites les vôtres.');
    await audit(db, p, 'article.modification', { type: 'product', id: before.id as string, label: `${before.ref ?? ''} ${before.name}`.trim() }, diff(before, Object.fromEntries(fields.map((f) => [f, res.rows[0][f]]))));
    return c.json({ ok: true, row_version: res.rows[0].row_version });
  });

  // ---- Création (dans la classification existante) ----
  r.post('/products', async (c) => {
    const p = principal(c);
    requirePerm(p, 'pim.write');
    const { db } = c.get('deps');
    const b = z
      .object({
        name: z.string().trim().min(2).max(200),
        classification_id: z.string().uuid(),
        brand_id: z.string().uuid().nullable().optional(),
        ref: z.string().trim().max(40).nullable().optional(),
        ean: z.string().max(14).nullable().optional(),
        kind: z.enum(['article', 'display', 'assortiment', 'multipack', 'coffret', 'lot']).default('article'),
        supplier_id: z.string().uuid().nullable().optional(),
        status: z.enum(STATUSES).default('developpement'),
      })
      .parse(await c.req.json());
    if (b.ean && !isValidEan13(b.ean)) throw badRequest('EAN invalide.');
    const node = (await db.query<{ active: boolean }>('select active from classification_nodes where id = $1', [b.classification_id])).rows[0];
    if (!node?.active) throw badRequest('Classification inconnue ou désactivée.');
    const row = await db.tx(async (t) => {
      const ins = (
        await t.query<{ id: string }>('insert into products (name, classification_id, brand_id, ref, ean, kind, status, buyer_id, created_by, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) returning id', [
          b.name,
          b.classification_id,
          b.brand_id ?? null,
          b.ref || null,
          b.ean || null,
          b.kind,
          b.status,
          p.roles.includes('acheteur') ? p.userId : null,
          p.userId,
        ])
      ).rows[0];
      // Périmètre : on ne crée pas un article qu'on ne pourrait pas voir (classification ou marque hors périmètre)
      const sp: unknown[] = [ins.id];
      if (!(await t.query(`select 1 from products p where p.id = $1 and ${productScopeSql(p, sp)}`, sp)).rows.length) throw forbidden('Classification ou marque hors de votre périmètre : article non créé.');
      if (b.supplier_id) await t.query('insert into product_suppliers (product_id, supplier_id, is_main) values ($1,$2,true)', [ins.id, b.supplier_id]);
      await audit(t, p, 'article.creation', { type: 'product', id: ins.id, label: b.name }, b);
      return ins;
    });
    return c.json({ id: row.id }, 201);
  });

  // ---- Variante : nouvel article enfant qui hérite des caractéristiques communes ----
  r.post('/products/:id/variants', async (c) => {
    const p = principal(c);
    requirePerm(p, 'pim.write');
    const { db } = c.get('deps');
    const parent = await visibleProduct(db, p, c.req.param('id'));
    if (parent.parent_id) throw badRequest("Créez la variante depuis l'article parent.");
    const b = z.object({ axes: z.record(z.string().max(40), z.string().max(60)).refine((x) => Object.keys(x).length > 0 && Object.keys(x).length <= 4), ref: z.string().max(40).nullable().optional(), ean: z.string().max(14).nullable().optional() }).parse(await c.req.json());
    if (b.ean && !isValidEan13(b.ean)) throw badRequest('EAN invalide.');
    const suffix = Object.values(b.axes).join(' / ');
    const id = await db.tx(async (t) => {
      const ins = (
        await t.query<{ id: string }>('insert into products (name, parent_id, variant_axes, ref, ean, kind, status, created_by, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$8) returning id', [
          `${parent.name} — ${suffix}`,
          parent.id,
          JSON.stringify(b.axes),
          b.ref || null,
          b.ean || null,
          parent.kind,
          parent.status,
          p.userId,
        ])
      ).rows[0];
      await t.query('insert into product_suppliers (product_id, supplier_id, supplier_ref, is_main, moq, lead_time_days) select $1, supplier_id, null, is_main, moq, lead_time_days from product_suppliers where product_id = $2', [ins.id, parent.id]);
      await audit(t, p, 'article.variante', { type: 'product', id: ins.id, label: `${parent.name} — ${suffix}` }, { parent: parent.id, axes: b.axes });
      return ins.id;
    });
    return c.json({ id }, 201);
  });

  // ---- Conditionnement (unité, inner, master, display, palette) ----
  r.put('/products/:id/packaging/:level', async (c) => {
    const p = principal(c);
    const level = z.enum(['unite', 'inner', 'master', 'display', 'palette']).parse(c.req.param('level'));
    // La palette est remplie par l'entrepôt JONAS (droit « Remplir la palette des produits », donné à la Logistique) ;
    // les autres niveaux restent réservés à ceux qui modifient les articles. Jamais par le fournisseur.
    if (!canWritePackaging((x) => can(p, x), level, p.external)) throw forbidden(level === 'palette' ? 'La palette est remplie par l’entrepôt JONAS (droit « Remplir la palette des produits »).' : "Vous n'avez pas le droit de modifier les articles.");
    const { db } = c.get('deps');
    const prod = await visibleProduct(db, p, c.req.param('id'));
    const num = z.number().min(0).max(100000).nullable().optional();
    const b = z
      .object({ length_cm: num, width_cm: num, height_cm: num, gross_kg: num, net_kg: num, units_per: z.number().int().min(0).max(1_000_000).nullable().optional(), barcode: z.string().max(40).nullable().optional(), per_layer: z.number().int().min(0).nullable().optional(), layers: z.number().int().min(0).nullable().optional(), stackable: z.boolean().nullable().optional(), constraints: z.string().max(500).nullable().optional() })
      .parse(await c.req.json());
    if (b.gross_kg != null && b.net_kg != null && b.net_kg > b.gross_kg) throw badRequest('Poids net supérieur au poids brut : incohérent.');
    const before = (await db.query<Record<string, unknown>>('select * from packaging_levels where product_id = $1 and level = $2', [prod.id, level])).rows[0] ?? {};
    const cols = ['length_cm', 'width_cm', 'height_cm', 'gross_kg', 'net_kg', 'units_per', 'barcode', 'per_layer', 'layers', 'stackable', 'constraints'] as const;
    const vals = cols.map((k) => (b[k] === undefined ? (before[k] ?? null) : b[k]));
    await db.query(
      `insert into packaging_levels (product_id, level, ${cols.join(', ')}) values ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(', ')})
       on conflict (product_id, level) do update set ${cols.map((k) => `${k} = excluded.${k}`).join(', ')}`,
      [prod.id, level, ...vals],
    );
    await audit(db, p, 'article.conditionnement', { type: 'product', id: prod.id as string, label: `${prod.ref ?? ''} ${prod.name}`.trim() }, { niveau: level, ...diff(before, Object.fromEntries(cols.map((k, i) => [k, vals[i]]))) });
    return c.json({ ok: true, cbm: cbmFromDims(vals[0] as number, vals[1] as number, vals[2] as number) ?? null });
  });

  // ---- Prix (historique conservé, jamais écrasé) ----
  r.post('/products/:id/prices', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const prod = await visibleProduct(db, p, c.req.param('id'));
    const b = z
      .object({ kind: z.enum(['achat', 'revient_reel', 'vente_ht', 'pvc', 'promo', 'client']), amount: z.number().min(0).max(1_000_000), currency: z.string().length(3), incoterm: z.string().max(10).nullable().optional(), supplier_id: z.string().uuid().nullable().optional(), customer_id: z.string().uuid().nullable().optional(), valid_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().max(500).nullable().optional() })
      .parse(await c.req.json());
    const need = b.kind === 'achat' || b.kind === 'revient_reel' ? 'prix.achat.write' : 'prix.vente.write';
    requirePerm(p, need);
    if (b.kind === 'client' && !b.customer_id) throw badRequest('Prix client : indiquez le client.');
    const row = (
      await db.query<{ id: string }>('insert into product_prices (product_id, kind, amount, currency, incoterm, supplier_id, customer_id, valid_from, note, source_type, created_by) values ($1,$2,$3,$4,$5,$6,$7,coalesce($8::date, current_date),$9,$10,$11) returning id', [
        prod.id,
        b.kind,
        b.amount,
        b.currency.toUpperCase(),
        b.incoterm ?? null,
        b.supplier_id ?? null,
        b.customer_id ?? null,
        b.valid_from ?? null,
        b.note ?? null,
        'saisie',
        p.userId,
      ])
    ).rows[0];
    // Le journal ne contient jamais le montant (consultable par des personnes sans droit « prix »)
    await audit(db, p, 'article.prix', { type: 'product', id: prod.id as string, label: `${prod.ref ?? ''} ${prod.name}`.trim() }, { type: b.kind, devise: b.currency });
    return c.json({ id: row.id }, 201);
  });

  // ---- Attributs dynamiques ----
  r.put('/products/:id/attributes/:attr', async (c) => {
    const p = principal(c);
    requirePerm(p, 'pim.write');
    const { db } = c.get('deps');
    const prod = await visibleProduct(db, p, c.req.param('id'));
    const def = (await db.query<{ id: string; code: string; data_type: string; allowed_values: string[] | null; classification_id: string | null }>('select * from attribute_definitions where id = $1', [assertUuid(c.req.param('attr'), 'Attribut')])).rows[0];
    if (!def) throw notFound('Attribut');
    const { value } = z.object({ value: z.unknown() }).parse(await c.req.json());
    const ok =
      value === null ||
      (def.data_type === 'texte' && typeof value === 'string' && value.length <= 2000) ||
      (def.data_type === 'nombre' && typeof value === 'number' && Number.isFinite(value)) ||
      (def.data_type === 'booleen' && typeof value === 'boolean') ||
      (def.data_type === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) ||
      (def.data_type === 'liste' && typeof value === 'string' && (!def.allowed_values || def.allowed_values.includes(value))) ||
      (def.data_type === 'multi' && Array.isArray(value) && value.every((v) => typeof v === 'string' && (!def.allowed_values || def.allowed_values.includes(v))));
    if (!ok) throw badRequest(`Valeur invalide pour « ${def.code} ».`);
    if (value === null) await db.query("delete from attribute_values where product_id = $1 and attribute_id = $2 and lang = ''", [prod.id, def.id]);
    else
      await db.query(
        "insert into attribute_values (product_id, attribute_id, lang, value, updated_by) values ($1,$2,'',$3,$4) on conflict (product_id, attribute_id, lang) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by",
        [prod.id, def.id, JSON.stringify(value), p.userId],
      );
    await audit(db, p, 'article.attribut', { type: 'product', id: prod.id as string, label: `${prod.ref ?? ''} ${prod.name}`.trim() }, { [def.code]: value });
    return c.json({ ok: true });
  });

  // ---- Actions groupées (plusieurs centaines de références sans ouvrir chaque fiche) ----
  r.patch('/products-bulk', async (c) => {
    const p = principal(c);
    requirePerm(p, 'pim.write');
    const { db } = c.get('deps');
    const b = z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(1000),
        patch: z.object({ status: z.enum(STATUSES), buyer_id: z.string().uuid().nullable(), designer_id: z.string().uuid().nullable(), brand_id: z.string().uuid().nullable(), classification_id: z.string().uuid(), saison: z.string().max(100).nullable(), collection: z.string().max(100).nullable() }).partial(),
      })
      .parse(await c.req.json());
    const fields = Object.keys(b.patch);
    if (!fields.length) throw badRequest('Aucune modification.');
    const params: unknown[] = [b.ids];
    const scope = productScopeSql(p, params);
    const visible = (await db.query<{ id: string }>(`select p.id from products p where p.id = any($1::uuid[]) and ${scope}`, params)).rows.map((x) => x.id);
    if (visible.length !== b.ids.length) throw forbidden('Certains articles ne sont pas accessibles avec vos droits : rien n’a été modifié.');
    if (b.patch.classification_id) {
      const node = (await db.query<{ active: boolean }>('select active from classification_nodes where id = $1', [b.patch.classification_id])).rows[0];
      if (!node?.active) throw badRequest('Classification inconnue ou désactivée.');
    }
    await db.tx(async (t) => {
      const vals = fields.map((f) => (b.patch as Record<string, unknown>)[f] ?? null);
      await t.query(`update products set ${fields.map((f, i) => `${f} = $${i + 3}`).join(', ')}, updated_by = $2 where id = any($1::uuid[])`, [visible, p.userId, ...vals]);
      // Les articles doivent rester dans le périmètre de la personne (sinon tout est annulé)
      const after: unknown[] = [visible];
      const still = (await t.query<{ n: number }>(`select count(*)::int n from products p where p.id = any($1::uuid[]) and ${productScopeSql(p, after)}`, after)).rows[0].n;
      if (still !== visible.length) throw forbidden('Cette modification sortirait des articles de votre périmètre : rien n’a été modifié.');
      for (const id of visible) await audit(t, p, 'article.modification_groupee', { type: 'product', id }, b.patch);
    });
    return c.json({ ok: true, updated: visible.length });
  });

  return r;
}
