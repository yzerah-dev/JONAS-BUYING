// Tableau de bord : tout ce qui compte sur une page. Chaque chiffre ouvre la liste exacte qui le compose (fonction unique lib/dashboard).
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Anchor, ArrowRight, CalendarClock, ClipboardCheck, Euro, Layers, PenLine, Ship, Wrench } from 'lucide-react';
import { useAuth, useStore } from '../data/store';
import { dashboard, type DashGroup } from '../lib/dashboard';
import DeparturesTable from '../components/DeparturesTable';
import { TODAY, amount, fdate, num } from '../lib/format';

const ICONS: Record<string, typeof Layers> = {
  decider: PenLine,
  retards: AlertTriangle,
  impayes: Euro,
  payer7: Euro,
  departs: Anchor,
  arrivees: Ship,
  mer: Ship,
  encours: Layers,
  donnees: Wrench,
};

/** Montants par devise, jamais convertis : « 174 172,00 USD + 3 000,00 € » */
const money = (a?: Record<string, number>) =>
  a && Object.keys(a).length
    ? Object.entries(a)
        .map(([c, v]) => amount(v, c))
        .join(' + ')
    : '';

export default function Dashboard() {
  const { state } = useStore();
  const auth = useAuth();
  const d = useMemo(() => dashboard(state), [state]);
  const finance = auth.can('finance.view');
  // Ordre : ce que je dois décider, ce qui est en retard, l'argent, la semaine, la route, les données
  const tiles: DashGroup[] = [d.decide, d.late, ...(finance ? [d.payLate, d.payWeek] : []), d.departures, d.arrivals, d.atSea, d.inProgress, d.data];
  const first = tiles.find((t) => t.items.length && t.tone !== 'blue') ?? tiles[0];
  const [sel, setSel] = useState(first.key);
  const [q, setQ] = useState('');
  const g = tiles.find((t) => t.key === sel) ?? first;
  const k = q.trim().toLowerCase();
  const items = g.items.filter((i) => !k || `${i.label} ${i.detail} ${i.who}`.toLowerCase().includes(k));
  const day = new Date(`${TODAY}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tableau de bord</h1>
          <div className="page-sub">
            {day.charAt(0).toUpperCase() + day.slice(1)} · {d.decide.items.length} à décider · {d.late.items.length} retard(s)
            {finance && d.payLate.items.length ? ` · ${money(d.payLate.amounts)} de paiements en retard` : ''}
          </div>
        </div>
      </div>

      <div className="db-tiles" role="tablist" aria-label="Chiffres clés">
        {tiles.map((t) => {
          const Icon = ICONS[t.key] ?? ClipboardCheck;
          const m = finance ? money(t.amounts) : '';
          return (
            <button key={t.key} type="button" role="tab" aria-selected={t.key === g.key} className={`db-tile ${t.tone} ${t.key === g.key ? 'on' : ''}`} onClick={() => setSel(t.key)}>
              <span className="db-tile-h">
                <Icon size={16} /> {t.title}
              </span>
              <b className="db-n">{num(t.items.length)}</b>
              {m && <span className="db-amount">{m}</span>}
              {t.note && <span className={`db-note ${t.tone}`}>{t.note}</span>}
            </button>
          );
        })}
      </div>

      <section className="card db-list" aria-label={g.title}>
        <div className="db-list-head">
          <h2>
            {g.title} <span className="muted">· {items.length}</span>
          </h2>
          {finance && money(g.amounts) && <b className="db-total">{money(g.amounts)}</b>}
          <input className="input" type="search" placeholder="Filtrer : n° de commande, conteneur, fournisseur…" aria-label="Filtrer la liste" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {items.length === 0 ? (
          <div className="empty pad">{g.items.length ? 'Aucun résultat pour ce filtre.' : 'Rien ici : tout est à jour.'}</div>
        ) : g.key === 'departs' ? (
          <DeparturesTable rows={d.departureRows.filter((r) => items.some((i) => i.id === `d-${r.id}`))} />
        ) : (
          <div className="tbl-wrap">
            <table className="tbl db-tbl">
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Quoi</th>
                  <th>Date</th>
                  <th>Retard</th>
                  <th>Qui</th>
                  <th className="right">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className={i.late ? 'late' : ''}>
                    <th scope="row">{i.label}</th>
                    <td>{i.detail}</td>
                    <td className="nowrap">{i.date ? fdate(i.date) : '—'}</td>
                    <td className="nowrap">{i.late ? <span className="pill red">{i.late} j</span> : '—'}</td>
                    <td className="nowrap">{i.who}</td>
                    <td className="right">
                      <Link to={i.to} className={`btn sm${i.late ? ' primary' : ''}`}>
                        {i.action} <ArrowRight size={13} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="xs muted mt">
        <CalendarClock size={12} /> Calculé en direct à partir des commandes, conteneurs, packs et paiements. Mêmes règles que le portail fournisseur.
      </p>
    </>
  );
}
