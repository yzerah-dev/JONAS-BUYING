import { Navigate } from 'react-router-dom';
import { currentUser, useAuth, useStore } from '../data/store';
import { can, homeOf } from '../data/permissions';
import { remoteEnabled } from '../data/remote';

/** Page d'arrivée : portail pour un fournisseur ou un transitaire ; sinon Proformas si le rôle y a accès, sinon Performance. */
export default function Landing() {
  const { canSee } = useAuth();
  const { state } = useStore();
  const home = homeOf(currentUser(state));
  if (home !== '/') return <Navigate to={home} replace />;
  // Valideur de packs (Moinard) : directement l'écran de validation, sur ordinateur comme sur téléphone
  if (currentUser(state).role === 'validateur') return <Navigate to="/validation" replace />;
  // Plateforme en ligne, sur téléphone : la Direction et les valideurs arrivent sur la vue simplifiée (PI à signer, packs à valider)
  const me = currentUser(state);
  if (remoteEnabled() && typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches && (can(me, 'proforma.sign') || !!me.validationStep)) return <Navigate to="/mobile" replace />;
  // Direction et Pilote : le tableau de bord (tout sur une page) ; les autres : leur liste de travail
  if (me.role === 'direction' || me.role === 'pilote') return <Navigate to="/tableau-de-bord" replace />;
  return <Navigate to={canSee('proformas') ? '/proformas' : '/performance'} replace />;
}
