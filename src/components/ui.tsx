import { useEffect, useState, type ReactNode } from 'react';
import { CONTAINER_COLOR, PROFORMA_COLOR, PROFORMA_ICON, onToast } from './ui-shared';
import { Check, Circle, Clock } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import type { Brand, ContainerStatus, Product, ProformaStatus, Supplier, ValidationStep } from '../data/types';
import { shownSteps } from '../data/types';
import { packLate, packState, purchasePrice, useStore, type PackState } from '../data/store';
import { initials, money } from '../lib/format';
import { useT } from '../i18n/context';
import { useBlobUrl } from '../lib/blobUrl';

export function Pill({ color, children, icon }: { color: string; children: ReactNode; icon?: ReactNode }) {
  return (
    <span className={`pill ${color}`}>
      {icon}
      {children}
    </span>
  );
}

export function ProformaStatusPill({ status, big }: { status: ProformaStatus; big?: boolean }) {
  const Icon = PROFORMA_ICON[status].icon;
  const { t } = useT(); // hors portail : libellés français de PROFORMA_STATUS_LABEL
  return (
    <span className={`pill ${PROFORMA_COLOR[status]} ${big ? 'pill-big' : ''}`}>
      <Icon size={big ? 17 : 13} />
      {t(`ps.${status}`)}
    </span>
  );
}

/** Monogramme fournisseur façon logo (lettre en dégradé), utilisé dans les listes */
export function SupplierMark({ supplier, size = 30, wide }: { supplier: Supplier; size?: number; wide?: boolean }) {
  if (supplier.logo) return <SupplierLogoImg supplier={supplier} size={size} wide={wide} />;
  if (supplier.mark === 'badge')
    return (
      <span className="supplier-badge" title={supplier.name} style={{ width: size, height: size, background: supplier.color, fontSize: size * 0.62 }}>
        {supplier.shortName[0]}
      </span>
    );
  return (
    <span className="supplier-mark" title={supplier.name} style={{ fontSize: size, backgroundImage: `linear-gradient(135deg, ${supplier.color}, ${supplier.color}88 55%, ${supplier.color})` }}>
      {supplier.shortName[0]}
    </span>
  );
}

export function ContainerStatusPill({ status }: { status: ContainerStatus }) {
  const { t } = useT(); // hors portail : libellés français de CONTAINER_STATUS_LABEL
  return <Pill color={CONTAINER_COLOR[status]}>{t(`cs.${status}`)}</Pill>;
}

const PACK_COLOR: Record<PackState, string> = {
  ok: 'green',
  en_cours: 'orange',
  a_faire: 'red',
};
export function PackPill({ product, prefix }: { product: Product; prefix?: boolean }) {
  const st = packState(product);
  const late = packLate(product);
  const color = PACK_COLOR[st];
  const { t } = useT();
  return (
    <Pill color={late ? 'red' : color} icon={prefix ? <span className="pd-emo">{late ? '⚠️' : '📦'}</span> : st === 'ok' ? <Check size={13} /> : undefined}>
      {prefix ? t('pack.prefix') : ''}
      {product.pack.existing ? t('pack.existing') : t(`pack.${st}`)}
      {late ? t('pack.late') : ''}
    </Pill>
  );
}

export function ProductThumb({ product, size = 44 }: { product: Product; size?: number }) {
  return (
    <div className="thumb" style={{ width: size, height: size, background: product.tint, fontSize: size * 0.6 }}>
      <ProductPic product={product} />
    </div>
  );
}

/** Prix d'achat (PA) dans la devise du fournisseur, tel que sur la proforma : jamais converti */
export function PA({ product }: { product: Pick<Product, 'id'> }) {
  const { state } = useStore();
  const pa = purchasePrice(state, product.id);
  return <>{money(pa.price, pa.currency)}</>;
}

/** Photo du produit (remplit son cadre), ou son pictogramme tant qu'il n'a pas de photo */
export function ProductPic({ product, src }: { product: Pick<Product, 'emoji' | 'photo' | 'name'>; src?: Blob }) {
  const url = useBlobUrl(src ?? product.photo?.fileId);
  // Miniature Google Drive refusée (navigateur non connecté au compte Google) : pictogramme plutôt qu'une image cassée
  const [broken, setBroken] = useState<string>();
  return url && broken !== url ? <img className="product-pic" src={url} alt={product.name} onError={() => setBroken(url)} /> : <>{product.emoji}</>;
}

export function BrandLogo({ brand, size = 11 }: { brand: Brand; size?: number }) {
  return (
    <div className="brand-logo" style={{ fontSize: size }}>
      {brand.name}
      <small style={{ fontSize: size * 0.62 }}>{brand.tagline}</small>
    </div>
  );
}

/** Logo déposé par le fournisseur : image sur fond blanc, cadre carré (le monogramme s'affiche le temps du chargement) */
function SupplierLogoImg({ supplier, size, wide }: { supplier: Supplier; size: number; wide?: boolean }) {
  const url = useBlobUrl(supplier.logo?.fileId);
  // « wide » : cadre en largeur (logos horizontaux), pour les listes
  return (
    <span className="supplier-img" title={supplier.name} style={{ width: wide ? Math.round(size * 1.7) : size, height: size, borderRadius: Math.max(6, size * 0.2) }}>
      {url ? <img src={url} alt={`Logo ${supplier.name}`} /> : <b style={{ color: supplier.color, fontSize: size * 0.45 }}>{supplier.shortName[0]}</b>}
    </span>
  );
}

export function SupplierLogo({ supplier, size = 44 }: { supplier: Supplier; size?: number }) {
  if (supplier.logo) return <SupplierLogoImg supplier={supplier} size={size} />;
  return (
    <div className="supplier-logo" style={{ width: size, height: size, background: supplier.color, fontSize: size * 0.36 }}>
      {initials(supplier.shortName)}
    </div>
  );
}

export function ValidationDot({ state }: { state: 'done' | 'pending' | 'todo' }) {
  return <span className={`vdot ${state}`}>{state === 'done' ? <Check size={20} strokeWidth={3} /> : state === 'pending' ? <Clock size={20} /> : <Circle size={20} />}</span>;
}

export function ValidationCircuit({ product, compact, target }: { product: Product; compact?: boolean; target?: 'pack' | 'display' }) {
  const v = (target === 'display' && product.display ? product.display : product.pack).validations;
  const { t, fmt } = useT();
  // Côté fournisseur, l'étape de l'avocat s'appelle « Compliance » (jamais son nom)
  const portal = useLocation().pathname.startsWith('/portail');
  const lbl = (s: ValidationStep) => (s === 'moinard' && portal ? t('vs.compliance') : t(`vs.${s}`));
  const steps = shownSteps(v);
  if (compact)
    return (
      <div className="row" style={{ gap: 4 }}>
        {steps.map((s) => (
          <span key={s} title={lbl(s)}>
            <ValidationDot state={v[s].state} />
          </span>
        ))}
      </div>
    );
  return (
    <div className="stepper">
      {steps.map((s: ValidationStep) => {
        const st = v[s].state;
        return (
          <div key={s} className={`step ${st === 'done' ? 'done' : st === 'pending' ? 'pending' : ''}`}>
            <div className="bullet">{st === 'done' ? <Check size={16} strokeWidth={3} /> : st === 'pending' ? <Clock size={15} /> : null}</div>
            <div className="lbl">{lbl(s)}</div>
            <div className={st === 'pending' ? 'orange xs' : 'muted xs'}>{st === 'done' ? fmt.fshort(v[s].date) : st === 'pending' ? t('vstate.pending') : t('vstate.todo')}</div>
          </div>
        );
      })}
    </div>
  );
}

export function Kpi({ icon, value, label, onClick, color }: { icon: ReactNode; value: ReactNode; label: ReactNode; onClick?: () => void; color?: string }) {
  return (
    <div className={`kpi ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <div className="kpi-icon" style={color ? { background: `var(--${color}-soft)`, color: `var(--${color})` } : undefined}>
        {icon}
      </div>
      <div>
        <div className="kpi-value">{value}</div>
        <div className="kpi-label">{label}</div>
      </div>
    </div>
  );
}

export function Progress({ value, warnAt = 2 }: { value: number; warnAt?: number }) {
  const cls = value > 1 ? 'over' : value >= warnAt ? 'warn' : '';
  return (
    <div className={`progress ${cls}`}>
      <div style={{ width: `${Math.min(100, value * 100)}%` }} />
    </div>
  );
}

export function Ring({ value, size = 90, stroke = 10, label }: { value: number; size?: number; stroke?: number; label?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--grey-soft)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="var(--green)"
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${c * Math.min(1, value)} ${c}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span style={{ fontSize: size * 0.2 }}>{label ?? `${Math.round(value * 100)} %`}</span>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode; icon?: ReactNode }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.id} className={t.id === value ? 'active' : ''} onClick={() => onChange(t.id)}>
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Seg<T extends string>({ options, value, onChange }: { options: { id: T; label: ReactNode; icon?: ReactNode }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.id} className={o.id === value ? 'active' : ''} onClick={() => onChange(o.id)}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Petit système de notification (émetteur dans ui-shared.ts)
export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    return onToast((m) => {
      setMsg(m);
      clearTimeout(t);
      t = setTimeout(() => setMsg(null), 2600);
    });
  }, []);
  return msg ? <div className="toast">{msg}</div> : null;
}

/** Pictogramme conteneur de la maquette (rectangle à barres verticales) */
export function ContainerGlyph({ size = 18, strokeWidth = 1.8, className }: { size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" fill="none" />
      <path d="M7 9v6M10.3 9v6M13.7 9v6M17 9v6" />
    </svg>
  );
}
