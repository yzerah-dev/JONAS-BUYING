// Tableau de bord : tout ce qui compte sur une page. Chaque chiffre ouvre la liste exacte qui le compose (fonction unique lib/dashboard).
import { useMemo, useState } from 'react';
import { AlertTriangle, Anchor, CalendarClock, ClipboardCheck, Euro, Layers, PenLine, Ship, Wrench } from 'lucide-react';
import { useAuth, useStore } from '../data/store';
import { dashboard, type DashGroup } from '../lib/dashboard';
import DeparturesTable from '../components/DeparturesTable';
import DashItemsTable from '../components/DashItemsTable';
import OrdersTable from '../components/OrdersTable';
import PaymentsTable from '../components/PaymentsTable';
import SeaTable from '../components/SeaTable';
import { TODAY, amount, num } from '../lib/format';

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
  const items = g.items.filter((i) => !k || `${i.label} ${i.kind ?? ''} ${i.supplier ?? ''} ${i.detail} ${i.who}`.toLowerCase().includes(k));
  const shown = new Set(items.map((i) => i.id));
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
          <DeparturesTable rows={d.departureRows.filter((r) => shown.has(`d-${r.id}`))} finance={finance} />
        ) : g.key === 'arrivees' ? (
          <SeaTable rows={d.arrivalRows.filter((r) => shown.has(`a-${r.id}`))} scope="arrivees" label={g.title} finance={finance} />
        ) : g.key === 'mer' ? (
          <SeaTable rows={d.seaRows.filter((r) => shown.has(r.id))} scope="mer" label={g.title} finance={finance} />
        ) : g.key === 'encours' ? (
          <OrdersTable rows={d.orderRows.filter((r) => shown.has(r.id))} finance={finance} />
        ) : g.key === 'impayes' ? (
          <PaymentsTable rows={d.payLateRows.filter((r) => shown.has(r.id))} label={g.title} />
        ) : g.key === 'payer7' ? (
          <PaymentsTable rows={d.payWeekRows.filter((r) => shown.has(r.id))} label={g.title} />
        ) : (
          <DashItemsTable key={g.key} items={items} label={g.title} tone={g.tone} finance={finance} />
        )}
      </section>
      <p className="xs muted mt">
        <CalendarClock size={12} /> Calculé en direct à partir des commandes, conteneurs, packs et paiements. Mêmes règles que le portail fournisseur.
      </p>
    </>
  );
}
