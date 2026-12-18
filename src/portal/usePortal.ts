import type { PackTarget, Product } from '../data/types';
import { bookingStage, currentUser, dieCutRequested, pendingVersion, signedVersion, trackDone, trackOf, useStore } from '../data/store';
import { complianceTodo } from '../lib/compliance';
import { supplierActions } from './supplierActions';

/** Le pack (ou le display) attend la validation de ce fournisseur */
export const awaitsSupplier = (p: Product, t: PackTarget = 'pack') => {
  if (t === 'display' && !p.display) return false;
  const tr = trackOf(p, t);
  return tr.sentToSupplier && tr.validations.fournisseur.state === 'pending' && !trackDone(p, t);
};
/** Pack ou display à valider par ce fournisseur */
export const awaitsAny = (p: Product) => awaitsSupplier(p) || awaitsSupplier(p, 'display');

/** Données visibles par le fournisseur connecté — et uniquement celles-ci. */
export function usePortal() {
  const { state, dispatch } = useStore();
  const user = currentUser(state);
  const supplier = state.suppliers.find((s) => s.id === user.supplierId);
  const sid = supplier?.id;
  const products = state.products.filter((p) => p.supplierId === sid);
  // Brouillons JONAS (commande pas encore validée) : invisibles pour le fournisseur
  const proformas = state.proformas.filter((p) => p.supplierId === sid && !p.order?.draft);
  const containers = state.containers.filter((c) => c.supplierId === sid);

  const packsToValidate = products.filter(awaitsAny);
  const dieCutsRequested = products.filter(dieCutRequested);
  const plansRequested = containers.filter((c) => c.planRequested && !c.planValidated && ['a_booker', 'booking_demande', 'booke'].includes(c.status));
  /** Demandes de booking de JONAS à prendre en compte (plan, marchandise prête, boîtes demandées au transitaire) */
  const bookingsToDo = proformas.filter((p) => bookingStage(p) === 'fournisseur');
  /** Transmis au transitaire, proposition pas encore faite */
  const bookingsAtForwarder = proformas.filter((p) => bookingStage(p) === 'transitaire');
  /** Propositions du transitaire en validation (à accepter par le fournisseur et par JONAS) */
  const bookingsInValidation = proformas.filter((p) => bookingStage(p) === 'validation');
  const bookingsToAccept = bookingsInValidation.filter((p) => !p.booking!.proposal!.supplierOk);
  /** Proformas à déposer : à signer, sans version déposée en attente (dont modification refusée à redéposer) */
  const proformasToUpload = proformas.filter((p) => p.status === 'a_signer' && !pendingVersion(p) && !signedVersion(p));
  /** Expéditions partielles demandées par JONAS, à accepter */
  const splitsToAccept = proformas.filter((p) => p.splitRequest?.side === 'jonas');
  const REQUIRED_DOCS = ['BL.pdf', 'Invoice.pdf', 'Packing List.xlsx'];
  /** Demandes de conformité (PPWR, DUE-C, FDS, RDUE) avec des éléments encore à fournir */
  const complianceToDo = products.filter((p) => complianceTodo(p).length > 0);
  // Une seule source pour tout ce que JONAS attend du fournisseur (accueil, badges, commandes, produits)
  const actions = sid ? supplierActions(state, sid) : [];
  const docsMissing = containers.filter((c) => actions.some((a) => a.kind === 'docs' && a.containerId === c.id));

  return {
    state,
    dispatch,
    user,
    supplier,
    products,
    proformas,
    containers,
    packsToValidate,
    dieCutsRequested,
    plansRequested,
    bookingsToDo,
    bookingsAtForwarder,
    bookingsInValidation,
    bookingsToAccept,
    proformasToUpload,
    splitsToAccept,
    docsMissing,
    complianceToDo,
    REQUIRED_DOCS,
    actions,
  };
}
