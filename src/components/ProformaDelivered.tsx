import { useState } from 'react';
import { PackageCheck, X } from 'lucide-react';
import { deliveryDateError, useAuth, useStore, PROFORMA_STATUS_LABEL } from '../data/store';
import type { Proforma } from '../data/types';
import { toast, backdrop } from './ui-shared';
import { TODAY, fdate } from '../lib/format';

/** Pastille « Livrée le … » : proforma marquée livrée à la main */
export function DeliveredPill({ pf }: { pf: Proforma }) {
  if (!pf.delivered) return null;
  return (
    <span className="pill green" title={`Marquée livrée par ${pf.delivered.by} le ${fdate(pf.delivered.at)}`}>
      Livrée le {fdate(pf.delivered.on)}
    </span>
  );
}

/**
 * Bouton « Marquer livrée » : passe la proforma directement en « Arrivé » avec la date de livraison
 * (droit « Bookings, départ, réception, ETA »). Déjà livrée : « Modifier la date de livraison ».
 */
export function DeliveredButton({ pf }: { pf: Proforma }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  // Droit vérifié avec une date valide différente de l'actuelle
  const probe = pf.delivered?.on === TODAY ? '2000-01-01' : TODAY;
  if (!auth.allowed({ type: 'markProformaDelivered', id: pf.id, date: probe })) return null;
  return (
    <>
      <button type="button" className={pf.delivered ? 'btn' : 'btn primary'} onClick={() => setOpen(true)} data-testid="pf-delivered-btn">
        <PackageCheck size={16} /> {pf.delivered ? 'Modifier la date de livraison' : 'Marquer livrée'}
      </button>
      {open && <DeliveredDialog pf={pf} onClose={() => setOpen(false)} />}
    </>
  );
}

function DeliveredDialog({ pf, onClose }: { pf: Proforma; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [date, setDate] = useState(pf.delivered?.on ?? TODAY);
  const err = deliveryDateError(date);
  const same = date === pf.delivered?.on;
  const ctns = state.containers.filter((c) => c.allocations.some((a) => a.proformaId === pf.id));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (err || same) return;
    dispatch({ type: 'markProformaDelivered', id: pf.id, date });
    toast(pf.delivered ? `${pf.id} : date de livraison → ${fdate(date)}` : `${pf.id} livrée le ${fdate(date)}`);
    onClose();
  };
  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <form className="card rc-dialog bk-dialog" role="dialog" aria-label={`Marquer ${pf.id} livrée`} onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <header className="rc-head">
          <div>
            <h2>{pf.delivered ? 'Modifier la date de livraison' : `Marquer ${pf.id} livrée`}</h2>
            <span className="muted small">{pf.title}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>
        <div className="bk-form" style={{ display: 'grid', gap: 10 }}>
          <label>
            <span className="small bold">Date de livraison</span>
            <input className="input" type="date" value={date} max={TODAY} required onChange={(e) => setDate(e.target.value)} aria-label="Date de livraison" />
          </label>
          {err && date && <div className="small red">{err}</div>}
          {!pf.delivered && (
            <div className="small muted">
              Statut : {PROFORMA_STATUS_LABEL[pf.status]} → {PROFORMA_STATUS_LABEL.arrive}. La commande reste livrée, même si ses conteneurs ne suivent pas.
            </div>
          )}
          {ctns.length > 0 && (
            <div className="small muted">
              Conteneur{ctns.length > 1 ? 's' : ''} {ctns.map((c) => c.number ?? c.label ?? c.id).join(', ')} : inchangé{ctns.length > 1 ? 's' : ''} (pas de réception au stock).
            </div>
          )}
        </div>
        <footer className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            Fermer
          </button>
          <button type="submit" className="btn primary" disabled={!!err || same}>
            <PackageCheck size={16} /> {pf.delivered ? 'Enregistrer la date' : 'Marquer livrée'}
          </button>
        </footer>
      </form>
    </div>
  );
}
