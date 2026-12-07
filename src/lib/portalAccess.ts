// Accès plateforme donnés directement aux fournisseurs : identifiant simple + mot de passe généré.
// Supabase Auth demande une adresse : un identifiant sans « @ » devient <identifiant>@portail.jonas-france.com
// (adresse technique jamais utilisée pour écrire au fournisseur).

export const LOGIN_DOMAIN = 'portail.jonas-france.com';

/** Identifiant valide : 3 à 40 caractères, minuscules, chiffres, point, tiret, souligné */
export const validLogin = (v: string) => /^[a-z0-9][a-z0-9._-]{2,39}$/.test(v);

/** Ce qui est saisi à la connexion (e-mail ou identifiant) → adresse du compte */
export const loginEmail = (v: string) => {
  const t = v.trim().toLowerCase();
  return t.includes('@') ? t : `${t}@${LOGIN_DOMAIN}`;
};

/** Identifiant proposé à partir du nom court du fournisseur */
export function suggestLogin(name: string, taken: string[]) {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 30) || 'fournisseur';
  const b = base.length < 3 ? `${base}.jonas` : base;
  if (!taken.includes(b)) return b;
  for (let i = 2; ; i++) if (!taken.includes(`${b}${i}`)) return `${b}${i}`;
}

/** Mot de passe lisible (sans 0/O, 1/l/I) : XXXX-XXXX-XXXX, 12 caractères tirés au hasard */
export function newPassword() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const r = new Uint32Array(12);
  crypto.getRandomValues(r);
  const c = [...r].map((n) => A[n % A.length]).join('');
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

/** Message prêt à envoyer au fournisseur (français + anglais + chinois) */
export function accessMessage(name: string, login: string, password: string, url: string) {
  return `${name},

Voici votre accès à la plateforme JONAS BUYING / Your access to the JONAS BUYING platform / 您的 JONAS BUYING 平台账号：

Adresse / Link / 网址 : ${url}
Identifiant / Login / 用户名 : ${login}
Mot de passe / Password / 密码 : ${password}

Gardez ce mot de passe pour vous. / Please keep this password private. / 请妥善保管您的密码。
JONAS`;
}
