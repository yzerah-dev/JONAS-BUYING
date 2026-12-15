import { useState } from 'react';
import { useFold } from '../lib/useFold';
import { Boxes, CheckCircle2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { canEditProduct, currentUser, productQuantities, useStore } from '../data/store';
import type { AssortmentItem, Product } from '../data/types';
import { useT } from '../i18n/context';
import { useBlobUrl } from '../lib/blobUrl';
import { toast } from './ui-shared';

const COLORS = ['#e8a0b4', '#d9b8a0', '#222222', '#9db59a', '#2e4a7d', '#f2b134'];

function Thumb({ item }: { item: AssortmentItem }) {
  const url = useBlobUrl(item.image?.fileId);
  return url ? <img className="as-img" src={url} alt={item.name} /> : <span className="as-swatch" style={{ background: item.hex || '#e9efed' }} />;
}

/**
 * Assortiment du colis : coloris / modèles et nombre de pièces de chacun par carton, total contrôlé avec le colisage.
 * Fiche produit JONAS (modifiable par les acheteurs, la Direction, le Pilote) et portail fournisseur (lecture).
 */
export default function AssortmentCard({ p, readOnly }: { p: Product; readOnly?: boolean }) {
  const { state, dispatch } = useStore();
  const { t, fmt } = useT();
  const canEdit = !readOnly && canEditProduct(currentUser(state));
  const [folded, toggleFold] = useFold('assortment');
  const saved = p.assortment ?? [];
  const [rows, setRows] = useState<{ name: string; qty: string; hex: string; image?: AssortmentItem['image'] }[]>(() =>
    saved.map((i) => ({ name: i.name, qty: String(i.perCarton), hex: i.hex ?? '#e9efed', image: i.image })),
  );
  const items: AssortmentItem[] = rows.map((r) => ({
    name: r.name.trim(),
    perCarton: Math.max(0, Math.round(Number(r.qty.replace(/\D/g, '')) || 0)),
    hex: r.hex,
    ...(r.image ? { image: r.image } : {}),
  }));
  const shown = readOnly || !canEdit ? saved : items;
  // Total et écart calculés sur ce qui est affiché (en lecture : l'assortiment enregistré, toujours à jour)
  const total = shown.reduce((s, i) => s + i.perCarton, 0);
  const diff = total - p.pcb;
  const dirty = JSON.stringify(items) !== JSON.stringify(saved.map((i) => ({ name: i.name, perCarton: i.perCarton, hex: i.hex ?? '#e9efed', ...(i.image ? { image: i.image } : {}) })));
  const valid = items.every((i) => i.name);
  const set = (k: number, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r, i) => (i === k ? { ...r, ...patch } : r)));
  const save = () => {
    dispatch({ type: 'setAssortment', productId: p.id, items });
    toast(t('as.saved'));
  };
  const fromAdvice = () => setRows((p.marketing?.colorways ?? []).map((c) => ({ name: c.name, qty: String(c.perCarton), hex: c.hex, image: c.image })));
  // Répartition de la quantité commandée (ou prévue) en colis
  const ordered = productQuantities(state, p.id).ordered || p.targetQty || 0;
  const cartons = p.pcb ? Math.ceil(ordered / p.pcb) : 0;

  if (!canEdit && !saved.length) return null;
  return (
    <section className="card pad mt as" aria-label={t('as.title')}>
      <div className="card-title">
        <Boxes size={18} className="green" /> {t('as.title')}
        <span className="grow" />
        <button type="button" className="btn xs ghost" aria-expanded={!folded} onClick={toggleFold}>
          {folded ? t('mx.show') : t('mx.hide')}
        </button>
        {canEdit && !!p.marketing?.colorways.length && (
          <button type="button" className="btn sm ghost" onClick={fromAdvice}>
            <Sparkles size={14} /> {t('as.fromAdvice')}
          </button>
        )}
      </div>
      {!folded && (
        <>
          <p className="small muted" style={{ marginTop: -6 }}>
            {t('as.sub')}
          </p>
          {canEdit ? (
            <div className="as-rows">
              {rows.length === 0 && <div className="as-empty">{t('as.empty')}</div>}
              {rows.map((r, k) => (
                <div key={k} className="as-row">
                  <label className="as-color" title={t('as.color')}>
                    <input type="color" value={r.hex} aria-label={`${t('as.color')} ${k + 1}`} onChange={(e) => set(k, { hex: e.target.value })} />
                  </label>
                  <input className="input" placeholder={t('as.name')} aria-label={`${t('as.name')} ${k + 1}`} value={r.name} onChange={(e) => set(k, { name: e.target.value })} />
                  <input className="input as-qty" inputMode="numeric" aria-label={`${t('as.qty')} ${k + 1}`} value={r.qty} onChange={(e) => set(k, { qty: e.target.value })} />
                  <span className="small muted">{t('as.qty')}</span>
                  <button type="button" className="icon-btn" aria-label={`${t('as.remove')} ${r.name || k + 1}`} onClick={() => setRows(rows.filter((_, i) => i !== k))}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <button type="button" className="btn sm" onClick={() => setRows([...rows, { name: '', qty: '', hex: COLORS[rows.length % COLORS.length] }])}>
                <Plus size={14} /> {t('as.add')}
              </button>
            </div>
          ) : (
            <div className="as-view">
              {shown.map((i, k) => (
                <div key={`${i.name}-${k}`} className="as-item">
                  <Thumb item={i} />
                  <b>{i.name}</b>
                  <span className="grow" />
                  <b className="as-n">{i.perCarton}</b>
                  <small className="muted">{t('as.qty')}</small>
                </div>
              ))}
            </div>
          )}
          {shown.length > 0 && (
            <>
              <div className="as-bar" aria-hidden>
                {shown.map((i, k) => (
                  <span key={`${i.name}-${k}`} style={{ flex: Math.max(1, i.perCarton), background: i.hex || '#cfd8d5' }} title={`${i.name} · ${i.perCarton}`} />
                ))}
              </div>
              <div className={`as-total ${diff === 0 ? 'ok' : 'ko'}`}>
                {diff === 0 && <CheckCircle2 size={15} />}
                <b>{t('as.total', { n: shown.reduce((s, i) => s + i.perCarton, 0), pcb: p.pcb })}</b>
                <span>{diff === 0 ? t('as.ok') : diff < 0 ? t('as.missing', { n: -diff }) : t('as.over', { n: diff })}</span>
                <span className="grow" />
                {canEdit && diff !== 0 && total > 0 && (
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => {
                      dispatch({ type: 'updateProducts', items: [{ productId: p.id, patch: { pcb: total } }] });
                      toast(t('as.setPcb', { n: total }));
                    }}
                  >
                    {t('as.setPcb', { n: total })}
                  </button>
                )}
              </div>
              {ordered > 0 && diff === 0 && (
                <div className="small muted">
                  {t('as.cartons', {
                    q: fmt.num(ordered),
                    c: fmt.num(cartons),
                    lines: shown.map((i) => `${i.name} ${fmt.num(i.perCarton * cartons)}`).join(' · '),
                  })}
                </div>
              )}
            </>
          )}
          {canEdit && (
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn primary" disabled={!dirty || !valid} onClick={save}>
                {t('as.save')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
