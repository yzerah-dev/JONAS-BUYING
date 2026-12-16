import { useEffect, useRef } from 'react';
import { UploadProgress } from '../components/UploadProgress';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bell, Boxes, CalendarCheck, Container as Ctn, Euro, FileQuestion, FileText, Home, Package, ShieldCheck, Tag, Truck } from 'lucide-react';
import { isSupplier } from '../data/permissions';
import { useTableLabels } from '../components/useTableLabels';
import { Toaster } from '../components/ui';
import UserSwitcher from '../components/UserSwitcher';
import { I18nProvider, LangToggle, useT } from '../i18n';
import '../i18n/i18n.css';
import { usePortal } from './usePortal';
import { unreadCount } from '../lib/chat';

/**
 * Le portail fournisseur est en français, anglais et chinois : chinois par défaut pour un fournisseur en Chine,
 * anglais sinon (le choix du visiteur est mémorisé). Le reste de l'application reste en français.
 */
export default function PortalLayout() {
  const { supplier } = usePortal();
  return (
    <I18nProvider defaultLang={supplier?.country === 'Chine' ? 'zh' : 'en'}>
      <PortalShell />
    </I18nProvider>
  );
}

function PortalShell() {
  const { state, user, supplier, packsToValidate, dieCutsRequested, bookingsToDo, bookingsToAccept, proformasToUpload, splitsToAccept, docsMissing, complianceToDo, products } = usePortal();
  const { t, td, lang } = useT();
  const mainRef = useRef<HTMLElement>(null);
  const location = useLocation();
  useTableLabels(mainRef);
  // Les libellés de colonnes (data-label, vue téléphone) sont recalculés sur mutation du DOM :
  // un changement de langue ne modifie que des nœuds texte, on provoque donc une mutation.
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const n = document.createComment('');
    el.appendChild(n);
    n.remove();
  }, [lang]);
  if (!isSupplier(user)) return <Navigate to="/" replace />;
  // Compte fournisseur rattaché à une fiche introuvable : un message, pas un renvoi vers « / » (qui renverrait ici, en boucle)
  if (!supplier)
    return (
      <div className="auth-screen">
        <div className="card pad auth-card">
          <p>Votre accès n’est rattaché à aucune fiche fournisseur. Contactez JONAS.</p>
          <p className="muted small">Your access is not linked to a supplier record. Please contact JONAS.</p>
          <UserSwitcher />
        </div>
      </div>
    );
  const myQuotes = state.quotations.filter((q) => q.supplierId === supplier.id);
  const quotesToAnswer = myQuotes.filter((q) => q.origin === 'rfq' && (q.status === 'demande' || q.status === 'negociation')).length;
  const offersToAnswer = myQuotes.filter((q) => q.origin !== 'rfq' && q.status === 'negociation').length;
  const todo =
    quotesToAnswer +
    packsToValidate.length +
    dieCutsRequested.length +
    bookingsToDo.length +
    bookingsToAccept.length +
    proformasToUpload.length +
    splitsToAccept.length +
    docsMissing.length +
    complianceToDo.length;

  // Menu court : les pages de tous les jours ; les autres n'apparaissent que lorsqu'elles ont quelque chose à faire
  // (ou dans « Autres pages », replié)
  const NAV = [
    { to: '/portail', label: t('nav.home'), icon: Home, end: true },
    { to: '/portail/produits', label: t('nav.products'), icon: Boxes, badge: products.reduce((n, p) => n + unreadCount(p, 'fournisseur'), 0) },
    { to: '/portail/proformas', label: t('nav.proformas'), icon: FileText, badge: proformasToUpload.length + splitsToAccept.length },
    { to: '/portail/packs', label: t('nav.packs'), icon: Package, badge: packsToValidate.length + dieCutsRequested.length },
    { to: '/portail/conteneurs', label: t('nav.containers'), icon: Ctn, badge: docsMissing.length },
    { to: '/portail/finance', label: t('nav.finance'), icon: Euro },
  ];
  const MORE = [
    { to: '/portail/quotations', label: t('nav.rfq'), icon: FileQuestion, badge: quotesToAnswer },
    { to: '/portail/offres', label: t('nav.myOffers'), icon: Tag, badge: offersToAnswer },
    { to: '/portail/conformite', label: t('nav.compliance'), icon: ShieldCheck, badge: complianceToDo.length },
    { to: '/portail/booking', label: t('nav.booking'), icon: CalendarCheck, badge: bookingsToDo.length + bookingsToAccept.length },
    { to: '/portail/chargement', label: t('nav.loading'), icon: Truck, badge: 0 },
  ];
  const here = (to: string) => location.pathname === to || location.pathname.startsWith(to + '/');
  const shown = [...NAV, ...MORE.filter((m) => m.badge > 0 || here(m.to))];
  const hidden = MORE.filter((m) => !shown.includes(m));

  return (
    <div className="app portal">
      <header className="topbar">
        <div className="logo">
          <span className="logo-mark">J</span> JONAS BUYING
        </div>
        <span className="portal-badge">{t('layout.badge')}</span>
        <span className="bold">{supplier.name}</span>
        <span className="muted small">
          {supplier.flag} {td(supplier.city)}
        </span>
        <div className="grow" />
        <div className="top-actions">
          <LangToggle />
          <span className="icon-btn" title={t('layout.pending', { n: todo })}>
            <Bell size={22} />
            {todo > 0 && <span className="dot" />}
          </span>
          <UserSwitcher />
        </div>
      </header>
      <nav className="sidebar">
        {shown.map((n) => (
          <NavLink key={n.to} to={n.to} end={'end' in n ? n.end : undefined}>
            <n.icon size={19} /> <span className="grow">{n.label}</span>
            {!!n.badge && <span className="pill red">{n.badge}</span>}
          </NavLink>
        ))}
        {hidden.length > 0 && (
          <details className="nav-more">
            <summary>{t('nav.more')}</summary>
            {hidden.map((n) => (
              <NavLink key={n.to} to={n.to}>
                <n.icon size={17} /> <span className="grow">{n.label}</span>
              </NavLink>
            ))}
          </details>
        )}
        <div className="spacer" />
        <div className="xs muted" style={{ padding: '8px 12px' }}>
          {t('layout.scope', { name: supplier.shortName })}
        </div>
      </nav>
      <main className="main" ref={mainRef}>
        <Outlet />
      </main>
      <Toaster />
      <UploadProgress />
    </div>
  );
}
