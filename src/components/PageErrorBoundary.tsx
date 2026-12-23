import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RefreshCw, RotateCcw } from 'lucide-react';
import { useT } from '../i18n/context';
import { isNewVersionError } from '../lib/newVersion';

type Texts = { title: string; text: string; detail: string; retry: string; back: string; newTitle: string; newText: string; reload: string };

class Boundary extends Component<{ children: ReactNode; texts: Texts; pathname: string; onBack: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('JONAS BUYING : page non affichée', error, info.componentStack);
  }
  componentDidUpdate(prev: { pathname: string }) {
    // Autre page : on repart de zéro (sans remonter la page quand tout va bien)
    if (this.state.error && prev.pathname !== this.props.pathname) this.setState({ error: null });
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const x = this.props.texts;
    // Nouvelle version en ligne (fichiers de l'ancienne disparus) : « Réessayer » ne servirait à rien, il faut recharger
    const fresh = isNewVersionError(error);
    const title = fresh ? x.newTitle : x.title;
    return (
      <section className="card pad page-error" role="alert" aria-label={title}>
        <h2>
          {fresh ? <RefreshCw size={20} /> : <AlertTriangle size={20} />} {title}
        </h2>
        <p>{fresh ? x.newText : x.text}</p>
        <details>
          <summary>{x.detail}</summary>
          <code>{String(error.message || error)}</code>
        </details>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={this.props.onBack}>
            <ArrowLeft size={15} /> {x.back}
          </button>
          {fresh ? (
            <button type="button" className="btn primary" onClick={() => window.location.reload()}>
              <RefreshCw size={15} /> {x.reload}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => this.setState({ error: null })}>
              <RotateCcw size={15} /> {x.retry}
            </button>
          )}
        </div>
      </section>
    );
  }
}

/** Une page qui plante (donnée manquante ou mal formée) affiche un message au lieu d'une page blanche ; changer de page repart de zéro */
export default function PageErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useT();
  const texts = {
    title: t('err.title'),
    text: t('err.text'),
    detail: t('err.detail'),
    retry: t('err.retry'),
    back: t('err.back'),
    newTitle: t('err.newTitle'),
    newText: t('err.newText'),
    reload: t('err.reload'),
  };
  return (
    <Boundary pathname={pathname} texts={texts} onBack={() => navigate(-1)}>
      {children}
    </Boundary>
  );
}
