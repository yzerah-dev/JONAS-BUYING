import ImportedTag from '../components/ImportedTag';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CONTAINER_CAPACITY } from '../data/types';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { ArrowUpDown, Calendar, Check, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Factory, LayoutGrid, List, PenLine, Rows3, Search } from 'lucide-react';
import {
  byId,
  proformaDates,
  isReliquat,
  openReliquats,
  shipmentLabel,
  pendingRevision,
  pendingVersion,
  packProgress,
  proformaTotals,
  useAuth,
  useStore,
  PROFORMA_STATUS_LABEL,
  type State,
  hasDeposit,
  pfNumbers,
  proformaSearchText,
} from '../data/store';
import { matchesKeywords } from '../lib/search';
import { PROFORMA_STATUSES, type Proforma, type ProformaStatus } from '../data/types';
import { ProductPic, ProformaStatusPill, SupplierMark } from '../components/ui';
import { toast } from '../components/ui-shared';
import { TODAY, addDays, dec, diffDays, fdate, weekKey, weekLabel, weekRange, weekStart, cmpDate } from '../lib/format';
import { pressable } from '../lib/a11y';
import { cur0, curSumLabel, sumCur } from '../lib/curr';
import { BookingRequestButton } from '../components/BookingDialog';
import { SignDialog } from '../components/ProformaVersions';
import { NewProformaButton } from '../components/NewProforma';
import { CbmTag } from '../components/CartonAlert';

type View = 'liste' | 'semaine' | 'fournisseur';

/** Libellés de la liste (maquette) : « En développement » en toutes lettres */
const STATUS_TEXT: Record<ProformaStatus, string> = { ...PROFORMA_STATUS_LABEL, en_dev: 'En développement' };

/** Déplacer une proforma vers une autre semaine d'expédition : même jour de la semaine, dans la semaine choisie */
const etdInWeek = (etd: string, weekDate: string) => addDays(weekStart(weekDate), diffDays(etd, weekStart(etd)));

interface MoveCtx {
  /** Proforma choisie au toucher (barre des semaines affichée) */
  moving: string | null;
  /** Proforma en cours de glisser-déposer (pas de barre : la page ne bouge pas sous la souris) */
  dragging: string | null;
  start: (id: string) => void;
  setDragging: (id: string | null) => void;
  drop: (weekDate: string, id?: string) => void;
  canMove: (p: Proforma) => boolean;
}

export default function Proformas() {
  const { state } = useStore();
  const navigate = useNavigate();
  const auth = useAuth();
  const canSign = auth.can('proforma.sign');
  const showMoney = auth.can('finance.view');
  const [params, setParams] = useSearchParams();
  const status = (params.get('statut') as ProformaStatus | null) ?? 'all';
  const onlyReliquats = params.get('reliquats') === '1';
  const showCancelled = params.get('annulees') === '1';
  const onlyImported = params.get('importees') === '1';
  const cancelled = state.archived ?? [];
  // Vue, recherche, semaines passées et tri : dans l'adresse de la page (sans nouvelle étape d'historique),
  // pour que « Retour » depuis une proforma retrouve la liste telle qu'on l'a laissée
  // Toujours d'après le dernier état demandé (deux réglages changés coup sur coup ne s'effacent pas l'un l'autre,
  // même si l'écran n'a pas encore été redessiné entre les deux)
  const pending = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    if (pending.current?.toString() === params.toString()) pending.current = null;
  }, [params]);
  const urlParams = () => new URLSearchParams(pending.current ?? params);
  const commitParams = (next: URLSearchParams) => {
    pending.current = next;
    setParams(next, { replace: true });
  };
  const setParam = (k: string, v: string | null) => {
    const next = urlParams();
    if (v) next.set(k, v);
    else next.delete(k);
    commitParams(next);
  };
  const vue = params.get('vue');
  const view: View = vue === 'liste' || vue === 'fournisseur' ? vue : 'semaine';
  const setView = (v: View) => setParam('vue', v === 'semaine' ? null : v);
  // Liste ou galerie : choix gardé dans ce navigateur
  const [gallery, setGalleryState] = useState(() => {
    try {
      return localStorage.getItem('jonas-buying-pf-layout') === 'galerie';
    } catch {
      return false;
    }
  });
  const setGallery = (g: boolean) => {
    setGalleryState(g);
    try {
      localStorage.setItem('jonas-buying-pf-layout', g ? 'galerie' : 'liste');
    } catch {
      /* choix gardé le temps de la session */
    }
  };
  const [q, setQ] = useState(() => params.get('q') ?? '');
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) setParam('q', q || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const showPast = params.get('passees') === '1';
  const setShowPast = (v: boolean) => setParam('passees', v ? '1' : null);
  const triParam = params.get('tri') ?? '';
  const triKey = triParam.replace(/^-/, '');
  const sort: Sort = triKey === 'pi' || triKey === 'four' || triKey === 'tci' ? { k: triKey, dir: triParam.startsWith('-') ? -1 : 1 } : null;
  const setSort = (v: Sort) => setParam('tri', v ? `${v.dir === -1 ? '-' : ''}${v.k}` : null);
  useScrollMemory();

  // Texte de recherche de chaque proforma : calculé quand les données changent, pas à chaque frappe
  const searchTexts = useMemo(() => new Map(state.proformas.map((p) => [p.id, proformaSearchText(state, p)])), [state]);
  const filtered = useMemo(() => {
    const s = q.trim();
    return state.proformas
      .filter((p) => status === 'all' || p.status === status)
      .filter((p) => !onlyReliquats || (isReliquat(p) && p.status !== 'arrive'))
      .filter((p) => !onlyImported || !!p.imported)
      .filter((p) => !s || matchesKeywords(searchTexts.get(p.id) ?? '', s))
      .sort((a, b) => cmpDate(a.etd, b.etd));
  }, [state, status, q, onlyReliquats, onlyImported, searchTexts]);

  const groups = useMemo(() => {
    if (view === 'liste') return [{ key: 'all', title: 'Toutes les proformas', sub: `${filtered.length} proformas`, items: filtered, kind: 'liste' as const }];
    const map = new Map<string, Proforma[]>();
    for (const p of filtered) {
      const k = view === 'semaine' ? weekKey(p.etd) : p.supplierId;
      map.set(k, [...(map.get(k) ?? []), p]);
    }
    const current = weekKey(TODAY);
    const entries = [...map.entries()].filter(([key]) => view !== 'semaine' || showPast || status !== 'all' || !!q.trim() || key >= current);
    return entries.map(([key, items]) =>
      view === 'semaine'
        ? { key, title: `Semaine ${weekLabel(items[0].etd).slice(1)}`, sub: weekRange(items[0].etd), items, kind: 'semaine' as const }
        : { key, title: byId(state.suppliers, key).name, sub: `${byId(state.suppliers, key).flag} ${byId(state.suppliers, key).city}`, items, kind: 'fournisseur' as const },
    );
  }, [filtered, view, state.suppliers, showPast, status, q]);
  const pastWeeks = view === 'semaine' && status === 'all' && !q.trim() ? new Set(filtered.filter((p) => weekKey(p.etd) < weekKey(TODAY)).map((p) => weekKey(p.etd))).size : 0;

  const { dispatch } = useStore();
  const [moving, setMoving] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const move: MoveCtx = {
    moving,
    dragging,
    start: (id) => setMoving(moving === id ? null : id),
    setDragging,
    drop: (weekDate, id) => {
      const pf = state.proformas.find((p) => p.id === (id ?? moving ?? dragging));
      setMoving(null);
      setDragging(null);
      if (!pf) return;
      const etd = etdInWeek(pf.etd, weekDate);
      if (etd === pf.etd) return;
      dispatch({ type: 'setProformaEtd', id: pf.id, etd });
      toast(`${pf.id} déplacée en ${weekLabel(etd)} (départ ${fdate(etd)})`);
    },
    canMove: (p) => view === 'semaine' && auth.allowed({ type: 'setProformaEtd', id: p.id, etd: addDays(p.etd, 7) }),
  };
  const reliquatsOpen = openReliquats(state).length;
  const [signing, setSigning] = useState<string | null>(null);
  const sign = (id: string) => {
    const pf = state.proformas.find((p) => p.id === id)!;
    if (!pendingVersion(pf)) return toast('En attente de la proforma du fournisseur : il doit la déposer dans son portail');
    setSigning(id);
  };
  const signingPf = signing ? state.proformas.find((p) => p.id === signing) : undefined;
  const signingDoc = signingPf ? pendingVersion(signingPf) : undefined;

  const statusValue = showCancelled ? 'annulees' : onlyReliquats ? 'reliquats' : onlyImported ? 'importees' : status;
  const pickStatus = (v: string) => {
    const next = urlParams();
    for (const k of ['statut', 'reliquats', 'annulees', 'importees']) next.delete(k);
    if (v === 'reliquats') next.set('reliquats', '1');
    else if (v === 'importees') next.set('importees', '1');
    else if (v === 'annulees') next.set('annulees', '1');
    else if (v !== 'all') next.set('statut', v);
    // Filtre de la même page : pas d'étape d'historique (« Retour » ramène à la page précédente, pas au filtre précédent)
    commitParams(next);
  };

  return (
    <div className="pf-page pfx-page">
      <div className="pfx-top">
        <h1 className="pf-title">Proformas</h1>
        <NewProformaButton className="pf-btn primary" onCreated={(id) => navigate(`/proformas/${id}`)} />
      </div>

      <div className="pf-toolbar pfx-toolbar">
        <label className="pf-search">
          <Search size={20} />
          <input placeholder="Rechercher une commande, un n° de proforma fournisseur, un fournisseur, une référence, un mot-clé…" aria-label="Rechercher une proforma" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <span className="pfx-seg" role="group" aria-label="Affichage">
          {(
            [
              ['semaine', 'Par semaine', Calendar],
              ['fournisseur', 'Par fournisseur', Factory],
              ['liste', 'Toutes', Rows3],
            ] as const
          ).map(([v, label, Icon]) => (
            <button key={v} type="button" aria-pressed={view === v} className={view === v ? 'on' : ''} disabled={showCancelled} onClick={() => setView(v)}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </span>
        {!showCancelled && (
          <span className="pfx-seg" role="group" aria-label="Présentation">
            <button type="button" aria-pressed={!gallery} className={!gallery ? 'on' : ''} onClick={() => setGallery(false)} title="Liste">
              <List size={16} /> Liste
            </button>
            <button type="button" aria-pressed={gallery} className={gallery ? 'on' : ''} onClick={() => setGallery(true)} title="Galerie">
              <LayoutGrid size={16} /> Galerie
            </button>
          </span>
        )}
      </div>

      <div className="pfx-chips" role="group" aria-label="Statut">
        {(
          [
            ['all', 'Tous', state.proformas.length],
            ...PROFORMA_STATUSES.map((st) => [st, STATUS_TEXT[st], state.proformas.filter((p) => p.status === st).length] as const),
            ['reliquats', 'Reliquats', reliquatsOpen],
            ['importees', 'Importées', state.proformas.filter((p) => p.imported).length],
            ['annulees', 'Annulées', cancelled.length],
          ] as const
        )
          .filter(([v, , n]) => n > 0 || v === statusValue || v === 'all')
          .map(([v, label, n]) => (
            <button key={v} type="button" aria-pressed={statusValue === v} className={`pfx-chip ${v} ${statusValue === v ? 'on' : ''}`} onClick={() => pickStatus(v)}>
              {v !== 'all' && v !== 'reliquats' && v !== 'annulees' && v !== 'importees' && <i />}
              {label} <b>{n}</b>
            </button>
          ))}
      </div>

      {showCancelled ? (
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Proforma</th>
                <th>Fournisseur</th>
                <th>Intitulé</th>
                <th>Annulée le</th>
                <th>Par</th>
                <th>Motif</th>
              </tr>
            </thead>
            <tbody>
              {cancelled.map((p) => (
                <tr key={p.id} className="clickable" onClick={() => navigate(`/proformas/${p.id}`)}>
                  <td className="bold">{p.id}</td>
                  <td>{byId(state.suppliers, p.supplierId).shortName}</td>
                  <td>{p.title}</td>
                  <td>{fdate(p.cancelled!.at.slice(0, 10))}</td>
                  <td>{p.cancelled!.by}</td>
                  <td className="small">{p.cancelled!.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {moving && view === 'semaine' && (
            <div className="pf-movebar" role="region" aria-label="Déplacer vers la semaine">
              <b>
                <ArrowUpDown size={16} /> {moving} : choisissez la semaine d’expédition
              </b>
              <div className="pf-movebar-weeks">
                {Array.from({ length: 20 }, (_, i) => addDays(weekStart(TODAY), i * 7)).map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={`pf-wk ${weekKey(w) === weekKey(state.proformas.find((p) => p.id === moving)?.etd ?? '') ? 'cur' : ''}`}
                    onClick={() => move.drop(w)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      move.drop(w);
                    }}
                  >
                    <b>{weekLabel(w)}</b>
                    <small>{fdate(w).slice(0, 5)}</small>
                  </button>
                ))}
              </div>
              <button type="button" className="btn sm ghost" onClick={() => setMoving(null)}>
                Annuler
              </button>
            </div>
          )}
          {groups.length === 0 && <div className="card empty">Aucune proforma ne correspond à ces filtres.</div>}
          {groups.map((g, i) => (
            <Group
              key={g.key + view + status}
              title={g.title}
              sub={g.sub}
              items={g.items}
              state={state}
              showMoney={showMoney}
              defaultOpen={i === 0 || view === 'liste'}
              memoKey={`${view}|${g.key}`}
              sort={sort}
              setSort={setSort}
              onSign={canSign ? sign : undefined}
              weekDate={g.kind === 'semaine' ? g.items[0].etd : undefined}
              move={move}
              gallery={gallery}
            />
          ))}
          {pastWeeks > 0 && (
            <button type="button" className="pfx-past" onClick={() => setShowPast(!showPast)}>
              {showPast ? 'Masquer les semaines passées' : `Afficher les semaines passées (${pastWeeks})`}
            </button>
          )}
        </>
      )}
      {signingPf && signingDoc && <SignDialog pf={signingPf} doc={signingDoc} onClose={() => setSigning(null)} />}
    </div>
  );
}

function Group({
  title,
  sub,
  items,
  state,
  defaultOpen,
  onSign,
  showMoney,
  weekDate,
  move,
  gallery,
  memoKey,
  sort,
  setSort,
}: {
  title: string;
  sub: string;
  items: Proforma[];
  state: State;
  defaultOpen: boolean;
  /** Groupe déplié / replié : gardé le temps de l'onglet (retour depuis une proforma) */
  memoKey: string;
  sort: Sort;
  setSort: (v: Sort) => void;
  onSign?: (id: string) => void;
  showMoney: boolean;
  weekDate?: string;
  move: MoveCtx;
  gallery: boolean;
}) {
  const [open, setOpenState] = useState(() => openMemory()[memoKey] ?? defaultOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    try {
      sessionStorage.setItem(OPEN_KEY, JSON.stringify({ ...openMemory(), [memoKey]: v }));
    } catch {
      /* stockage indisponible : choix gardé le temps de la page */
    }
  };
  const [over, setOver] = useState(false);
  // Tri par n° de proforma, de commande fournisseur ou de commande TCI (clic sur l'en-tête : croissant, puis décroissant)
  const sorted = sort
    ? [...items].sort((a, b) => {
        const x = pfNumbers(a)[sort.k];
        const y = pfNumbers(b)[sort.k];
        if (!x !== !y) return x ? -1 : 1;
        return sort.dir * x.localeCompare(y, 'fr', { numeric: true });
      })
    : items;
  const sortTh = (k: NumKey, label: string) => (
    <th aria-sort={sort?.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="pfx-sort" onClick={() => setSort(sort?.k === k ? (sort.dir === 1 ? { k, dir: -1 } : null) : { k, dir: 1 })}>
        {label} {sort?.k === k ? (sort.dir === 1 ? '▲' : '▼') : '↕'}
      </button>
    </th>
  );
  const target = !!weekDate && !!(move.moving || move.dragging);
  const navigate = useNavigate();
  const totals = items.map((p) => proformaTotals(state, p));
  const cbm = totals.reduce((s, t) => s + t.cbm, 0);
  const amount = sumCur(totals.map((t) => ({ currency: t.currency, v: t.amountCur })));

  return (
    <section
      className={`pf-week ${open ? 'open' : ''} ${target ? 'drop-target' : ''} ${over ? 'drop-over' : ''}`}
      onDragOver={(e) => {
        if (!weekDate) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!weekDate) return;
        const id = e.dataTransfer.getData('text/plain');
        if (!id && !move.moving) return;
        e.preventDefault();
        setOver(false);
        move.drop(weekDate, id || undefined);
      }}
    >
      <header
        className="pf-week-head"
        {...pressable(() => (target ? move.drop(weekDate!) : setOpen(!open)), target ? `Déplacer ${move.moving} en ${title}` : `${title} : ${open ? 'replier' : 'déplier'}`)}
        aria-expanded={open}
      >
        <Calendar className="pf-week-cal" size={34} strokeWidth={1.8} />
        <div className="pf-week-title">
          <h2>{title}</h2>
          <span>{sub}</span>
        </div>
        <div className="pfx-metrics">
          <span className="pfx-count">
            {items.length} proforma{items.length > 1 ? 's' : ''}
          </span>
          <span>{dec(cbm)} m³</span>
          <span>≈ {dec(cbm / CONTAINER_CAPACITY['40HC'])} containers</span>
          {showMoney && <b>{curSumLabel(amount)}</b>}
        </div>
        <span className="pf-chevron">{open ? <ChevronUp size={24} /> : <ChevronDown size={24} />}</span>
      </header>

      {open && gallery && (
        <div className="pf-body pfg">
          {items.map((p) => (
            <PfCard key={p.id} p={p} state={state} showMoney={showMoney} onSign={onSign} onOpen={() => navigate(`/proformas/${p.id}`)} move={move} />
          ))}
        </div>
      )}
      {open && !gallery && (
        <div className="pf-body">
          <table className="pfx">
            <thead>
              <tr>
                <th>Commande</th>
                {sortTh('pi', 'N° proforma')}
                {sortTh('four', 'Commande four.')}
                {sortTh('tci', 'Commande TCI')}
                <th className="c">Packs</th>
                <th>Statut</th>
                <th className="c">ETD → ETA</th>
                {showMoney && <th className="r">Montant</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => (
                <Row key={p.id} p={p} state={state} showMoney={showMoney} onSign={onSign} onOpen={() => navigate(`/proformas/${p.id}`)} move={move} />
              ))}
            </tbody>
          </table>

          {/* Téléphone : fiches */}
          <div className="pf-cards">
            <div className="pf-cards-head">
              <span>Proforma</span>
              <span>Pack</span>
              <span>Chgt</span>
              <span />
            </div>
            {items.map((p) => (
              <Card key={p.id} p={p} state={state} showMoney={showMoney} onSign={onSign} onOpen={() => navigate(`/proformas/${p.id}`)} move={move} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

type NumKey = 'pi' | 'four' | 'tci';
type Sort = { k: NumKey; dir: 1 | -1 } | null;

/** Groupes dépliés / repliés de la liste, le temps de l'onglet */
const OPEN_KEY = 'jonas-buying-pf-open';
function openMemory(): Record<string, boolean> {
  try {
    return JSON.parse(sessionStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** Position dans la liste : notée en la quittant, remise au retour (flèche « Retour » ou bouton du navigateur) */
function useScrollMemory() {
  const { key } = useLocation();
  const navType = useNavigationType();
  const y = useRef(0);
  useEffect(() => {
    const k = `jonas-buying-scroll:${key}`;
    if (navType === 'POP') {
      const saved = Number(sessionStorage.getItem(k) ?? 0);
      if (saved > 0) requestAnimationFrame(() => window.scrollTo(0, saved));
    }
    const onScroll = () => (y.current = window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      try {
        sessionStorage.setItem(k, String(y.current));
      } catch {
        /* stockage indisponible */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
/** N° de proforma, de commande fournisseur et de commande TCI : trois colonnes lisibles */
function NumCells({ p }: { p: Proforma }) {
  const n = pfNumbers(p);
  return (
    <>
      {(['pi', 'four', 'tci'] as const).map((k) => (
        <td key={k} className="pfx-num">
          {n[k] || <span className="muted">—</span>}
        </td>
      ))}
    </>
  );
}

interface RowProps {
  p: Proforma;
  state: State;
  showMoney: boolean;
  onSign?: (id: string) => void;
  onOpen: () => void;
  move?: MoveCtx;
}

function useRowData(p: Proforma, state: State) {
  const t = proformaTotals(state, p);
  const sup = byId(state.suppliers, p.supplierId);
  const title = p.title ?? byId(state.products, p.lines[0].productId).name;
  const packsDone = t.packsOk === t.packsTotal;
  const part = shipmentLabel(state, p);
  return { t, sup, title: part ? `${title} · ${part}` : title, packsDone };
}

function StatusCell({ p, onSign }: { p: Proforma; onSign?: (id: string) => void }) {
  if (p.order?.draft)
    return (
      <div className="pf-sign">
        <DraftDot />
        <small className="pf-bk-wait">À travailler, puis demander la proforma</small>
      </div>
    );
  const revision = pendingRevision(p);
  if (revision)
    return (
      <BookingStatus p={p}>
        {onSign ? (
          <button
            className="pf-bk-btn"
            onClick={(e) => {
              e.stopPropagation();
              onSign(p.id);
            }}
          >
            <PenLine size={11} /> Signer la modification v{revision.version}
          </button>
        ) : (
          <small className="pf-bk-wait">Modification v{revision.version} à signer (Direction)</small>
        )}
      </BookingStatus>
    );
  if (p.status === 'a_signer')
    return (
      <div className="pf-sign">
        <span>
          <PenLine size={16} /> À signer
        </span>
        {!pendingVersion(p) ? (
          <small className="pf-bk-wait">Attente de la proforma du fournisseur</small>
        ) : (
          onSign && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onSign(p.id);
              }}
            >
              <PenLine size={11} /> Signer maintenant
            </button>
          )
        )}
      </div>
    );
  return <BookingStatus p={p} />;
}

/** Statut + accès direct à la demande de booking depuis la liste */
function BookingStatus({ p, children }: { p: Proforma; children?: React.ReactNode }) {
  return (
    <div className="pf-bkcell">
      {children}
      <ProformaStatusPill status={p.status} big />
      <BookingRequestButton pf={p} variant="chip" />
      {p.booking && !p.booking.answeredAt && (
        <small className="pf-bk-wait">Booking demandé · {p.booking.proposal ? 'proposition à valider' : p.booking.ackAt ? `attente ${p.booking.forwarder}` : 'attente fournisseur'}</small>
      )}
    </div>
  );
}

function AmountCell({ p, deposit, amountCur, currency }: { p: Proforma; deposit: number; amountCur: number; currency: string }) {
  return (
    <div className="pf-amount">
      <b>{cur0(amountCur, currency)}</b>
      {hasDeposit(p) ? (
        <>
          <small>Acompte : {cur0(deposit, currency)}</small>
          {p.depositPaid ? (
            <span className="ok">
              <Check size={15} strokeWidth={3} />
            </span>
          ) : (
            <span className="todo">À faire</span>
          )}
        </>
      ) : (
        <small>Sans acompte</small>
      )}
    </div>
  );
}

/** Les 3 étapes des packs de la commande : die cut reçus, packs faits, packs validés (combien sur combien) */
function PackSteps({ p, state, compact }: { p: Proforma; state: State; compact?: boolean }) {
  const g = packProgress(state, p);
  const steps: [string, string, number][] = [
    ['Die cut', 'DC', g.dieCut],
    ['Pack fait', 'Fait', g.made],
    ['Validé', 'Val.', g.valid],
  ];
  return (
    <span className={`pf-steps ${compact ? 'compact' : ''}`} aria-label="Avancement des packs">
      {steps.map(([label, short, n]) => (
        <span key={label} className={n === g.total ? 'ok' : n ? 'part' : 'none'} title={`${label} : ${n} sur ${g.total}`}>
          <small>{compact ? short : label}</small>
          <b>
            {n === g.total ? <Check size={14} strokeWidth={3} /> : null}
            {n}/{g.total}
          </b>
        </span>
      ))}
    </span>
  );
}

function PackCell({ ok, total, done }: { ok: number; total: number; done: boolean }) {
  return done ? (
    <span className="pf-ok">OK</span>
  ) : (
    <span className="pf-big">
      {ok}/{total}
    </span>
  );
}

/** Départ (ETD) et arrivée (ETA) : même règle que le portail fournisseur (store) */
const pfDates = proformaDates;

function EtdEta({ p, state }: { p: Proforma; state: State }) {
  const d = pfDates(state, p);
  const day = (x: string) => fdate(x).slice(0, 5);
  return (
    <span className="pfx-dates" title={`Départ ${d.etdReal ? 'réel' : 'prévu'} le ${fdate(d.etd)} · arrivée ${d.arrived ? 'réelle' : d.etaChanged ? 'révisée' : 'prévue'} le ${fdate(d.eta)}`}>
      <span className={`pfx-date ${d.etdReal ? 'real' : ''}`}>
        <small>ETD</small>
        <b>{weekLabel(d.etd)}</b>
        <em>{day(d.etd)}</em>
      </span>
      <span className="pfx-arrow">→</span>
      <span className={`pfx-date ${d.arrived ? 'real' : d.etaChanged ? 'late' : ''}`}>
        <small>ETA</small>
        <b>{weekLabel(d.eta)}</b>
        <em>{day(d.eta)}</em>
      </span>
    </span>
  );
}

/** Commande en brouillon : pas encore envoyée au fournisseur */
function DraftDot() {
  return (
    <span className="pfx-st draft">
      <i /> Brouillon
    </span>
  );
}

/** Statut en pastille : point de couleur + libellé (maquette) */
function StatusDot({ status }: { status: ProformaStatus }) {
  return (
    <span className={`pfx-st ${status}`}>
      <i /> {STATUS_TEXT[status]}
    </span>
  );
}

/** Galerie : photos des produits, logo et nom du fournisseur, packs, statut, montant ; clic = ouvrir */
function PfCard({ p, state, showMoney, onSign, onOpen, move }: RowProps) {
  const { t, sup, title, packsDone } = useRowData(p, state);
  const movable = !!move?.canMove(p);
  const revision = pendingRevision(p);
  const signable = !!onSign && (revision || (p.status === 'a_signer' && pendingVersion(p)));
  const prods = [...new Set(p.lines.map((l) => l.productId))].slice(0, 4).map((id) => byId(state.products, id));
  return (
    <article
      className={`pfg-card ${move?.moving === p.id ? 'pf-moving' : ''}`}
      {...pressable(onOpen, `Ouvrir ${p.id}`)}
      draggable={movable}
      title={movable ? 'Glissez la carte sur une autre semaine pour changer la date d’expédition' : undefined}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', p.id);
        e.dataTransfer.effectAllowed = 'move';
        move?.setDragging(p.id);
      }}
      onDragEnd={() => move?.setDragging(null)}
    >
      <div className={`pfg-pics n${prods.length}`}>
        {prods.map((pr) => (
          <div key={pr.id} className="pfg-pic" style={{ background: pr.tint }}>
            <ProductPic product={pr} />
          </div>
        ))}
        <span className="pfg-logo">
          <SupplierMark supplier={sup} size={52} wide />
        </span>
        {p.lines.length > 4 && <span className="pfg-more">+{p.lines.length - 4}</span>}
      </div>
      <div className="pfg-body">
        <b className="pfg-title">{title}</b>
        <strong className="pfg-sup">{sup.name}</strong>
        <small className="muted">
          {p.id} <ImportedTag tag={p.imported} small /> <CbmTag pf={p} />
        </small>
        <EtdEta p={p} state={state} />
        <div className="pfg-row">
          {p.order?.draft ? <DraftDot /> : <StatusDot status={p.status} />}
          {packsDone ? (
            <span className="pfx-ok" title="Packs validés">
              <Check size={18} strokeWidth={3} /> OK
            </span>
          ) : (
            <PackSteps p={p} state={state} compact />
          )}
        </div>
        <div className="pfg-row">
          {showMoney ? (
            <span className="pfx-amount pfg-amount">
              <b>{cur0(t.amountCur, t.currency)}</b>
              {hasDeposit(p) && !p.depositPaid && <small>Acompte à faire</small>}
            </span>
          ) : (
            <span />
          )}
          {signable ? (
            <button
              type="button"
              className="pfx-sign"
              onClick={(e) => {
                e.stopPropagation();
                onSign!(p.id);
              }}
            >
              Signer
            </button>
          ) : (
            <BookingRequestButton pf={p} variant="row" />
          )}
        </div>
      </div>
    </article>
  );
}

function Row({ p, state, showMoney, onSign, onOpen, move }: RowProps) {
  const { t, sup, title, packsDone } = useRowData(p, state);
  const movable = !!move?.canMove(p);
  const revision = pendingRevision(p);
  // Une seule action par ligne : signer (proforma déposée par le fournisseur, ou modification), sinon demander le booking
  const signable = !!onSign && (revision || (p.status === 'a_signer' && pendingVersion(p)));
  const depositDue = hasDeposit(p) && !p.depositPaid;
  return (
    <tr
      {...pressable(onOpen, `Ouvrir ${p.id}`)}
      className={move?.moving === p.id ? 'pf-moving' : undefined}
      draggable={movable}
      title={movable ? 'Glissez la ligne sur une autre semaine pour changer la date d’expédition' : undefined}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', p.id);
        e.dataTransfer.effectAllowed = 'move';
        move?.setDragging(p.id);
      }}
      onDragEnd={() => move?.setDragging(null)}
    >
      <td>
        <div className="pfx-cmd">
          <span className="pfx-logo">
            <SupplierMark supplier={sup} size={44} wide />
          </span>
          <div>
            <div className="pfx-line1">
              <b title={title}>{title}</b>
            </div>
            <small>
              <strong className="pfx-sup">{sup.name}</strong> · {p.id} <ImportedTag tag={p.imported} small />
            </small>
          </div>
        </div>
      </td>
      <NumCells p={p} />
      <td className="c">
        {packsDone ? (
          <span className="pfx-ok">
            <Check size={22} strokeWidth={3} /> OK
          </span>
        ) : (
          <PackSteps p={p} state={state} />
        )}
      </td>
      <td>
        {p.order?.draft ? <DraftDot /> : <StatusDot status={p.status} />}
        <CbmTag pf={p} />
        {revision && <small className="pfx-note">Modification v{revision.version} à signer</small>}
        {p.order?.draft ? (
          <small className="pfx-note">À travailler, puis demander la proforma</small>
        ) : (
          p.status === 'a_signer' && !pendingVersion(p) && <small className="pfx-note">Attente de la proforma du fournisseur</small>
        )}
      </td>
      <td className="c">
        <EtdEta p={p} state={state} />
      </td>
      {showMoney && (
        <td className="r">
          <div className="pfx-amount">
            <b>{cur0(t.amountCur, t.currency)}</b>
            {depositDue && <small>Acompte à faire</small>}
          </div>
        </td>
      )}
      <td className="pfx-act">
        {signable ? (
          <button
            type="button"
            className="pfx-sign"
            title={revision ? `Signer la modification v${revision.version}` : 'Signer la proforma déposée par le fournisseur'}
            onClick={(e) => {
              e.stopPropagation();
              onSign!(p.id);
            }}
          >
            Signer
          </button>
        ) : (
          <span className="pfx-act-row">
            <BookingRequestButton pf={p} variant="row" />
            <ChevronRight size={24} />
          </span>
        )}
      </td>
    </tr>
  );
}

/** Téléphone : ligne fine (identité, état pack, chargement) ; le détail s'ouvre au toucher. */
function Card({ p, state, showMoney, onSign, onOpen, move }: RowProps) {
  const { t, sup, title, packsDone } = useRowData(p, state);
  const [open, setOpen] = useState(false);
  const movable = !!move?.canMove(p);
  return (
    <article className={`pf-line ${open ? 'open' : ''} ${move?.moving === p.id ? 'pf-moving' : ''}`}>
      {movable && (
        <button type="button" className="pf-grip pf-grip-card" aria-label={`Déplacer ${p.id} (carte)`} onClick={() => move!.start(p.id)}>
          <ArrowUpDown size={15} />
        </button>
      )}
      <button className="pf-line-main" onClick={() => setOpen(!open)} aria-expanded={open}>
        <SupplierMark supplier={sup} size={22} />
        <span className="pf-line-id">
          <b>{p.id}</b>
          <small>{title}</small>
        </span>
        <span className="pf-line-pack">{packsDone ? <PackCell ok={t.packsOk} total={t.packsTotal} done /> : <PackSteps p={p} state={state} compact />}</span>
        <span className="pf-line-week" title={`ETD ${fdate(pfDates(state, p).etd)} · ETA ${fdate(pfDates(state, p).eta)}`}>
          {weekLabel(pfDates(state, p).etd)}
        </span>
        {open ? <ChevronUp size={18} className="muted" /> : <ChevronDown size={18} className="muted" />}
      </button>
      {open && (
        <div className="pf-line-detail">
          <div className="xs muted">{sup.name}</div>
          <div className="pf-card-grid">
            <div>
              <small>Validation</small>
              <CheckCircle2 className="pf-check" size={22} strokeWidth={1.8} />
            </div>
            <div>
              <small>CBM</small>
              <b>{dec(t.cbm)}</b>
            </div>
            <div>
              <small>40HC</small>
              <b>≈ {dec(t.eq40)}</b>
            </div>
            <div>
              <small>ETD</small>
              <b>{weekLabel(pfDates(state, p).etd)}</b>
              <small>{fdate(pfDates(state, p).etd).slice(0, 5)}</small>
            </div>
            <div>
              <small>ETA</small>
              <b>{weekLabel(pfDates(state, p).eta)}</b>
              <small>{fdate(pfDates(state, p).eta).slice(0, 5)}</small>
            </div>
            <div>
              <small>Pack</small>
              {packsDone ? <PackCell ok={t.packsOk} total={t.packsTotal} done /> : <PackSteps p={p} state={state} />}
            </div>
          </div>
          <div className="pf-card-bottom">
            <StatusCell p={p} onSign={onSign} />
            {showMoney && <AmountCell p={p} deposit={t.depositCur} amountCur={t.amountCur} currency={t.currency} />}
          </div>
          <button className="pf-btn pf-line-open" onClick={onOpen}>
            Ouvrir la proforma <ChevronRight size={18} />
          </button>
        </div>
      )}
    </article>
  );
}
