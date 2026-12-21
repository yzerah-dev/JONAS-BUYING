import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import './styles.css';
import { useTransport } from './api';
import { AuthProvider } from './auth';
import { App } from './App';
import { ToastProvider } from './ui';

async function start() {
  const root = createRoot(document.getElementById('root')!);
  if (__PILOT_PREVIEW__) {
    // Aperçu : l'API complète (mêmes règles que le serveur) tourne dans le navigateur sur des données fictives
    root.render(<BootScreen />);
    const { startBrowserApi } = await import('../preview/browser-api');
    const fetcher = await startBrowserApi((msg) => root.render(<BootScreen msg={msg} />));
    useTransport(fetcher, true);
  }
  const Router = __PILOT_PREVIEW__ ? HashRouter : BrowserRouter;
  root.render(
    <StrictMode>
      <Router>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </Router>
    </StrictMode>,
  );
}

function BootScreen({ msg = 'Préparation de l’aperçu…' }: { msg?: string }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
      <div className="col" style={{ alignItems: 'center', gap: 14, textAlign: 'center', padding: 24 }}>
        <div className="brand-mark" style={{ width: 52, height: 52, color: '#fff', fontWeight: 700, fontSize: 20 }}>JP</div>
        <strong>Jonas Pilot V2 · Aperçu</strong>
        <span className="muted">{msg}</span>
        <div className="bar" style={{ width: 220 }}>
          <i style={{ width: '60%', animation: 'sk 1.2s infinite' }} />
        </div>
        <span className="muted small" style={{ maxWidth: 380 }}>Base de données de démonstration créée dans votre navigateur (données fictives). Première ouverture : quelques secondes.</span>
      </div>
    </div>
  );
}

start().catch((e) => {
  document.body.innerHTML = `<pre style="padding:24px;white-space:pre-wrap">Démarrage impossible : ${String(e?.message ?? e)}</pre>`;
});
