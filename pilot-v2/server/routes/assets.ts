/**
 * DAM et GED : dépôt (avec contrôle du type réel), versions (jamais d'écrasement), associations multiples,
 * validation documentaire (circuits), corbeille / restauration, téléchargement contrôlé et journalisé.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { principal, type AppEnv, type Ctx } from '../app';
import { assertUuid, audit, badRequest, can, conflict, documentScopeSql, forbidden, HttpError, mediaScopeSql, notFound, requirePerm, type Principal } from '../core';
import type { Db } from '../db';
import { INLINE_MIME, storeFile } from '../files';
import { becomesMainPhoto } from '../../shared/photos';
import { emit, notifyUsers, usersWithRole } from '../workflow';
import { visibleProduct } from './products';
import { syncDesignFromValidation } from './design';
import { visibleOrder } from './orders';
import { visibleContainer } from './misc';

const MEDIA_KINDS = ['photo', 'packshot', 'detouree', 'ambiance', 'video', '3d', 'illustrator', 'photoshop', 'pdf', 'logo', 'charte', 'mockup', 'packaging', 'bat', 'gabarit', 'plan_decoupe', 'notice', 'production', 'controle_qualite', 'autre'] as const;
const LINK_TYPES = ['product', 'brand', 'order', 'supplier', 'container', 'project', 'design_project', 'dispute', 'sample', 'license', 'inspection'] as const;

async function readUpload(c: Ctx): Promise<{ file: File; fields: Record<string, string> }> {
  const body = await c.req.parseBody({ all: false });
  const file = body.file;
  if (!(file instanceof File)) throw badRequest('Aucun fichier reçu.');
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(body)) if (typeof v === 'string') fields[k] = v;
  return { file, fields };
}

/** Vérifie que la personne peut rattacher un élément à cet objet */
async function canLink(db: Db, p: Principal, type: string, id: string): Promise<void> {
  assertUuid(id, 'Objet lié');
  if (type === 'product') {
    await visibleProduct(db, p, id);
    return;
  }
  // Mêmes règles de visibilité que les écrans : un élément invisible répond « introuvable » (jamais « interdit »)
  if (type === 'order') {
    await visibleOrder(db, p, id);
    return;
  }
  if (type === 'container') {
    await visibleContainer(db, p, id);
    return;
  }
  if (type === 'design_project') {
    const dp = (await db.query<{ product_id: string }>('select product_id from design_projects where id = $1', [id])).rows[0];
    if (!dp) throw notFound('Projet design');
    if (p.external) throw forbidden();
    return;
  }
  if (p.external) throw forbidden();
}

async function visibleDocument(db: Db, p: Principal, id: string) {
  assertUuid(id, 'Document');
  const params: unknown[] = [id];
  const scope = documentScopeSql(p, params);
  const d = (await db.query<Record<string, unknown>>(`select d.* from documents d where d.id = $1 and ${scope}`, params)).rows[0];
  if (!d) throw notFound('Document');
  return d;
}

export function assetRoutes() {
  const r = new Hono<AppEnv>();

  // ================= DAM =================
  r.get('/media', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const q = c.req.query();
    const params: unknown[] = [];
    const where = [mediaScopeSql(p, params)];
    if (q.q) {
      params.push(`%${q.q.toLowerCase()}%`);
      where.push(`(lower(m.title) like $${params.length} or exists (select 1 from unnest(m.tags) t where lower(t) like $${params.length}))`);
    }
    if (q.kind && (MEDIA_KINDS as readonly string[]).includes(q.kind)) {
      params.push(q.kind);
      where.push(`m.kind = $${params.length}`);
    }
    if (q.brand) {
      params.push(assertUuid(q.brand));
      where.push(`m.brand_id = $${params.length}`);
    }
    const rows = (
      await db.query(
        `select m.id, m.title, m.kind, m.tags, m.is_official, m.is_example, m.credit, m.current_version, mv.file_id, f.mime, f.size_bytes, f.original_name, m.created_at, b.name as brand_name,
           (select json_agg(json_build_object('id', p.id, 'ref', p.ref, 'name', p.name)) from media_links ml join products p on p.id = ml.entity_id where ml.asset_id = m.id and ml.entity_type = 'product') as products
         from media_assets m join media_versions mv on mv.asset_id = m.id and mv.version = m.current_version join files f on f.id = mv.file_id left join brands b on b.id = m.brand_id
         where ${where.join(' and ')} order by m.created_at desc limit 300`,
        params,
      )
    ).rows;
    return c.json(rows);
  });

  r.post('/media', async (c) => {
    const p = principal(c);
    requirePerm(p, 'dam.write');
    const d = c.get('deps');
    const { file, fields } = await readUpload(c);
    const kind = z.enum(MEDIA_KINDS).parse(fields.kind || 'photo');
    const linkType = fields.entity_type ? z.enum(LINK_TYPES).parse(fields.entity_type) : null;
    if (linkType && fields.entity_id) await canLink(d.db, p, linkType, fields.entity_id);
    const data = new Uint8Array(await file.arrayBuffer());
    const out = await d.db.tx(async (t) => {
      const f = await storeFile(t, d.files, file.name, data, p.userId, d.antivirus);
      const a = (
        await t.query<{ id: string }>('insert into media_assets (title, kind, tags, brand_id, created_by) values ($1,$2,$3,$4,$5) returning id', [
          (fields.title || file.name).slice(0, 200),
          kind,
          (fields.tags ?? '')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 20),
          fields.brand_id ? assertUuid(fields.brand_id) : null,
          p.userId,
        ])
      ).rows[0];
      await t.query('insert into media_versions (asset_id, version, file_id, created_by) values ($1, 1, $2, $3)', [a.id, f.id, p.userId]);
      let main = false;
      let mainByName = false;
      if (linkType && fields.entity_id) {
        // Photo d'un article : principale si demandée, si l'article n'en a pas, ou si son nom désigne mieux l'article
        // (« 34039$all.jpg » > « 34039.jpg » > autre ; même règle que la V1, shared/photos.ts)
        if (fields.role === 'principale') main = true;
        else if (linkType === 'product' && ['photo', 'packshot', 'detouree'].includes(kind)) {
          const ids = (
            await t.query<{ id: string }>(
              `select unnest(array[p.ref, p.ean, p.tci_ref] || coalesce((select array_agg(ps.supplier_ref) from product_suppliers ps where ps.product_id = p.id), '{}')) as id from products p where p.id = $1`,
              [fields.entity_id],
            )
          ).rows.map((x) => x.id);
          const cur = (
            await t.query<{ original_name: string }>(
              `select f.original_name from media_links l join media_assets m on m.id = l.asset_id join media_versions v on v.asset_id = m.id and v.version = m.current_version join files f on f.id = v.file_id
               where l.entity_type = 'product' and l.entity_id = $1 and l.role = 'principale' limit 1`,
              [fields.entity_id],
            )
          ).rows[0];
          ({ main, byName: mainByName } = becomesMainPhoto({ asked: false, name: file.name, currentMainName: cur ? cur.original_name : null, ids }));
        }
        const role = main ? 'principale' : kind === 'packaging' || kind === 'bat' ? 'packaging' : 'galerie';
        if (role === 'principale') await t.query("update media_links set role = 'galerie' where entity_type = $1 and entity_id = $2 and role = 'principale'", [linkType, fields.entity_id]);
        await t.query('insert into media_links (asset_id, entity_type, entity_id, role) values ($1,$2,$3,$4)', [a.id, linkType, fields.entity_id, role]);
      }
      await audit(t, p, 'media.depot', { type: linkType ?? 'media', id: fields.entity_id || a.id, label: fields.title || file.name }, { media: a.id, type: kind, doublon: f.duplicate, ...(main ? { principale: mainByName ? 'choisie d’après le nom du fichier' : 'oui' } : {}) });
      return { id: a.id, fileId: f.id, duplicate: f.duplicate, main, mainByName };
    });
    return c.json(out, 201);
  });

  // Nouvelle version d'un média (l'ancienne est conservée)
  r.post('/media/:id/versions', async (c) => {
    const p = principal(c);
    requirePerm(p, 'dam.write');
    const d = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Média');
    const params: unknown[] = [id];
    const m = (await d.db.query<{ id: string; current_version: number; title: string }>(`select m.* from media_assets m where m.id = $1 and ${mediaScopeSql(p, params)}`, params)).rows[0];
    if (!m) throw notFound('Média');
    const { file, fields } = await readUpload(c);
    const data = new Uint8Array(await file.arrayBuffer());
    const out = await d.db.tx(async (t) => {
      const f = await storeFile(t, d.files, file.name, data, p.userId, d.antivirus);
      const v = m.current_version + 1;
      await t.query('insert into media_versions (asset_id, version, file_id, note, created_by) values ($1,$2,$3,$4,$5)', [m.id, v, f.id, fields.note?.slice(0, 500) ?? null, p.userId]);
      await t.query('update media_assets set current_version = $2 where id = $1', [m.id, v]);
      await audit(t, p, 'media.nouvelle_version', { type: 'media', id: m.id, label: m.title }, { version: v });
      return { version: v };
    });
    return c.json(out, 201);
  });

  r.get('/media/:id/versions', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Média');
    const params: unknown[] = [id];
    if (!(await db.query(`select 1 from media_assets m where m.id = $1 and ${mediaScopeSql(p, params)}`, params)).rows.length) throw notFound('Média');
    return c.json(
      (await db.query('select v.version, v.file_id, v.note, v.created_at, u.display_name as author, f.original_name, f.size_bytes from media_versions v join files f on f.id = v.file_id left join users u on u.id = v.created_by where v.asset_id = $1 order by v.version desc', [id])).rows,
    );
  });

  r.patch('/media/:id', async (c) => {
    const p = principal(c);
    requirePerm(p, 'dam.write');
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Média');
    const b = z.object({ title: z.string().max(200), tags: z.array(z.string().max(40)).max(20), is_official: z.boolean(), status: z.enum(['actif', 'archive', 'corbeille']), usage_rights: z.string().max(500).nullable(), rights_expires_on: z.string().nullable() }).partial().parse(await c.req.json());
    const params: unknown[] = [id];
    const before = (await db.query<Record<string, unknown>>(`select m.* from media_assets m where m.id = $1 and ${mediaScopeSql(p, params)}`, params)).rows[0];
    if (!before) throw notFound('Média');
    const f = Object.keys(b);
    if (!f.length) throw badRequest('Aucune modification.');
    await db.query(`update media_assets set ${f.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [id, ...f.map((k) => (b as Record<string, unknown>)[k])]);
    await audit(db, p, 'media.modification', { type: 'media', id, label: before.title as string }, b);
    return c.json({ ok: true });
  });

  // Associer un média existant à d'autres articles (sans dupliquer le fichier)
  r.post('/media/:id/links', async (c) => {
    const p = principal(c);
    requirePerm(p, 'dam.write');
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Média');
    const b = z.object({ entity_type: z.enum(LINK_TYPES), entity_id: z.string().uuid(), role: z.enum(['principale', 'galerie', 'packaging', 'production', 'qualite', 'autre']).default('galerie') }).parse(await c.req.json());
    await canLink(db, p, b.entity_type, b.entity_id);
    if (b.role === 'principale') await db.query("update media_links set role = 'galerie' where entity_type = $1 and entity_id = $2 and role = 'principale'", [b.entity_type, b.entity_id]);
    await db.query('insert into media_links (asset_id, entity_type, entity_id, role) values ($1,$2,$3,$4) on conflict (asset_id, entity_type, entity_id) do update set role = excluded.role', [id, b.entity_type, b.entity_id, b.role]);
    await audit(db, p, 'media.association', { type: b.entity_type, id: b.entity_id }, { media: id, role: b.role });
    return c.json({ ok: true });
  });

  // ================= GED =================
  r.get('/document-types', async (c) => {
    principal(c);
    return c.json((await c.get('deps').db.query('select code, label, family, confidentiality, expires from document_types order by family, label')).rows);
  });

  r.get('/documents', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const q = c.req.query();
    const params: unknown[] = [];
    const where = [documentScopeSql(p, params)];
    if (q.trash === '1') {
      requirePerm(p, 'ged.delete');
      where[0] = where[0].replace('d.deleted_at is null', 'd.deleted_at is not null');
    }
    if (q.q) {
      params.push(`%${q.q.toLowerCase()}%`);
      where.push(`(lower(d.title) like $${params.length} or lower(coalesce(f.ocr_text, '')) like $${params.length} or exists (select 1 from unnest(d.tags) t where lower(t) like $${params.length}))`);
    }
    if (q.type) {
      params.push(q.type);
      where.push(`d.type_code = $${params.length}`);
    }
    if (q.family) {
      params.push(q.family);
      where.push(`t.family = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      where.push(`d.status = $${params.length}`);
    }
    if (q.expiring === '1') where.push("d.expires_on is not null and d.expires_on <= current_date + 60");
    if (q.entity_type && q.entity_id) {
      params.push(q.entity_type, assertUuid(q.entity_id));
      where.push(`exists (select 1 from document_links l where l.document_id = d.id and l.entity_type = $${params.length - 1} and l.entity_id = $${params.length})`);
    }
    const rows = (
      await db.query(
        `select d.id, d.title, d.type_code, t.label as type_label, t.family, d.status, d.confidentiality, d.current_version, d.expires_on::text, d.doc_date::text, d.tags, d.is_example, d.updated_at, d.deleted_at,
           dv.file_id, f.mime, f.original_name, f.size_bytes, f.scan_status, s.name as supplier_name,
           (select json_agg(json_build_object('type', l.entity_type, 'id', l.entity_id)) from document_links l where l.document_id = d.id) as links
         from documents d join document_types t on t.code = d.type_code
         join document_versions dv on dv.document_id = d.id and dv.version = d.current_version join files f on f.id = dv.file_id
         left join suppliers s on s.id = d.supplier_id
         where ${where.join(' and ')} order by d.updated_at desc limit 300`,
        params,
      )
    ).rows;
    return c.json(rows);
  });

  r.get('/documents/:id', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const d = await visibleDocument(db, p, c.req.param('id'));
    const versions = (
      await db.query('select v.version, v.file_id, v.note, v.locked, v.created_at, u.display_name as author, f.original_name, f.size_bytes, f.mime, f.scan_status from document_versions v join files f on f.id = v.file_id left join users u on u.id = v.created_by where v.document_id = $1 order by v.version desc', [d.id])
    ).rows;
    const links = (
      await db.query(
        `select l.entity_type, l.entity_id, coalesce(p.ref || ' ' || p.name, o.code, ct.code, s.name, dp.code) as label
         from document_links l left join products p on l.entity_type = 'product' and p.id = l.entity_id left join purchase_orders o on l.entity_type = 'order' and o.id = l.entity_id
         left join containers ct on l.entity_type = 'container' and ct.id = l.entity_id left join suppliers s on l.entity_type = 'supplier' and s.id = l.entity_id
         left join design_projects dp on l.entity_type = 'design_project' and dp.id = l.entity_id where l.document_id = $1`,
        [d.id],
      )
    ).rows;
    const validations = p.external
      ? []
      : (
          await db.query(
            `select v.id, v.circuit_code, v.status, v.current_step, v.entity_version, v.created_at, c.steps,
               (select json_agg(json_build_object('step', x.step, 'decision', x.decision, 'comment', x.comment, 'by', u.display_name, 'at', x.decided_at) order by x.decided_at) from validation_decisions x join users u on u.id = x.decided_by where x.request_id = v.id) as decisions
             from validation_requests v join validation_circuits c on c.code = v.circuit_code where v.entity_type = 'document' and v.entity_id = $1 order by v.created_at desc`,
            [d.id],
          )
        ).rows;
    return c.json({ ...d, extracted: p.external ? undefined : d.extracted, versions, links, validations });
  });

  r.post('/documents', async (c) => {
    const p = principal(c);
    const d = c.get('deps');
    if (!p.external) requirePerm(p, 'ged.write');
    else if (!p.perms.has('portail.fournisseur') && !p.perms.has('portail.transitaire') && !p.perms.has('portail.labo')) throw forbidden();
    const { file, fields } = await readUpload(c);
    const type = (await d.db.query<{ code: string; confidentiality: string; family: string }>('select code, confidentiality, family from document_types where code = $1', [fields.type_code || 'autre'])).rows[0];
    if (!type) throw badRequest('Type de document inconnu.');
    if (p.external && ['finance', 'juridique'].includes(type.confidentiality) && type.code !== 'facture' && type.code !== 'facture_transport') throw forbidden('Type de document réservé.');
    let links: { entity_type: string; entity_id: string }[] = [];
    try {
      links = z.array(z.object({ entity_type: z.enum(LINK_TYPES), entity_id: z.string().uuid() })).max(50).parse(JSON.parse(fields.links || '[]'));
    } catch {
      throw badRequest('Associations invalides.');
    }
    for (const l of links) await canLink(d.db, p, l.entity_type, l.entity_id);
    const expires = fields.expires_on && /^\d{4}-\d{2}-\d{2}$/.test(fields.expires_on) ? fields.expires_on : null;
    const data = new Uint8Array(await file.arrayBuffer());
    const out = await d.db.tx(async (t) => {
      const f = await storeFile(t, d.files, file.name, data, p.userId, d.antivirus);
      // Doublon : même contenu déjà classé
      const dup = (await t.query<{ id: string; title: string }>('select d.id, d.title from document_versions v join documents d on d.id = v.document_id join files f on f.id = v.file_id where f.sha256 = $1 and d.deleted_at is null limit 1', [f.sha256])).rows[0];
      const confidentiality = p.external ? (type.confidentiality === 'finance' ? 'finance' : 'partenaire') : (fields.confidentiality as string) || type.confidentiality;
      if (!['interne', 'finance', 'juridique', 'partenaire'].includes(confidentiality)) throw badRequest('Confidentialité inconnue.');
      if (!p.external && confidentiality === 'finance' && !can(p, 'ged.read.finance')) throw forbidden('Vous ne pouvez pas classer un document en confidentialité Finance.');
      if (!p.external && confidentiality === 'juridique' && !can(p, 'ged.read.juridique')) throw forbidden('Vous ne pouvez pas classer un document en confidentialité Juridique.');
      const doc = (
        await t.query<{ id: string }>(
          'insert into documents (title, type_code, confidentiality, expires_on, doc_date, tags, owner_org_id, supplier_id, forwarder_id, created_by, status) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id',
          [
            (fields.title || file.name).slice(0, 200),
            type.code,
            confidentiality,
            expires,
            fields.doc_date && /^\d{4}-\d{2}-\d{2}$/.test(fields.doc_date) ? fields.doc_date : null,
            (fields.tags ?? '')
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean)
              .slice(0, 20),
            p.orgId,
            p.supplierId ?? (fields.supplier_id ? assertUuid(fields.supplier_id) : null),
            p.forwarderId ?? null,
            p.userId,
            p.external ? 'en_validation' : 'brouillon',
          ],
        )
      ).rows[0];
      await t.query('insert into document_versions (document_id, version, file_id, created_by) values ($1, 1, $2, $3)', [doc.id, f.id, p.userId]);
      for (const l of links) await t.query('insert into document_links (document_id, entity_type, entity_id) values ($1,$2,$3) on conflict do nothing', [doc.id, l.entity_type, l.entity_id]);
      await audit(t, p, 'document.depot', { type: 'document', id: doc.id, label: fields.title || file.name }, { type: type.code, associations: links.length, doublon_de: dup?.id ?? null });
      if (p.external) {
        const order = links.find((l) => l.entity_type === 'order');
        const buyer = order ? (await t.query<{ buyer_id: string | null }>('select buyer_id from purchase_orders where id = $1', [order.entity_id])).rows[0]?.buyer_id : null;
        await emit(t, 'document.supplier_uploaded', { entityType: 'document', entityId: doc.id, label: `${fields.title || file.name} (${p.orgName})`, buyerId: buyer }, p);
      }
      return { id: doc.id, duplicateOf: dup ?? null };
    });
    return c.json(out, 201);
  });

  r.post('/documents/:id/versions', async (c) => {
    const p = principal(c);
    const d = c.get('deps');
    const doc = await visibleDocument(d.db, p, c.req.param('id'));
    if (!p.external) requirePerm(p, 'ged.write');
    else if (doc.owner_org_id !== p.orgId) throw forbidden('Vous ne pouvez déposer une version que sur vos propres documents.');
    const { file, fields } = await readUpload(c);
    const data = new Uint8Array(await file.arrayBuffer());
    const out = await d.db.tx(async (t) => {
      const f = await storeFile(t, d.files, file.name, data, p.userId, d.antivirus);
      const v = (doc.current_version as number) + 1;
      await t.query('insert into document_versions (document_id, version, file_id, note, created_by) values ($1,$2,$3,$4,$5)', [doc.id, v, f.id, fields.note?.slice(0, 500) ?? null, p.userId]);
      // Une nouvelle version repart en brouillon : l'ancienne version validée reste figée et consultable
      await t.query("update documents set current_version = $2, status = case when status in ('valide','refuse') then 'brouillon' else status end where id = $1", [doc.id, v]);
      await audit(t, p, 'document.nouvelle_version', { type: 'document', id: doc.id as string, label: doc.title as string }, { version: v });
      return { version: v };
    });
    return c.json(out, 201);
  });

  // Lancer le circuit de validation (ex. BAT : marketing → juridique → acheteur)
  r.post('/documents/:id/submit', async (c) => {
    const p = principal(c);
    requirePerm(p, 'ged.write');
    const { db } = c.get('deps');
    const doc = await visibleDocument(db, p, c.req.param('id'));
    const circuit = (await db.query<{ circuit_code: string | null }>('select circuit_code from document_types where code = $1', [doc.type_code])).rows[0]?.circuit_code ?? 'conformite';
    if ((await db.query("select 1 from validation_requests where entity_type = 'document' and entity_id = $1 and status = 'en_cours'", [doc.id])).rows.length) throw conflict('Une validation est déjà en cours pour ce document.');
    const v = await db.tx(async (t) => {
      const req = (await t.query<{ id: string }>("insert into validation_requests (circuit_code, entity_type, entity_id, entity_version, created_by) values ($1, 'document', $2, $3, $4) returning id", [circuit, doc.id, doc.current_version, p.userId])).rows[0];
      await t.query("update documents set status = 'en_validation' where id = $1", [doc.id]);
      const steps = (await t.query<{ steps: { step: number; label: string; roles: string[] }[] }>('select steps from validation_circuits where code = $1', [circuit])).rows[0].steps;
      const who = (await Promise.all(steps[0].roles.map((r) => usersWithRole(t, r)))).flat();
      await notifyUsers(t, who, { kind: 'validation', title: `À valider : ${doc.title}`, body: steps[0].label, entityType: 'document', entityId: doc.id as string, link: `/documents?d=${doc.id}`, dedupe: `val:${req.id}:1` });
      await audit(t, p, 'document.soumis_validation', { type: 'document', id: doc.id as string, label: doc.title as string }, { circuit, version: doc.current_version });
      return req.id;
    });
    return c.json({ id: v }, 201);
  });

  r.post('/validations/:id/decide', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Validation');
    const b = z.object({ decision: z.enum(['approuve', 'refuse', 'correction']), comment: z.string().max(2000).optional() }).parse(await c.req.json());
    if (b.decision !== 'approuve' && !b.comment?.trim()) throw badRequest('Indiquez le motif du refus ou de la correction demandée.');
    const v = (await db.query<{ id: string; circuit_code: string; entity_type: string; entity_id: string; entity_version: number; status: string; current_step: number; created_by: string }>('select * from validation_requests where id = $1', [id])).rows[0];
    if (!v || v.status !== 'en_cours') throw notFound('Validation en cours');
    const steps = (await db.query<{ steps: { step: number; label: string; roles: string[] }[] }>('select steps from validation_circuits where code = $1', [v.circuit_code])).rows[0].steps;
    const step = steps.find((s) => s.step === v.current_step)!;
    if (!step.roles.some((r) => p.roles.includes(r))) throw forbidden(`Cette étape (« ${step.label} ») revient à : ${step.roles.join(', ')}.`);
    if (v.entity_type === 'document') await visibleDocument(db, p, v.entity_id);
    const out = await db.tx(async (t) => {
      await t.query('insert into validation_decisions (request_id, step, decision, comment, decided_by) values ($1,$2,$3,$4,$5)', [id, v.current_step, b.decision, b.comment ?? null, p.userId]);
      const last = v.current_step >= steps.length;
      let status = 'en_cours';
      if (b.decision !== 'approuve') status = b.decision === 'refuse' ? 'refuse' : 'correction';
      else if (last) status = 'approuve';
      if (status === 'en_cours') {
        await t.query('update validation_requests set current_step = current_step + 1 where id = $1', [id]);
        const next = steps.find((s) => s.step === v.current_step + 1)!;
        const who = (await Promise.all(next.roles.map((r) => usersWithRole(t, r)))).flat();
        await notifyUsers(t, who, { kind: 'validation', title: 'Validation à faire', body: next.label, entityType: v.entity_type, entityId: v.entity_id, link: `/documents?d=${v.entity_id}`, dedupe: `val:${id}:${next.step}` });
      } else {
        await t.query('update validation_requests set status = $2, closed_at = now() where id = $1', [id, status]);
        if (v.entity_type === 'document') {
          await t.query('update documents set status = $2 where id = $1', [v.entity_id, status === 'approuve' ? 'valide' : status === 'refuse' ? 'refuse' : 'brouillon']);
          // Version approuvée figée : plus aucune modification possible
          if (status === 'approuve') await t.query('update document_versions set locked = true where document_id = $1 and version = $2', [v.entity_id, v.entity_version]);
        }
        // Le demandeur peut être un partenaire (document déposé depuis le portail) : lien vers son portail
        const creatorExternal = (await t.query<{ kind: string }>('select o.kind from users u join organizations o on o.id = u.org_id where u.id = $1', [v.created_by])).rows[0]?.kind !== 'jonas';
        await notifyUsers(t, [v.created_by], { kind: 'validation', title: status === 'approuve' ? 'Document validé' : status === 'refuse' ? 'Document refusé' : 'Correction demandée', body: b.comment, entityType: v.entity_type, entityId: v.entity_id, link: creatorExternal ? '/portail/documents' : `/documents?d=${v.entity_id}`, dedupe: `valfin:${id}` });
      }
      // BAT relié à un projet design : le projet suit la décision (validé, à corriger) et le circuit avance
      if (v.entity_type === 'document') await syncDesignFromValidation(t, v.entity_id, status, v.current_step, p);
      await audit(t, p, `validation.${b.decision}`, { type: v.entity_type, id: v.entity_id }, { etape: step.label, commentaire: b.comment ?? null, version: v.entity_version });
      return { status, step: v.current_step };
    });
    return c.json(out);
  });

  r.delete('/documents/:id', async (c) => {
    const p = principal(c);
    requirePerm(p, 'ged.delete');
    const { db } = c.get('deps');
    const doc = await visibleDocument(db, p, c.req.param('id'));
    if (doc.status === 'valide') throw conflict('Document validé : archivez-le plutôt que de le supprimer.');
    await db.query('update documents set deleted_at = now(), deleted_by = $2 where id = $1', [doc.id, p.userId]);
    await audit(db, p, 'document.corbeille', { type: 'document', id: doc.id as string, label: doc.title as string });
    return c.json({ ok: true });
  });

  r.post('/documents/:id/restore', async (c) => {
    const p = principal(c);
    requirePerm(p, 'ged.delete');
    const { db } = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Document');
    const res = await db.query<{ title: string }>('update documents set deleted_at = null, deleted_by = null where id = $1 and deleted_at is not null returning title', [id]);
    if (!res.rows[0]) throw notFound('Document dans la corbeille');
    await audit(db, p, 'document.restauration', { type: 'document', id, label: res.rows[0].title });
    return c.json({ ok: true });
  });

  // ================= Fichiers : accès contrôlé et journalisé =================
  r.get('/files/:id', async (c) => {
    const p = principal(c);
    const d = c.get('deps');
    const id = assertUuid(c.req.param('id'), 'Fichier');
    const dp: unknown[] = [id];
    const viaDoc = (await d.db.query<{ document_id: string }>(`select v.document_id from document_versions v join documents d on d.id = v.document_id where v.file_id = $1 and ${documentScopeSql(p, dp)} limit 1`, dp)).rows[0];
    const mp: unknown[] = [id];
    const viaMedia = viaDoc ? null : (await d.db.query<{ asset_id: string }>(`select v.asset_id from media_versions v join media_assets m on m.id = v.asset_id where v.file_id = $1 and ${mediaScopeSql(p, mp)} limit 1`, mp)).rows[0];
    if (!viaDoc && !viaMedia) throw notFound('Fichier');
    const f = (await d.db.query<{ storage_key: string; mime: string; original_name: string; scan_status: string; created_by: string | null }>('select storage_key, mime, original_name, scan_status, created_by from files where id = $1', [id])).rows[0];
    if (f.scan_status === 'infecte') throw forbidden("Fichier bloqué par l'antivirus (en quarantaine).");
    // Antivirus actif : un fichier pas encore analysé n'est diffusé qu'à la personne qui l'a déposé
    if (f.scan_status === 'en_attente' && f.created_by !== p.userId) throw new HttpError(409, 'analyse_en_cours', 'Analyse antivirus en cours : réessayez dans un instant.');
    const data = await d.files.get(f.storage_key);
    if (!data) throw notFound('Contenu du fichier');
    const download = c.req.query('download') === '1' || !INLINE_MIME.has(f.mime);
    await d.db.query('insert into document_access_log (user_id, document_id, file_id, action, ip) values ($1,$2,$3,$4,$5)', [p.userId, viaDoc?.document_id ?? null, id, download ? 'telechargement' : 'apercu', p.ip ?? null]);
    const name = f.original_name.replace(/[^\w.\- ()À-ÿ]/g, '_');
    return new Response(data as BodyInit, {
      headers: {
        'Content-Type': f.mime,
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
        'Cache-Control': 'private, max-age=300',
      },
    });
  });

  return r;
}
