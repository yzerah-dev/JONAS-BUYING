import ErpTag, { ErpUpdateBox } from '../components/ErpTag';
import { usePricesHidden } from '../data/usePricesHidden';
import ImportedTag from '../components/ImportedTag';
import ProductLots from '../components/ProductLots';
import { Suspense, useState, type ReactNode } from 'react';
import { lazyLoad } from '../lib/newVersion';
import { CONTAINER_CAPACITY } from '../data/types';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import {
  ClipboardList,
  Copy,
  FileQuestion,
  Megaphone,
  MessageCircle,
  BarChart3,
  Boxes,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Container as Ctn,
  Factory,
  FileText,
  FlaskConical,
  History,
  Info,
  LayoutGrid,
  ShieldCheck,
  Palette,
  ShoppingCart,
  Tag,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import {
  byId,
  canEditProduct,
  canPriceGrid,
  canQuote,
  landedCost,
  currentUser,
  containerEta,
  containerEtd,
  packDone,
  productQuantities,
  devSummary,
  openOrdersOf,
  PROFORMA_STATUS_LABEL,
  useStore,
  type State,
  brandOf,
  purchasePrice,
  useAuth,
} from '../data/store';
import { DEV_STAGES, type Product } from '../data/types';
import { SITES } from '../data/seed';
import PackFlow from '../components/PackFlow';
import ProductGallery from '../components/ProductGallery';
import ProductDescription from '../components/ProductDescription';
import ProductEdit from '../components/ProductEdit';
import ProductInfoView from '../components/ProductInfoView';
import { PackExistingToggle } from '../components/OrderLineEdit';
import { AiResearchButton, AiResearchCard } from '../components/AiResearch';
import { ContainerDocLink } from '../components/ContainerDoc';
import { ContainerStatusPill, PackPill, Pill, ProformaStatusPill, Progress, Tabs, ValidationCircuit, PA } from '../components/ui';
import { PriceGridCard } from '../components/PriceGrid';
import { gridOf } from '../lib/priceGridOf';
import LabelAdviceCard from '../components/LabelAdviceCard';
import MarketingCard from '../components/MarketingCard';
import AssortmentCard from '../components/AssortmentCard';
import LandedCostCard from '../components/LandedCost';
import ProductChat from '../components/ProductChat';
import { RfqDialog } from '../components/QuoteDialogs';
import DuplicateProduct from '../components/DuplicateProduct';
import { DriveDocsButton } from '../components/DriveDocs';
import ProductDocs from '../components/ProductDocs';
import ComplianceTab from '../components/ComplianceTab';
import DisplayPane from '../components/DisplayPane';
import { unreadCount } from '../lib/chat';
import { TODAY, dec, fdate, fshort, money, num, weekLabel, cmpDate } from '../lib/format';
import { cur0, curSumLabel, sumCur } from '../lib/curr';

import PackValidateSlide from '../components/PackValidateSlide';
import { packsToValidate } from '../lib/packQueue';
import { backdrop } from '../components/ui-shared';
const ProductMatrix = lazyLoad(() => import('../components/ProductMatrix'));
const MatrixPanel = lazyLoad(() => import('../components/MatrixPanel'));

/** Statut de commande en toutes lettres, comme la liste Proformas (« En dev » prêterait à confusion avec « Développé ») */
const ORDER_STATUS = { ...PROFORMA_STATUS_LABEL, en_dev: 'En développement' };

type Tab = 'info' | 'referencement' | 'conformite' | 'overview' | 'design' | 'marketing' | 'discussion' | 'dev' | 'commandes' | 'production' | 'logistique' | 'stock' | 'docs';

export default function ProductDetail() {
  const { id } = useParams();
  const { state } = useStore();
  const auth = useAuth();
  const noPrices = usePricesHidden();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState<Tab>('info');
  /** Ouvre un onglet de la fiche et le fait défiler à l'écran */
  const openTab = (t: Tab) => {
    setTab(t);
    setTimeout(() => document.querySelector('main .tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  // Pack à valider par moi : vue simple (le pack en grand, Valider / Refuser) ; le détail sur demande
  const [packDetail, setPackDetail] = useState(false);
  const [rfq, setRfq] = useState(false);
  const [dup, setDup] = useState(false);
  const [arrivals, setArrivals] = useState(false);
  // Par identifiant, ou par réf. JONAS (produit créé depuis le portail : identifiant provisoire, réf. attribuée à la signature)
  const byIdIdx = state.products.findIndex((p) => p.id === id);
  const idx = byIdIdx >= 0 ? byIdIdx : state.products.findIndex((p) => p.ref === id);
  const p = state.products[idx];
  if (!p) return <div className="card empty">Produit introuvable.</div>;
  const q = productQuantities(state, p.id);
  const dev = devSummary(state, p);
  const orders = openOrdersOf(state, p.id);
  const ordersQty = orders.reduce((t, o) => t + o.qty, 0);
  const u = currentUser(state);
  // Pack (pas le display) en attente de MA validation, hors étape fournisseur
  const mine = packsToValidate(state, auth.allowed).filter((x) => x.target === 'pack' && x.step !== 'fournisseur');
  const toValidate = mine.find((x) => x.p.id === p.id);
  // Après Valider / Refuser : le produit suivant à valider (onglet Design & Pack gardé)
  const nextToValidate = () => {
    const nxt = mine.find((x) => x.p.id !== p.id);
    if (nxt) navigate(`/produits/${nxt.p.id}`);
  };
  const pg = gridOf(state, p);
  const brand = brandOf(state.brands, p.brandId);
  // Ouvert depuis une proforma (ou une fiche fournisseur) : « Retour » y revient, et ‹ › parcourent ses produits
  // depth : nombre de fiches ouvertes depuis cette page d'origine (‹ › en ajoutent une à chaque fois)
  const from = (location.state ?? null) as { back?: string; backLabel?: string; list?: string[]; depth?: number } | null;
  const list = from?.list?.length ? from.list : null;
  const pos = list ? Math.max(0, list.indexOf(p.id)) : idx;
  const count = list ? list.length : state.products.length;
  const go = (d: number) => {
    const next = list ? list[(pos + d + count) % count] : state.products[(idx + d + count) % count].id;
    navigate(`/produits/${next}`, { state: from ? { ...from, depth: (from.depth ?? 1) + 1 } : from });
  };
  // « Retour à … » : remonte l'historique jusqu'à la page d'origine, sans y ajouter d'étape
  // (sinon la flèche Retour de la proforma ramènerait ensuite à cette fiche, au lieu de la page d'avant)
  const back = () => {
    if (from?.back && location.key !== 'default') navigate(-(from.depth ?? 1));
    else navigate(from?.back ?? '/produits');
  };

  return (
    <>
      <div className="page-head">
        <button className="btn" onClick={back}>
          <ChevronLeft size={16} /> {from?.backLabel ? `Retour à ${from.backLabel}` : 'Retour'}
        </button>
        <h1>Fiche produit</h1>
        <ImportedTag tag={p.imported} />
        <ErpTag p={p} />
        <div className="grow" />
        {canQuote(currentUser(state)) && (
          <button className="btn" onClick={() => setRfq(true)}>
            <FileQuestion size={16} /> Demander un prix
          </button>
        )}
        {rfq && <RfqDialog product={p} onClose={() => setRfq(false)} />}
        {canEditProduct(currentUser(state)) && (
          <button className="btn" onClick={() => setDup(true)}>
            <Copy size={16} /> Dupliquer
          </button>
        )}
        {dup && <DuplicateProduct p={p} onClose={() => setDup(false)} />}
        <DriveDocsButton p={p} />
        <button className="btn ghost" onClick={() => go(-1)}>
          <ChevronLeft />
        </button>
        <span className="bold">
          {pos + 1} / {count}
        </span>
        <button className="btn ghost" onClick={() => go(1)}>
          <ChevronRight />
        </button>
      </div>

      <div className="card pad row wrap gap-lg pd-head">
        <ProductGallery key={p.id} product={p} />
        <div className="col" style={{ gap: 8 }}>
          {state.brands.some((b) => b.id === brand.id) ? (
            <Link to={`/marques/${brand.id}`} className="br-chip" title="Charte graphique, images produit et packs de la marque">
              <b>{brand.name}</b>
              <small>Espace marque · {(brand.assets ?? []).length} fichier(s)</small>
            </Link>
          ) : (
            <span className="br-chip">
              <b>{brand.name}</b>
            </span>
          )}
          <h2 style={{ fontSize: 26, color: 'var(--green-dark)' }}>{p.name}</h2>
          <div className="muted">
            Réf. <b>{p.ref}</b> · EAN : {p.ean}
            {p.supplierRef ? ` · Réf. fournisseur : ${p.supplierRef}` : ''}
          </div>
          <div className="row wrap pd-status">
            {/* Développement : étape ou ce qui manque ; clic = onglet Développement */}
            <button type="button" className="pd-arrival-btn" title={dev.why} aria-label={`${dev.text} : ouvrir l’onglet Développement`} onClick={() => openTab('dev')}>
              <Pill color={dev.done ? 'green' : 'violet'} icon={<span className="pd-emo">{dev.done ? '✅' : '🛠️'}</span>}>
                {dev.text} ›
              </Pill>
            </button>
            {/* Commandes en cours : n°, statut, quantité ; clic = onglet Commandes */}
            {orders.length > 0 && (
              <button
                type="button"
                className="pd-arrival-btn"
                title={orders.map((o) => `${o.id} · ${ORDER_STATUS[o.status]} · ${num(o.qty)} pcs`).join('\n')}
                aria-label="Voir les commandes de ce produit"
                onClick={() => openTab('commandes')}
              >
                <Pill color="blue" icon={<span className="pd-emo">🛒</span>}>
                  {orders.every((o) => o.status === 'a_signer') ? 'À signer' : 'En commande'} ·{' '}
                  {orders.length === 1 ? `${orders[0].id} (${ORDER_STATUS[orders[0].status]})` : `${orders.length} commandes`} · {num(ordersQty)} pcs ›
                </Pill>
              </button>
            )}
            {q.nextArrival && (
              <button type="button" className="pd-arrival-btn" onClick={() => setArrivals(true)} aria-label="Voir les arrivages : conteneurs, factures, dates et quantités">
                <Pill color="grey" icon={<span className="pd-emo">🚢</span>}>
                  Prochain arrivage : {weekLabel(q.nextArrival)} ›
                </Pill>
              </button>
            )}
            {arrivals && <ArrivalsDialog p={p} state={state} onClose={() => setArrivals(false)} />}
            <button
              type="button"
              className="pd-arrival-btn"
              aria-label="Ouvrir l’état du pack"
              onClick={() => openTab('design')}
            >
              <PackPill product={p} prefix />
            </button>
            <PackExistingToggle p={p} />
            {!noPrices && <AiResearchButton p={p} />}
          </div>
          <ErpUpdateBox p={p} />
        </div>
        <div className="grow" />
        <div className="kpis" style={{ gridTemplateColumns: `repeat(${noPrices ? 4 : canPriceGrid(u) ? 8 : 6}, minmax(100px, 1fr))` }}>
          {!noPrices && <Stat l="PA" v={money(purchasePrice(state, p.id).price, purchasePrice(state, p.id).currency)} />}
          {!noPrices && <Stat l="Prix de revient" v={money(landedCost(state, p).total, 'EUR')} />}
          {canPriceGrid(u) && !noPrices && (
            <>
              <Stat
                l="PV HT"
                v={pg.grid['1MGSA'] !== undefined ? money(pg.grid['1MGSA'], 'EUR') : '—'}
                sub={pg.grid['1MGSA'] && pg.pr ? `1MGSA · marge ${dec((1 - pg.pr / pg.grid['1MGSA']) * 100, 1)} %` : '1MGSA'}
                tone="kpi-pv"
              />
              <Stat l="PVP TTC" v={pg.pvp !== undefined ? money(pg.pvp, 'EUR') : '—'} sub={pg.pvpStatus} tone="kpi-pvp" />
            </>
          )}
          <Stat l="PCB" v={String(p.pcb)} />
          <Stat l="Qté totale" v={num(q.ordered)} />
          <Stat l="En transit" v={num(q.inTransit)} />
          <Stat l="En stock" v={num(q.stock)} />
        </div>
      </div>

      {!noPrices && <PriceGridCard key={`pg-${p.id}`} p={p} />}
      <ProductDescription product={p} />
      {!noPrices && <AiResearchCard p={p} />}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'info', label: 'Informations produit', icon: <Info size={16} /> },
          { id: 'referencement', label: 'Référencement', icon: <ClipboardList size={16} /> },
          { id: 'conformite', label: 'Conformité', icon: <ShieldCheck size={16} /> },
          { id: 'overview', label: 'Vue d’ensemble', icon: <LayoutGrid size={16} /> },
          { id: 'design', label: 'Design & Pack', icon: <Palette size={16} /> },
          { id: 'marketing', label: 'Marketing', icon: <Megaphone size={16} /> },
          {
            id: 'discussion',
            label: `Discussion fournisseur${unreadCount(p, 'jonas') ? ` (${unreadCount(p, 'jonas')} nouveau${unreadCount(p, 'jonas') > 1 ? 'x' : ''})` : p.chat?.length ? ` (${p.chat.length})` : ''}`,
            icon: <MessageCircle size={16} />,
          },
          { id: 'dev', label: 'Développement', icon: <FlaskConical size={16} /> },
          { id: 'commandes', label: 'Commandes', icon: <ShoppingCart size={16} /> },
          { id: 'production', label: 'Production', icon: <Factory size={16} /> },
          { id: 'logistique', label: 'Logistique & Conteneurs', icon: <Ctn size={16} /> },
          { id: 'stock', label: 'Stock & Ventes', icon: <Warehouse size={16} /> },
          { id: 'docs', label: 'Documents & Historique', icon: <History size={16} /> },
        ]}
      />

      {tab === 'info' && (
        <>
          <ProductInfoView product={p} />
          <Suspense fallback={<div className="card pad muted small">Chargement…</div>}>
            <MatrixPanel key={`mx-info-${p.id}`} p={p} place="info" />
          </Suspense>
          {!noPrices && <LandedCostCard key={`lc-${p.id}-${p.customs?.hs ?? ''}-${p.customs?.duty ?? ''}-${p.customs?.antidumping ?? ''}`} p={p} />}
          <AssortmentCard key={p.id} p={p} />
        </>
      )}
      {tab === 'referencement' && (
        <Suspense fallback={<div className="card pad muted small">Chargement…</div>}>
          <ProductMatrix key={p.id} p={p} onGo={(pl) => setTab(pl === 'pack' ? 'design' : pl)} />
        </Suspense>
      )}
      {tab === 'conformite' && (
        <>
          <Suspense fallback={<div className="card pad muted small">Chargement…</div>}>
            <MatrixPanel key={`mx-conformite-${p.id}`} p={p} place="conformite" />
          </Suspense>
          <ComplianceTab key={p.id} p={p} />
        </>
      )}
      {tab === 'overview' && (
        <div className="split3">
          <div className="col gap-lg">
            <InfoCard p={p} state={state} />
            <PriceCard p={p} q={q.ordered} />
          </div>
          <div className="col gap-lg">
            <DesignCard p={p} />
            <OrdersCard p={p} state={state} />
            <LogisticsCard p={p} state={state} />
          </div>
          <div className="col gap-lg">
            <ArrivalsCard p={p} state={state} />
            <StockCard p={p} state={state} />
            <IndicatorsCard p={p} state={state} />
          </div>
        </div>
      )}
      {tab === 'marketing' && <MarketingCard key={p.id} p={p} />}
      {tab === 'discussion' && <ProductChat p={p} />}
      {tab === 'design' && toValidate && !packDetail && (
        <>
          <PackValidateSlide key={`pv-${p.id}-${toValidate.version}`} it={toValidate} onDone={nextToValidate} />
          <button type="button" className="btn ghost mt" onClick={() => setPackDetail(true)}>
            Voir le détail du pack (planning, fichiers, étiquetage…)
          </button>
        </>
      )}
      {tab === 'design' && (!toValidate || packDetail) && (
        <>
          {toValidate && (
            <button type="button" className="btn ghost mb" onClick={() => setPackDetail(false)}>
              Revenir à la validation simple
            </button>
          )}
          <DesignCard p={p} full />
          <div className="card pad mt" aria-label="Display">
            <DisplayPane p={p} />
          </div>
          <div className="card pad mt">
            <LabelAdviceCard p={p} />
          </div>
          <Suspense fallback={<div className="card pad muted small">Chargement…</div>}>
            <MatrixPanel key={`mx-pack-${p.id}`} p={p} place="pack" />
          </Suspense>
        </>
      )}
      {tab === 'dev' && <DevCard p={p} />}
      {tab === 'commandes' && (
        <>
          <OrdersCard p={p} state={state} />
          <Suspense fallback={<div className="card pad muted small">Chargement…</div>}>
            <MatrixPanel key={`mx-commandes-${p.id}`} p={p} place="commandes" />
          </Suspense>
        </>
      )}
      {tab === 'production' && <ProductionCard p={p} state={state} />}
      {tab === 'logistique' && (
        <>
          <LogisticsCard p={p} state={state} />
          <Suspense fallback={<div className="card pad muted small">Chargement…</div>}>
            <MatrixPanel key={`mx-logistique-${p.id}`} p={p} place="logistique" />
          </Suspense>
          <ProductLots p={p} />
        </>
      )}
      {tab === 'stock' && (
        <div className="grid2">
          <StockCard p={p} state={state} />
          <IndicatorsCard p={p} state={state} />
        </div>
      )}
      {tab === 'docs' && <DocsCard p={p} state={state} />}
    </>
  );
}

function Stat({ l, v, sub, tone }: { l: string; v: string; sub?: string; tone?: string }) {
  return (
    <div className={`kpi ${tone ?? ''}`} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
      <div className="kpi-label">{l}</div>
      <div className="kpi-value">{v}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

function Card({ title, icon, children, action }: { title: string; icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card pad">
      <div className="card-title">
        {icon} {title}
        <div className="grow" />
        {action}
      </div>
      {children}
    </div>
  );
}

function InfoCard({ p, state }: { p: Product; state: State }) {
  return (
    <Card title="Informations produit" icon={<Tag size={18} className="green" />} action={<ProductEdit product={p} />}>
      <dl className="kv">
        <dt>Marque</dt>
        <dd>{brandOf(state.brands, p.brandId).name}</dd>
        <dt>Réf. interne</dt>
        <dd>{p.ref}</dd>
        <dt>EAN</dt>
        <dd>{p.ean}</dd>
        {p.supplierRef && (
          <>
            <dt>Réf. fournisseur</dt>
            <dd>{p.supplierRef}</dd>
          </>
        )}
        <dt>Désignation</dt>
        <dd>{p.name}</dd>
        <dt>Rayon</dt>
        <dd>{p.rayon}</dd>
        <dt>Collection</dt>
        <dd>{p.collection}</dd>
        <dt>Genre</dt>
        <dd>{p.gender}</dd>
        <dt>Matière</dt>
        <dd>{p.material}</dd>
        <dt>Fournisseur</dt>
        <dd>
          <Link className="green" to={`/fournisseurs/${p.supplierId}`}>
            {byId(state.suppliers, p.supplierId).name}
          </Link>
        </dd>
      </dl>
    </Card>
  );
}

function PriceCard({ p, q }: { p: Product; q: number }) {
  const cbmPiece = p.cbmCarton / p.pcb;
  return (
    <Card title="Prix & conditionnement" icon={<Boxes size={18} className="green" />} action={<ProductEdit product={p} />}>
      <dl className="kv">
        <dt>PA unitaire</dt>
        <dd>
          <PA product={p} />
        </dd>
        <dt>PCB</dt>
        <dd>{p.pcb}</dd>
        <dt>Poids net produit</dt>
        <dd>{dec(p.weight, 2)} kg</dd>
        <dt>CBM carton</dt>
        <dd>{dec(p.cbmCarton, 3)} m³</dd>
        <dt>Cartons / 40HC</dt>
        <dd>{num(Math.floor(CONTAINER_CAPACITY['40HC'] / p.cbmCarton))}</dd>
        <dt>Pièces / 40HC</dt>
        <dd>{num(Math.floor(CONTAINER_CAPACITY['40HC'] / p.cbmCarton) * p.pcb)}</dd>
        <dt>CBM total ({num(q)})</dt>
        <dd>{dec(cbmPiece * q, 1)} m³</dd>
      </dl>
    </Card>
  );
}

function DesignCard({ p, full }: { p: Product; full?: boolean }) {
  const late = p.pack.artworkDeadline < TODAY && !packDone(p);
  return (
    <Card title={full ? 'Design & pack' : 'Pack'} icon={<Palette size={18} className="green" />} action={<PackPill product={p} />}>
      <div className="ps-facts">
        <div>
          <small>Type de pack</small>
          <b>{p.pack.type}</b>
        </div>
        <div>
          <small>Designer</small>
          <b>{p.pack.designer}</b>
        </div>
        <div>
          <small>Date limite artwork</small>
          <b className={late ? 'red' : ''}>{fdate(p.pack.artworkDeadline)}</b>
        </div>
        <div>
          <small>Version du pack</small>
          <b>{p.pack.artworkVersions ? `V${p.pack.artworkVersions}` : '—'}</b>
        </div>
      </div>
      {full && (
        <div className="mt">
          <PackFlow p={p} />
        </div>
      )}
      {!full && (
        <div className="ps-validation">
          <div className="ps-validation-title">Validation du pack</div>
          <ValidationCircuit product={p} />
        </div>
      )}
    </Card>
  );
}

function DevCard({ p }: { p: Product }) {
  return (
    <Card title="Développement" icon={<FlaskConical size={18} className="green" />}>
      <div className="stepper mb">
        {DEV_STAGES.map((s, i) => (
          <div key={s} className={`step ${i < p.devStage ? 'done' : i === p.devStage ? 'current' : ''}`}>
            <div className="bullet">{i < p.devStage || (p.developed && i === p.devStage) ? <Check size={15} strokeWidth={3} /> : i + 1}</div>
            <div className="lbl">{s}</div>
          </div>
        ))}
      </div>
      <dl className="kv">
        <dt>Étape actuelle</dt>
        <dd>{DEV_STAGES[p.devStage]}</dd>
        <dt>Prochaine action</dt>
        <dd>{p.nextAction}</dd>
        <dt>Échéance</dt>
        <dd>{fdate(p.devDeadline)}</dd>
        {!p.developed && (
          <>
            <dt>Quantité cible</dt>
            <dd>{num(p.targetQty)} pcs</dd>
          </>
        )}
      </dl>
    </Card>
  );
}

function OrdersCard({ p, state }: { p: Product; state: State }) {
  const rows = state.proformas.flatMap((pf) => pf.lines.filter((l) => l.productId === p.id).map((l) => ({ pf, l })));
  const total = rows.reduce((s, r) => s + r.l.qty, 0);
  const amount = sumCur(rows.map((r) => ({ currency: r.pf.currency ?? 'EUR', v: r.l.qty * r.l.price })));
  return (
    <Card title={`Commandes & proformas (${rows.length})`} icon={<ShoppingCart size={18} className="green" />}>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>N° commande</th>
              <th>N° proforma</th>
              <th className="num">Qté</th>
              <th className="num">Montant</th>
              <th>Sem. départ</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ pf, l }) => (
              <tr key={pf.id}>
                <td className="bold">{pf.poNumber}</td>
                <td>
                  <Link className="green bold" to={`/proformas/${pf.id}`}>
                    {pf.id}
                  </Link>
                </td>
                <td className="num">{num(l.qty)}</td>
                <td className="num">{cur0(l.qty * l.price, pf.currency ?? 'EUR')}</td>
                <td>{weekLabel(pf.etd)}</td>
                <td>
                  <ProformaStatusPill status={pf.status} />
                </td>
              </tr>
            ))}
            <tr>
              <td className="bold">Total</td>
              <td />
              <td className="num bold">{num(total)}</td>
              <td className="num bold">{curSumLabel(amount)}</td>
              <td colSpan={2} />
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const PROD_PROGRESS = { a_signer: 0, en_dev: 0.1, en_production: 0.6, booke: 1, en_transit: 1, arrive: 1 };

function ProductionCard({ p, state }: { p: Product; state: State }) {
  const rows = state.proformas.flatMap((pf) => pf.lines.filter((l) => l.productId === p.id).map((l) => ({ pf, l })));
  return (
    <Card title="Production" icon={<Factory size={18} className="green" />}>
      <table className="tbl">
        <thead>
          <tr>
            <th>Proforma</th>
            <th className="num">Commandé</th>
            <th className="num">Produit</th>
            <th className="num">Reste à produire</th>
            <th style={{ width: 200 }}>Avancement</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ pf, l }) => {
            const r = PROD_PROGRESS[pf.status];
            const done = Math.round((l.qty * r) / p.pcb) * p.pcb;
            return (
              <tr key={pf.id}>
                <td className="bold">{pf.id}</td>
                <td className="num">{num(l.qty)}</td>
                <td className="num">{num(done)}</td>
                <td className="num">{num(l.qty - done)}</td>
                <td>
                  <Progress value={r} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function LogisticsCard({ p, state }: { p: Product; state: State }) {
  const rows = state.containers.flatMap((c) => c.allocations.filter((a) => a.productId === p.id).map((a) => ({ c, a })));
  return (
    <Card title={`Logistique & conteneurs (${rows.length})`} icon={<Truck size={18} className="green" />}>
      {rows.length === 0 ? (
        <div className="empty">Pas encore affecté à un conteneur.</div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Conteneur</th>
                <th>Commande</th>
                <th className="num">Qté</th>
                <th>Départ (ETD)</th>
                <th>Arrivée (ETA)</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, a }) => (
                <tr key={c.id + a.proformaId}>
                  <td>
                    <Link className="bold green" to={`/conteneurs?c=${c.id}`}>
                      {c.number ?? c.id}
                    </Link>
                    <div className="xs muted">{c.type}</div>
                  </td>
                  <td>{byId(state.proformas, a.proformaId).poNumber}</td>
                  <td className="num">{num(a.qty)}</td>
                  <td>
                    {fshort(containerEtd(c))} ({weekLabel(containerEtd(c))})
                  </td>
                  <td>
                    {fshort(containerEta(c))} ({weekLabel(containerEta(c))})
                  </td>
                  <td>
                    <ContainerStatusPill status={c.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** N° de facture lu dans le nom du fichier déposé (« invoice no--THP0115-1.pdf » → THP0115-1) */
const invoiceNo = (name?: string) =>
  name
    ? name
        .replace(/\.[^.]+$/, '')
        .replace(/^(commercial[\s_-]*)?invoice[\s_-]*(no\.?)?[\s_.:-]*/i, '')
        .trim() || name
    : undefined;

/** Arrivages d'un produit : conteneur, facture, date d'arrivée exacte et quantité, du plus proche au plus lointain */
function ArrivalsDialog({ p, state, onClose }: { p: Product; state: State; onClose: () => void }) {
  const rows = state.containers
    .filter((c) => c.status !== 'arrive')
    .flatMap((c) => c.allocations.filter((a) => a.productId === p.id).map((a) => ({ c, a })))
    .sort((x, y) => containerEta(x.c).localeCompare(containerEta(y.c)));
  // Commandes pas encore (entièrement) mises en conteneur : quantité restante, arrivée prévue de la commande
  const planned = state.proformas
    .filter((pf) => !pf.cancelled && !['en_transit', 'arrive'].includes(pf.status))
    .map((pf) => {
      const qty = pf.lines.filter((l) => l.productId === p.id).reduce((n, l) => n + l.qty, 0);
      const loaded = state.containers.reduce((n, c) => n + c.allocations.filter((a) => a.proformaId === pf.id && a.productId === p.id).reduce((m, a) => m + a.qty, 0), 0);
      return { pf, rest: qty - loaded };
    })
    .filter((x) => x.rest > 0)
    .sort((x, y) => cmpDate(x.pf.eta, y.pf.eta));
  const etaKind = (c: (typeof rows)[number]['c']) => (c.etaReal ? 'réelle' : c.etaRevised ? 'révisée' : 'prévue');
  const total = rows.reduce((n, r) => n + r.a.qty, 0) + planned.reduce((n, x) => n + x.rest, 0);
  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <div className="card rc-dialog arr-dialog" role="dialog" aria-label={`Arrivages ${p.ref}`} onMouseDown={(e) => e.stopPropagation()}>
        <header className="rc-head">
          <div>
            <h2>Arrivages · {p.ref}</h2>
            <span className="muted small">
              {p.name} · {num(total)} pcs à venir
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Conteneur</th>
                <th>Facture</th>
                <th>Commande</th>
                <th>Arrivée</th>
                <th className="num">Quantité</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, a }) => {
                const pf = state.proformas.find((x) => x.id === a.proformaId);
                const inv = c.docFiles?.['Invoice.pdf'];
                return (
                  <tr key={c.id + a.proformaId}>
                    <td>
                      <Link className="bold green" to={`/conteneurs?c=${c.id}`} onClick={onClose}>
                        {c.number ?? c.id}
                      </Link>
                      <div className="xs muted">
                        {c.type}
                        {c.bookingNo ? ` · ${c.bookingNo}` : ''}
                      </div>
                    </td>
                    <td>
                      {inv ? (
                        <span className="row" style={{ gap: 4 }}>
                          <b>{invoiceNo(inv.name)}</b>
                          <ContainerDocLink c={c} doc="Invoice.pdf" />
                        </span>
                      ) : (
                        <span className="muted">Manquante</span>
                      )}
                    </td>
                    <td>
                      <Link to={`/proformas/${a.proformaId}`} onClick={onClose}>
                        {a.proformaId}
                      </Link>
                      {pf?.piNumber && <div className="xs muted">PI {pf.piNumber}</div>}
                    </td>
                    <td>
                      <b>{fdate(containerEta(c))}</b>
                      <div className="xs muted">
                        {weekLabel(containerEta(c))} · {etaKind(c)}
                      </div>
                    </td>
                    <td className="num bold">{num(a.qty)}</td>
                    <td>
                      <ContainerStatusPill status={c.status} />
                    </td>
                  </tr>
                );
              })}
              {planned.map(({ pf, rest }) => (
                <tr key={pf.id}>
                  <td className="muted">Pas encore en conteneur</td>
                  <td className="muted">—</td>
                  <td>
                    <Link to={`/proformas/${pf.id}`} onClick={onClose}>
                      {pf.id}
                    </Link>
                    {pf.piNumber && <div className="xs muted">PI {pf.piNumber}</div>}
                  </td>
                  <td>
                    <b>{fdate(pf.eta)}</b>
                    <div className="xs muted">{weekLabel(pf.eta)} · prévue (commande)</div>
                  </td>
                  <td className="num bold">{num(rest)}</td>
                  <td>
                    <ProformaStatusPill status={pf.status} />
                  </td>
                </tr>
              ))}
              {rows.length + planned.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    Aucun arrivage prévu.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ArrivalsCard({ p, state }: { p: Product; state: State }) {
  const rows = state.containers
    .filter((c) => c.status !== 'arrive')
    .flatMap((c) => c.allocations.filter((a) => a.productId === p.id).map((a) => ({ c, a })))
    .sort((x, y) => containerEta(x.c).localeCompare(containerEta(y.c)));
  const planned = state.proformas.filter((pf) => ['a_signer', 'en_dev', 'en_production'].includes(pf.status) && pf.lines.some((l) => l.productId === p.id));
  return (
    <Card title="Planning des arrivages" icon={<Calendar size={18} className="green" />}>
      {rows.map(({ c, a }) => (
        <div key={c.id} className="alert-line">
          <span className="bold">
            {weekLabel(containerEta(c))} – {fshort(containerEta(c))}
          </span>
          <span className="small muted">
            {num(a.qty)} pcs ({c.number ?? c.id})
          </span>
          <span className="grow" />
          <ContainerStatusPill status={c.status} />
        </div>
      ))}
      {planned
        .filter((pf) => !rows.some((r) => r.a.proformaId === pf.id))
        .map((pf) => (
          <div key={pf.id} className="alert-line">
            <span className="bold">
              {weekLabel(pf.eta)} – {fshort(pf.eta)}
            </span>
            <span className="small muted">
              {num(pf.lines.find((l) => l.productId === p.id)!.qty)} pcs ({pf.id})
            </span>
            <span className="grow" />
            <Pill color="grey">Prévu</Pill>
          </div>
        ))}
      {rows.length + planned.length === 0 && <div className="empty">Aucun arrivage prévu.</div>}
    </Card>
  );
}

function StockCard({ p, state }: { p: Product; state: State }) {
  const incoming: Record<string, number> = {};
  for (const c of state.containers) if (c.status !== 'arrive') for (const a of c.allocations) if (a.productId === p.id) incoming[c.warehouse] = (incoming[c.warehouse] ?? 0) + a.qty;
  const tot = { s: 0, i: 0 };
  return (
    <Card title="Stocks & prévisions" icon={<Warehouse size={18} className="green" />}>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Lieu</th>
              <th className="num">Stock actuel</th>
              <th className="num">Arrivages à venir</th>
              <th className="num">Stock projeté</th>
            </tr>
          </thead>
          <tbody>
            {SITES.map((site) => {
              const s = p.stock[site] ?? 0;
              const i = incoming[site] ?? 0;
              tot.s += s;
              tot.i += i;
              return (
                <tr key={site}>
                  <td>{site}</td>
                  <td className="num">{num(s)}</td>
                  <td className="num">{num(i)}</td>
                  <td className="num">{num(s + i)}</td>
                </tr>
              );
            })}
            <tr style={{ background: 'var(--green-soft)' }}>
              <td className="bold">Total</td>
              <td className="num bold">{num(tot.s)}</td>
              <td className="num bold">{num(tot.i)}</td>
              <td className="num bold">{num(tot.s + tot.i)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="xs muted mt">Stock à connecter à l’ERP TCI. Valeurs actuelles : démonstration.</div>
    </Card>
  );
}

function IndicatorsCard({ p, state }: { p: Product; state: State }) {
  const q = productQuantities(state, p.id);
  const dailySales = Math.max(20, Math.round(q.ordered / 365));
  return (
    <Card title="Indicateurs" icon={<BarChart3 size={18} className="green" />}>
      <div className="kpis">
        <Stat l="Couverture" v={`${Math.round(q.stock / dailySales)} jours`} />
        <Stat l="Rotation" v={`${dec(q.ordered / Math.max(1, q.stock + q.inTransit), 1)} / an`} />
        <Stat l="Marge cible" v="30 %" />
      </div>
    </Card>
  );
}

function DocsCard({ p, state }: { p: Product; state: State }) {
  const events = [
    ...state.proformas.filter((pf) => pf.lines.some((l) => l.productId === p.id)).flatMap((pf) => pf.history.map((h) => ({ ...h, text: `${pf.id} · ${h.text}` }))),
    ...Object.entries(p.pack.validations)
      .filter(([, v]) => v.state === 'done')
      .map(([k, v]) => ({ date: v.date!, user: k, text: `Pack validé (${k})` })),
    ...(state.journal ?? []).filter((e) => e.target === p.ref).map((e) => ({ date: e.at.slice(0, 10), user: e.user, text: `${e.text} · ${e.at.slice(11, 16)}` })),
  ].sort((a, b) => cmpDate(b.date, a.date));
  return (
    <div className="grid2">
      <Card title="Documents" icon={<FileText size={18} className="green" />}>
        <ProductDocs p={p} />
      </Card>
      <Card title="Historique" icon={<History size={18} className="green" />}>
        {events.map((e, i) => (
          <div key={i} className="alert-line">
            <span className="bold">{fdate(e.date)}</span> {e.text}
            <span className="grow" />
            <span className="muted xs">{e.user}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}
