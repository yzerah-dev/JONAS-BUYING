import { useState } from 'react';
import { Check, ChevronLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { currentUser, trackOf, useAuth, useStore } from '../data/store';
import { VALIDATION_LABELS, VALIDATION_STEPS } from '../data/types';
import { fshort, TODAY } from '../lib/format';
import { packsToValidate } from '../lib/packQueue';
import { ProductThumb, Toaster } from '../components/ui';
import PackValidateSlide from '../components/PackValidateSlide';
import NotificationBell from '../components/NotificationBell';
import UserSwitcher from '../components/UserSwitcher';
import { UploadProgress } from '../components/UploadProgress';

/**
 * Validation des packs (Moinard et autres valideurs) : la liste des packs à valider et un diaporama.
 * On regarde le pack, on zoome d'un clic, on valide ou on refuse avec un commentaire. Rien d'autre.
 */
export default function PackValidation() {
  const { state } = useStore();
  const auth = useAuth();
  const me = currentUser(state);
  const items = packsToValidate(state, auth.allowed).sort((a, b) => (a.p.pack.artworkDeadline || '9').localeCompare(b.p.pack.artworkDeadline || '9') || a.p.ref.localeCompare(b.p.ref));
  const [idx, setIdx] = useState(0);
  const pos = Math.min(idx, Math.max(0, items.length - 1));
  const it = items[pos];
  // Étape inconnue dans la fiche (donnée à corriger) : ignorée plutôt que de bloquer la page
  const step = me.validationStep && VALIDATION_STEPS.includes(me.validationStep) ? me.validationStep : undefined;
  const doneToday = step ? state.products.filter((p) => (['pack', 'display'] as const).some((t) => (t === 'pack' || p.display) && trackOf(p, t).validations[step]?.date === TODAY)).length : 0;

  return (
    <div className="vp-app">
      <header className="vp-top">
        {/* Direction, acheteurs… : retour au reste de l'application (le valideur Moinard n'a que cet écran) */}
        {me.role !== 'validateur' && (
          <Link to="/" className="btn sm vp-back" aria-label="Retour au menu">
            <ChevronLeft size={16} /> Menu
          </Link>
        )}
        <span className="logo-mark">J</span>
        <div className="grow">
          <b>Validation des packs</b>
          <small>
            {me.name}
            {step ? ` · étape ${VALIDATION_LABELS[step]}` : ''}
          </small>
        </div>
        <span className="vp-count">
          <b>{items.length}</b> à valider
          {doneToday > 0 && <small> · {doneToday} validé(s) aujourd’hui</small>}
        </span>
        <NotificationBell key={me.id} />
        <UserSwitcher />
      </header>
      <main className="vp-main">
        {items.length ? (
          <>
            <nav className="vp-list" aria-label="Packs à valider">
              {items.map((x, i) => (
                <button key={`${x.p.id}-${x.target}`} type="button" className={`vp-item ${i === pos ? 'on' : ''}`} aria-current={i === pos ? 'true' : undefined} onClick={() => setIdx(i)}>
                  <ProductThumb product={x.p} size={40} />
                  <span className="vp-item-t">
                    <b>
                      {x.p.ref}
                      {x.target === 'display' ? ' · Display' : ''}
                    </b>
                    <small>{x.p.name}</small>
                  </span>
                  {x.p.pack.artworkDeadline && x.p.pack.artworkDeadline < TODAY ? <i className="vp-late">{fshort(x.p.pack.artworkDeadline)}</i> : <i>V{x.version}</i>}
                </button>
              ))}
            </nav>
            <PackValidateSlide
              key={`${it.p.id}-${it.target}-${it.version}`}
              it={it}
              pos={pos}
              total={items.length}
              onPrev={() => setIdx(Math.max(0, pos - 1))}
              onNext={() => setIdx(Math.min(items.length - 1, pos + 1))}
            />
          </>
        ) : (
          <div className="vp-empty">
            <Check size={48} />
            <b>Aucun pack à valider</b>
            <span>Les nouveaux packs apparaîtront ici dès que le designer les enverra.</span>
          </div>
        )}
      </main>
      <Toaster />
      <UploadProgress />
    </div>
  );
}
