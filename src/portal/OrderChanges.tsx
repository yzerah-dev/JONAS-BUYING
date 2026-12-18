// Portail, détail d'une commande : commande en retard (nouvelle date + motif) et demandes de modification d'une commande signée
import { useState } from 'react';
import { AlertTriangle, PenLine } from 'lucide-react';
import { signedVersion, useAuth, useStore } from '../data/store';
import type { Product, Proforma } from '../data/types';
import { addDays, TODAY } from '../lib/format';
import { useT } from '../i18n';
import { toast } from '../components/ui-shared';
import { pfLate } from './supplierActions';

/** Départ prévu dépassé et rien n'est parti : « Late » en rouge, nouvelle date obligatoire avec motif (JONAS est prévenu) */
export function LateBox({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const { t, fmt } = useT();
  const [etd, setEtd] = useState(addDays(TODAY, 14));
  const [reason, setReason] = useState('');
  if (!pfLate(state, pf)) return null;
  const a = { type: 'supplierReschedule' as const, id: pf.id, etd, reason };
  return (
    <section className="card pad mb late-box" role="region" aria-label={t('late.title')}>
      <div className="card-title red">
        <AlertTriangle size={18} /> {t('late.title')}
      </div>
      <p className="small">{t('late.text', { date: fmt.fdate(pf.etd) })}</p>
      <div className="row wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label>
          <span className="small">{t('late.newDate')}</span>
          <input className="input" type="date" min={TODAY} value={etd} onChange={(e) => setEtd(e.target.value)} aria-label={t('late.newDate')} />
        </label>
        <label className="grow">
          <span className="small">{t('late.reason')}</span>
          <input className="input" value={reason} placeholder={t('late.reasonPh')} onChange={(e) => setReason(e.target.value)} aria-label={t('late.reason')} />
        </label>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            if (!rescheduleOk(state, a)) return toast(t('late.invalid'));
            dispatch(a);
            toast(t('late.sent', { date: fmt.fdate(etd) }));
          }}
        >
          {t('late.send')}
        </button>
      </div>
    </section>
  );
}
// Contrôle simple (date ≥ aujourd'hui, motif) : la règle complète est dans isAllowed
const rescheduleOk = (_s: unknown, a: { etd: string; reason: string }) => /^\d{4}-\d{2}-\d{2}$/.test(a.etd) && a.etd >= TODAY && a.reason.trim().length >= 3;

/** Commande signée : prix et quantités en lecture seule ; « Demander une modification » envoie la demande à JONAS */
export function RequestChange({ pf, p }: { pf: Proforma; p: Product }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const line = pf.lines.find((l) => l.productId === p.id);
  const [qty, setQty] = useState(String(line?.qty ?? ''));
  const [price, setPrice] = useState(String(line?.price ?? ''));
  const [reason, setReason] = useState('');
  if (!line || !signedVersion(pf)) return null;
  const pending = pf.changeRequests?.find((r) => r.productId === p.id && r.status === 'pending');
  if (pending) return <span className="pill violet">{t('chg.pending')}</span>;
  const can = auth.allowed({ type: 'requestLineChange', id: pf.id, productId: p.id, qty: line.qty, reason: 'xxx' });
  if (!can) return null;
  if (!open)
    return (
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>
        <PenLine size={13} /> {t('chg.ask')}
      </button>
    );
  const q = Number(qty.replace(',', '.'));
  const pr = Number(price.replace(',', '.'));
  const a = {
    type: 'requestLineChange' as const,
    id: pf.id,
    productId: p.id,
    ...(q !== line.qty ? { qty: q } : {}),
    ...(pr !== line.price ? { price: pr } : {}),
    reason,
  };
  return (
    <div className="chg-form" role="group" aria-label={`${t('chg.ask')} ${p.ref}`}>
      <input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label={`${t('col.qty')} ${p.ref}`} />
      <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} aria-label={`${t('col.price')} ${p.ref}`} />
      <input className="input" value={reason} placeholder={t('chg.reason')} onChange={(e) => setReason(e.target.value)} aria-label={`${t('chg.reason')} ${p.ref}`} />
      <button
        type="button"
        className="btn sm primary"
        onClick={() => {
          if (!auth.allowed(a)) return toast(t('chg.invalid'));
          dispatch(a);
          setOpen(false);
          toast(t('chg.sent', { ref: p.ref }));
        }}
      >
        {t('chg.send')}
      </button>
    </div>
  );
}
