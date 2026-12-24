import { Fragment, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NewSupplierButton } from '../components/NewSupplier';
import FilterChip from '../components/FilterChip';
import { Check, LayoutGrid, List, Mail, Search, User, X } from 'lucide-react';
import {
  NO_COUNTRY,
  SUPPLIER_SORT_DESC,
  supplierAmountRanks,
  supplierCountries,
  supplierCountry,
  supplierRows,
  useStore,
  type SupplierColFilters,
  type SupplierSort,
} from '../data/store';
import ColumnHead, { ChoiceColFilter, RangeColFilter, TextColFilter, parseRange, rangeParam } from '../components/ColumnHead';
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
  { id: 'contact', label: 'Tri : contact' },
  { id: 'montant', label: 'Tri : montant commandes', money: true },
  { id: 'proformas', label: 'Tri : nombre de proformas' },
  { id: 'produits', label: 'Tri : nombre de produits' },
  { id: 'conteneurs', label: 'Tri : nombre de conteneurs' },
  { id: 'cbm', label: 'Tri : CBM' },
  { id: 'statut', label: 'Tri : statut' },
];
/** Filtres des en-têtes de colonnes, dans l'adresse (le bouton Retour d'une fiche les retrouve) */
const COL_KEYS = ['c_nom', 'c_lieu', 'c_contact', 'c_produits', 'c_proformas', 'c_conteneurs', 'c_cbm', 'c_top', 'c_statut'] as const;
const TOPS = [5, 10, 20];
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
  // Tri : « montant » dans le sens habituel de la colonne, « -montant » dans l'autre sens (deuxième clic sur l'en-tête)
  const triParam = params.get('tri') ?? '';
  const sort = sorts.find((x) => x.id === triParam.replace(/^-/, ''))?.id ?? 'nom';
  const reverse = sort === triParam.replace(/^-/, '') && triParam.startsWith('-');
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
  const colOn = (k: (typeof COL_KEYS)[number]) => !!params.get(k) && !(k === 'c_top' && noPrices);
  const statutParam = params.get('c_statut');
  const cols: SupplierColFilters = {
    nom: params.get('c_nom') ?? undefined,
    lieu: params.get('c_lieu') ?? undefined,
    contact: params.get('c_contact') ?? undefined,
    produits: parseRange(params.get('c_produits')),
    proformas: parseRange(params.get('c_proformas')),
    conteneurs: parseRange(params.get('c_conteneurs')),
    cbm: parseRange(params.get('c_cbm')),
    // Sans droit de voir les montants : pas de classement par montant
    top: noPrices ? undefined : TOPS.find((n) => String(n) === params.get('c_top')),
    statut: statutParam === 'actif' || statutParam === 'inactif' ? statutParam : undefined,
  };
  const colsKey = COL_KEYS.map((k) => params.get(k) ?? '').join('|');
  const rows = useMemo(
    () => supplierRows(state, { q, country, sort, reverse, cols }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, q, country, sort, reverse, colsKey, noPrices],
  );
  const ranks = useMemo(() => (noPrices ? new Map<string, number>() : supplierAmountRanks(state)), [state, noPrices]);
  const filtered = !!q.trim() || country !== 'all' || COL_KEYS.some(colOn);
  // Clic sur un en-tête : tri dans le sens habituel, puis dans l'autre sens, puis retour au tri par nom
  const sortBy = (k: SupplierSort) => setParam('tri', sort !== k ? (k === 'nom' ? null : k) : reverse ? null : `-${k}`);
  const sortedOf = (k: SupplierSort): false | 'asc' | 'desc' => (sort !== k ? false : (SUPPLIER_SORT_DESC.includes(k) || k === 'statut') !== reverse ? 'desc' : 'asc');
  const topBadge = (id: string) => {
    const r = ranks.get(id);
    return r ? (
      <span className="sup-top" title={`N°${r} en montant de commandes, tous fournisseurs (contre-valeur en euros)`}>
        Top {r}
      </span>
    ) : null;
  };
  const textHead = (label: string, k: SupplierSort, param: 'c_nom' | 'c_contact', placeholder: string) => (
    <ColumnHead
      label={label}
      sorted={sortedOf(k)}
      onSort={() => sortBy(k)}
      filterActive={colOn(param)}
      renderFilter={() => <TextColFilter value={params.get(param) ?? ''} placeholder={placeholder} onChange={(v) => setParam(param, v || null)} />}
    />
  );
  const rangeHead = (label: string, k: SupplierSort, param: 'c_produits' | 'c_proformas' | 'c_conteneurs' | 'c_cbm') => (
    <ColumnHead
      label={label}
      numeric
      sorted={sortedOf(k)}
      onSort={() => sortBy(k)}
      filterActive={colOn(param)}
      renderFilter={() => <RangeColFilter value={parseRange(params.get(param))} onChange={(r) => setParam(param, rangeParam(r))} />}
    />
  );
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
                    for (const k of COL_KEYS) next.delete(k);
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

      {rows.length === 0 && view === 'galerie' && <div className="card empty">Aucun fournisseur ne correspond à cette recherche.</div>}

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
                        {topBadge(s.id)}
                        <b>{curSumLabel(st.amountCur)}</b>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Fragment>
          ))
        : (
            <div className="card tbl-wrap">
              <table className="tbl sup-list" aria-label="Liste des fournisseurs">
                <thead>
                  <tr>
                    {textHead('Fournisseur', 'nom', 'c_nom', 'Nom contient…')}
                    <ColumnHead
                      label="Pays – ville"
                      sorted={sortedOf('pays')}
                      onSort={() => sortBy('pays')}
                      filterActive={colOn('c_lieu') || country !== 'all'}
                      renderFilter={() => (
                        <>
                          <TextColFilter value={params.get('c_lieu') ?? ''} placeholder="Pays, ville ou port contient…" onChange={(v) => setParam('c_lieu', v || null)} />
                          <ChoiceColFilter
                            value={country === 'all' ? '' : country}
                            allLabel="Tous les pays"
                            options={countries.map((c) => ({ id: c.country, label: `${c.flag ? `${c.flag} ` : ''}${c.country}`, sub: `${c.n} fournisseur(s)` }))}
                            onChange={(v) => setParam('pays', v || null)}
                          />
                        </>
                      )}
                    />
                    {textHead('Contact', 'contact', 'c_contact', 'Nom, fonction ou e-mail contient…')}
                    {rangeHead('Produits', 'produits', 'c_produits')}
                    {rangeHead('Proformas', 'proformas', 'c_proformas')}
                    {rangeHead('Conteneurs', 'conteneurs', 'c_conteneurs')}
                    {rangeHead('CBM', 'cbm', 'c_cbm')}
                    {!noPrices && (
                      <ColumnHead
                        label="Montant commandes"
                        numeric
                        sorted={sortedOf('montant')}
                        onSort={() => sortBy('montant')}
                        filterActive={colOn('c_top')}
                        renderFilter={(close) => (
                          <ChoiceColFilter
                            value={params.get('c_top') ?? ''}
                            allLabel="Tous les montants"
                            options={TOPS.map((n) => ({ id: String(n), label: `Top ${n}`, sub: `les ${n} plus gros montants de commandes` }))}
                            onChange={(v) => {
                              setParams(
                                (cur) => {
                                  const next = new URLSearchParams(cur);
                                  if (v) {
                                    next.set('c_top', v);
                                    // Top N : classés du plus gros au plus petit
                                    next.set('tri', 'montant');
                                  } else next.delete('c_top');
                                  return next;
                                },
                                { replace: true },
                              );
                              close();
                            }}
                          />
                        )}
                      />
                    )}
                    <ColumnHead
                      label="Statut"
                      sorted={sortedOf('statut')}
                      onSort={() => sortBy('statut')}
                      filterActive={colOn('c_statut')}
                      renderFilter={(close) => (
                        <ChoiceColFilter
                          value={statutParam === 'actif' || statutParam === 'inactif' ? statutParam : ''}
                          allLabel="Tous"
                          options={[
                            { id: 'actif', label: 'Actifs' },
                            { id: 'inactif', label: 'Inactifs' },
                          ]}
                          onChange={(v) => {
                            setParam('c_statut', v || null);
                            close();
                          }}
                        />
                      )}
                    />
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={noPrices ? 8 : 9} className="muted">
                        Aucun fournisseur ne correspond à cette recherche.
                      </td>
                    </tr>
                  )}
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
                          {!noPrices && (
                            <td className="num nowrap">
                              {topBadge(s.id)}
                              {curSumLabel(st.amountCur)}
                            </td>
                          )}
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
