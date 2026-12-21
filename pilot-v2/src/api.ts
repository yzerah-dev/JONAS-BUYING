/**
 * Client de l'API Pilot. En production : cookie de session HttpOnly (même origine).
 * En aperçu (mode « preview ») : l'API tourne dans le navigateur et la session est un jeton en mémoire de l'onglet.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

type FetchLike = (req: Request) => Promise<Response>;
let transport: FetchLike = (req) => fetch(req);
let bearer: string | null = null;
const TOKEN_KEY = 'pilot.preview.token';

export function useTransport(f: FetchLike, preview: boolean) {
  transport = f;
  if (preview) {
    try {
      bearer = sessionStorage.getItem(TOKEN_KEY);
    } catch {
      bearer = null;
    }
  }
}
export function setBearer(token: string | null) {
  bearer = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* stockage indisponible : la session reste en mémoire */
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (f: () => void) => (onUnauthorized = f);

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['x-pilot'] = '1';
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['content-type'] = 'application/json';
  }
  const url = new URL(`/api${path}`, location.origin).toString();
  const res = await transport(new Request(url, { method, headers, body: payload, credentials: 'same-origin' }));
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string; details?: unknown };
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized?.();
    throw new ApiError(res.status, d.error ?? 'erreur', d.message ?? `Erreur ${res.status}`, d.details);
  }
  return data as T;
}

export const api = {
  get: <T = any>(p: string) => call<T>('GET', p),
  post: <T = any>(p: string, b?: unknown) => call<T>('POST', p, b ?? {}),
  patch: <T = any>(p: string, b: unknown) => call<T>('PATCH', p, b),
  put: <T = any>(p: string, b: unknown) => call<T>('PUT', p, b),
  del: <T = any>(p: string) => call<T>('DELETE', p),
  upload: <T = any>(p: string, f: FormData) => call<T>('POST', p, f),
};

/** URL d'un fichier : en aperçu, on passe par un blob (l'API n'est pas joignable par une balise <img>) */
const blobCache = new Map<string, Promise<string>>();
export function fileUrl(fileId: string): Promise<string> {
  if (!__PILOT_PREVIEW__) return Promise.resolve(`/api/files/${fileId}`);
  let p = blobCache.get(fileId);
  if (!p) {
    p = (async () => {
      const headers: Record<string, string> = {};
      if (bearer) headers.authorization = `Bearer ${bearer}`;
      const res = await transport(new Request(new URL(`/api/files/${fileId}`, location.origin).toString(), { headers }));
      if (!res.ok) throw new ApiError(res.status, 'fichier', 'Fichier inaccessible');
      return URL.createObjectURL(await res.blob());
    })();
    blobCache.set(fileId, p);
  }
  return p;
}
