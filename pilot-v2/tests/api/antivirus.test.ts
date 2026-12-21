/**
 * Worker antivirus : verdicts clamd et fichier trop gros pour l'antivirus.
 * Un faux serveur clamd local répond comme le vrai (protocole INSTREAM, réponses terminées par \0).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { demoEnv } from './helpers';
import { runNextJob } from '../../server/node';

const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

/** Lit le flux INSTREAM puis répond selon `answer(octets reçus)` */
function fakeClamd(answer: (data: Buffer) => string): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve) => {
    const server = net.createServer((sock) => {
      let buf = Buffer.alloc(0);
      sock.on('data', (b) => {
        buf = Buffer.concat([buf, b]);
        const start = buf.indexOf(0) + 1; // après « zINSTREAM\0 »
        if (start <= 0) return;
        const chunks: Buffer[] = [];
        let i = start;
        while (i + 4 <= buf.length) {
          const len = buf.readUInt32BE(i);
          if (len === 0) {
            sock.end(answer(Buffer.concat(chunks)) + '\0');
            return;
          }
          if (i + 4 + len > buf.length) return;
          chunks.push(buf.subarray(i + 4, i + 4 + len));
          i += 4 + len;
        }
      });
      sock.on('error', () => {});
    });
    server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close() }));
  });
}

async function upload(env: Awaited<ReturnType<typeof demoEnv>>, name: string) {
  const lea = await env.login('lea.');
  const form = new FormData();
  form.set('file', new File([PDF], name, { type: 'application/pdf' }));
  form.set('type_code', 'autre');
  form.set('title', name);
  const up = await lea.form('/documents', form);
  assert.equal(up.status, 201);
  return (await env.db.query<{ file_id: string }>('select file_id from document_versions where document_id = $1', [up.body.id])).rows[0].file_id;
}
const scanStatus = async (env: Awaited<ReturnType<typeof demoEnv>>, fileId: string) =>
  (await env.db.query<{ s: string }>('select scan_status s from files where id = $1', [fileId])).rows[0].s;
const job = async (env: Awaited<ReturnType<typeof demoEnv>>, fileId: string) =>
  (await env.db.query<{ status: string; attempts: number; last_error: string | null }>("select status, attempts, last_error from jobs where kind = 'antivirus' and payload->>'fileId' = $1", [fileId])).rows[0];

test('worker antivirus : le verdict de clamd est enregistré sur le fichier', async () => {
  const env = await demoEnv({ antivirus: true });
  const clam = await fakeClamd((data) => (data.includes('EICAR') ? 'stream: Eicar-Signature FOUND' : 'stream: OK'));
  try {
    const sain = await upload(env, 'sain.pdf');
    assert.equal(await runNextJob(env.db, env.files, { host: '127.0.0.1', port: clam.port }), true);
    assert.equal(await scanStatus(env, sain), 'sain');
    assert.equal((await job(env, sain)).status, 'fait');
    assert.equal(await runNextJob(env.db, env.files, { host: '127.0.0.1', port: clam.port }), false, 'plus aucune tâche');
  } finally {
    clam.close();
  }
});

test('worker antivirus : fichier au-delà de la limite de clamd → bloqué, échec immédiat et motif lisible', async () => {
  const env = await demoEnv({ antivirus: true });
  const clam = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR');
  try {
    const gros = await upload(env, 'gros.pdf');
    await runNextJob(env.db, env.files, { host: '127.0.0.1', port: clam.port });
    assert.equal(await scanStatus(env, gros), 'en_attente', 'jamais marqué sain : le fichier reste non diffusé');
    const j = await job(env, gros);
    assert.equal(j.status, 'echec', 'pas de nouvel essai inutile');
    assert.equal(j.attempts, 1);
    assert.match(j.last_error ?? '', /limite StreamMaxLength/);
    const hugo = await env.login('hugo.');
    assert.equal((await hugo.get(`/files/${gros}`)).status, 409);
  } finally {
    clam.close();
  }
});

test('worker antivirus : antivirus injoignable → nouvel essai planifié, fichier toujours bloqué', async () => {
  const env = await demoEnv({ antivirus: true });
  const clam = await fakeClamd(() => 'stream: OK');
  const port = clam.port;
  clam.close();
  const f = await upload(env, 'injoignable.pdf');
  await runNextJob(env.db, env.files, { host: '127.0.0.1', port });
  assert.equal(await scanStatus(env, f), 'en_attente');
  const j = await job(env, f);
  assert.equal(j.status, 'en_attente');
  assert.equal(j.attempts, 1);
});
