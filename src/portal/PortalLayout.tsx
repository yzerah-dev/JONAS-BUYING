import { useEffect, useRef } from 'react';
import { UploadProgress } from '../components/UploadProgress';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bell, Boxes, Container, Euro, FileText, LayoutDashboard, Truck } from 'lucide-react';
import { isSupplier } from '../data/permissions';
import { useTableLabels } from '../components/useTableLabels';
import { Toaster } from '../components/ui';
import UserSwitcher from '../components/UserSwitcher';
import { I18nProvider, LangToggle, useT } from '../i18n';
import '../i18n/i18n.css';
import { usePortal } from './usePortal';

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
  const { user, supplier, actions } = usePortal();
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
  // Badges : la même liste d'actions que l'accueil (fonction unique supplierActions)
  const todo = actions.length;
  const LOADING_KINDS = ['booking', 'bookingProposal', 'loadingDate', 'plan', 'split'];
  const orderTodo = actions.filter((a) => a.pfIds.length && !a.productIds.length && a.kind !== 'docs' && !LOADING_KINDS.includes(a.kind)).length;
  const productTodo = new Set(actions.flatMap((a) => a.productIds)).size;
  const ctnTodo = actions.filter((a) => a.kind === 'docs').length;
  const loadingTodo = actions.filter((a) => LOADING_KINDS.includes(a.kind)).length;

  // Menu : Tableau de bord (chiffres clés ; la liste complète des demandes est sur /portail/a-faire, ouverte aussi par la cloche),
  // Commandes, Produits, Conteneurs, Plan de chargement (booking compris), Paiements. Les autres écrans (packs, devis,
  // conformité…) s'ouvrent depuis le tableau de bord ou une demande ; le menu reste allumé sur la page mère.
  const NAV = [
    { to: '/portail', label: t('nav.home'), icon: LayoutDashboard, badge: 0, also: ['/portail/a-faire'] },
    { to: '/portail/commandes', label: t('nav.orders'), icon: FileText, badge: orderTodo, also: ['/portail/proformas'] },
    {
      to: '/portail/produits',
      label: t('nav.products'),
      icon: Boxes,
      // Messages non lus : déjà dans les tâches produit (type « message »)
      badge: productTodo,
      also: ['/portail/packs', '/portail/conformite', '/portail/quotations', '/portail/offres'],
    },
    { to: '/portail/conteneurs', label: t('nav.containers'), icon: Container, badge: ctnTodo, also: [] },
    { to: '/portail/chargement', label: t('nav.loading'), icon: Truck, badge: loadingTodo, also: ['/portail/booking'] },
    { to: '/portail/finance', label: t('nav.finance'), icon: Euro, badge: 0, also: [] },
  ];
  const on = (n: (typeof NAV)[number]) => (n.to === '/portail' ? ['/portail', '/portail/a-faire'].includes(location.pathname) : [n.to, ...n.also].some((x) => location.pathname === x || location.pathname.startsWith(x + '/')));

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
          {/* Cloche : ouvre la liste complète des demandes (les tâches en attente) */}
          <NavLink to="/portail/a-faire" className="icon-btn" title={t('layout.pending', { n: todo })} aria-label={t('bell.title')}>
            <Bell size={22} />
            {todo > 0 && <span className="dot" />}
          </NavLink>
          <UserSwitcher />
        </div>
      </header>
      <nav className="sidebar">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={() => (on(n) ? 'active' : '')}>
            <n.icon size={21} /> <span className="grow">{n.label}</span>
            {!!n.badge && <span className="pill red">{n.badge}</span>}
          </NavLink>
        ))}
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
