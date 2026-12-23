// Articles d'une commande sans m³/carton (CBM) : alerte côté JONAS (liste, fiche commande), demande au fournisseur (e-mail),
// et saisie des dimensions carton par le fournisseur dans son espace (le m³ est calculé).
import { useState } from 'react';
import { Box, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cartonAlertOn, missingCarton, useAuth, useStore } from '../data/store';
import type { Product, Proforma } from '../data/types';
import { useT } from '../i18n';
import { fdate } from '../lib/format';
import { toast } from './ui-shared';

/** Pastille de la liste des commandes : « CBM manquant · N » */
export function CbmTag({ pf }: { pf: Proforma }) {
  const { state } = useStore();
  if (!cartonAlertOn(pf)) return null;
  const n = missingCarton(state, pf).length;
  if (!n) return null;
  return (
    <span className="pill orange cbm-tag" title={`${n} article(s) sans m³/carton : CBM et dimensions carton à obtenir du fournisseur`}>
      <Box size={12} /> CBM manquant · {n}
    </span>
  );
}

/** Fiche commande (JONAS) : articles sans CBM, demande au fournisseur par e-mail */
export function CartonBanner({ pf }: { pf: Proforma }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  if (!cartonAlertOn(pf)) return null;
  const miss = missingCarton(state, pf);
  if (!miss.length) return null;
  const asked = pf.cartonAsked;
  const canAsk = auth.allowed({ type: 'askCarton', id: pf.id });
  return (
    <section className="card pad mb cbm-banner" role="region" aria-label="CBM manquant">
      <div className="card-title orange">
        <Box size={18} /> CBM manquant : {miss.length} article(s) sans m³/carton ni dimensions carton
      </div>
      <p className="small muted">Le volume de la commande et le remplissage des conteneurs restent incomplets tant que le fournisseur ne les a pas donnés.</p>
      <div className="cbm-list">
        {miss.map((p) => (
          <Link key={p.id} to={`/produits/${p.id}`} className="cbm-item" title={p.name}>
            <b>{p.ref}</b> {p.name}
          </Link>
        ))}
      </div>
      <div className="row wrap mt" style={{ gap: 8 }}>
        <span className="small grow">
          {asked
            ? `Demandé au fournisseur ${asked.withOrder ? 'avec la commande ' : ''}le ${fdate(asked.at.slice(0, 10))} par ${asked.by}${asked.n !== miss.length ? ` (${asked.n} article(s) à ce moment-là)` : ''}.`
            : pf.order?.draft
              ? 'Sera demandé au fournisseur dans l’e-mail de commande, quand la commande sera envoyée.'
              : 'Pas encore demandé au fournisseur.'}
        </span>
        {canAsk && (
          <button
            type="button"
            className="btn sm primary"
            onClick={() => {
              dispatch({ type: 'askCarton', id: pf.id });
              toast(`CBM et dimensions carton demandés au fournisseur (${miss.length} article(s)) : e-mail préparé`);
            }}
          >
            <Mail size={14} /> {asked ? 'Relancer le fournisseur' : 'Demander au fournisseur'}
          </button>
        )}
      </div>
    </section>
  );
}

/** Espace fournisseur : dimensions d'un carton à saisir pour chaque article sans CBM (le m³ est calculé) */
export function PortalCartonForm({ pf }: { pf: Proforma }) {
  const { state } = useStore();
  const { t } = useT();
  if (!cartonAlertOn(pf)) return null;
  const miss = missingCarton(state, pf);
  if (!miss.length) return null;
  return (
    <section className="card pad mb cbm-banner" role="region" aria-label={t('cbx.title')}>
      <div className="card-title orange">
        <Box size={18} /> {t('cbx.title')} ({miss.length})
      </div>
      <p className="small muted">{t('cbx.intro')}</p>
      <div className="cbm-form">
        {miss.map((p) => (
          <CartonRow key={p.id} p={p} />
        ))}
      </div>
    </section>
  );
}

function CartonRow({ p }: { p: Product }) {
  const { dispatch } = useStore();
  const auth = useAuth();
  const { t } = useT();
  const [d, setD] = useState({ l: p.cartonL ? String(p.cartonL) : '', w: p.cartonW ? String(p.cartonW) : '', h: p.cartonH ? String(p.cartonH) : '' });
  const nb = (v: string) => Number(v.replace(',', '.'));
  const save = () => {
    const [l, w, h] = [nb(d.l), nb(d.w), nb(d.h)];
    if (![l, w, h].every((x) => x > 0 && x < 10000)) return toast(t('cbx.bad'));
    const action = { type: 'setMatrix' as const, productId: p.id, values: { CT03: String(l), CT04: String(w), CT05: String(h) } };
    if (!auth.allowed(action)) return toast(t('cbx.bad'));
    dispatch(action);
    toast(t('cbx.saved', { ref: p.ref, cbm: String(Math.round(((l * w * h) / 1e6) * 10000) / 10000) }));
  };
  const field = (k: 'l' | 'w' | 'h', label: string) => (
    <label>
      <small>{label}</small>
      <input className="input" inputMode="decimal" aria-label={`${label} ${p.ref}`} value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} />
    </label>
  );
  return (
    <div className="cbm-row">
      <span className="cbm-name">
        <b>{p.ref}</b> {p.name}
      </span>
      {field('l', t('cbx.l'))}
      {field('w', t('cbx.w'))}
      {field('h', t('cbx.h'))}
      <button type="button" className="btn sm primary" onClick={save}>
        {t('cbx.save')}
      </button>
    </div>
  );
}
