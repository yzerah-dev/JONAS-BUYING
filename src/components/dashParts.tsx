// Tableau de bord : éléments communs aux listes détaillées (filtres par état, dates lisibles, cellules conteneur / fournisseur)
import { Link } from 'react-router-dom';
import { fdate } from '../lib/format';

/** « lun. 28/12/2026 » */
export const dayLabel = (d?: string) => (d ? `${new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' })} ${fdate(d)}` : '—');
/** Délai à partir d'un nombre de jours : « Aujourd'hui », « Demain », « Dans 3 jours », « Hier », « Il y a 3 jours » */
export const relDays = (n: number) => (n === 0 ? "Aujourd'hui" : n === 1 ? 'Demain' : n === -1 ? 'Hier' : n > 0 ? `Dans ${n} jours` : `Il y a ${-n} jours`);

export interface ChipDef<R> {
  k: string;
  label: string;
  test: (r: R) => boolean;
  tone?: 'red' | 'orange' | 'green';
}

/** Boutons de filtre avec leur nombre ; un filtre vide n'est pas affiché (sauf « Tous ») */
export function FilterChips<R>({ rows, defs, value, onChange }: { rows: R[]; defs: ChipDef<R>[]; value: string; onChange: (k: string) => void }) {
  return (
    <div className="dep-chips" role="group" aria-label="Afficher">
      {defs.map((x, i) => {
        const n = rows.filter(x.test).length;
        if (i > 0 && !n) return null;
        return (
          <button key={x.k} type="button" className={`dep-chip ${x.tone ?? ''} ${value === x.k ? 'on' : ''}`} aria-pressed={value === x.k} onClick={() => onChange(x.k)}>
            {x.label} <b>{n}</b>
          </button>
        );
      })}
    </div>
  );
}

/** Cellule « Conteneur » : référence (lien), nom donné par JONAS, type et n° de conteneur */
export function CtnCell({ id, name, type, number }: { id: string; name?: string; type: string; number?: string }) {
  return (
    <th scope="row">
      <Link to={`/conteneurs?c=${id}`}>{id}</Link>
      {name && (
        <div className="xs muted dep-name" title={name}>
          {name}
        </div>
      )}
      <div className="xs muted">
        {type}
        {number ? ` · ${number}` : ''}
      </div>
    </th>
  );
}

/** Cellule « Fournisseur · commandes » : fournisseur et commandes du conteneur (liens), ou « Aucune commande liée » */
export function SupplierOrdersCell({ supplier, orders }: { supplier: string; orders: { id: string; title?: string }[] }) {
  return (
    <td>
      <b>{supplier}</b>
      {orders.length ? (
        <div className="xs dep-orders">
          {orders.map((o) => (
            <Link key={o.id} to={`/proformas/${o.id}`} title={o.title}>
              {o.id}
            </Link>
          ))}
        </div>
      ) : (
        <div className="xs dep-bad">Aucune commande liée</div>
      )}
    </td>
  );
}
