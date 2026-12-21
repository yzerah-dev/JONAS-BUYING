/**
 * Composants d'interface partagés. Règles : jamais de valeur inventée (« Manquant »), prix masqués affichés « Réservé »,
 * exemples toujours étiquetés « Exemple ».
 */
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ImageOff, Info, Loader2, Lock, X } from 'lucide-react';
import { api, ApiError, fileUrl } from './api';
import { fmtMoney, initials, type Tone } from './format';

// ---------- Données : chargement avec état ----------
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    api
      .get<T>(path)
      .then((d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((e: ApiError) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}

// ---------- Notifications éphémères ----------
type Toast = { id: number; text: string; tone: 'ok' | 'error' | 'info' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => undefined);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'error' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.tone === 'error' ? <AlertTriangle size={18} /> : t.tone === 'ok' ? <CheckCircle2 size={18} /> : <Info size={18} />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Exécute une action serveur avec message de succès / d'erreur explicite */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        if (ok) toast(ok, 'ok');
        return r;
      } catch (e) {
        toast(e instanceof ApiError ? e.message : 'Action impossible : réessayez.', 'error');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { run, busy };
}

// ---------- Éléments ----------
export function Pill({ tone = '', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span className={`pill ${tone}`} title={title}>
      {children}
    </span>
  );
}
export function StatusPill({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value?: string | null }) {
  if (!value) return <span className="muted">—</span>;
  const s = map[value] ?? { label: value, tone: '' as Tone };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}
export const Missing = ({ what }: { what?: string }) => <span className="missing">Manquant{what ? ` : ${what}` : ''}</span>;
export const Reserved = ({ what = 'Réservé' }: { what?: string }) => (
  <span className="reserved" title="Information réservée à certains profils">
    <Lock size={12} /> {what}
  </span>
);
/** Montant : « Réservé » si la personne n'a pas le droit, « Manquant » si la donnée n'existe pas */
export function Money({ value, currency = 'EUR', visible = true, digits }: { value?: number | string | null; currency?: string; visible?: boolean; digits?: number }) {
  if (!visible) return <Reserved />;
  if (value == null || value === '') return <Missing />;
  return <>{fmtMoney(value, currency, digits)}</>;
}
export function Avatar({ name, color, size }: { name: string; color?: string | null; size?: 'sm' }) {
  return (
    <span className={`avatar ${size ?? ''}`} style={color ? { background: color } : undefined} aria-hidden>
      {initials(name)}
    </span>
  );
}
export function Card({ title, icon, more, children, flush, className = '' }: { title?: ReactNode; icon?: ReactNode; more?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <div className="card-head">
          {icon}
          <h2>{title}</h2>
          {more && <div className="more">{more}</div>}
        </div>
      )}
      <div className={`card-body ${flush ? 'flush' : ''}`}>{children}</div>
    </section>
  );
}
export function Empty({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <div>{children}</div>
    </div>
  );
}
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="col" style={{ padding: 16 }} aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: 16, width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}
export function ErrorBox({ error, retry }: { error: ApiError | null; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="alert red" role="alert">
      <AlertTriangle size={18} />
      <div className="col" style={{ gap: 4 }}>
        <strong>{error.status === 403 ? 'Accès réservé' : error.status === 404 ? 'Introuvable' : 'Erreur'}</strong>
        <span>{error.message}</span>
      </div>
      {retry && (
        <button className="btn sm" onClick={retry} style={{ marginLeft: 'auto' }}>
          Réessayer
        </button>
      )}
    </div>
  );
}
export function Spinner() {
  return <Loader2 size={16} className="spin" style={{ animation: 'spin 1s linear infinite' }} />;
}
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string; count?: number | null; hidden?: boolean }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs
        .filter((t) => !t.hidden)
        .map((t) => (
          <button key={t.key} role="tab" aria-selected={value === t.key} className={`tab ${value === t.key ? 'on' : ''}`} onClick={() => onChange(t.key)}>
            {t.label}
            {t.count != null && <span className="count">{t.count}</span>}
          </button>
        ))}
    </div>
  );
}
export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEscape(onClose);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal aria-label={typeof title === 'string' ? title : undefined} style={wide ? { width: 'min(880px, 100%)' } : undefined}>
        <div className="card-head">
          <h2>{title}</h2>
          <button className="btn ghost icon more" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
export function Drawer({ title, onClose, children, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEscape(onClose);
  return (
    <div className="overlay right" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal>
        <div className="card-head">
          <h2 className="ellipsis">{title}</h2>
          <button className="btn ghost icon more" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </aside>
    </div>
  );
}
export function useEscape(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && ref.current();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}
/** Image servie par l'API (contrôle d'accès compris). Les exemples portent toujours le badge « Exemple ». */
export function ApiImage({ fileId, alt, example, className, size }: { fileId?: string | null; alt: string; example?: boolean; className?: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc(null);
    setFailed(false);
    if (fileId)
      fileUrl(fileId)
        .then((u) => alive && setSrc(u))
        .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [fileId]);
  return (
    <div className={className ?? 'thumb'} style={size ? { width: size, height: size } : undefined}>
      {src && !failed ? <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} /> : <ImageOff size={size && size > 60 ? 28 : 16} aria-label="Pas de visuel" />}
      {example && src && <span className="example-badge">Exemple</span>}
    </div>
  );
}
export function Ring({ value, tone }: { value: number; tone?: string }) {
  const c = tone ?? (value >= 80 ? 'var(--green)' : value >= 50 ? 'var(--amber)' : 'var(--red)');
  return (
    <div className="ring" style={{ ['--v' as string]: value, ['--c' as string]: c }} title={`Complétude ${value} %`}>
      <span>{value}%</span>
    </div>
  );
}
export function Bar({ value, tone }: { value: number; tone?: 'green' | 'amber' | 'red' }) {
  return (
    <div className={`bar ${tone ?? ''}`} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
/** Champ de formulaire : l'intitulé est relié au premier contrôle du bloc (lecteurs d'écran, clic sur l'intitulé) */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const autoId = `champ-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [forId, setForId] = useState<string>();
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('input, select, textarea');
    if (!el) return;
    if (!el.id) el.id = autoId;
    setForId(el.id);
  });
  return (
    <div className="field" ref={ref}>
      <label htmlFor={forId}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
/** Valeur ou « Manquant » */
export const V = ({ v, suffix }: { v: unknown; suffix?: string }) => (v == null || v === '' ? <Missing /> : <>{String(v)}{suffix ?? ''}</>);
