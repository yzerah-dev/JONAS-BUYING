import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Layout } from './Layout';
import { LoginPage } from './pages/Login';
import { HomePage, MySpacePage } from './pages/Home';
import { TasksPage } from './pages/Tasks';
import { SettingsPage } from './pages/Settings';
import { CataloguePage } from './pages/Catalogue';
import { ProductPage } from './pages/Product';
import { MediaPage } from './pages/Media';
import { OrdersPage, OrderPage } from './pages/Orders';
import { LogisticsPage } from './pages/Logistics';
import { SuppliersPage, SupplierPage } from './pages/Suppliers';
import { DesignPage, DesignProjectPage } from './pages/Design';
import { DocumentsPage } from './pages/Documents';
import { PortalHome, PortalOrders, PortalOrder, PortalDocuments, PortalBat } from './pages/Portal';
import { Loading } from './ui';

export function App() {
  const { me, ready } = useAuth();
  if (!ready) return <Loading rows={6} />;
  if (!me) return <LoginPage />;
  return (
    <Routes>
      <Route element={<Layout />}>
        {me.external ? (
          <>
            <Route index element={<Navigate to="/portail" replace />} />
            <Route path="portail" element={<PortalHome />} />
            <Route path="portail/commandes" element={<PortalOrders />} />
            <Route path="portail/commandes/:id" element={<PortalOrder />} />
            <Route path="portail/documents" element={<PortalDocuments />} />
            <Route path="portail/bat/:id" element={<PortalBat />} />
            <Route path="logistique" element={<LogisticsPage />} />
            <Route path="*" element={<Navigate to="/portail" replace />} />
          </>
        ) : (
          <>
            <Route index element={<HomePage />} />
            <Route path="moi" element={<MySpacePage />} />
            <Route path="taches" element={<TasksPage />} />
            <Route path="catalogue" element={<CataloguePage />} />
            <Route path="catalogue/:id" element={<ProductPage />} />
            <Route path="medias" element={<MediaPage />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="design" element={<DesignPage />} />
            <Route path="design/:id" element={<DesignProjectPage />} />
            <Route path="commandes" element={<OrdersPage />} />
            <Route path="commandes/:id" element={<OrderPage />} />
            <Route path="logistique" element={<LogisticsPage />} />
            <Route path="fournisseurs" element={<SuppliersPage />} />
            <Route path="fournisseurs/:id" element={<SupplierPage />} />
            <Route path="parametres" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        )}
      </Route>
    </Routes>
  );
}
