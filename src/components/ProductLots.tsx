// Suivi des lots de fabrication d'un produit : n° de lot, date de fabrication, date limite, quantité, commande et conteneur.
// Saisi par JONAS ou par le fournisseur (portail) ; chaque lot est rattaché à la commande / au conteneur qui l'a apporté.
import { useState } from 'react';
import { Boxes, Plus, Trash2 } from 'lucide-react';
import type { Product } from '../data/types';
import { canEditProduct, currentUser, useStore } from '../data/store';
import { isSupplier } from '../data/permissions';
import { toast } from './ui-shared';
import { useT } from '../i18n';

const EMPTY = { lot: '', madeOn: '', useBy: '', qty: '', proformaId: '', containerId: '', note: '' };

export default function ProductLots({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const { t, fmt } = useT();
  const u = currentUser(state);
  const can = isSupplier(u) ? u.supplierId === p.supplierId : canEditProduct(u);
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const lots = [...(p.lots ?? [])].sort((a, b) => (b.madeOn ?? b.at).localeCompare(a.madeOn ?? a.at));
  const proformas = state.proformas.filter((x) => x.lines.some((l) => l.productId === p.id));
  const containers = state.containers.filter((c) => c.allocations.some((a) => a.productId === p.id));
  const ctn = (id?: string) => state.containers.find((c) => c.id === id);
  const set = (k: keyof typeof EMPTY, v: string) => setF((x) => ({ ...x, [k]: v }));

  function add() {
    const lot = f.lot.trim();
    if (!lot) return toast(t('lot.needNo'));
    if (p.lots?.some((l) => l.lot.toLowerCase() === lot.toLowerCase())) return toast(t('lot.dup', { lot }));
    const qty = f.qty.trim() ? Number(f.qty.replace(/\s/g, '').replace(',', '.')) : undefined;
    if (qty !== undefined && !(qty > 0)) return toast(t('lot.badQty'));
    const c = ctn(f.containerId);
    dispatch({
      type: 'addLot',
      productId: p.id,
      lot: {
        lot,
        madeOn: f.madeOn || undefined,
        useBy: f.useBy || undefined,
        qty,
        proformaId: f.proformaId || c?.allocations.find((a) => a.productId === p.id)?.proformaId || undefined,
        containerId: f.containerId || undefined,
        note: f.note.trim() || undefined,
      },
    });
    toast(t('lot.added', { lot }));
    setF(EMPTY);
    setOpen(false);
  }

  return (
    <section className="card pad mt lots" aria-label={t('lot.title')}>
      <div className="row wrap gap">
        <div className="card-title" style={{ margin: 0 }}>
          <Boxes size={18} className="green" /> {t('lot.title')} {lots.length ? <span className="muted small">({lots.length})</span> : null}
        </div>
        <span className="grow" />
        {can && !open && (
          <button type="button" className="btn sm primary" onClick={() => setOpen(true)}>
            <Plus size={14} /> {t('lot.add')}
          </button>
        )}
      </div>
      <p className="small muted">{t('lot.intro')}</p>
      {open && (
        <div className="lot-form" role="group" aria-label={t('lot.add')}>
          <label>
            {t('lot.no')} *
            <input className="mx-input" value={f.lot} onChange={(e) => set('lot', e.target.value)} autoFocus />
          </label>
          <label>
            {t('lot.madeOn')}
            <input className="mx-input" type="date" value={f.madeOn} onChange={(e) => set('madeOn', e.target.value)} />
          </label>
          <label>
            {t('lot.useBy')}
            <input className="mx-input" type="date" value={f.useBy} onChange={(e) => set('useBy', e.target.value)} />
          </label>
          <label>
            {t('lot.qty')}
            <input className="mx-input" inputMode="numeric" value={f.qty} onChange={(e) => set('qty', e.target.value)} />
          </label>
          <label>
            {t('lot.container')}
            <select className="mx-input" value={f.containerId} onChange={(e) => set('containerId', e.target.value)}>
              <option value="">—</option>
              {containers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.number ?? c.id} · {c.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('lot.order')}
            <select className="mx-input" value={f.proformaId} onChange={(e) => set('proformaId', e.target.value)}>
              <option value="">—</option>
              {proformas.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.id} · {x.title}
                </option>
              ))}
            </select>
          </label>
          <label className="wide">
            {t('lot.note')}
            <input className="mx-input" value={f.note} onChange={(e) => set('note', e.target.value)} />
          </label>
          <div className="row gap wide" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn sm" onClick={() => (setF(EMPTY), setOpen(false))}>
              {t('mx.cancel')}
            </button>
            <button type="button" className="btn sm primary" onClick={add}>
              {t('lot.save')}
            </button>
          </div>
        </div>
      )}
      {lots.length ? (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('lot.no')}</th>
                <th>{t('lot.madeOn')}</th>
                <th>{t('lot.useBy')}</th>
                <th className="num">{t('lot.qty')}</th>
                <th>{t('lot.container')}</th>
                <th>{t('lot.order')}</th>
                <th>{t('lot.by')}</th>
                {can && <th />}
              </tr>
            </thead>
            <tbody>
              {lots.map((l) => (
                <tr key={l.id}>
                  <td className="bold">{l.lot}</td>
                  <td>{l.madeOn ? fmt.fdate(l.madeOn) : '—'}</td>
                  <td>{l.useBy ? fmt.fdate(l.useBy) : '—'}</td>
                  <td className="num">{l.qty ? fmt.num(l.qty) : '—'}</td>
                  <td>{l.containerId ? `${ctn(l.containerId)?.number ?? ''} ${l.containerId}`.trim() : '—'}</td>
                  <td>{l.proformaId ?? '—'}</td>
                  <td className="xs muted">
                    {l.by} · {fmt.fdate(l.at.slice(0, 10))}
                    {l.note ? <div>{l.note}</div> : null}
                  </td>
                  {can && (
                    <td>
                      <button type="button" className="btn xs ghost" aria-label={t('lot.remove', { lot: l.lot })} onClick={() => dispatch({ type: 'removeLot', productId: p.id, lotId: l.id })}>
                        <Trash2 size={13} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        !open && <p className="small muted">{t('lot.none')}</p>
      )}
    </section>
  );
}
