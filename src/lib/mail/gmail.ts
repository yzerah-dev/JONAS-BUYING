// Envoi des e-mails fournisseurs par Gmail : depuis la boîte Google de la personne qui fait l'action
// (autorisation « envoyer des e-mails » seulement, via la connexion Google déjà utilisée pour Drive).
import { loadGis } from '../drive';

const SCOPE = 'https://www.googleapis.com/auth/gmail.send';
let token: { value: string; until: number } | null = null;

/** Jeton Gmail déjà obtenu (moins d'une heure) : l'envoi peut partir sans clic */
export const gmailReady = () => !!token && token.until > Date.now();

/** Autorisation Gmail : à appeler depuis un clic (Google n'ouvre sa fenêtre que sur une action de l'utilisateur) */
export async function gmailAuthorize(clientId: string): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const gis = await loadGis();
  return new Promise((resolve, reject) => {
    gis.accounts.oauth2
      .initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: (r) => {
          if (!r.access_token) return reject(new Error(r.error || 'refused'));
          token = { value: r.access_token, until: Date.now() + 50 * 60 * 1000 };
          resolve(r.access_token);
        },
      })
      .requestAccessToken({ prompt: '' });
  });
}

const utf8b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
/** En-tête encodé (accents, chinois) */
const word = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${utf8b64(s)}?=`);
const wrap = (b64: string) => b64.replace(/.{1,76}/g, '$&\r\n');
async function blobB64(b: Blob) {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Message MIME (HTML + pièces jointes) */
export async function mimeMessage(m: { to: { name?: string; email: string }[]; subject: string; html: string; attachments: { filename: string; blob: Blob }[] }): Promise<string> {
  const boundary = `jb_${Math.random().toString(36).slice(2)}`;
  const to = m.to.map((r) => (r.name ? `${word(r.name)} <${r.email}>` : r.email)).join(', ');
  const parts = [
    `To: ${to}`,
    `Subject: ${word(m.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(utf8b64(m.html)),
  ];
  for (const a of m.attachments) {
    parts.push(
      `--${boundary}`,
      `Content-Type: ${a.blob.type || 'application/octet-stream'}; name="${word(a.filename)}"`,
      `Content-Disposition: attachment; filename="${word(a.filename)}"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap(await blobB64(a.blob)),
    );
  }
  parts.push(`--${boundary}--`, '');
  return parts.join('\r\n');
}

/** Envoi par l'API Gmail (« users/me/messages/send ») */
export async function sendViaGmail(tok: string, m: Parameters<typeof mimeMessage>[0]): Promise<{ ok: boolean; error?: string }> {
  const raw = utf8b64(await mimeMessage(m))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
  if (r.status === 401) token = null;
  if (r.ok) return { ok: true };
  const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
  return { ok: false, error: r.status === 403 ? 'Gmail refuse l’envoi : activez « Gmail API » dans le projet Google Cloud' : (j.error?.message ?? `Gmail : erreur ${r.status}`) };
}
