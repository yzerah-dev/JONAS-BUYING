import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { bookingStage, dieCutAsked, packDone, pendingVersion, pfContainers, type State } from '../data/store';
import type { Proforma } from '../data/types';
import { useT } from '../i18n';
import { usePortal } from './usePortal';

const STEPS = ['pf', 'packs', 'prod', 'booking', 'depart', 'docs'];
const REQUIRED_DOCS = ['BL.pdf', 'Invoice.pdf', 'Packing List.xlsx'];

interface Flow {
  /** Étape en cours (index dans STEPS), STEPS.length si tout est fait */
  current: number;
  /** Action attendue du fournisseur (texte + lien), sinon ce qu'on attend de JONAS / du transitaire */
  you?: { text: string; to: string };
  wait?: string;
}

/** Où en est une commande, du point de vue du fournisseur */
function flowOf(s: State, pf: Proforma, t: ReturnType<typeof useT>['t'], fdate: (d: string) => string): Flow {
  const prods = pf.lines.map((l) => s.products.find((p) => p.id === l.productId)).filter((p) => !!p);
  const packsOk = prods.filter(packDone).length;
  const toValidate = prods.filter((p) => p.pack.sentToSupplier && p.pack.validations.fournisseur.state === 'pending' && !packDone(p)).length;
  const dieCuts = prods.filter((p) => dieCutAsked(p)).length;
  const link = `/portail/proformas?pf=${pf.id}`;
  if (pf.status === 'a_signer') {
    return pendingVersion(pf) ? { current: 0, wait: t('flow.wait.pf') } : { current: 0, you: { text: t('flow.act.pf'), to: link } };
  }
  if (pf.splitRequest?.side === 'jonas') return { current: pf.status === 'en_dev' ? 1 : 2, you: { text: t('flow.act.split'), to: link } };
  if (pf.status === 'en_dev') {
    if (toValidate) return { current: 1, you: { text: t('flow.act.packs', { n: toValidate }), to: '/portail/packs' } };
    if (dieCuts) return { current: 1, you: { text: t('flow.act.diecut', { n: dieCuts }), to: '/portail/packs?vue=diecut' } };
    return { current: 1, wait: t('flow.wait.packs', { done: packsOk, total: prods.length }) };
  }
  if (pf.status === 'en_production') {
    const st = bookingStage(pf);
    if (st === 'fournisseur') return { current: 3, you: { text: t('flow.act.booking'), to: '/portail/booking' } };
    if (st === 'validation' && !pf.booking?.proposal?.supplierOk) return { current: 3, you: { text: t('flow.act.proposal'), to: '/portail/booking' } };
    if (st) return { current: 3, wait: t('flow.wait.booking') };
    return { current: 2, wait: t('flow.wait.prod', { date: fdate(pf.etd) }) };
  }
  const docsMissing = pfContainers(s, pf.id).some((c) => REQUIRED_DOCS.some((d) => !c.documents.includes(d)));
  if (pf.status === 'booke') {
    if (docsMissing) return { current: 4, you: { text: t('flow.act.docs'), to: `/portail/conteneurs?pf=${pf.id}` } };
    return { current: 4, wait: t('flow.wait.depart', { date: fdate(pf.etd) }) };
  }
  if (pf.status === 'en_transit') {
    if (docsMissing) return { current: 5, you: { text: t('flow.act.docs'), to: `/portail/conteneurs?pf=${pf.id}` } };
    return { current: STEPS.length, wait: t('flow.wait.transit', { date: fdate(pf.eta) }) };
  }
  return { current: STEPS.length };
}

/**
 * « Mes commandes » : une ligne par commande, en mots simples, et UN seul bouton = la prochaine chose à faire.
 * Un clic sur la commande ouvre son détail (produits, documents, paiements).
 */
export default function PortalOrders() {
  const { state, proformas } = usePortal();
  const { t, fmt } = useT();
  const [all, setAll] = useState(false);
  const list = proformas.filter((p) => all || p.status !== 'arrive');
  const rows = list.map((pf) => ({ pf, f: flowOf(state, pf, t, fmt.fdate) }));
  // Les commandes qui attendent le fournisseur d'abord, puis par date de départ
  rows.sort((a, b) => Number(!!b.f.you) - Number(!!a.f.you) || a.pf.etd.localeCompare(b.pf.etd));
  return (
    <>
      <div className="page-head">
        <h1>{t('nav.orders')}</h1>
      </div>
      {!rows.length && <div className="card pad empty">{t('flow.none')}</div>}
      <div className="po-list">
        {rows.map(({ pf, f }) => (
          <div key={pf.id} className={`po-row ${f.you ? 'you' : ''}`} data-pf={pf.id}>
            <Link to={`/portail/proformas?pf=${pf.id}`} className="po-id">
              <b>{pf.id}</b>
              <span className="po-sub">
                {t('orders.departure')} {fmt.weekLabel(pf.etd)} · {fmt.fshort(pf.etd)} · {pf.lines.length} {t('orders.products')}
              </span>
            </Link>
            <div className="po-state">{f.you ? <b className="orange">{t('flow.you')}</b> : (f.wait ?? t('orders.closed'))}</div>
            {f.you ? (
              <Link to={f.you.to} className="btn primary po-go">
                {f.you.text} ›
              </Link>
            ) : (
              <span className="po-ok">
                <Check size={18} /> {t('orders.nothing')}
              </span>
            )}
          </div>
        ))}
      </div>
      {!all && proformas.some((p) => p.status === 'arrive') && (
        <button type="button" className="btn mt" onClick={() => setAll(true)}>
          {t('orders.showArrived')}
        </button>
      )}
    </>
  );
}
