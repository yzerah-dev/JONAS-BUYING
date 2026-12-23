import { Plus, Trash2 } from 'lucide-react';
import { ProductPic } from './ui';
import { currentUser, manualCodes, roundToCarton, useStore } from '../data/store';
import { isSupplier } from '../data/permissions';
import { emptyLine, jonasRefClash, toNum, type EditLine } from '../lib/editLines';
import { useT } from '../i18n';
import { askNewBrand, NEW_BRAND } from '../lib/newBrand';
import Combobox from './Combobox';

/** Éditeur de lignes : produit (saisie avec suggestions ou nouveau produit), quantité, prix, montant */
export default function LinesEditor({
  supplierId,
  currency,
  lines,
  setLines,
  roundCartons,
  defaultBrand,
}: {
  supplierId: string;
  currency: string;
  lines: EditLine[];
  setLines: (l: EditLine[]) => void;
  /** Commande JONAS : quantités arrondies au colis supérieur */
  roundCartons?: boolean;
  /** Nom de la marque par défaut de la commande (lignes de nouveaux produits sans marque choisie) */
  defaultBrand?: string;
}) {
  const { state, dispatch } = useStore();
  const { t, fmt, td } = useT();
  const supplierSide = isSupplier(currentUser(state));
  const products = state.products.filter((p) => p.supplierId === supplierId);
  // Produits JONAS d'un autre fournisseur reconnus par leur référence : proposés aussi
  const others = state.products.filter((p) => p.supplierId !== supplierId && lines.some((l) => l.productId === p.id));
  const options = [{ id: 'new', label: t('ex.newProduct') }, ...[...products, ...others].map((p) => ({ id: p.id, label: `${p.ref} · ${td(p.name)}`, keywords: `${p.ean} ${p.supplierRef ?? ''}` }))];
  // Codes saisis sur les lignes : réf. JONAS déjà prise ou gencode invalide signalés (rien n'est généré)
  const codes = manualCodes(
    state,
    lines.filter((l) => l.productId === 'new').map((l) => ({ ref: l.jonasRef, ean: l.ean })),
  );
  const codeOf = (i: number) => codes[lines.slice(0, i).filter((l) => l.productId === 'new').length];
  const set = (i: number, patch: Partial<EditLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const hasPhotos = lines.some((l) => !!l.photo);
  // Colisage de la ligne (produit existant, ou saisi pour un nouveau produit)
  const pcbOf = (l: EditLine) => Math.round((l.productId === 'new' ? toNum(l.pcb ?? '') : state.products.find((p) => p.id === l.productId)?.pcb) || 0);
  const rounded = (l: EditLine) => {
    const q = Math.round(toNum(l.qty) || 0);
    const pcb = pcbOf(l);
    return roundCartons && q > 0 && pcb > 1 ? roundToCarton(q, pcb) : q;
  };
  const total = lines.reduce((s, l) => s + (roundCartons ? rounded(l) : toNum(l.qty) || 0) * (toNum(l.price) || 0), 0);
  const badge = (l: EditLine) =>
    l.by === 'ref' ? (
      <span className="pill green">
        {t('ex.matchRef')}
        {state.products.find((p) => p.id === l.productId && p.supplierId !== supplierId) ? ` · ${t('ex.otherSupplier')}` : ''}
      </span>
    ) : l.by === 'ean' ? (
      <span className="pill green">{t('ex.matchEan')}</span>
    ) : l.by === 'nom' ? (
      <span className="pill orange">{t('ex.matchName')}</span>
    ) : l.productId === 'new' ? (
      <span className="pill violet">{t('ex.new')}</span>
    ) : null;
  return (
    <div className={`np-lines ${hasPhotos ? 'with-pic' : ''}`}>
      <b className="small">{t('np.lines')}</b>
      <div className="np-line np-head xs muted" aria-hidden>
        {hasPhotos && <span />}
        <span>{t('col.product')}</span>
        <span>{t('np.qty')}</span>
        <span>
          {t('np.price')} ({currency})
        </span>
        <span className="np-amount">{t('np.amount')}</span>
        <span />
      </div>
      {lines.map((l, i) => (
        <div key={i} className={`np-line-wrap ${l.productId === 'new' ? 'is-new' : ''}`}>
          <div className="np-line">
            {hasPhotos && (
              <span className="np-pic" title={l.photo ? t('ph.fromDoc') : undefined}>
                {l.photo && <ProductPic product={{ emoji: '', name: t('ph.fromDoc') }} src={l.photo} />}
              </span>
            )}
            <div className="np-prod">
              <Combobox id={`ln-prod-${i}`} value={l.productId} options={options} placeholder={t('ex.search')} onChange={(v) => set(i, { productId: v, by: v === 'new' ? 'new' : undefined })} />
              {badge(l)}
            </div>
            <input
              aria-label={`${t('np.qty')} ${i + 1}`}
              className="input"
              inputMode="numeric"
              placeholder={t('np.qty')}
              value={l.qty}
              onChange={(e) => set(i, { qty: e.target.value })}
              onBlur={() => {
                // Arrondi au colis supérieur dès la sortie du champ
                const r = rounded(l);
                if (roundCartons && r !== Math.round(toNum(l.qty) || 0)) set(i, { qty: String(r) });
              }}
            />
            <input
              aria-label={`${t('np.price')} ${i + 1}`}
              className="input"
              inputMode="decimal"
              placeholder={`${t('np.price')} (${currency})`}
              value={l.price}
              onChange={(e) => set(i, { price: e.target.value })}
            />
            <span className="np-amount">{fmt.num((roundCartons ? rounded(l) : toNum(l.qty) || 0) * (toNum(l.price) || 0))}</span>
            <button type="button" className="icon-btn" aria-label={t('np.removeLine')} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
              <Trash2 size={16} />
            </button>
          </div>
          {roundCartons && pcbOf(l) > 1 && rounded(l) > 0 && (
            <div className={`np-ctn small ${rounded(l) !== Math.round(toNum(l.qty) || 0) ? 'orange' : 'muted'}`}>
              {rounded(l) !== Math.round(toNum(l.qty) || 0)
                ? t('np.roundedUp', { qty: fmt.num(rounded(l)), ctn: fmt.num(rounded(l) / pcbOf(l)), pcb: pcbOf(l) })
                : t('np.cartons', { ctn: fmt.num(rounded(l) / pcbOf(l)), pcb: pcbOf(l) })}
            </div>
          )}
          {jonasRefClash(l, state.products) && (
            <div className="np-clash small">
              {t('ex.clash', { ref: jonasRefClash(l, state.products)!.ref, name: td(jonasRefClash(l, state.products)!.name) })}{' '}
              <button type="button" className="btn sm" onClick={() => set(i, { productId: jonasRefClash(l, state.products)!.id, by: 'ref' })}>
                {t('ex.useIt')}
              </button>
            </div>
          )}
          {l.productId === 'new' && (
            <div className={`np-new ${supplierSide ? '' : 'with-brand'}`}>
              {supplierSide ? (
                <div className="np-codes small">{t('ex.jonasCodesLater')}</div>
              ) : (
                <div className="np-codes np-codes-in">
                  <label>
                    <small>Ancienne réf.</small>
                    <input aria-label={`Ancienne réf. ${i + 1}`} className="input" placeholder="—" value={l.oldRef ?? ''} onChange={(e) => set(i, { oldRef: e.target.value })} />
                  </label>
                  <label>
                    <small>Réf. JONAS</small>
                    <input
                      aria-label={`Réf. JONAS ${i + 1}`}
                      className={`input ${l.jonasRef?.trim() && !codeOf(i)?.ref ? 'bad' : ''}`}
                      placeholder="À saisir"
                      value={l.jonasRef ?? ''}
                      onChange={(e) => set(i, { jonasRef: e.target.value })}
                    />
                    {l.jonasRef?.trim() && !codeOf(i)?.ref && <small className="red">Réf. déjà utilisée</small>}
                  </label>
                  <label>
                    <small>Gencode TCI</small>
                    <input
                      aria-label={`Gencode TCI ${i + 1}`}
                      className={`input ${l.ean?.trim() && !codeOf(i)?.ean ? 'bad' : ''}`}
                      inputMode="numeric"
                      placeholder="À saisir"
                      value={l.ean ?? ''}
                      onChange={(e) => set(i, { ean: e.target.value })}
                    />
                    {l.ean?.trim() && !codeOf(i)?.ean && <small className="red">Gencode invalide ou déjà utilisé</small>}
                  </label>
                </div>
              )}
              <label>
                <small>{t('ex.ref')}</small>
                <input aria-label={`${t('ex.ref')} ${i + 1}`} className="input" placeholder="—" value={l.ref ?? ''} onChange={(e) => set(i, { ref: e.target.value })} />
              </label>
              <label>
                <small>{t('ex.name')}</small>
                <input aria-label={`${t('ex.name')} ${i + 1}`} className="input" title={l.name} value={l.name ?? ''} onChange={(e) => set(i, { name: e.target.value })} />
              </label>
              {!supplierSide && (
                <label>
                  <small>Marque</small>
                  <select
                    aria-label={`Marque ${i + 1}`}
                    className="input"
                    value={l.brandId ?? ''}
                    onChange={(e) => {
                      if (e.target.value === NEW_BRAND) {
                        const made = askNewBrand(state, dispatch);
                        if (made) set(i, { brandId: made.id });
                        return;
                      }
                      set(i, { brandId: e.target.value || undefined });
                    }}
                  >
                    <option value="">{defaultBrand ? `Par défaut (${defaultBrand})` : 'Par défaut'}</option>
                    {state.brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {b.tagline ? ` ${b.tagline}` : ''}
                      </option>
                    ))}
                    <option value={NEW_BRAND}>+ Nouvelle marque…</option>
                  </select>
                </label>
              )}
              <label>
                <small>{t('ex.pcb')}</small>
                <input aria-label={`${t('ex.pcb')} ${i + 1}`} className="input" inputMode="numeric" value={l.pcb ?? ''} onChange={(e) => set(i, { pcb: e.target.value })} />
              </label>
              <label>
                <small>{t('ex.cbm')}</small>
                <input
                  aria-label={`${t('ex.cbm')} ${i + 1}`}
                  className="input"
                  inputMode="decimal"
                  placeholder={t('ex.cbmUnknown')}
                  title={t('ex.cbmUnknown')}
                  value={l.cbm ?? ''}
                  onChange={(e) => set(i, { cbm: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>
      ))}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="btn sm" onClick={() => setLines([...lines, emptyLine()])}>
          <Plus size={14} /> {t('np.addLine')}
        </button>
        <b>
          {t('np.total')} : {fmt.num(total)} {currency}
        </b>
      </div>
    </div>
  );
}
