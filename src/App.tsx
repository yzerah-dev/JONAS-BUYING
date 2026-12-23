import { lazy, Suspense, type ReactNode } from 'react';
import PageErrorBoundary from './components/PageErrorBoundary';
import { HashRouter, MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './data/StoreProvider';
import Layout from './components/Layout';
import Landing from './components/Landing';
import PortalLayout from './portal/PortalLayout';

// Dans un Artifact claude.ai, la navigation reste en mémoire (pas d'URL en #/chemin)
const Router = import.meta.env.VITE_ARTIFACT ? MemoryRouter : HashRouter;

// Chaque écran est chargé à la demande (bundle initial plus léger)
const Home = lazy(() => import('./pages/Home'));
const Proformas = lazy(() => import('./pages/Proformas'));
const ProformaDetail = lazy(() => import('./pages/ProformaDetail'));
const Products = lazy(() => import('./pages/Products'));
const ProductDetail = lazy(() => import('./pages/ProductDetail'));
const ProductListsPage = lazy(() => import('./pages/ProductListsPage'));
const Design = lazy(() => import('./pages/Design'));
const Containers = lazy(() => import('./pages/Containers'));
const Suppliers = lazy(() => import('./pages/Suppliers'));
const SupplierDetail = lazy(() => import('./pages/SupplierDetail'));
const Finance = lazy(() => import('./pages/Finance'));
const Settings = lazy(() => import('./pages/Settings'));
const Journal = lazy(() => import('./pages/Journal'));
const Booking = lazy(() => import('./pages/Booking'));
const Brands = lazy(() => import('./pages/Brands'));
const BrandDetail = lazy(() => import('./pages/Brands').then((m) => ({ default: m.BrandDetail })));
const Quotations = lazy(() => import('./pages/Quotations'));
const QuotationDetail = lazy(() => import('./pages/QuotationDetail'));
const Mobile = lazy(() => import('./pages/Mobile'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const PackValidation = lazy(() => import('./pages/PackValidation'));
const PortalOffers = lazy(() => import('./portal/PortalOffers'));
const PortalOrders = lazy(() => import('./portal/PortalFlow'));
const portal = <K extends keyof typeof import('./portal/PortalPages')>(name: K) => lazy(() => import('./portal/PortalPages').then((m) => ({ default: m[name] as () => ReactNode })));
const PortalHome = portal('PortalHome');
const PortalProducts = portal('PortalProducts');
const PortalProductDetail = portal('PortalProductDetail');
const PortalProformas = portal('PortalProformas');
const PortalPacks = portal('PortalPacks');
const PortalConformite = portal('PortalConformite');
const PortalLoading = portal('PortalLoading');
const PortalBooking = portal('PortalBooking');
const ForwarderLayout = lazy(() => import('./forwarder/ForwarderLayout'));
const ForwarderHome = lazy(() => import('./forwarder/ForwarderHome'));
const PortalContainers = portal('PortalContainers');
const PortalFinance = portal('PortalFinance');
const PortalProfile = portal('PortalProfile');

// Chaque page : chargement à la demande, et un message (jamais une page blanche) si une donnée la fait planter
const page = (el: ReactNode) => (
  <PageErrorBoundary>
    <Suspense fallback={<div className="page-loading">Chargement…</div>}>{el}</Suspense>
  </PageErrorBoundary>
);

export default function App() {
  return (
    <StoreProvider>
      <Router>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Landing />} />
            <Route path="performance" element={page(<Home />)} />
            <Route path="tableau-de-bord" element={page(<Dashboard />)} />
            <Route path="proformas" element={page(<Proformas />)} />
            <Route path="proformas/:id" element={page(<ProformaDetail />)} />
            <Route path="produits" element={page(<Products />)} />
            <Route path="listes" element={page(<ProductListsPage />)} />
            <Route path="produits/:id" element={page(<ProductDetail />)} />
            {/* Une seule page Développement (ex-Espace Designer) */}
            <Route path="developpement" element={<Navigate to="/design" replace />} />
            <Route path="design" element={page(<Design />)} />
            <Route path="conteneurs" element={page(<Containers />)} />
            <Route path="fournisseurs" element={page(<Suppliers />)} />
            <Route path="fournisseurs/:id" element={page(<SupplierDetail />)} />
            <Route path="finance" element={page(<Finance />)} />
            <Route path="parametres" element={page(<Settings />)} />
            <Route path="journal" element={page(<Journal />)} />
            <Route path="booking" element={page(<Booking />)} />
            <Route path="offres" element={page(<Quotations />)} />
            <Route path="marques" element={page(<Brands />)} />
            <Route path="marques/:id" element={page(<BrandDetail />)} />
            <Route path="offres/:key" element={page(<QuotationDetail />)} />
          </Route>
          <Route path="mobile" element={page(<Mobile />)} />
          <Route path="validation" element={page(<PackValidation />)} />
          <Route path="portail" element={<PortalLayout />}>
            <Route index element={page(<PortalHome />)} />
            <Route path="produits" element={page(<PortalProducts />)} />
            <Route path="produits/:id" element={page(<PortalProductDetail />)} />
            <Route path="commandes" element={page(<PortalOrders />)} />
            <Route path="proformas" element={page(<PortalProformas />)} />
            <Route path="quotations" element={page(<PortalOffers mode="rfq" />)} />
            <Route path="offres" element={page(<PortalOffers mode="offres" />)} />
            <Route path="packs" element={page(<PortalPacks />)} />
            <Route path="conformite" element={page(<PortalConformite />)} />
            <Route path="booking" element={page(<PortalBooking />)} />
            <Route path="chargement" element={page(<PortalLoading />)} />
            <Route path="conteneurs" element={page(<PortalContainers />)} />
            <Route path="finance" element={page(<PortalFinance />)} />
            <Route path="profil" element={page(<PortalProfile />)} />
          </Route>
          <Route path="transitaire" element={page(<ForwarderLayout />)}>
            <Route index element={<Navigate to="a-booker" replace />} />
            <Route path=":etape" element={page(<ForwarderHome />)} />
          </Route>
        </Routes>
      </Router>
    </StoreProvider>
  );
}
