/**
 * GED : journal des consultations et diffusion des fichiers selon l'antivirus.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoEnv } from './helpers';

const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

test('chaque ouverture ou téléchargement d’un document est tracé (qui, quoi, comment)', async () => {
  const env = await demoEnv();
  const claire = await env.login('claire.');
  const doc = (await env.db.query<{ id: string; file_id: string }>("select d.id, v.file_id from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version where d.title like 'Proforma DEMO-PF-0001%'")).rows[0];
  assert.equal((await claire.get(`/files/${doc.file_id}`)).status, 200);
  assert.equal((await claire.get(`/files/${doc.file_id}?download=1`)).status, 200);
  const rows = (await env.db.query<{ action: string; user_id: string }>('select action, user_id from document_access_log where document_id = $1 order by at', [doc.id])).rows;
  assert.deepEqual(rows.map((r) => r.action), ['apercu', 'telechargement']);
  assert.ok(rows.every((r) => r.user_id === claire.userId));
  // Hors périmètre : un autre fournisseur ne peut pas l'ouvrir (404) et rien n'est tracé à son nom
  const sz = await env.login('sz.fournisseur');
  assert.equal((await sz.get(`/files/${doc.file_id}`)).status, 404);
  assert.equal((await env.db.query<{ n: number }>('select count(*)::int n from document_access_log where user_id = $1', [sz.userId])).rows[0].n, 0);
});

test('antivirus actif : fichier en attente réservé à son déposant, fichier infecté bloqué', async () => {
  const env = await demoEnv({ antivirus: true });
  const lea = await env.login('lea.');
  const form = new FormData();
  form.set('file', new File([PDF], 'note-av.pdf', { type: 'application/pdf' }));
  form.set('type_code', 'autre');
  form.set('title', 'Note antivirus');
  const up = await lea.form('/documents', form);
  assert.equal(up.status, 201);
  const fileId = (await env.db.query<{ file_id: string }>('select file_id from document_versions where document_id = $1', [up.body.id])).rows[0].file_id;
  assert.equal((await env.db.query<{ s: string }>('select scan_status s from files where id = $1', [fileId])).rows[0].s, 'en_attente');
  const hugo = await env.login('hugo.');
  assert.equal((await lea.get(`/files/${fileId}`)).status, 200, 'le déposant revoit son fichier');
  assert.equal((await hugo.get(`/files/${fileId}`)).status, 409, 'les autres attendent l’analyse');
  await env.db.query("update files set scan_status = 'sain' where id = $1", [fileId]);
  assert.equal((await hugo.get(`/files/${fileId}`)).status, 200);
  await env.db.query("update files set scan_status = 'infecte' where id = $1", [fileId]);
  assert.equal((await hugo.get(`/files/${fileId}`)).status, 403);
  assert.equal((await lea.get(`/files/${fileId}`)).status, 403);
});
