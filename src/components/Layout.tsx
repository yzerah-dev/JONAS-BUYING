import { Suspense, useEffect, useRef, useState } from 'react';
import { lazyLoad } from '../lib/newVersion';
import { UploadProgress } from './UploadProgress';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { BarChart3, CalendarCheck, CheckCircle2, ChevronLeft, Box, Boxes, Euro, History, Layers, ListChecks, Palette, Search, Settings, Tag, Truck, Gauge } from 'lucide-react';
import NotificationBell from './NotificationBell';
import { currentUser, pendingQuotes, useAuth, useStore } from '../data/store';
import { packsToValidate } from '../lib/packQueue';
import { canSee, isSupplier, type Module } from '../data/permissions';
import { useTableLabels } from './useTableLabels';
import { pricesHidden } from '../lib/prices';
import { ContainerGlyph, Toaster } from './ui';
import UserSwitcher from './UserSwitcher';
import { Forbidden } from './Guard';

// Chargés à la demande : automatisations (PDF, IA), assistant, recherche — hors du bundle initial
const SearchPalette = lazyLoad(() => import('./SearchPalette'));
const Assistant = lazyLoad(() => import('./Assistant'));
const AutoFrench = lazyLoad(() => import('./AutoFrench'));
const AutoVisuals = lazyLoad(() => import('./AutoVisuals'));
const AutoColorways = lazyLoad(() => import('./AutoColorways'));
const MailOutbox = lazyLoad(() => import('./MailOutbox'));

// Menu principal (maquette) puis modules complémentaires
const NAV: { to: string; label: string; icon: typeof Layers; module: Module }[] = [
  { to: '/tableau-de-bord', label: 'Tableau de bord', icon: Gauge, module: 'home' },
  { to: '/proformas', label: 'Proformas', icon: Layers, module: 'proformas' },
  { to: '/offres', label: 'Offres de prix', icon: Tag, module: 'proformas' },
  // Développement et packs : une seule page
  { to: '/design', label: 'Développement', icon: Box, module: 'design' },
  { to: '/conteneurs', label: 'Conteneurs', icon: ContainerGlyph as unknown as typeof Layers, module: 'conteneurs' },
  { to: '/booking', label: 'Booking', icon: CalendarCheck, module: 'booking' },
  { to: '/performance', label: 'Performance', icon: BarChart3, module: 'home' },
];
const NAV_MORE: typeof NAV = [
  { to: '/produits', label: 'Total – Produits', icon: Boxes, module: 'produits' },
  { to: '/listes', label: 'Listes produit', icon: ListChecks, module: 'produits' },
  { to: '/marques', label: 'Marques', icon: Palette, module: 'produits' },
  { to: '/fournisseurs', label: 'Fournisseurs', icon: Truck, module: 'fournisseurs' },
  { to: '/finance', label: 'Factures & Finance', icon: Euro, module: 'finance' },
];

/** Module correspondant à une URL interne */
function moduleOf(path: string): Module {
  const seg = path.split('/')[1] ?? '';
  const map: Record<string, Module> = {
    '': 'home',
    performance: 'home',
    'tableau-de-bord': 'home',
    proformas: 'proformas',
    offres: 'proformas',
    produits: 'produits',
    listes: 'produits',
    marques: 'produits',
    developpement: 'design',
    design: 'design',
    conteneurs: 'conteneurs',
    fournisseurs: 'fournisseurs',
    finance: 'finance',
    parametres: 'parametres',
    journal: 'journal',
    booking: 'booking',
  };
  return map[seg] ?? 'home';
}

export default function Layout() {
  const { state } = useStore();
  const auth = useAuth();
  const user = currentUser(state);
  const mainRef = useRef<HTMLElement>(null);
  useTableLabels(mainRef);
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  // Recherche globale : Ctrl/Cmd + K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Les comptes fournisseurs n'accèdent qu'au portail
  if (isSupplier(user)) return <Navigate to="/portail" replace />;
  if (user.role === 'transitaire') return <Navigate to="/transitaire" replace />;
  // Valideur de packs (Moinard) : un seul écran, la validation ; la fiche produit reste ouvrable depuis celui-ci
  const packOnly = user.role === 'validateur';
  if (packOnly && !/^\/produits\/[^/]+/.test(location.pathname)) return <Navigate to="/validation" replace />;
  // Offres de prix : réservées aux personnes qui ont accès à la Finance
  const noPrices = pricesHidden(user);
  const allowedHere = canSee(user, moduleOf(location.pathname)) && !(noPrices && /^\/offres(\/|$)/.test(location.pathname));
  // Direction (ou tout valideur) : accès direct à la validation simple des packs
  const toValidate = packsToValidate(state, auth.allowed).filter((x) => x.step !== 'fournisseur').length;

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/proformas" className="logo">
          <span className="logo-mark">J</span> JONAS BUYING
        </NavLink>
        <div className="grow" />
        <div className="top-actions">
          <NotificationBell key={user.id} />
          <UserSwitcher />
        </div>
      </header>
      {packOnly ? (
        <nav className="sidebar">
          <NavLink to="/validation">
            <ChevronLeft size={22} strokeWidth={1.8} /> Packs à valider
          </NavLink>
        </nav>
      ) : (
        <nav className="sidebar">
          {toValidate > 0 && (
            <NavLink to="/validation" className="nav-validate">
              <CheckCircle2 size={22} strokeWidth={1.8} /> Packs à valider <span className="nav-badge">{toValidate}</span>
            </NavLink>
          )}
          {NAV.filter((n) => canSee(user, n.module) && !(noPrices && n.to === '/offres')).map((n) => (
            <NavLink key={n.to} to={n.to}>
              <n.icon size={22} strokeWidth={1.8} /> {n.label}
              {n.to === '/offres' && pendingQuotes(state).length > 0 && <span className="nav-badge">{pendingQuotes(state).length}</span>}
            </NavLink>
          ))}
          {NAV_MORE.some((n) => canSee(user, n.module)) && <div className="nav-sep" />}
          {NAV_MORE.filter((n) => canSee(user, n.module)).map((n) => (
            <NavLink key={n.to} to={n.to} className="nav-more">
              <n.icon size={20} strokeWidth={1.8} /> {n.label}
            </NavLink>
          ))}
          <div className="spacer" />
          <button className="nav-search" onClick={() => setSearchOpen(true)}>
            <Search size={20} strokeWidth={1.8} /> Rechercher <kbd>Ctrl K</kbd>
          </button>
          {canSee(user, 'journal') && (
            <NavLink to="/journal" className="nav-more">
              <History size={20} strokeWidth={1.8} /> Journal
            </NavLink>
          )}
          <NavLink to="/parametres">
            <Settings size={22} strokeWidth={1.8} /> Paramètres
          </NavLink>
        </nav>
      )}
      <main className="main" ref={mainRef}>
        {allowedHere ? <Outlet /> : <Forbidden />}
        <Suspense fallback={null}>
          <AutoFrench />
          <AutoVisuals />
          <AutoColorways />
        </Suspense>
      </main>
      <Suspense fallback={null}>
        <Assistant />
      </Suspense>
      <Toaster />
      <UploadProgress />
      <Suspense fallback={null}>
        <MailOutbox />
      </Suspense>
      {searchOpen && (
        <Suspense fallback={null}>
          <SearchPalette onClose={() => setSearchOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
