import { RefreshCw } from 'lucide-react';
import type { Product } from '../data/types';
import { useAuth, useStore } from '../data/store';
import { fdate } from '../lib/format';
import { toast } from './ui-shared';

/** Tag « Mettre à jour ERP » : la fiche suit les documents fournisseur (facture, packing list), l'ERP est à corriger */
export default function ErpTag({ p, small }: { p: Product; small?: boolean }) {
  const u = p.erpUpdate;
  if (!u) return null;
  const label = `Mettre à jour l'ERP (${fdate(u.at)}, d'après ${u.source}) : ${u.fields.map((x) => `${x.label} ERP ${x.erp} → ${x.doc}`).join(' ; ')}`;
  return (
    <span className={`pill orange erp-tag${small ? ' sm' : ''}`} title={label} aria-label={label}>
      <RefreshCw size={small ? 10 : 13} /> Mettre à jour ERP
    </span>
  );
}

/** Détail de l'écart et bouton « ERP mis à jour » (retire le tag) */
export function ErpUpdateBox({ p }: { p: Product }) {
  const { dispatch } = useStore();
  const { allowed } = useAuth();
  const u = p.erpUpdate;
  if (!u) return null;
  const a = { type: 'clearErpUpdate' as const, productId: p.id };
  return (
    <div className="erp-box" role="note" aria-label={`Mettre à jour ERP ${p.ref}`}>
      <RefreshCw size={16} />
      <span>
        <b>À reporter dans l'ERP</b> · {u.fields.map((x) => `${x.label} : ${x.erp} → ${x.doc}`).join(' · ')} <small>(d'après {u.source})</small>
      </span>
      {allowed(a) && (
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            dispatch(a);
            toast(`${p.ref} : ERP mis à jour`);
          }}
        >
          ERP mis à jour
        </button>
      )}
    </div>
  );
}
