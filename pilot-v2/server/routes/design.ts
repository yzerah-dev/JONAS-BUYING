/**
 * Espace designers : projets packaging / carton / display, dépôt de BAT (versions), circuit de validation
 * (marketing → juridique / réglementaire → acheteur), transmission au fournisseur, BAT usine.
 * Statuts : À créer → En cours → À corriger → À valider → Validé → Transmis au fournisseur → BAT usine validé.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { principal, type AppEnv } from '../app';
import { assertUuid, audit, badRequest, can, conflict, forbidden, isSupplierSide, notFound, requirePerm, type Principal } from '../core';
import type { Db } from '../db';
import { storeFile } from '../files';
import { emit, notifyUsers, usersWithRole } from '../workflow';
import { visibleProduct } from './products';

/** Transmettre un BAT validé au fournisseur : achats, direction, pilote (V1 : renvoi du pack réservé au Pilote et aux circuits pack) */
const TRANSMIT_ROLES = ['acheteur', 'direction_achats', 'direction_generale', 'direction', 'pilote'];
const canTransmit = (p: { external: boolean; roles: string[] }) => !p.external && p.roles.some((r) => TRANSMIT_ROLES.includes(r));

export const DESIGN_STATUS_LABEL: Record<string, string> = {
  a_creer: 'À créer',
  en_cours: 'En cours',
  a_corriger: 'À corriger',
  a_valider: 'À valider',
  valide: 'Validé',
  transmis_fournisseur: 'Transmis au fournisseur',
  bat_usine_valide: 'BAT usine validé',
};

export async function visibleProject(db: Db, p: Principal, id: string) {
  assertUuid(id, 'Projet design');
  const dp = (await db.query<Record<string, unknown>>('select * from design_projects where id = $1', [id])).rows[0];
  if (!dp) throw notFound('Projet design');
  if (p.external) {
    if (!isSupplierSide(p) || !['transmis_fournisseur', 'bat_usine_valide'].includes(dp.status as string)) throw notFound('Projet design');
  } else if (!can(p, 'design.read')) throw forbidden();
  await visibleProduct(db, p, dp.product_id as string);
  return dp;
}

/** Après une décision sur un BAT : le projet suit (validé, à corriger) et le workflow avance */
export async function syncDesignFromValidation(t: Db, documentId: string, status: string, step: number, actor: Principal) {
  const dp = (
    await t.query<{ id: string; code: string; designer_id: string | null; product_id: string; title: string }>(
      "select dp.id, dp.code, dp.designer_id, dp.product_id, dp.title from document_links l join design_projects dp on dp.id = l.entity_id where l.document_id = $1 and l.entity_type = 'design_project'",
      [documentId],
    )
  ).rows[0];
  if (!dp) return;
  const doc = (await t.query<{ current_version: number }>('select current_version from documents where id = $1', [documentId])).rows[0];
  if (status === 'approuve') {
    await t.query("update design_projects set status = 'valide', approved_version = $2 where id = $1", [dp.id, doc.current_version]);
  } else if (status === 'correction' || status === 'refuse') {
    await t.query("update design_projects set status = 'a_corriger' where id = $1", [dp.id]);
    await emit(t, 'design.correction', { entityType: 'design_project', entityId: dp.id, label: `${dp.code} ${dp.title}`, designerId: dp.designer_id }, actor);
  } else if (status === 'en_cours' && step === 1) {
    await emit(t, 'design.marketing_ok', { entityType: 'design_project', entityId: dp.id, label: `${dp.code} ${dp.title}` }, actor);
  }
}

export function designRoutes() {
  const r = new Hono<AppEnv>();

  r.get('/design/projects', async (c) => {
    const p = principal(c);
    requirePerm(p, 'design.read');
    const { db } = c.get('deps');
    const q = c.req.query();
    const params: unknown[] = [];
    const where = ['true'];
    if (q.mine === '1') {
      params.push(p.userId);
      where.push(`dp.designer_id = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status.split(','));
      where.push(`dp.status = any($${params.length}::text[])`);
    }
    const rows = (
      await db.query(
        `select dp.id, dp.code, dp.kind, dp.title, dp.status, dp.due_on::text, dp.updated_at, dp.approved_version, dp.is_demo,
           pr.id as product_id, pr.ref, pr.name as product_name, b.name as brand_name, b.color as brand_color, u.display_name as designer_name, u.avatar_color,
           (select mv.file_id from media_links ml join media_assets ma on ma.id = ml.asset_id join media_versions mv on mv.asset_id = ma.id and mv.version = ma.current_version where ml.entity_type = 'product' and ml.entity_id = pr.id order by (ml.role = 'principale') desc limit 1) as photo_file_id,
           (select d.current_version from document_links l join documents d on d.id = l.document_id where l.entity_type = 'design_project' and l.entity_id = dp.id and d.type_code = 'bat' and d.deleted_at is null order by d.created_at desc limit 1) as bat_version,
           (select count(*)::int from comments cm where cm.entity_type = 'design_project' and cm.entity_id = dp.id) as comments
         from design_projects dp join products pr on pr.id = dp.product_id left join brands b on b.id = pr.brand_id left join users u on u.id = dp.designer_id
         where ${where.join(' and ')} order by dp.due_on nulls last, dp.updated_at desc limit 500`,
        params,
      )
    ).rows;
    return c.json(rows.map((x) => ({ ...(x as Record<string, unknown>), status_label: DESIGN_STATUS_LABEL[(x as { status: string }).status] })));
  });

  r.get('/design/projects/:id', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const dp = await visibleProject(db, p, c.req.param('id'));
    const product = (
      await db.query(
        `select pr.id, pr.ref, pr.ean, pr.name, pr.description_fr, pr.material, pr.color, pr.pantone, b.id as brand_id, b.name as brand_name, b.color as brand_color, b.pantones, b.fonts,
           classification_labels(pr.classification_id) as class_labels
         from products pr left join brands b on b.id = pr.brand_id where pr.id = $1`,
        [dp.product_id],
      )
    ).rows[0] as Record<string, unknown>;
    // La palette est l'affaire de l'entrepôt JONAS : elle n'est ni demandée ni montrée au fournisseur
    const packaging = (await db.query(`select level, length_cm, width_cm, height_cm, units_per, gross_kg, barcode from packaging_levels where product_id = $1${p.external ? " and level <> 'palette'" : ''}`, [dp.product_id])).rows;
    const bat = (
      await db.query<{ id: string; current_version: number; status: string }>(
        "select d.id, d.title, d.current_version, d.status from document_links l join documents d on d.id = l.document_id where l.entity_type = 'design_project' and l.entity_id = $1 and d.type_code = 'bat' and d.deleted_at is null order by d.created_at desc limit 1",
        [dp.id],
      )
    ).rows[0];
    const versions = bat
      ? (await db.query('select v.version, v.file_id, v.note, v.locked, v.created_at, u.display_name as author, f.mime, f.original_name from document_versions v join files f on f.id = v.file_id left join users u on u.id = v.created_by where v.document_id = $1 order by v.version desc', [bat.id])).rows
      : [];
    const validation = bat
      ? (
          await db.query(
            `select v.id, v.status, v.current_step, v.entity_version, c.steps,
               (select json_agg(json_build_object('step', x.step, 'decision', x.decision, 'comment', x.comment, 'by', u.display_name, 'at', x.decided_at) order by x.decided_at) from validation_decisions x join users u on u.id = x.decided_by where x.request_id = v.id) as decisions
             from validation_requests v join validation_circuits c on c.code = v.circuit_code where v.entity_type = 'document' and v.entity_id = $1 order by v.created_at desc limit 1`,
            [bat.id],
          )
        ).rows[0] ?? null
      : null;
    const charte = product.brand_id
      ? (
          await db.query(
            "select m.id, m.title, m.kind, mv.file_id, f.mime from media_assets m join media_versions mv on mv.asset_id = m.id and mv.version = m.current_version join files f on f.id = mv.file_id where m.brand_id = $1 and m.kind in ('charte','logo','gabarit','plan_decoupe') and m.status = 'actif' order by m.kind",
            [product.brand_id],
          )
        ).rows
      : [];
    const comments = (
      await db.query(
        `select cm.id, cm.body, cm.created_at, cm.visibility, u.display_name as author, u.avatar_color from comments cm join users u on u.id = cm.author_id
         where cm.entity_type = 'design_project' and cm.entity_id = $1 ${p.external ? "and cm.visibility = 'partenaire'" : ''} order by cm.created_at`,
        [dp.id],
      )
    ).rows;
    const checks = [
      { label: 'EAN valide sur la fiche', ok: !!product.ean },
      { label: 'Dimensions du carton', ok: packaging.some((l) => (l as { level: string; length_cm: unknown }).level === 'master' && (l as { length_cm: unknown }).length_cm) },
      { label: 'Charte de la marque disponible', ok: charte.length > 0 },
      { label: 'Description française', ok: !!product.description_fr },
    ];
    const canValidate = !!validation && (validation as { status: string }).status === 'en_cours' && ((validation as { steps: { step: number; roles: string[] }[]; current_step: number }).steps.find((s) => s.step === (validation as { current_step: number }).current_step)?.roles.some((r) => p.roles.includes(r)) ?? false);
    return c.json({
      project: { ...dp, status_label: DESIGN_STATUS_LABEL[dp.status as string] },
      product,
      packaging,
      bat: bat ?? null,
      versions,
      validation,
      charte,
      comments,
      checks,
      perms: { work: can(p, 'design.write') && !p.external, validate: canValidate, transmit: canTransmit(p), supplierConfirm: isSupplierSide(p) && dp.status === 'transmis_fournisseur' },
    });
  });

  r.post('/design/projects', async (c) => {
    const p = principal(c);
    if (!can(p, 'design.write') && !can(p, 'pim.write')) throw forbidden();
    const { db } = c.get('deps');
    const b = z.object({ product_id: z.string().uuid(), kind: z.enum(['packaging', 'carton', 'display', 'shipping_mark', 'notice', 'autre']).default('packaging'), title: z.string().min(2).max(200), due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), designer_id: z.string().uuid().optional(), brief: z.string().max(8000).optional() }).parse(await c.req.json());
    const prod = await visibleProduct(db, p, b.product_id);
    const n = (await db.query<{ n: number }>('select count(*)::int + 1 as n from design_projects')).rows[0].n;
    const code = `DES-${new Date().getFullYear()}-${String(n).padStart(4, '0')}`;
    const designer = b.designer_id ?? (prod.designer_id as string | null) ?? (p.roles.includes('designer') ? p.userId : null);
    const row = (await db.query<{ id: string }>('insert into design_projects (code, product_id, kind, title, due_on, designer_id, brief, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', [code, prod.id, b.kind, b.title, b.due_on ?? null, designer, b.brief ?? null, p.userId])).rows[0];
    await audit(db, p, 'design.creation', { type: 'design_project', id: row.id, label: `${code} ${b.title}` });
    if (designer && designer !== p.userId) await notifyUsers(db, [designer], { kind: 'design', title: `Nouveau projet : ${b.title}`, entityType: 'design_project', entityId: row.id, link: `/design/${row.id}` });
    return c.json({ id: row.id, code }, 201);
  });

  // Dépôt d'une version de BAT (nouvelle version : l'ancienne reste consultable)
  r.post('/design/projects/:id/bat', async (c) => {
    const p = principal(c);
    requirePerm(p, 'design.write');
    const d = c.get('deps');
    const dp = await visibleProject(d.db, p, c.req.param('id'));
    if (['transmis_fournisseur', 'bat_usine_valide'].includes(dp.status as string)) throw conflict('BAT déjà transmis au fournisseur : créez un nouveau projet (révision) pour le modifier.');
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) throw badRequest('Aucun fichier reçu.');
    const note = typeof body.note === 'string' ? body.note.slice(0, 500) : null;
    const data = new Uint8Array(await file.arrayBuffer());
    const out = await d.db.tx(async (t) => {
      const f = await storeFile(t, d.files, file.name, data, p.userId, d.antivirus);
      let bat = (await t.query<{ id: string; current_version: number }>("select d.id, d.current_version from document_links l join documents d on d.id = l.document_id where l.entity_type = 'design_project' and l.entity_id = $1 and d.type_code = 'bat' and d.deleted_at is null order by d.created_at desc limit 1", [dp.id])).rows[0];
      let version = 1;
      if (!bat) {
        bat = (await t.query<{ id: string; current_version: number }>("insert into documents (title, type_code, confidentiality, owner_org_id, created_by) values ($1, 'bat', 'interne', $2, $3) returning id, current_version", [`BAT ${dp.code} — ${dp.title}`, p.orgId, p.userId])).rows[0];
        await t.query('insert into document_versions (document_id, version, file_id, note, created_by) values ($1, 1, $2, $3, $4)', [bat.id, f.id, note, p.userId]);
        await t.query("insert into document_links (document_id, entity_type, entity_id) values ($1, 'design_project', $2), ($1, 'product', $3)", [bat.id, dp.id, dp.product_id]);
      } else {
        version = bat.current_version + 1;
        await t.query("update validation_requests set status = 'annule', closed_at = now() where entity_type = 'document' and entity_id = $1 and status = 'en_cours'", [bat.id]);
        await t.query('insert into document_versions (document_id, version, file_id, note, created_by) values ($1,$2,$3,$4,$5)', [bat.id, version, f.id, note, p.userId]);
        await t.query("update documents set current_version = $2, status = 'brouillon' where id = $1", [bat.id, version]);
      }
      if (['a_creer', 'a_corriger'].includes(dp.status as string)) await t.query("update design_projects set status = 'en_cours' where id = $1", [dp.id]);
      await audit(t, p, 'design.bat_depose', { type: 'design_project', id: dp.id as string, label: `${dp.code} ${dp.title}` }, { version });
      return { documentId: bat.id, version };
    });
    return c.json(out, 201);
  });

  // Soumettre le BAT à validation (marketing → juridique → acheteur)
  r.post('/design/projects/:id/submit', async (c) => {
    const p = principal(c);
    requirePerm(p, 'design.write');
    const { db } = c.get('deps');
    const dp = await visibleProject(db, p, c.req.param('id'));
    if (!['en_cours', 'a_corriger'].includes(dp.status as string)) throw conflict(`Projet « ${DESIGN_STATUS_LABEL[dp.status as string]} » : rien à soumettre.`);
    const bat = (await db.query<{ id: string; current_version: number; title: string }>("select d.id, d.current_version, d.title from document_links l join documents d on d.id = l.document_id where l.entity_type = 'design_project' and l.entity_id = $1 and d.type_code = 'bat' and d.deleted_at is null order by d.created_at desc limit 1", [dp.id])).rows[0];
    if (!bat) throw badRequest('Déposez d’abord le fichier du BAT.');
    await db.tx(async (t) => {
      await t.query("update design_projects set status = 'a_valider' where id = $1", [dp.id]);
      await t.query("update documents set status = 'en_validation' where id = $1", [bat.id]);
      await t.query("insert into validation_requests (circuit_code, entity_type, entity_id, entity_version, created_by) values ('bat', 'document', $1, $2, $3)", [bat.id, bat.current_version, p.userId]);
      await emit(t, 'design.submitted', { entityType: 'design_project', entityId: dp.id as string, label: `${dp.code} ${dp.title}` }, p);
      await audit(t, p, 'design.soumis', { type: 'design_project', id: dp.id as string, label: `${dp.code} ${dp.title}` }, { version: bat.current_version });
    });
    return c.json({ ok: true });
  });

  // Transmission au fournisseur (BAT final validé) puis confirmation du BAT usine
  r.post('/design/projects/:id/transmit', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const dp = await visibleProject(db, p, c.req.param('id'));
    if (!canTransmit(p)) throw forbidden('Transmission réservée aux acheteurs, à la direction et au pilote.');
    if (dp.status !== 'valide') throw conflict('Seul un BAT validé peut être transmis au fournisseur.');
    await db.tx(async (t) => {
      await t.query("update design_projects set status = 'transmis_fournisseur' where id = $1", [dp.id]);
      // La version officielle devient visible du fournisseur concerné (et d'elle seule)
      const bat = (await t.query<{ id: string }>("select d.id from document_links l join documents d on d.id = l.document_id where l.entity_type = 'design_project' and l.entity_id = $1 and d.type_code = 'bat' and d.deleted_at is null order by d.created_at desc limit 1", [dp.id])).rows[0];
      const sup = (await t.query<{ supplier_id: string }>('select supplier_id from product_suppliers where product_id = $1 order by is_main desc limit 1', [dp.product_id])).rows[0];
      if (bat) await t.query("update documents set confidentiality = 'partenaire', supplier_id = coalesce(supplier_id, $2) where id = $1", [bat.id, sup?.supplier_id ?? null]);
      if (sup) {
        const who = (await t.query<{ id: string }>("select u.id from users u join organizations o on o.id = u.org_id where o.supplier_id = $1 and u.is_active", [sup.supplier_id])).rows.map((x) => x.id);
        await notifyUsers(t, who, { kind: 'bat', title: `BAT officiel à appliquer : ${dp.title}`, entityType: 'design_project', entityId: dp.id as string, link: `/portail/bat/${dp.id}`, dedupe: `bat:${dp.id}` });
      }
      await audit(t, p, 'design.transmis_fournisseur', { type: 'design_project', id: dp.id as string, label: `${dp.code} ${dp.title}` });
    });
    return c.json({ ok: true });
  });

  r.post('/design/projects/:id/factory-ok', async (c) => {
    const p = principal(c);
    const { db } = c.get('deps');
    const dp = await visibleProject(db, p, c.req.param('id'));
    if (!isSupplierSide(p)) throw forbidden('Confirmation réservée au fournisseur.');
    if (dp.status !== 'transmis_fournisseur') throw conflict('BAT non transmis.');
    await db.query("update design_projects set status = 'bat_usine_valide' where id = $1", [dp.id]);
    await audit(db, p, 'design.bat_usine_valide', { type: 'design_project', id: dp.id as string, label: `${dp.code} ${dp.title}` });
    const who = [...(await usersWithRole(db, 'acheteur')), ...(dp.designer_id ? [dp.designer_id as string] : [])];
    await notifyUsers(db, who, { kind: 'bat', title: `BAT usine validé : ${dp.title}`, entityType: 'design_project', entityId: dp.id as string, link: `/design/${dp.id}` });
    return c.json({ ok: true });
  });

  return r;
}
