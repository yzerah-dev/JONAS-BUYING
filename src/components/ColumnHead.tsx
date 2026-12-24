import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Filter, X } from 'lucide-react';
import type { NumRange } from '../data/store';

/**
 * En-tête de colonne d'un tableau : clic sur le titre = tri (▲ croissant, ▼ décroissant, ↕ non trié),
 * entonnoir = petite fenêtre de filtre (texte, bornes min / max ou choix). L'entonnoir est vert quand un filtre est posé.
 */
export default function ColumnHead({
  label,
  numeric,
  sorted,
  onSort,
  filterActive,
  renderFilter,
}: {
  label: string;
  numeric?: boolean;
  sorted: false | 'asc' | 'desc';
  onSort: () => void;
  filterActive?: boolean;
  renderFilter?: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // La fenêtre est posée sous l'entonnoir, sans sortir de l'écran (le tableau défile : elle est rendue hors du tableau)
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = pop.current?.offsetWidth ?? 260;
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(numeric ? r.right - w : r.left - 8, window.innerWidth - w - 8)) });
  }, [open, numeric]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const away = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', away);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', away);
    };
  }, [open]);
  return (
    <th className={numeric ? 'num' : undefined} aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}>
      <span className={`colh ${numeric ? 'colh-num' : ''}`}>
        <button type="button" className="pfx-sort colh-sort" onClick={onSort} title={`Trier par ${label.toLowerCase()}`}>
          {label} <span className={`colh-ar ${sorted ? 'on' : ''}`}>{sorted === 'asc' ? '▲' : sorted === 'desc' ? '▼' : '↕'}</span>
        </button>
        {renderFilter && (
          <button
            ref={btn}
            type="button"
            className={`colh-f ${filterActive ? 'on' : ''} ${open ? 'open' : ''}`}
            aria-label={`Filtrer la colonne ${label}`}
            aria-expanded={open}
            aria-pressed={!!filterActive}
            onClick={() => setOpen(!open)}
          >
            <Filter size={13} />
          </button>
        )}
      </span>
      {open &&
        renderFilter &&
        createPortal(
          <div
            ref={pop}
            className="colh-pop"
            role="dialog"
            aria-label={`Filtre ${label}`}
            style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="colh-pop-title">Filtrer : {label}</div>
            {renderFilter(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </th>
  );
}

/** Filtre texte : « contient » (mêmes règles que la recherche : sans accents ni majuscules, mots dans n'importe quel ordre) */
export function TextColFilter({ value, onChange, placeholder = 'Contient…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="fchip-search colh-text">
      <input autoFocus placeholder={placeholder} aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button type="button" className="fchip-x" aria-label="Effacer ce filtre" onClick={() => onChange('')}>
          <X size={14} />
        </button>
      )}
    </label>
  );
}

/** Lecture d'une borne saisie (virgule acceptée) ; vide ou illisible : pas de borne */
const readBound = (x?: string) => {
  const t = x?.trim().replace(',', '.');
  return t && Number.isFinite(Number(t)) ? Number(t) : undefined;
};
/** Bornes dans l'adresse : « 5~20 », « 5~ » (au moins 5), « ~20 » (au plus 20) */
export function parseRange(v: string | null): NumRange | undefined {
  if (!v) return undefined;
  const [a, b] = v.split('~');
  const r = { min: readBound(a), max: readBound(b) };
  return r.min === undefined && r.max === undefined ? undefined : r;
}
export function rangeParam(r: NumRange): string | null {
  return r.min === undefined && r.max === undefined ? null : `${r.min ?? ''}~${r.max ?? ''}`;
}

/** Filtre numérique : minimum et / ou maximum (compris) */
export function RangeColFilter({ value, onChange }: { value: NumRange | undefined; onChange: (r: NumRange) => void }) {
  const [min, setMin] = useState(value?.min?.toString() ?? '');
  const [max, setMax] = useState(value?.max?.toString() ?? '');
  const set = (a: string, b: string) => {
    setMin(a);
    setMax(b);
    onChange({ min: readBound(a), max: readBound(b) });
  };
  return (
    <div className="colh-range">
      <label>
        <span>Min</span>
        <input autoFocus inputMode="decimal" aria-label="Minimum" value={min} onChange={(e) => set(e.target.value, max)} />
      </label>
      <label>
        <span>Max</span>
        <input inputMode="decimal" aria-label="Maximum" value={max} onChange={(e) => set(min, e.target.value)} />
      </label>
      {(min || max) && (
        <button type="button" className="pr-clear" onClick={() => set('', '')}>
          Effacer
        </button>
      )}
    </div>
  );
}

/** Filtre à choix : une option (« Tout » retire le filtre) */
export function ChoiceColFilter({
  value,
  options,
  onChange,
  allLabel = 'Tout',
}: {
  value: string;
  options: { id: string; label: string; sub?: string }[];
  onChange: (v: string) => void;
  allLabel?: string;
}) {
  const item = (id: string, text: ReactNode, sub?: string) => (
    <button key={id || '_all'} type="button" role="option" aria-selected={value === id} className={value === id ? 'sel' : ''} onClick={() => onChange(id)}>
      <span>
        {text}
        {sub && <small>{sub}</small>}
      </span>
      {value === id && <Check size={15} />}
    </button>
  );
  return (
    <div className="fchip-list colh-list" role="listbox">
      {item('', allLabel)}
      {options.map((o) => item(o.id, o.label, o.sub))}
    </div>
  );
}
