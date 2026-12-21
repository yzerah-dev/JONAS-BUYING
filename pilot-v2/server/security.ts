/**
 * Primitives de sécurité portables (Node 22 et navigateur, WebCrypto) :
 * jetons de session, empreintes, mots de passe (PBKDF2-SHA256, 600 000 itérations, recommandation OWASP),
 * TOTP (RFC 6238) pour la double authentification des partenaires, vérification des jetons Google (RS256).
 */

const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

export function randomToken(bytes = 32): string {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return b64url(b);
}

export function b64url(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64url(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(t);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const buf = typeof data === 'string' ? enc.encode(data) : data;
  return hex(await subtle().digest('SHA-256', buf as BufferSource));
}

/** Comparaison en temps constant */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const PBKDF2_ITER = 600_000;
export async function hashPassword(password: string, iterations = PBKDF2_ITER): Promise<string> {
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const key = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return `pbkdf2-sha256$${iterations}$${b64url(salt)}$${b64url(new Uint8Array(bits))}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, it, salt, hash] = stored.split('$');
  if (algo !== 'pbkdf2-sha256' || !it || !salt || !hash) return false;
  const key = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64url(salt) as BufferSource, iterations: Number(it) }, key, 256);
  return safeEqual(b64url(new Uint8Array(bits)), hash);
}

/** Politique de mot de passe partenaires : 12 caractères minimum, pas une suite triviale */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 12) return 'Le mot de passe doit contenir au moins 12 caractères.';
  if (/^(.)\1+$/.test(pw)) return 'Le mot de passe est trop simple.';
  if (/^(123456|azerty|password|motdepasse)/i.test(pw)) return 'Le mot de passe est trop courant.';
  return null;
}

// ---------------------------------------------------------------------------
// TOTP (RFC 6238) — secret en base32
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(b: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const x of b) {
    value = (value << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '').toUpperCase().replace(/\s/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('base32 invalide');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}
export function newTotpSecret(): string {
  const b = new Uint8Array(20);
  globalThis.crypto.getRandomValues(b);
  return base32Encode(b);
}
export async function totp(secretB32: string, time = Date.now(), step = 30, digits = 6, algo: 'SHA-1' | 'SHA-256' = 'SHA-1'): Promise<string> {
  const counter = Math.floor(time / 1000 / step);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const key = await subtle().importKey('raw', base32Decode(secretB32) as BufferSource, { name: 'HMAC', hash: algo }, false, ['sign']);
  const mac = new Uint8Array(await subtle().sign('HMAC', key, msg));
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}
/** Code valide dans la fenêtre courante ± 1 pas (30 s) */
export async function verifyTotp(secretB32: string, code: string, time = Date.now()): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  for (const d of [-1, 0, 1]) if (safeEqual(await totp(secretB32, time + d * 30_000), code)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Jeton d'identité Google (OpenID Connect, RS256)
export interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}
export interface GoogleClaims {
  iss: string;
  aud: string;
  sub: string;
  email: string;
  email_verified: boolean;
  hd?: string;
  name?: string;
  nonce?: string;
  exp: number;
  iat: number;
}

/** Vérifie signature, émetteur, audience, expiration, e-mail vérifié, domaine Workspace et nonce */
export async function verifyGoogleIdToken(
  idToken: string,
  opts: { clientId: string; hostedDomains: string[]; nonce: string; jwks: Jwk[]; now?: number },
): Promise<GoogleClaims> {
  const [h, p, s] = idToken.split('.');
  if (!h || !p || !s) throw new Error('Jeton Google mal formé');
  const header = JSON.parse(new TextDecoder().decode(fromB64url(h))) as { alg: string; kid: string };
  if (header.alg !== 'RS256') throw new Error('Algorithme de jeton refusé');
  const jwk = opts.jwks.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Clé de signature Google inconnue');
  const key = await subtle().importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await subtle().verify('RSASSA-PKCS1-v1_5', key, fromB64url(s) as BufferSource, enc.encode(`${h}.${p}`));
  if (!ok) throw new Error('Signature du jeton Google invalide');
  const c = JSON.parse(new TextDecoder().decode(fromB64url(p))) as GoogleClaims;
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)) throw new Error('Émetteur du jeton refusé');
  if (c.aud !== opts.clientId) throw new Error('Jeton destiné à une autre application');
  if (c.exp < now - 60) throw new Error('Jeton expiré');
  if (!c.email_verified) throw new Error('Adresse e-mail Google non vérifiée');
  if (opts.hostedDomains.length && (!c.hd || !opts.hostedDomains.includes(c.hd))) throw new Error('Compte hors de Google Workspace Jonas France');
  if (c.nonce !== opts.nonce) throw new Error('Jeton rejoué ou nonce invalide');
  return c;
}
