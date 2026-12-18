// Corps de la commande (onglet Produits) : prix, quantité, marque et designer modifiables directement dans le tableau.
import { useState } from 'react';
import { UNASSIGNED, brandOf, canEditProduct, currentUser, roundToCarton, signedVersion, useAuth, useStore } from '../data/store';
import { askNewBrand, NEW_BRAND } from '../lib/newBrand';
import type { Product, Proforma } from '../data/types';
import { money, num } from '../lib/format';
import { useDesigners } from '../lib/designers';
import { BrandLogo } from './ui';
import { toast } from './ui-shared';

const stop = (e: React.SyntheticEvent) => e.stopPropagation();
const parse = (v: string) => Number(v.replace(/\s/g, '').replace(',', '.'));

/** Champ chiffré : validé à la sortie du champ ou sur Entrée, Échap annule */
function NumCell({ value, label, onSave, show }: { value: number; label: string; onSave: (v: number) => void; show: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = parse(draft);
    setDraft(null);
    if (!Number.isFinite(v) || v === value) return;
    onSave(v);
  };
  return (
    <input
      className="ole-num"
      type="text"
      inputMode="decimal"
      aria-label={label}
      title={show}
      value={draft ?? String(value)}
      onClick={stop}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setDraft(null);
          setTimeout(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

export function PriceCell({ pf, p, price, editable, confirm }: { pf: Proforma; p: Product; price: number; editable: boolean; confirm?: boolean }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const cur = pf.currency ?? 'EUR';
  if (!editable) return <>{money(price, cur)}</>;
  return (
    <span className="ole-wrap">
      <NumCell
        value={price}
        label={`Prix d’achat ${p.ref}`}
        show={money(price, cur)}
        onSave={(v) => {
          const a = { type: 'setProformaLine' as const, id: pf.id, productId: p.id, price: v };
          if (confirm && !window.confirm(`${p.ref} : ${money(price, cur)} → ${money(v, cur)} ?`)) return;
          if (!auth.allowed(a)) return toast('Prix refusé : il doit être positif.');
          dispatch(a);
          toast(`${p.ref} : prix d’achat ${money(v, cur)}${signedVersion(pf) ? ' · commande signée : prévenez le fournisseur' : ''}`);
        }}
      />
      <small>{cur}</small>
    </span>
  );
}

export function QtyCell({ pf, p, qty, editable, confirm }: { pf: Proforma; p: Product; qty: number; editable: boolean; confirm?: boolean }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  if (!editable) return <>{num(qty)}</>;
  return (
    <NumCell
      value={qty}
      label={`Quantité ${p.ref}`}
      show={p.pcb ? `${num(qty)} pcs · arrondi au colis de ${p.pcb}` : `${num(qty)} pcs`}
      onSave={(v) => {
        const a = { type: 'setProformaLine' as const, id: pf.id, productId: p.id, qty: v };
        if (confirm && !window.confirm(`${p.ref} : ${num(qty)} → ${num(v)} pcs ?`)) return;
        if (!auth.allowed(a)) return toast('Quantité refusée : elle doit être supérieure à 0 (pour retirer le produit, annulez-le).');
        dispatch(a);
        const r = roundToCarton(v, p.pcb);
        const warn = signedVersion(pf) ? ' · commande signée : prévenez le fournisseur' : '';
        toast(`${r !== v ? `${p.ref} : ${num(r)} pcs (arrondi au colis de ${p.pcb})` : `${p.ref} : ${num(r)} pcs`}${warn}`);
      }}
    />
  );
}

export function BrandCell({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const brand = brandOf(state.brands, p.brandId);
  const known = state.brands.some((b) => b.id === p.brandId);
  const can = state.brands.length > 1 && auth.allowed({ type: 'updateProducts', items: [{ productId: p.id, patch: { brandId: p.brandId } }], source: 'fiche' });
  if (!can) return <BrandLogo brand={brand} size={10} />;
  return (
    <select
      className="ole-sel"
      aria-label={`Marque ${p.ref}`}
      value={p.brandId}
      onClick={stop}
      onChange={(e) => {
        let id = e.target.value;
        let label = state.brands.find((b) => b.id === id)?.name ?? id;
        const fresh = id === NEW_BRAND;
        if (fresh) {
          const made = askNewBrand(state, dispatch);
          if (!made) return;
          id = made.id;
          label = made.name;
        }
        const a = { type: 'updateProducts' as const, items: [{ productId: p.id, patch: { brandId: id } }], source: 'fiche' as const };
        // Marque tout juste créée : le contrôle se fait sur la liste à jour (dans le store)
        if (!fresh && !auth.allowed(a)) return toast('Changement de marque refusé.');
        dispatch(a);
        toast(`${p.ref} : marque ${label}`);
      }}
    >
      {!known && <option value={p.brandId}>{p.brandId || '—'}</option>}
      {state.brands.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
      {canEditProduct(currentUser(state)) && <option value={NEW_BRAND}>+ Nouvelle marque…</option>}
    </select>
  );
}

export function DesignerCell({ p, fallback }: { p: Product; fallback: React.ReactNode }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const designers = useDesigners();
  if (!auth.can('pack.assign')) return <>{fallback}</>;
  const opts = [...new Set([...designers, p.pack.designer])].filter((d) => d && d !== UNASSIGNED);
  return (
    <select
      className="ole-sel"
      aria-label={`Designer ${p.ref}`}
      value={p.pack.designer}
      onClick={stop}
      onChange={(e) => {
        const d = e.target.value;
        if (!auth.allowed({ type: 'reassignPack', productId: p.id, designer: d })) return toast('Affectation refusée.');
        dispatch({ type: 'reassignPack', productId: p.id, designer: d });
        toast(d === UNASSIGNED ? `${p.ref} : pack remis « À attribuer »` : `${p.ref} : pack affecté à ${d}`);
      }}
    >
      {opts.map((d) => (
        <option key={d} value={d}>
          {d}
        </option>
      ))}
      <option value={UNASSIGNED}>{UNASSIGNED}</option>
    </select>
  );
}

/** Case « Déjà développé · pack existant » : aucune étape pack à gérer pour ce produit */
export function PackExistingToggle({ p, compact }: { p: Product; compact?: boolean }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const on = !!p.pack.existing;
  const a = { type: 'setPackExisting' as const, productId: p.id, on: !on };
  if (!auth.allowed(a)) return null;
  return (
    <label className={`ole-chk ${compact ? 'sm' : ''}`} onClick={stop} title="Produit déjà développé : le pack existe, aucune étape pack (designer, validations, fournisseur)">
      <input
        type="checkbox"
        checked={on}
        aria-label={`Déjà développé, pack existant ${p.ref}`}
        onChange={() => {
          dispatch(a);
          toast(on ? `${p.ref} : étapes pack rétablies` : `${p.ref} : déjà développé, pack existant (étapes pack sautées)`);
        }}
      />
      Déjà développé · pack existant
    </label>
  );
}
