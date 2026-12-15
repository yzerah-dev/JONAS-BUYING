import { useState } from 'react';
import { Calculator, Save } from 'lucide-react';
import { canEditProduct, currentUser, DEFAULT_LANDED, landedCost, landedSettings, purchasePrice, useAuth, useStore } from '../data/store';
import type { Currency, LandedSettings, Product } from '../data/types';
import { dec, money } from '../lib/format';
import { toast } from './ui-shared';
import { useFold } from '../lib/useFold';

/** Montants unitaires : 3 décimales (quelques centimes de fret par pièce) */
const EUR3 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 3, maximumFractionDigits: 3 });
const eur = (v: number) => EUR3.format(v);
const num = (v: string) => Number(v.replace(',', '.').replace(/[^\d.]/g, ''));

/**
 * Fiche produit › Prix de revient unitaire (rendu entrepôt, hors TVA) : PA converti, fret et frais d'approche au m³,
 * droits de douane et antidumping sur la valeur CIF. Code SH et taux modifiables par l'équipe produit.
 */
export default function LandedCostCard({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const edit = canEditProduct(currentUser(state));
  const c = landedCost(state, p);
  const [folded, toggleFold] = useFold('landed');
  const L = landedSettings(state);
  const pa = purchasePrice(state, p.id);
  const [hs, setHs] = useState(p.customs?.hs ?? '');
  const [duty, setDuty] = useState(p.customs?.duty !== undefined ? String(p.customs.duty).replace('.', ',') : '');
  const [ad, setAd] = useState(p.customs?.antidumping ? String(p.customs.antidumping).replace('.', ',') : '');
  const changed = hs.trim() !== (p.customs?.hs ?? '') || (duty ? num(duty) : undefined) !== p.customs?.duty || (ad ? num(ad) : 0) !== (p.customs?.antidumping ?? 0);
  const rows: [string, number, string?][] = [
    [`PA ${pa.currency !== 'EUR' ? `(${money(pa.price, pa.currency)} × ${dec(state.settings.fx[pa.currency] ?? 1, 3)})` : ''}`.trim(), c.pa],
    [`Fret maritime (${L.container}, ${dec(c.cbmPiece * 1000, 2)} dm³ / pièce)`, c.freight],
    ['Frais d’approche (transitaire, port, livraison)', c.fees],
    [`Droits de douane ${dec(c.dutyPct, 1)} % × valeur CIF ${eur(c.customsValue)}`, c.duty],
    ...(c.antidumpingPct ? ([[`Antidumping ${dec(c.antidumpingPct, 1)} % × valeur CIF`, c.antidumping, 'red']] as [string, number, string][]) : []),
  ];
  return (
    <section className="card pad lc-card" aria-label="Prix de revient">
      <div className="card-title">
        <Calculator size={18} className="green" /> Prix de revient unitaire
        <div className="grow" />
        <b className="lc-total">{eur(c.total)}</b>
        <button type="button" className="btn xs ghost" aria-expanded={!folded} onClick={toggleFold}>
          {folded ? 'Afficher' : 'Masquer'}
        </button>
      </div>
      {!folded && (
        <>
          <table className="tbl lc-tbl">
            <tbody>
              {rows.map(([l, v, cls]) => (
                <tr key={l}>
                  <td className={cls}>{l}</td>
                  <td className={`num ${cls ?? ''}`}>{eur(v)}</td>
                </tr>
              ))}
              <tr className="lc-sum">
                <td>
                  Prix de revient (hors TVA) <small className="muted">· coefficient {c.pa > 0 ? dec(c.total / c.pa, 2) : '—'} sur le PA</small>
                </td>
                <td className="num">{eur(c.total)}</td>
              </tr>
            </tbody>
          </table>
          <p className="small lc-terms">
            <b>
              Incoterm {c.incoterm} · origine {c.origin || 'non renseignée'}
            </b>
            {c.notes.length > 0 && <> — {c.notes.join(' · ')}</>}
            <span className="muted"> (incoterm et pays : fiche fournisseur › Conditions & usine)</span>
          </p>
          {!c.cbmPiece && (c.freight > 0 || !c.eu) && <p className="small orange">Colisage ou CBM carton manquant : le transport n’est pas compté.</p>}
          <div className="lc-customs">
            <label>
              <span>Code SH (douane)</span>
              <input className="input" aria-label="Code SH" placeholder="ex. 3924 10 00" value={hs} disabled={!edit} onChange={(e) => setHs(e.target.value)} />
            </label>
            <label>
              <span>Droits de douane (%)</span>
              <input className="input" aria-label="Droits de douane (%)" inputMode="decimal" placeholder="ex. 6,5" value={duty} disabled={!edit} onChange={(e) => setDuty(e.target.value)} />
            </label>
            <label>
              <span>Antidumping (%)</span>
              <input className="input" aria-label="Antidumping (%)" inputMode="decimal" placeholder="0 si aucun" value={ad} disabled={!edit} onChange={(e) => setAd(e.target.value)} />
            </label>
            {edit && (
              <button
                type="button"
                className="btn primary"
                disabled={!changed}
                onClick={() => {
                  dispatch({ type: 'setProductCustoms', productId: p.id, customs: { hs, duty: duty ? num(duty) : undefined, antidumping: ad ? num(ad) : 0 } });
                  toast(`Douane ${p.ref} enregistrée`);
                }}
              >
                <Save size={15} /> Enregistrer
              </button>
            )}
          </div>
          <p className="xs muted" style={{ margin: 0 }}>
            Hypothèses (Paramètres › Prix de revient) : fret {L.container} {money(L.freight[L.container], L.freightCurrency)}, frais d’approche {money(L.fees, 'EUR')} par conteneur, remplissage{' '}
            {L.fill} %. Valeur en douane = PA + fret (CIF). Hors TVA (récupérable).
          </p>
        </>
      )}
    </section>
  );
}

/** Paramètres › Prix de revient : fret par conteneur, frais d'approche, taux de remplissage */
export function LandedSettingsCard() {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const edit = auth.can('proforma.sign') || auth.can('finance.pay');
  const L = landedSettings(state);
  const [f, setF] = useState(() => ({
    hc: String(L.freight['40HC']),
    c40: String(L.freight['40']),
    c20: String(L.freight['20']),
    cur: L.freightCurrency,
    fees: String(L.fees),
    fill: String(L.fill),
    container: L.container,
  }));
  const next: LandedSettings = {
    freight: { '40HC': num(f.hc) || 0, '40': num(f.c40) || 0, '20': num(f.c20) || 0 },
    freightCurrency: f.cur,
    fees: num(f.fees) || 0,
    fill: num(f.fill) || DEFAULT_LANDED.fill,
    container: f.container,
  };
  const field = (k: 'hc' | 'c40' | 'c20' | 'fees' | 'fill', label: string) => (
    <label>
      <span>{label}</span>
      <input className="input" inputMode="decimal" aria-label={label} value={f[k]} disabled={!edit} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <section className="card pad" aria-label="Prix de revient">
      <div className="card-title">
        <Calculator size={18} className="green" /> Prix de revient · hypothèses
      </div>
      <p className="small muted">Servent au prix de revient de chaque produit : le fret et les frais d’approche sont répartis au m³ du conteneur de référence, rempli au taux indiqué.</p>
      <div className="lc-customs">
        {field('hc', 'Fret 40HC')}
        {field('c40', 'Fret 40’')}
        {field('c20', 'Fret 20’')}
        <label>
          <span>Devise du fret</span>
          <select className="input" aria-label="Devise du fret" value={f.cur} disabled={!edit} onChange={(e) => setF({ ...f, cur: e.target.value as Currency })}>
            {(['USD', 'EUR', 'CNY'] as Currency[]).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {field('fees', 'Frais d’approche / conteneur (€)')}
        {field('fill', 'Remplissage moyen (%)')}
        <label>
          <span>Conteneur de référence</span>
          <select className="input" aria-label="Conteneur de référence" value={f.container} disabled={!edit} onChange={(e) => setF({ ...f, container: e.target.value as LandedSettings['container'] })}>
            {(['40HC', '40', '20'] as const).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {edit && (
          <button
            type="button"
            className="btn primary"
            disabled={!(next.fill > 0 && next.fill <= 100)}
            onClick={() => {
              dispatch({ type: 'setLanded', landed: next });
              toast('Hypothèses du prix de revient enregistrées');
            }}
          >
            <Save size={15} /> Enregistrer
          </button>
        )}
      </div>
    </section>
  );
}
