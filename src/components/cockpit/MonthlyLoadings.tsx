import { useState } from 'react';
import { CONTAINER_CAPACITY } from '../../data/types';
import { Link } from 'react-router-dom';
import { PROFORMA_STATUS_LABEL, useStore } from '../../data/store';
import { loadingsByMonth } from '../../lib/cockpit';
import { TODAY, dec, fdate } from '../../lib/format';
import { Panel } from './parts';

type Cur = 'USD' | 'EUR';
const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const CUR_KEY = 'jonas-buying-loadings-currency';
/** « 2,4 M », « 850 k » */
const short = (v: number) => (v >= 1e6 ? `${dec(v / 1e6, v >= 1e7 ? 0 : 1)} M` : v >= 1e3 ? `${Math.round(v / 1e3)} k` : String(Math.round(v)));

/**
 * Performance › Achats : montant de chargement attendu par mois (mois de l'ETD), par défaut en USD.
 * Barres empilées : déjà parti / confirmé à charger / à signer ; un clic sur un mois affiche ses proformas.
 */
export default function MonthlyLoadings() {
  const { state } = useStore();
  const [cur, setCurState] = useState<Cur>(() => {
    try {
      return localStorage.getItem(CUR_KEY) === 'EUR' ? 'EUR' : 'USD';
    } catch {
      return 'USD';
    }
  });
  const setCur = (c: Cur) => {
    setCurState(c);
    try {
      localStorage.setItem(CUR_KEY, c);
    } catch {
      /* choix gardé le temps de la session */
    }
  };
  const { months } = loadingsByMonth(state, TODAY, cur);
  const [open, setOpen] = useState<string | null>(() => months.find((m) => m.current)?.key ?? null);
  const max = Math.max(1, ...months.map((m) => m.total));
  const m0 = months.find((m) => m.current);
  const next3 = months.filter((m) => !m.past).slice(0, 3);
  const sel = months.find((m) => m.key === open);
  // Montants entiers (« 2 150 000 USD »)
  const fmt = (v: number) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(v))} ${cur === 'EUR' ? '€' : cur}`;

  return (
    <Panel
      title="Montant de chargement attendu par mois"
      sub={`Proformas par mois de chargement (ETD), en ${cur} au taux des paramètres`}
      right={
        <span className="pfx-seg" role="group" aria-label="Devise">
          {(['USD', 'EUR'] as Cur[]).map((c) => (
            <button key={c} type="button" className={cur === c ? 'on' : ''} aria-pressed={cur === c} onClick={() => setCur(c)}>
              {c}
            </button>
          ))}
        </span>
      }
    >
      <div className="ml-kpis">
        <div className="ml-kpi">
          <small>Ce mois-ci{m0 ? ` · ${m0.label}` : ''}</small>
          <b>{fmt(m0?.total ?? 0)}</b>
        </div>
        <div className="ml-kpi">
          <small>3 prochains mois</small>
          <b>{fmt(next3.reduce((t, m) => t + m.total, 0))}</b>
        </div>
        <div className="ml-kpi">
          <small>dont à signer</small>
          <b className="orange">{fmt(next3.reduce((t, m) => t + m.toSign, 0))}</b>
        </div>
      </div>

      <div className="ml-chart" role="table" aria-label="Chargements par mois">
        {months.map((m) => (
          <button
            key={m.key}
            type="button"
            role="row"
            className={`ml-col ${m.current ? 'current' : ''} ${m.past ? 'past' : ''} ${open === m.key ? 'on' : ''}`}
            aria-label={`${m.label} : ${fmt(m.total)}`}
            title={`${m.label} : ${fmt(m.total)} · parti ${fmt(m.shipped)} · confirmé ${fmt(m.confirmed)} · à signer ${fmt(m.toSign)}`}
            onClick={() => setOpen(open === m.key ? null : m.key)}
          >
            <span className="ml-val" role="cell">
              {m.total ? short(m.total) : ''}
            </span>
            <span className="ml-bar">
              <i className="ml-tosign" style={{ height: `${(m.toSign / max) * 100}%` }} />
              <i className="ml-conf" style={{ height: `${(m.confirmed / max) * 100}%` }} />
              <i className="ml-ship" style={{ height: `${(m.shipped / max) * 100}%` }} />
            </span>
            <span className="ml-lab" role="cell">
              {SHORT[Number(m.key.slice(5, 7)) - 1]}
              <small>{m.key.slice(2, 4)}</small>
            </span>
          </button>
        ))}
      </div>
      <div className="ml-legend small">
        <span>
          <i className="ml-ship" /> Chargé (en transit, arrivé)
        </span>
        <span>
          <i className="ml-conf" /> Confirmé, à charger
        </span>
        <span>
          <i className="ml-tosign" /> Proforma à signer
        </span>
      </div>

      {sel && (
        <div className="ml-detail" aria-label={`Détail ${sel.label}`}>
          <div className="row wrap" style={{ gap: 8 }}>
            <b style={{ textTransform: 'capitalize' }}>{sel.label}</b>
            <span className="pill green">{fmt(sel.total)}</span>
            <span className="small muted">
              {sel.proformas.length} proforma(s) · {dec(sel.cbm, 1)} m³ · ≈ {dec(sel.cbm / CONTAINER_CAPACITY['40HC'], 1)} × 40HC
            </span>
          </div>
          {!sel.proformas.length && <div className="small muted">Aucun chargement prévu ce mois-ci.</div>}
          <table className="tbl mt">
            <tbody>
              {sel.proformas.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/proformas/${p.id}`} className="bold">
                      {p.id}
                    </Link>
                    <div className="xs muted">
                      {p.supplier}
                      {p.title ? ` · ${p.title}` : ''}
                    </div>
                  </td>
                  <td className="small">{fdate(p.etd)}</td>
                  <td className="small">{PROFORMA_STATUS_LABEL[p.status as keyof typeof PROFORMA_STATUS_LABEL] ?? p.status}</td>
                  <td className="num bold">{fmt(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
