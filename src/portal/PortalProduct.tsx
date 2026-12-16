import { lazy, Suspense, useState } from 'react';
import AssortmentCard from '../components/AssortmentCard';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileText, Package, Search } from 'lucide-react';
import { brandOf, dieCutRequested } from '../data/store';
import { complianceTodo } from '../lib/compliance';
import { BrandLogo, PA, PackPill, Pill, ProductPic, ProformaStatusPill, Seg, ValidationCircuit } from '../components/ui';
import ProductGallery from '../components/ProductGallery';
import PhotoImport from '../components/PhotoImport';
import { money } from '../lib/format';
import { productSize } from '../lib/productSize';
import { useT } from '../i18n';
import { awaitsAny, awaitsSupplier, usePortal } from './usePortal';
import SupplierDisplay from './SupplierDisplay';
import SupplierCompliance from './SupplierCompliance';
import SupplierPackRounds from './SupplierPackRounds';
import PackDecision, { LastPackRejection } from './PackDecision';
import ProductChat from '../components/ProductChat';
import ProductLots from '../components/ProductLots';
const MatrixPanel = lazy(() => import('../components/MatrixPanel'));

type Tab = 'todo' | 'order' | 'all';

/** Mes produits : une galerie de photos ; en orange, ce que le fournisseur doit faire sur le produit */
export function PortalProducts() {
  const { products, proformas } = usePortal();
  const { t } = useT();
  const nav = useNavigate();
  const actionOf = (p: (typeof products)[number]) => (awaitsAny(p) ? t('pp.act.pack') : dieCutRequested(p) ? t('pp.act.diecut') : complianceTodo(p).length ? t('pp.act.compliance') : '');
  const onOrder = new Set(proformas.filter((p) => p.status !== 'arrive').flatMap((p) => p.lines.map((l) => l.productId)));
  const lists: Record<Tab, typeof products> = {
    todo: products.filter((p) => !!actionOf(p)),
    order: products.filter((p) => onOrder.has(p.id)),
    all: products,
  };
  const [tab, setTab] = useState<Tab>(lists.todo.length ? 'todo' : 'all');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  // Une recherche cherche dans tous les produits, quel que soit l'onglet
  const list = (needle ? lists.all : lists[tab]).filter((p) => !needle || [p.ref, p.ean, p.name, p.supplierRef ?? '', p.description?.en ?? ''].some((x) => x.toLowerCase().includes(needle)));
  const open = (id: string) => nav(`/portail/produits/${id}`);
  return (
    <>
      <div className="page-head">
        <h1>{t('products.title', { n: products.length })}</h1>
        <div className="grow" />
        <PhotoImport products={products} />
      </div>
      <div className="row wrap mb" style={{ gap: 12 }}>
        <Seg
          value={tab}
          onChange={setTab}
          options={[
            { id: 'todo', label: t('pp.tab.todo', { n: lists.todo.length }) },
            { id: 'order', label: t('pp.tab.order', { n: lists.order.length }) },
            { id: 'all', label: t('pp.tab.all', { n: lists.all.length }) },
          ]}
        />
        <label className="pp-search">
          <Search size={16} />
          <input className="input" type="search" value={q} placeholder={t('pp.search')} aria-label={t('pp.search')} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {list.length === 0 ? (
        <div className="card empty">{tab === 'todo' ? t('home.allDone') : t('pp.empty')}</div>
      ) : (
        <div className="gallery pp-gallery">
          {list.map((p) => {
            const act = actionOf(p);
            return (
              <div
                key={p.id}
                className={`pcard pp-card ${act ? 'you' : ''}`}
                role="link"
                tabIndex={0}
                aria-label={`${p.ref} · ${p.name}`}
                onClick={() => open(p.id)}
                onKeyDown={(e) => e.key === 'Enter' && open(p.id)}
              >
                <div className="photo" style={{ background: p.tint }}>
                  <ProductPic product={p} />
                </div>
                <div>
                  <span className="ref-tag">{p.ref}</span>
                  {p.supplierRef && (
                    <span className="xs muted">
                      {' '}
                      {t('pp.yourRef')} {p.supplierRef}
                    </span>
                  )}
                </div>
                <div className="bold pcard-name">{p.name}</div>
                {productSize(p) && <div className="xs pp-size">{productSize(p)!.text}</div>}
                {act && <div className="pp-act">{act} ›</div>}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/** Fiche produit du fournisseur : photos, informations, pack à valider et commandes */
export function PortalProductDetail() {
  const { id } = useParams();
  const { state, products, proformas } = usePortal();
  const { t, td, fmt } = useT();
  const p = products.find((x) => x.id === id) ?? products.find((x) => x.ref === id);
  if (!p)
    return (
      <div className="card empty">
        {t('pp.notFound')}{' '}
        <Link to="/portail/produits" className="bold">
          {t('pp.back')}
        </Link>
      </div>
    );
  const orders = proformas.filter((pf) => pf.lines.some((l) => l.productId === p.id)).sort((a, b) => b.etd.localeCompare(a.etd));
  const info: [string, React.ReactNode][] = [
    [t('pp.refJonas'), <b key="r">{p.ref}</b>],
    [t('pp.yourRef'), p.supplierRef ?? '—'],
    [t('pp.ean'), p.ean],
    [t('pp.brand'), <BrandLogo key="b" brand={brandOf(state.brands, p.brandId)} size={10} />],
    [t('pp.pa'), <PA key="pa" product={p} />],
    [t('pp.pcb'), p.pcb],
    [t('pp.cbm'), fmt.dec(p.cbmCarton, 3)],
    [t('pp.weight'), p.weight ? `${fmt.dec(p.weight, 2)} kg` : '—'],
    [t('pp.material'), td(p.material)],
    ...(productSize(p) ? ([[t('pp.size'), productSize(p)!.text]] as [string, React.ReactNode][]) : []),
  ];
  return (
    <>
      <Link to="/portail/produits" className="small muted row" style={{ gap: 4, marginBottom: 8 }}>
        <ArrowLeft size={14} /> {t('pp.back')}
      </Link>
      <div className="page-head">
        <div>
          <h1>
            {p.ref} · {p.name}
          </h1>
          <div className="page-sub">{!p.developed ? <Pill color="violet">{t('pp.inDev')}</Pill> : <PackPill product={p} prefix />}</div>
        </div>
      </div>
      <div className="pp-detail">
        <div className="col" style={{ gap: 16 }}>
          <div className="card pad">
            <ProductGallery product={p} />
          </div>
          <ProductChat p={p} />
        </div>
        <div className="col" style={{ gap: 16 }}>
          <section className="card pad" aria-label={t('pp.info')}>
            <div className="card-title">{t('pp.info')}</div>
            <dl className="pp-info">
              {info.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="bold small mt">{t('pp.description')}</div>
            <p className="small pp-desc">{p.description?.en || p.description?.fr || <span className="muted">{t('pp.noDesc')}</span>}</p>
          </section>
          <section className={`card pad ${awaitsSupplier(p) ? 'pp-await' : ''}`} aria-label={t('pp.pack')}>
            <div className="card-title">
              <Package size={18} className="green" /> {t('pp.pack')}
            </div>
            <div className="xs muted mb">{t('pp.deadline', { date: fmt.fdate(p.pack.artworkDeadline) })}</div>
            <SupplierPackRounds product={p} />
            <div className="sr-valid">
              <ValidationCircuit product={p} />
              <LastPackRejection product={p} />
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <PackDecision product={p} />
              </div>
            </div>
          </section>
          {p.display && (
            <section className="card pad">
              <SupplierDisplay product={p} />
            </section>
          )}
        </div>
      </div>
      <div className="mt">
        <Suspense fallback={null}>
          <MatrixPanel key={`mx-${p.id}`} p={p} mode="supplier" />
        </Suspense>
        <ProductLots p={p} />
      </div>
      <div className="mt">
        <SupplierCompliance product={p} />
      </div>
      <AssortmentCard key={p.id} p={p} readOnly />
      <section className="card pad mt" aria-label={t('pp.orders')}>
        <div className="card-title">
          <FileText size={18} className="green" /> {t('pp.orders')}
        </div>
        {orders.length === 0 ? (
          <p className="small muted">{t('pp.noOrders')}</p>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('col.proforma')}</th>
                  <th className="num">{t('col.qty')}</th>
                  <th className="num">{t('col.price')}</th>
                  <th>{t('col.etd')}</th>
                  <th>{t('col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((pf) => {
                  const l = pf.lines.find((x) => x.productId === p.id)!;
                  return (
                    <tr key={pf.id}>
                      <td>
                        <Link to={`/portail/proformas?pf=${pf.id}`} className="bold">
                          {pf.id}
                        </Link>
                      </td>
                      <td className="num">{fmt.num(l.qty)}</td>
                      <td className="num">{money(l.price, pf.currency ?? 'EUR')}</td>
                      <td>
                        {fmt.weekLabel(pf.etd)} · {fmt.fshort(pf.etd)}
                      </td>
                      <td>
                        <ProformaStatusPill status={pf.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
