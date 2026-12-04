// Envoi des e-mails fournisseurs par Gmail : message MIME (en-têtes encodés, HTML, pièces jointes) et carte « Envoyer avec Gmail »
import { expect, test } from './fixtures';
import { mimeMessage, sendViaGmail } from '../../src/lib/mail/gmail';
import { load } from '../../src/data/store';
import { sendMailNow, subscribeOutbox, type PreparedMail } from '../../src/lib/mail/outbox';

test('message MIME : destinataire, objet en chinois, HTML et pièce jointe en base64', async () => {
  const raw = await mimeMessage({
    to: [{ name: 'Ms. Lin Yu', email: 'lin@novabeauty.cn' }],
    subject: '新订单 PF-2026-0154 / New order',
    html: '<p>Bonjour, commande confirmée</p>',
    attachments: [{ filename: 'PO.pdf', blob: new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }) }],
  });
  expect(raw).toContain('To: Ms. Lin Yu <lin@novabeauty.cn>');
  expect(raw).toMatch(/Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=/);
  expect(raw).toContain('Content-Type: text/html; charset="UTF-8"');
  expect(raw).toContain('Content-Disposition: attachment; filename="PO.pdf"');
  expect(raw).toContain(Buffer.from('%PDF-1.4 test').toString('base64'));
  const subject = raw.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)![1];
  expect(Buffer.from(subject, 'base64').toString('utf8')).toBe('新订单 PF-2026-0154 / New order');
});

test('API Gmail : message encodé en base64url, envoyé avec le jeton', async () => {
  const calls: { url: string; auth: string; body: { raw: string } }[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, auth: (init.headers as Record<string, string>).Authorization, body: JSON.parse(String(init.body)) });
    return new Response('{"id":"m1"}', { status: 200 });
  }) as typeof fetch;
  try {
    const r = await sendViaGmail('tok', { to: [{ email: 'a@b.c' }], subject: 'Test', html: '<b>x</b>', attachments: [] });
    expect(r.ok).toBe(true);
  } finally {
    globalThis.fetch = orig;
  }
  expect(calls[0].url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  expect(calls[0].auth).toBe('Bearer tok');
  expect(calls[0].body.raw).not.toMatch(/[+/=]/);
  expect(Buffer.from(calls[0].body.raw, 'base64url').toString('utf8')).toContain('To: a@b.c');
});

test('base partagée, mode Gmail sans autorisation : e-mail « à envoyer avec Gmail » (un clic)', async () => {
  const s0 = load();
  const s = { ...s0, settings: { ...s0.settings, driveClientId: '1-x.apps.googleusercontent.com' } };
  const seen: PreparedMail['status'][] = [];
  const off = subscribeOutbox((l) => l.forEach((m) => seen.push(m.status)));
  const pf = s.proformas.find((p) => p.supplierId === 'tide')!;
  sendMailNow(s, { kind: 'deposit', supplierId: 'tide', proformaId: pf.id }, { remote: true, log: () => undefined });
  await expect.poll(() => seen.includes('gmail')).toBe(true);
  off();
});
