import { Fragment, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NewSupplierButton } from '../components/NewSupplier';
import FilterChip from '../components/FilterChip';
import { Check, LayoutGrid, List, Mail, Search, User, X } from 'lucide-react';
import { NO_COUNTRY, supplierCountries, supplierCountry, supplierRows, useStore, type SupplierSort } from '../data/store';
import { usePricesHidden } from '../data/usePricesHidden';
import type { Supplier } from '../data/types';
import { Pill, SupplierLogo } from '../components/ui';
import { num } from '../lib/format';
import { curSumLabel } from '../lib/curr';

/** Dernière présentation choisie (galerie ou liste) : reprise quand on revient sur la page depuis le menu */
const VIEW_KEY = 'jonas-buying-fournisseurs-vue';
const SORTS: { id: SupplierSort; label: string; money?: boolean }[] = [
  { id: 'nom', label: 'Tri : nom' },
  { id: 'pays', label: 'Tri : pays' },
  { id: 'montant', label: 'Tri : montant commandes', money: true },
  { id: 'proformas', label: 'Tri : nombre de proformas' },
  { id: 'produits', label: 'Tri : nombre de produits' },
  { id: 'cbm', label: 'Tri : CBM' },
];
const place = (s: Supplier) => `${supplierCountry(s)}${s.city ? ` – ${s.city}` : ''}`;

export default function Suppliers() {
  const { state } = useStore();
  const navigate = useNavigate();
  const noPrices = usePricesHidden();
  // Recherche, pays, tri et présentation dans l'adresse : le bouton Retour d'une fiche fournisseur revient à la même liste
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const country = params.get('pays') ?? 'all';
  const sorts = SORTS.filter((x) => !x.money || !noPrices);
  const sort = sorts.find((x) => x.id === params.get('tri'))?.id ?? 'nom';
  const view = (params.get('vue') ?? localStorage.getItem(VIEW_KEY)) === 'liste' ? 'liste' : 'galerie';
  const setParam = (k: string, v: string | null) =>
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        if (v) next.set(k, v);
        else next.delete(k);
        return next;
      },
      { replace: true },
    );
  const setView = (v: 'galerie' | 'liste') => {
    localStorage.setItem(VIEW_KEY, v);
    setParam('vue', v);
  };

  const countries = useMemo(() => supplierCountries(state), [state]);
  const rows = useMemo(() => supplierRows(state, { q, country, sort }), [state, q, country, sort]);
  const filtered = !!q.trim() || country !== 'all';
  // Tri par pays : un titre par pays
  const groups = useMemo(() => {
    if (sort !== 'pays') return [{ key: '', title: '', items: rows }];
    const m = new Map<string, typeof rows>();
    for (const r of rows) m.set(supplierCountry(r.sup), [...(m.get(supplierCountry(r.sup)) ?? []), r]);
    return [...m].map(([c, items]) => ({ key: c, title: `${c === NO_COUNTRY ? '' : `${items[0].sup.flag} `}${c}`, items }));
  }, [rows, sort]);
  const open = (id: string) => navigate(`/fournisseurs/${id}`);

  return (
    <>
      <div className="page-head">
        <h1>Fournisseurs</h1>
        <span className="pill green">{filtered ? `${rows.length} / ${state.suppliers.length} fournisseurs` : `${state.suppliers.length} fournisseurs`}</span>
        <div className="grow" />
        <span className="pfx-seg" role="group" aria-label="Présentation">
          <button type="button" aria-pressed={view === 'galerie'} className={view === 'galerie' ? 'on' : ''} onClick={() => setView('galerie')}>
            <LayoutGrid size={16} /> Galerie
          </button>
          <button type="button" aria-pressed={view === 'liste'} className={view === 'liste' ? 'on' : ''} onClick={() => setView('liste')}>
            <List size={16} /> Liste
          </button>
        </span>
        <NewSupplierButton onCreated={(id) => navigate(`/fournisseurs/${id}`)} />
      </div>
      <div className="pr-filters mb">
        <label className="pr-search">
          <Search size={18} />
          <input placeholder="Nom, ville, contact, e-mail…" aria-label="Rechercher un fournisseur" value={q} onChange={(e) => setParam('q', e.target.value || null)} />
          {q && (
            <button type="button" className="fchip-x" aria-label="Effacer la recherche" onClick={() => setParam('q', null)}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="pr-chips">
          <FilterChip
            label="Pays"
            allLabel="Tous les pays"
            value={country}
            onChange={(v) => setParam('pays', v === 'all' ? null : v)}
            options={countries.map((c) => ({ id: c.country, label: `${c.flag ? `${c.flag} ` : ''}${c.country}`, sub: `${c.n} fournisseur(s)` }))}
          />
          {filtered && (
            <button
              type="button"
              className="pr-clear"
              onClick={() =>
                setParams(
                  (cur) => {
                    const next = new URLSearchParams(cur);
                    next.delete('q');
                    next.delete('pays');
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              Effacer les filtres
            </button>
          )}
          <span className="grow" />
          <FilterChip label="Trier" clearable={false} allId="__" value={sort} onChange={(v) => setParam('tri', v === 'nom' ? null : v)} options={sorts} />
        </div>
      </div>

      {rows.length === 0 && <div className="card empty">Aucun fournisseur ne correspond à cette recherche.</div>}

      {view === 'galerie'
        ? groups.map((g) => (
            <Fragment key={g.key}>
              {g.title && (
                <h3 className="sup-group">
                  {g.title} <span className="muted small">· {g.items.length}</span>
                </h3>
              )}
              <div className="gallery" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
                {g.items.map(({ sup: s, st }) => (
                  <div key={s.id} className="pcard" onClick={() => open(s.id)}>
                    <div className="row">
                      <SupplierLogo supplier={s} size={54} />
                      <div className="grow">
                        <div className="bold" style={{ fontSize: 16 }}>
                          {s.name}
                        </div>
                        <div className="small">
                          {s.flag} {s.country} – {s.city}
                        </div>
                      </div>
                      {s.active && (
                        <Pill color="green" icon={<Check size={12} />}>
                          Actif
                        </Pill>
                      )}
                    </div>
                    <div className="small muted row" style={{ gap: 6 }}>
                      <User size={13} /> {s.contact.name} · {s.contact.role}
                    </div>
                    <div className="small muted row" style={{ gap: 6 }}>
                      <Mail size={13} /> {s.contact.email}
                    </div>
                    <div className="mini-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
                      <div>
                        <div className="l">Produits</div>
                        <div className="v">{st.prods.length}</div>
                      </div>
                      <div>
                        <div className="l">Proformas</div>
                        <div className="v">{st.pfs.length}</div>
                      </div>
                      <div>
                        <div className="l">Conteneurs</div>
                        <div className="v">{st.cs.length}</div>
                      </div>
                      <div>
                        <div className="l">CBM</div>
                        <div className="v">{num(st.cbm)}</div>
                      </div>
                    </div>
                    {!noPrices && (
                      <div className="row small">
                        <span className="muted">Montant commandes</span>
                        <div className="grow" />
                        <b>{curSumLabel(st.amountCur)}</b>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Fragment>
          ))
        : rows.length > 0 && (
            <div className="card tbl-wrap">
              <table className="tbl sup-list" aria-label="Liste des fournisseurs">
                <thead>
                  <tr>
                    <th>Fournisseur</th>
                    <th>Pays – ville</th>
                    <th>Contact</th>
                    <th className="num">Produits</th>
                    <th className="num">Proformas</th>
                    <th className="num">Conteneurs</th>
                    <th className="num">CBM</th>
                    {!noPrices && <th className="num">Montant commandes</th>}
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <Fragment key={g.key}>
                      {g.title && (
                        <tr className="sup-group-row">
                          <td colSpan={noPrices ? 8 : 9}>
                            {g.title} <span className="muted">· {g.items.length}</span>
                          </td>
                        </tr>
                      )}
                      {g.items.map(({ sup: s, st }) => (
                        <tr key={s.id} className="clickable" onClick={() => open(s.id)}>
                          <td>
                            <div className="row sup-list-name">
                              <SupplierLogo supplier={s} size={32} />
                              <b>{s.name}</b>
                            </div>
                          </td>
                          <td className="nowrap">
                            {s.flag} {place(s)}
                          </td>
                          <td className="small">
                            {s.contact.name || <span className="muted">—</span>}
                            {s.contact.email && <div className="muted">{s.contact.email}</div>}
                          </td>
                          <td className="num">{st.prods.length}</td>
                          <td className="num">{st.pfs.length}</td>
                          <td className="num">{st.cs.length}</td>
                          <td className="num">{num(st.cbm)}</td>
                          {!noPrices && <td className="num nowrap">{curSumLabel(st.amountCur)}</td>}
                          <td>
                            {s.active ? (
                              <Pill color="green" icon={<Check size={12} />}>
                                Actif
                              </Pill>
                            ) : (
                              <Pill color="grey">Inactif</Pill>
                            )}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
    </>
  );
}
