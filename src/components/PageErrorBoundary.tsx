import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RotateCcw } from 'lucide-react';
import { useT } from '../i18n/context';

type Texts = { title: string; text: string; detail: string; retry: string; back: string };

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
    return (
      <section className="card pad page-error" role="alert" aria-label={x.title}>
        <h2>
          <AlertTriangle size={20} /> {x.title}
        </h2>
        <p>{x.text}</p>
        <details>
          <summary>{x.detail}</summary>
          <code>{String(error.message || error)}</code>
        </details>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={this.props.onBack}>
            <ArrowLeft size={15} /> {x.back}
          </button>
          <button type="button" className="btn primary" onClick={() => this.setState({ error: null })}>
            <RotateCcw size={15} /> {x.retry}
          </button>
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
  const texts = { title: t('err.title'), text: t('err.text'), detail: t('err.detail'), retry: t('err.retry'), back: t('err.back') };
  return (
    <Boundary pathname={pathname} texts={texts} onBack={() => navigate(-1)}>
      {children}
    </Boundary>
  );
}
