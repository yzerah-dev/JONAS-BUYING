import { createContext, useContext } from 'react';
import { pricesHidden, redactState, restoreState } from '../lib/prices';
import * as seed from './seed';
import { FOB_SALE } from './types';
import type { PriceGridData, PriceParams } from '../lib/priceGrid';
import type { PpwrCompany, PpwrData, PpwrDoc } from '../lib/ppwr';
import { REQUEST_ITEMS, applyAnswer, complianceTodo, reqItem, type Area, type ComplianceData } from '../lib/compliance';
import { fieldFilled, matrixView } from '../lib/matrix';
import type {
  DocFacts,
  LineChangeRequest,
  SupplierAudit,
  ProductLot,
  AiResearch,
  StoredFile,
  Brand,
  ListKey,
  BookingProposal,
  Currency,
  ImportLine,
  LabelAdvice,
  PackCheck,
  ChatMessage,
  ProformaLine,
  SupplierTerms,
  Company,
  ProformaDoc,
  Container,
  ContainerStatus,
  HistoryEntry,
  ISODate,
  CustomsStatus,
  Product,
  SupplierAskKind,
  ProductPhoto,
  ProductVisuals,
  ProductCustoms,
  LandedSettings,
  ClassTree,
  SupplierCart,
  ProductDesignations,
  ShortLang,
  AssortmentItem,
  MarketingAdvice,
  BrandAsset,
  BrandAssetKind,
  ProductPatch,
  Proforma,
  Forwarder,
  JournalEntry,
  PackFile,
  PackTarget,
  Pack,
  Display,
  PackFileKind,
  Quotation,
  QuoteRound,
  ProformaStatus,
  ReceptionLine,
  Settings,
  Role,
  Supplier,
  User,
  ValidationStep,
} from './types';
import { MATRIX_CHECK_CODES, MATRIX_CODE_RX } from './matrixCodes';
import { MATRIX_FIELDS } from './matrixData';
import { LINKED_CARTON, PALLET_CODES, isAutoCode, isJonasCode, matrixErrors } from './matrixRules';
import { ROLE_DEFS, can, canSee, canValidateStep, isForwarder, isSupplier, type Module, type Perm } from './permissions';
import { addCur, type CurSum } from '../lib/curr';
import { ctnGoods, goodsValue } from '../lib/goods';
import { matchesKeywords } from '../lib/search';
import { CONTAINER_CAPACITY, DEV_STAGES, REAPPRO_TYPES, VALIDATION_LABELS, VALIDATION_STEPS, MOINARD_OFF } from './types';
import { TODAY, addDays, diffDays, fdate, parse, setPricesMasked, weekStart, cmpDate } from '../lib/format';
import { validLogin } from '../lib/portalAccess';

export interface State {
  suppliers: Supplier[];
  brands: Brand[];
  products: Product[];
  proformas: Proforma[];
  containers: Container[];
  users: User[];
  currentUserId: string;
  settings: Settings;
  journal: JournalEntry[];
  /** Offres de prix (demandes JONAS et offres spontanées des fournisseurs) */
  quotations: Quotation[];
  /** Paniers par fournisseur, en attente de validation (commande) */
  carts?: SupplierCart[];
  /** Vue seulement (jamais enregistré) : proformas annulées, sorties de « proformas » */
  archived?: Proforma[];
}

/** Préfixe GS1 des EAN JONAS (celui des produits existants) */
const DEFAULT_GS1 = '370157';

export const DEFAULT_SETTINGS: Settings = {
  defaultCapacity: 40,
  capacity: {},
  fx: { EUR: 1, USD: 0.93, CNY: 0.128 },
  company: {
    name: 'JONAS INTERNATIONAL',
    address: "189 rue d'Aubervilliers",
    city: '75018 Paris',
    vat: 'FR50842235913',
    gs1Prefix: DEFAULT_GS1,
    phone: '+33 1 48 34 33 90',
    email: 'contact@jonas-france.com',
    website: 'www.jonasfrance.com',
  },
};

/** Version de l'adresse société par défaut : une hausse réapplique l'adresse par défaut aux navigateurs existants */
const COMPANY_REV = 2;
/** Champs vides de l'état enregistré : on garde la valeur par défaut */
const withDefaults = (def: Company, saved?: Partial<Company>): Company => ({
  name: saved?.name || def.name,
  address: saved?.address || def.address,
  city: saved?.city || def.city,
  vat: saved?.vat || def.vat,
  gs1Prefix: saved?.gs1Prefix || def.gs1Prefix,
  phone: saved?.phone || def.phone,
  email: saved?.email || def.email,
  website: saved?.website || def.website,
  ...(saved?.cga ? { cga: saved.cga } : {}),
});

export const STORAGE_KEY = 'jonas-buying-state-v19';

/** Rôle en vigueur : l'accès temporaire (s'il court encore) remplace le rôle habituel */
export const effectiveUser = (u: User): User => (u.tempRole && u.tempRole.until >= TODAY ? { ...u, role: u.tempRole.role } : u);
export const currentUser = (s: State): User => effectiveUser(s.users.find((u) => u.id === s.currentUserId) ?? s.users[0]);

function initialState(): State {
  return structuredClone({
    suppliers: seed.suppliers,
    brands: seed.brands,
    products: seed.products,
    proformas: seed.proformas,
    containers: seed.containers,
    users: seed.users,
    currentUserId: 'yzerah',
    settings: DEFAULT_SETTINGS,
    journal: [] as JournalEntry[],
    quotations: seed.quotations,
  });
}

/** État au démarrage (démo / navigateur), avec le statut « Développé » recalculé */
export function load(): State {
  return syncDevStatus(loadRaw());
}

function loadRaw(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const st = JSON.parse(raw) as State;
      // Compatibilité : anciens états sans paramètres ni journal
      return {
        ...st,
        settings: {
          ...DEFAULT_SETTINGS,
          ...(st.settings ?? {}),
          company:
            COMPANY_REV > (st.settings?.companyRev ?? 0)
              ? { ...DEFAULT_SETTINGS.company, vat: st.settings?.company?.vat || DEFAULT_SETTINGS.company.vat }
              : withDefaults(DEFAULT_SETTINGS.company, st.settings?.company),
          companyRev: COMPANY_REV,
        },
        journal: st.journal ?? [],
        quotations: st.quotations ?? structuredClone(seed.quotations),
      };
    }
  } catch {
    /* stockage indisponible */
  }
  return initialState();
}

export type Action =
  | { type: 'reset' }
  | { type: 'login'; userId: string }
  | { type: 'setUserRole'; userId: string; role: Role; validationStep?: ValidationStep | null }
  /** Nouvel utilisateur de l'équipe JONAS (créé dans Paramètres par le Pilote ou la Direction) */
  | { type: 'addUser'; user: { id: string; name: string; email: string; title: string; role: Role } }
  /** Trace : mot de passe changé par le Pilote / la Direction (le mot de passe lui-même n'est jamais enregistré) */
  | { type: 'logPassword'; userId: string; login?: string }
  /** Accès temporaire (rôle jusqu'à une date incluse) ; sans rôle : retiré */
  | { type: 'setTempRole'; userId: string; role?: Role; until?: string }
  | { type: 'toggleUser'; userId: string }
  /** Accès plateforme d'un contact fournisseur : identifiant donné par JONAS (le mot de passe ne passe jamais par l'état) */
  | { type: 'setPortalAccess'; supplierId: string; userId?: string; name: string; email?: string; login: string }
  | { type: 'requestPlan'; containerId: string }
  | { type: 'proposePlan'; containerId: string }
  | { type: 'addContainerDoc'; containerId: string; doc: string; file?: { fileId: string; name: string; size: number; type: string } }
  | { type: 'setContainerNumber'; containerId: string; number: string; seal?: string }
  | { type: 'setContainerInfo'; containerId: string; info: ContainerInfo }
  /** N° de booking saisi à la main (reçu par mail du transitaire, rattrapage…) */
  | { type: 'setBookingNo'; containerId: string; bookingNo: string }
  /** Recherche IA (douane et normes) : enregistrée sur la fiche ; code NC et droits repris pour le prix de revient s'ils sont vides */
  | { type: 'setAiResearch'; productId: string; research: AiResearch }
  | { type: 'setLabelAdvice'; productId: string; advice: LabelAdvice }
  | { type: 'setMarketingAdvice'; productId: string; advice: MarketingAdvice }
  /** Assortiment du colis (coloris / modèles et pièces de chacun par carton) */
  | { type: 'setAssortment'; productId: string; items: AssortmentItem[] }
  /** Images du produit dans chaque coloris conseillé (dans l'ordre des coloris), ou échec */
  | { type: 'setColorwayImages'; productId: string; at: string; images: (ProductPhoto | null)[]; status: 'pending' | 'running' | 'done' | 'failed'; demo?: boolean }
  | { type: 'setPackCheck'; productId: string; check: PackCheck }
  | { type: 'sendProductMessage'; productId: string; message: ChatMessage }
  | { type: 'readProductChat'; productId: string; at: string }
  | { type: 'translateChat'; productId: string; items: { id: string; lang: 'fr' | 'en' | 'zh'; text: string }[] }
  /** force : signature malgré des contrôles bloquants (Direction seulement), avec motif */
  | { type: 'signProforma'; id: string; etdWanted: ISODate; force?: string }
  | {
      type: 'createProforma';
      id: string;
      supplierId: string;
      title: string;
      etd: ISODate;
      /** Absente : ETD + délai de transit (etaFromEtd) — toute commande créée a une ETA */
      eta?: ISODate;
      lines: ImportLine[];
      /** Commande JONAS : origine des articles et fichier importé */
      order?: {
        source: 'saisie' | 'excel' | 'bc' | 'ia' | 'panier';
        file?: { fileId: string; name: string; size: number; mime: string };
        /** Brouillon : à travailler avant de demander la proforma */ draft?: boolean;
      };
      /** Proforma déposée par le fournisseur (obligatoire côté fournisseur) */
      file?: { fileId: string; name: string; size: number; mime: string };
      /** N° lus sur la proforma */
      piNumber?: string;
      supplierOrder?: string;
    }
  /** Intitulé de la proforma (acheteur / pilote), tracé dans l'historique */
  | { type: 'renameProforma'; id: string; title: string }
  /** Création automatique validée : la mention « création auto – à valider » est retirée de l'intitulé */
  | { type: 'validateAutoCreation'; id: string }
  /** N° de proforma fournisseur, de commande fournisseur et de commande TCI, saisis à la main */
  | { type: 'setProformaNumbers'; id: string; piNumber?: string; supplierOrder?: string; tciOrder?: string }
  /** Fichier source du fournisseur joint tel quel (sans changer le statut ni les lignes) */
  | { type: 'attachProformaSource'; id: string; file: { fileId: string; name: string; size: number; type: string } }
  | { type: 'setSupplierTerms'; supplierId: string; terms: SupplierTerms }
  | { type: 'setSupplierLogo'; supplierId: string; logo: ProductPhoto | null }
  | { type: 'logSupplierMail'; supplierId: string; proformaId?: string; subject: string; to: string[]; ok: boolean; demo?: boolean }
  | { type: 'addSupplier'; supplier: Supplier }
  | { type: 'updateSupplier'; supplier: Supplier }
  /** Conditions et usine du fournisseur (incoterm, port, audits) : JONAS ou le fournisseur lui-même */
  | { type: 'setSupplierProfile'; supplierId: string; incoterm?: string; port?: string; audit?: SupplierAudit }
  | { type: 'cancelOrder'; id: string }
  /** Commande en brouillon validée : bon de commande envoyé, proforma demandée au fournisseur */
  | { type: 'requestProforma'; id: string }
  | { type: 'cancelProforma'; id: string; reason: string }
  | { type: 'restoreProforma'; id: string }
  /** Annuler un produit d'une proforma pas encore signée (et le rétablir) */
  | { type: 'cancelLine'; id: string; productId: string; reason?: string }
  /** Proforma pas encore signée : ajout de produits (existants du fournisseur ou nouveaux) */
  | { type: 'addProformaLines'; id: string; lines: ImportLine[] }
  | { type: 'restoreLine'; id: string; productId: string }
  /** Corps de la commande : prix d'achat et / ou quantité d'une ligne (avant la signature JONAS) */
  | { type: 'setProformaLine'; id: string; productId: string; qty?: number; price?: number }
  | { type: 'deleteProforma'; id: string }
  | { type: 'requestSplit'; id: string; lines: { productId: string; qtyNow: number }[]; etdLater: ISODate; reason: string }
  | { type: 'acceptSplit'; id: string }
  | { type: 'refuseSplit'; id: string; reason?: string }
  | { type: 'uploadProforma'; id: string; fileId: string; name: string; size: number; mime: string; reason?: string; lines?: ImportLine[] }
  | { type: 'refuseProformaVersion'; id: string; reason: string }
  /** Commande en retard : le fournisseur donne une nouvelle date de départ, avec le motif (JONAS est prévenu) */
  | { type: 'supplierReschedule'; id: string; etd: ISODate; reason: string }
  /** Paiement marqué payé sans copie du virement : le fournisseur la demande à JONAS */
  | { type: 'requestPaymentProof'; id: string; kind: 'deposit' | 'balance' }
  /** Commande signée : le fournisseur demande un changement de prix / quantité ; JONAS l'accepte ou le refuse */
  | { type: 'requestLineChange'; id: string; productId: string; qty?: number; price?: number; reason: string }
  | { type: 'decideLineChange'; id: string; requestId: string; accept: boolean; answer?: string; forSupplier?: string }
  | { type: 'unsignProforma'; id: string; reason: string }
  | { type: 'askNewProforma'; id: string; reason: string }
  /** Demande au fournisseur le m³/carton et les dimensions carton des articles de la commande qui n'en ont pas (e-mail) */
  | { type: 'askCarton'; id: string }
  /** Prix proposé par le fournisseur sur sa proforma : validé (appliqué à la commande et à la fiche) ou refusé (prix de la commande gardé) */
  | { type: 'reviewPrice'; id: string; productIds: string[]; accept: boolean }
  | { type: 'setProformaStatus'; id: string; status: ProformaStatus }
  | { type: 'markProformaDelivered'; id: string; date: ISODate }
  | { type: 'payDeposit'; id: string }
  | { type: 'payBalance'; id: string }
  /** Règlement partiel ou total (plusieurs virements possibles) */
  | { type: 'addPayment'; id: string; kind: 'deposit' | 'balance'; amount: number; date: ISODate }
  | { type: 'removePayment'; id: string; paymentId: string }
  | { type: 'validatePack'; productId: string; /** Circuit visé : le pack (par défaut) ou le display */ target?: PackTarget }
  /** Étape Moinard (partie légale) validée par le contrôle IA du pack ou forcée */
  | { type: 'validateLegal'; productId: string; via: 'ia' | 'force' }
  | { type: 'rejectPack'; productId: string; /** Demande de modification écrite */ reason?: string; target?: PackTarget }
  | { type: 'requestDieCut'; productId: string; target?: PackTarget }
  /** Demande au fournisseur (e-mail type) : die cut, photos HD et informations manquantes des articles, à mettre à jour dans son espace */
  | { type: 'askSupplierInfo'; productIds: string[]; what: SupplierAskKind[]; photosAll?: boolean; pfId?: string }
  | { type: 'receiveDieCut'; productId: string; target?: PackTarget }
  | { type: 'uploadArtwork'; productId: string }
  | { type: 'forwardPack'; productId: string; target?: PackTarget }
  /** Renvoie le pack au fournisseur (nouvel e-mail), tant qu'il ne l'a pas validé */
  | { type: 'resendPack'; productId: string; target?: PackTarget }
  /** Display à réaliser en plus du pack (null : plus de display) */
  | { type: 'setDisplay'; productId: string; display: { type: string; qty?: number; pcsPerDisplay?: number; note?: string } | null }
  | { type: 'allocate'; containerId: string; proformaId: string; productId: string; qty: number }
  | { type: 'deallocate'; containerId: string; proformaId: string; productId: string }
  | { type: 'deleteContainer'; containerId: string }
  | { type: 'setProformaEtd'; id: string; etd: ISODate }
  | { type: 'setPaymentProof'; id: string; kind: 'deposit' | 'balance'; file: { fileId: string; name: string; size: number; type: string } }
  | { type: 'setAllocationQty'; containerId: string; proformaId: string; productId: string; qty: number }
  | { type: 'createContainer'; supplierId: string; etd: ISODate; eta: ISODate }
  | { type: 'autoLoad'; proformaId: string }
  | { type: 'requestPfBooking'; proformaId: string; containers: number; dateWanted: ISODate; forwarder: Forwarder; note?: string }
  | { type: 'remindPfBooking'; proformaId: string }
  | { type: 'cancelPfBooking'; proformaId: string }
  | { type: 'ackPfBooking'; proformaId: string; readyDate: ISODate; note?: string }
  | { type: 'approveShortBooking'; proformaId: string }
  /** Lignes différentes du fichier de la PI : JONAS génère une PI depuis les lignes (nouvelle version à signer) */
  | { type: 'generatePiFromLines'; id: string; file: { fileId: string; name: string; size: number } }
  | { type: 'acceptPfBooking'; proformaId: string }
  | { type: 'rejectPfBooking'; proformaId: string; reason: string }
  | {
      type: 'proposePfBooking';
      proformaId: string;
      loadingDate: ISODate;
      etd: ISODate;
      eta: ISODate;
      carrier: string;
      bookingNo: string;
      vessel?: string;
      cutoff?: ISODate;
      note?: string;
    }
  | { type: 'validatePlan'; containerId: string }
  | { type: 'acceptPlan'; containerId: string }
  | { type: 'proposeLoadingDate'; containerId: string; date: ISODate }
  /** JONAS fixe la date de chargement directement (sans la proposer au fournisseur) */
  | { type: 'setLoadingDate'; containerId: string; date: ISODate }
  | { type: 'answerLoadingDate'; containerId: string; date: ISODate }
  | { type: 'requestBooking'; containerId: string; forwarder?: Forwarder; etdWanted?: ISODate }
  | { type: 'confirmBooking'; containerId: string; bookingNo?: string; carrier?: string; vessel?: string; cutoff?: ISODate; etd?: ISODate }
  | { type: 'remindBooking'; containerId: string }
  | { type: 'cancelBooking'; containerId: string }
  | { type: 'ship'; containerId: string }
  | { type: 'receive'; containerId: string; lines?: ReceptionLine[]; note?: string }
  /** Packing list finale lue : quantités expédiées et carton / poids réels (remplacent ceux de la proforma) */
  | { type: 'applyPackingList'; containerId: string; items: PackingItem[] }
  /** Deux fiches pour le même conteneur physique (même n°) : on n'en garde qu'une, avec tout le contenu des deux */
  | { type: 'mergeContainers'; keepId: string; dropId: string }
  /** Infos lues sur le BL, appliquées à la fiche du conteneur (après vérification) */
  | { type: 'applyBl'; containerId: string; patch: BlPatch }
  /** Case « CTN contrôlé » : le contenu du conteneur a été vérifié */
  | { type: 'setContainerChecked'; containerId: string; on: boolean }
  /** Note épinglée JONAS sur le conteneur (vide = retirée) */
  | { type: 'setContainerNote'; containerId: string; text: string }
  /** Réf. d'un document fournisseur reconnue comme écart normal (ou plus) : n'est plus signalée au contrôle */
  | { type: 'setKnownGap'; containerId: string; ref: string; on: boolean }
  /** Rattrapage : marquer le conteneur arrivé, toutes les étapes d'avant validées d'office */
  | { type: 'forceArrived'; containerId: string }
  | { type: 'reviseEta'; containerId: string; eta: ISODate }
  | { type: 'fwdConfirm'; containerId: string; number: string; seal?: string; vessel: string; cutoff?: ISODate; etd: ISODate }
  | { type: 'setCustoms'; containerId: string; status: CustomsStatus }
  | { type: 'portArrival'; containerId: string }
  | { type: 'planDelivery'; containerId: string; date: ISODate }
  | { type: 'advanceDev'; productId: string }
  | { type: 'toggleUrgent'; productId: string }
  | { type: 'setProductPhoto'; productId: string; photo: ProductPhoto | null }
  /** Galerie complète d'un produit : la première photo est la principale */
  | { type: 'setProductPhotos'; productId: string; photos: ProductPhoto[] }
  /**
   * Import de photos (en lot, depuis Google Drive) : ajoutées à la galerie de chaque produit, principale si le produit n'en a pas ;
   * `main` : photo importée qui devient la principale (choisie d'après le nom du fichier, ex. « 34039$all.jpg »)
   */
  | { type: 'addProductPhotos'; items: { productId: string; photos: ProductPhoto[]; main?: string }[] }
  /** Visuels créés automatiquement (fond blanc + ambiance), ou échec de la création */
  | { type: 'setVisuals'; productId: string; visuals: ProductVisuals; photos?: ProductPhoto[] }
  | { type: 'setDesignations'; productId: string; designations: ProductDesignations }
  | { type: 'editDesignation'; productId: string; lang: ShortLang; text?: string; short?: string }
  /** Désignation (français, courte) et description (anglais du fournisseur / français JONAS) */
  | { type: 'setProductText'; productId: string; name: string; description: { en?: string; fr?: string } }
  /** Fiches produit modifiées (formulaire ou import Excel) ; marques créées au passage */
  | { type: 'setList'; key: ListKey; values: string[] }
  | { type: 'setProductCustoms'; productId: string; customs: ProductCustoms }
  | { type: 'setPriceGrid'; productId: string; data: PriceGridData }
  | { type: 'setPriceParams'; params: Partial<PriceParams> }
  | { type: 'setPpwr'; productId: string; data: Omit<PpwrData, 'docs' | 'at' | 'by'>; label?: string }
  | { type: 'addPpwrDocs'; productId: string; docs: Omit<PpwrDoc, 'uploadedAt' | 'uploadedBy'>[] }
  | { type: 'removePpwrDoc'; productId: string; docId: string }
  | { type: 'setPpwrCompany'; company: PpwrCompany }
  /** Conformité : DUE-C, FDS, RDUE (remplacent les blocs donnés) */
  | { type: 'setCompliance'; productId: string; data: Partial<Pick<ComplianceData, 'doc' | 'fds' | 'eudr' | 'autofill'>>; label: string }
  | { type: 'addComplianceDocs'; productId: string; docs: (Omit<PpwrDoc, 'uploadedAt' | 'uploadedBy'> & { area: Area })[] }
  | { type: 'removeComplianceDoc'; productId: string; docId: string }
  /** Demande au fournisseur des informations et documents manquants (portail, onglet Conformité) */
  | { type: 'requestCompliance'; productId: string; items: string[]; note?: string }
  | { type: 'closeComplianceRequest'; productId: string }
  /** Réponse du fournisseur à un élément demandé : valeurs, composants, fichiers */
  | {
      type: 'answerCompliance';
      productId: string;
      key: string;
      values?: Record<string, string>;
      rows?: { name: string; material: string; weightG?: number; recycledPct?: number }[];
      files?: { id: string; name: string; size: number; type: string }[];
    }
  | { type: 'importPriceGrids'; items: { productId: string; data: PriceGridData }[]; source: string }
  | { type: 'setLanded'; landed: LandedSettings }
  | { type: 'addClassNode'; rayon: string; famille: string; sousFamille?: string; sousSousFamille?: string }
  | { type: 'removeClassNode'; rayon: string; famille: string; sousFamille?: string; sousSousFamille?: string }
  /** Arborescence importée d'Excel : remplace l'arborescence (les valeurs des fiches produit restent) */
  | {
      type: 'importClassTree';
      tree: ClassTree;
      codes: Record<string, string>;
      rayons: string[];
      leaves?: Record<string, string[]>;
      /** rayons du précédent import, retirés de la liste s'ils ne servent plus */ dropRayons?: string[];
    }
  | { type: 'setBrands'; brands: Brand[] }
  /** Espace marque : dépôt de fichiers (charte graphique, images produit, packs) et retrait */
  | { type: 'addBrandAssets'; brandId: string; kind: BrandAssetKind; files: Omit<BrandAsset, 'kind' | 'uploadedAt' | 'uploadedBy'>[] }
  | { type: 'removeBrandAsset'; brandId: string; fileId: string }
  /** Consignes ChatGPT des visuels : générales (Paramètres) et propres à une marque */
  | { type: 'setVisualPrompt'; kind: 'blanc' | 'ambiance' | 'mockup'; text: string }
  | { type: 'setBrandPrompt'; brandId: string; text: string }
  /** Renomme une valeur de liste partout (liste et produits qui l'utilisent) ; vers une valeur existante : fusion */
  | { type: 'renameListValue'; key: ListKey; from: string; to: string }
  | { type: 'updateProducts'; items: { productId: string; patch: ProductPatch }[]; brands?: Brand[]; source?: 'fiche' | 'excel' }
  | { type: 'markDeveloped'; productId: string }
  /** « Déjà développé · pack existant » : saute toutes les étapes pack (ou les rétablit) */
  | { type: 'setPackExisting'; productId: string; on: boolean }
  /** ERP mis à jour : retire le tag « Mettre à jour ERP » */
  | { type: 'clearErpUpdate'; productId: string }
  | { type: 'setMatrix'; productId: string; values: Record<string, string>; /** Valeurs proposées (IA, règles) : à vérifier par JONAS */ proposed?: boolean }
  | { type: 'checkMatrix'; productId: string; code: string; ok: boolean }
  | { type: 'addLot'; productId: string; lot: Omit<ProductLot, 'id' | 'at' | 'by'> }
  | { type: 'removeLot'; productId: string; lotId: string }
  | { type: 'reassignPack'; productId: string; designer?: string; weekOf?: ISODate; /** date de rendu exacte */ deadline?: ISODate }
  | { type: 'startPack'; productId: string }
  | { type: 'planPack'; productId: string; date: ISODate | null }
  | { type: 'setPackBrief'; productId: string; brief: string }
  | { type: 'requestNewPack'; productId: string; reason: string }
  /** Aperçu allégé créé à la première visualisation d'un fichier pack déposé avant cette fonction */
  | { type: 'setPackFilePreview'; productId: string; fileId: string; preview: string; previewSize: number; target?: PackTarget }
  | { type: 'addPackFiles'; productId: string; kind: PackFileKind; files: Omit<PackFile, 'kind' | 'version' | 'uploadedAt' | 'uploadedBy'>[]; fromDrive?: boolean; target?: PackTarget }
  | { type: 'removePackFile'; productId: string; fileId: string; target?: PackTarget }
  | { type: 'setCapacity'; designer: string; capacity: number | null }
  | { type: 'setDefaultCapacity'; capacity: number }
  | { type: 'setCompany'; company: Company }
  /** Conditions générales d'achat (PDF) jointes aux bons de commande ; null = retirées */
  | { type: 'setCompanyCga'; file: Omit<StoredFile, 'at' | 'by'> | null }
  | { type: 'setDriveClientId'; clientId: string }
  | { type: 'setMailVia'; via: 'gmail' | 'resend' }
  | { type: 'setFx'; currency: 'USD' | 'CNY'; rate: number }
  | { type: 'setProformaCurrency'; id: string; currency: 'EUR' | 'USD' | 'CNY' }
  | { type: 'setForwarder'; containerId: string; forwarder: Forwarder }
  /** Vente FOB : proforma signée du client / preuve de l'acompte du client (null = retirée) */
  | { type: 'setFobDoc'; containerId: string; kind: 'clientPi' | 'deposit'; file: Omit<StoredFile, 'at' | 'by'> | null }
  /** Demande de prix JONAS : une offre par fournisseur */
  | { type: 'requestQuotes'; quotations: Quotation[] }
  /** E-mail groupé parti : les demandes ne sont plus « e-mail à envoyer » */
  | { type: 'quotesMailed'; ids: string[] }
  | { type: 'setCartQty'; productId: string; qty: number }
  | { type: 'clearCart'; supplierId: string }
  /** Offre spontanée (fournisseur depuis son portail, ou offre reçue saisie par JONAS) */
  | { type: 'submitOffer'; quotation: Quotation }
  /** Le fournisseur répond à une demande de prix */
  | { type: 'answerQuote'; id: string; price: number; photos?: ProductPhoto[]; note?: string }
  /** Acceptée : produit créé (en développement), ajouté au panier par l'interface */
  | { type: 'acceptQuote'; id: string; ref: string; ean: string; qty: number; pcb?: number }
  | { type: 'duplicateProduct'; id: string; ref: string; ean: string; name: string }
  /** JONAS négocie : contre-offre de prix au fournisseur */
  | { type: 'counterQuote'; id: string; price: number; note?: string }
  /** Le fournisseur accepte la contre-offre de JONAS */
  | { type: 'acceptCounter'; id: string }
  | { type: 'refuseQuote'; id: string; reason?: string }
  | { type: 'deleteQuote'; id: string };

/** Horodatage de démo : date du jour de l'application + heure réelle */
const nowStamp = () => `${TODAY}T${new Date().toTimeString().slice(0, 5)}`;

const hist = (user: string, text: string): HistoryEntry => ({ date: TODAY, user, text });

/** Longueur maximale d'un intitulé de proforma */
export const TITLE_MAX = 200;
/** Mention des proformas créées automatiquement, à valider par un acheteur ou le pilote */
const AUTO_MARK = /\s*·?\s*création auto\s*[–-]\s*à valider\s*$/i;
/** Proforma créée automatiquement, pas encore validée */
export const isAutoToValidate = (pf: Pick<Proforma, 'title'>) => AUTO_MARK.test(pf.title ?? '');
/** Intitulé sans la mention « · création auto – à valider » */
export const withoutAutoMark = (title: string) => title.replace(AUTO_MARK, '').trim();

/** Délai de transit retenu sans autre information (départ → arrivée), comme le formulaire « Nouvelle commande » */
export const TRANSIT_DAYS = 35;
/** ETA d'une commande d'après son ETD : ETD + délai de transit (une seule règle pour toutes les créations) */
export const etaFromEtd = (etd: ISODate): ISODate => addDays(etd, TRANSIT_DAYS);
/** Nouvelle ETA quand l'ETD change : même décalage ; ETA absente : recalculée d'après le nouvel ETD */
export const etaAfterEtd = (pf: Pick<Proforma, 'etd' | 'eta'>, etd: ISODate): ISODate => {
  const shift = diffDays(etd, pf.etd);
  return pf.eta && shift !== null ? (addDays(pf.eta, shift) ?? etaFromEtd(etd)) : etaFromEtd(etd);
};

function mapP(s: State, id: string, f: (p: Product) => Product): State {
  return { ...s, products: s.products.map((p) => (p.id === id ? f(p) : p)) };
}
function mapPF(s: State, id: string, f: (p: Proforma) => Proforma): State {
  return { ...s, proformas: s.proformas.map((p) => (p.id === id ? f(p) : p)) };
}
function mapC(s: State, id: string, f: (c: Container) => Container): State {
  return { ...s, containers: s.containers.map((c) => (c.id === id ? f(c) : c)) };
}
function mapQ(s: State, id: string, f: (q: Quotation) => Quotation): State {
  return { ...s, quotations: s.quotations.map((q) => (q.id === id ? f(q) : q)) };
}

/** Peut demander des prix et décider des offres (acheteurs, Direction, Pilote) */
/** Grilles tarifaires (prix de vente) : équipe JONAS qui gère les fiches, Direction, Finance */
/** PPWR (emballages) : équipe produit, Direction, Pilote */
export const canPpwr = (u: User) => u.active && !isSupplier(u) && u.role !== 'transitaire' && (canEditProduct(u) || can(u, 'proforma.sign'));
export const canPriceGrid = (u: User) => u.active && !isSupplier(u) && u.role !== 'transitaire' && (canEditProduct(u) || can(u, 'proforma.sign') || can(u, 'finance.pay'));
export const canQuote = (u: User) => u.active && !isSupplier(u) && u.role !== 'transitaire' && (can(u, 'proforma.edit') || can(u, 'proforma.sign'));

const round = (by: QuoteRound['by'], price: number, who: string, note?: string): QuoteRound => ({ by, price, at: new Date().toISOString(), who, ...(note?.trim() ? { note: note.trim() } : {}) });

/** Dernière contre-offre de JONAS (négociation en cours) */
export const lastCounter = (q: Quotation) => [...(q.rounds ?? [])].reverse().find((r) => r.by === 'jonas');

/** Demande lancée depuis un produit de ce même fournisseur : l'acceptation met à jour la fiche existante */
export function sameSupplierSource(s: State, q: Quotation) {
  const p = q.sourceProductId ? s.products.find((x) => x.id === q.sourceProductId) : undefined;
  return p && p.supplierId === q.supplierId ? p : undefined;
}

/** Offres encore à traiter par JONAS */
export const pendingQuotes = (s: State) => s.quotations.filter((q) => q.status === 'en_attente');

/** Nouvel identifiant d'offre */
export const newQuoteId = (i = 0) => `Q-${Date.now().toString(36).toUpperCase()}${i ? `-${i}` : ''}`;

/** Fiche produit créée à partir d'une offre acceptée : en développement, prix d'achat dans la devise du fournisseur */
function productFromQuotation(s: State, q: Quotation, ref: string, ean: string, qty: number, pcb?: number): Product {
  const mine = s.products.filter((p) => p.supplierId === q.supplierId);
  const most = <K extends keyof Product>(k: K, fallback: Product[K]) => {
    const count = new Map<Product[K], number>();
    for (const p of mine) count.set(p[k], (count.get(p[k]) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
  };
  const fx = s.settings.fx[q.currency] ?? 1;
  const start = new Date().toISOString().slice(0, 10);
  const [photo, ...photos] = q.photos;
  // Même produit chez un autre fournisseur : on reprend la fiche d'origine (marque, rayon, textes…)
  const src = q.sourceProductId ? s.products.find((x) => x.id === q.sourceProductId) : undefined;
  const copied: Partial<Product> = src
    ? {
        brandId: src.brandId,
        rayon: src.rayon,
        collection: src.collection,
        gender: src.gender,
        material: src.material,
        ...(src.sizes ? { sizes: src.sizes } : {}),
        emoji: src.emoji,
        tint: src.tint,
        description: src.description ?? { en: q.name.trim() },
        weight: src.weight,
        cbmCarton: src.cbmCarton,
        ...(!photo && src.photo ? { photo: src.photo, ...(src.photos?.length ? { photos: src.photos } : {}) } : {}),
      }
    : {};
  return {
    id: ref,
    ref,
    ean,
    name: q.name.trim(),
    description: { en: q.name.trim() },
    brandId: '',
    supplierId: q.supplierId,
    rayon: most('rayon', 'Divers'),
    collection: 'Nouveauté',
    gender: 'Mixte',
    // Aucune valeur inventée : vide = « Manquant », réclamé au fournisseur
    material: '',
    emoji: q.emoji || most('emoji', '📦'),
    tint: '#eef1f5',
    pa: Math.round((q.price ?? 0) * fx * 100) / 100,
    paSupplier: { price: q.price ?? 0, currency: q.currency },
    cbmCarton: 0,
    weight: 0,
    developed: false,
    devStage: 0,
    devDeadline: addDays(start, 60),
    nextAction: 'Valider le brief',
    targetQty: qty,
    pack: {
      type: 'À définir',
      designer: UNASSIGNED,
      artworkDeadline: addDays(start, 45),
      validations: { direction: { state: 'todo' }, moinard: { state: 'todo' }, fournisseur: { state: 'todo' } },
      dieCut: 'none',
      artworkVersions: 0,
      sentToSupplier: false,
    },
    stock: { Péronne: 0, Meaux: 0, Lillois: 0 },
    ...(photo ? { photo } : {}),
    ...(photos.length ? { photos } : {}),
    ...copied,
    pcb: Math.max(1, Math.round(pcb || src?.pcb || 1)),
  };
}

/** EAN-13 valide (13 chiffres, clé de contrôle juste) */
export const validEan = (e: string) => /^\d{13}$/.test(e) && eanCheck(e.slice(0, 12)) === e[12];

/**
 * Copie d'un produit (nouvelle référence, nouveau code-barres) : la fiche est reprise (marque, fournisseur, textes,
 * photos, prix, colisage, assortiment, avis d'étiquetage) ; le développement, le pack, le stock et la discussion repartent à zéro.
 */
function duplicatedProduct(src: Product, ref: string, ean: string, name: string): Product {
  const start = new Date().toISOString().slice(0, 10);
  const { codesPending: _c, supplierRef: _s, packCheck: _pc, marketing: _m, chat: _ch, chatRead: _cr, urgent: _u, devForced: _d, ...rest } = src;
  return {
    ...rest,
    id: ref,
    ref,
    ean,
    name: name.trim(),
    ...(src.paSupplier ? { paSupplier: { price: src.paSupplier.price, currency: src.paSupplier.currency } } : {}),
    developed: false,
    devStage: 0,
    devDeadline: addDays(start, 60),
    nextAction: 'Valider le brief',
    pack: {
      type: src.pack.type,
      designer: src.pack.designer,
      ...(src.pack.brief ? { brief: src.pack.brief } : {}),
      artworkDeadline: addDays(start, 45),
      validations: { direction: { state: 'todo' }, moinard: { state: 'todo' }, fournisseur: { state: 'todo' } },
      dieCut: 'none',
      artworkVersions: 0,
      sentToSupplier: false,
    },
    stock: Object.fromEntries(Object.keys(src.stock).map((k) => [k, 0])),
  };
}

/** Met à jour le statut des proformas d'après leurs conteneurs (une saisie → partout). */
function syncProformaStatuses(s: State): State {
  const order: ContainerStatus[] = ['a_booker', 'booking_demande', 'booke', 'en_transit', 'arrive'];
  const map: Partial<Record<ContainerStatus, ProformaStatus>> = { booke: 'booke', en_transit: 'en_transit', arrive: 'arrive' };
  return {
    ...s,
    proformas: s.proformas.map((pf) => {
      // Livrée à la main : reste « Arrivé », quels que soient ses conteneurs
      if (pf.delivered) return pf;
      const cs = s.containers.filter((c) => c.allocations.some((a) => a.proformaId === pf.id));
      if (!cs.length) return pf;
      // statut = le moins avancé des conteneurs, si tout est affecté
      const fullyAllocated = pf.lines.every((l) => allocatedQty(s, pf.id, l.productId) >= l.qty);
      if (!fullyAllocated) return pf;
      const min = cs.map((c) => order.indexOf(c.status)).reduce((a, b) => Math.min(a, b), 99);
      const next = map[order[min]];
      if (next && next !== pf.status) {
        return { ...pf, status: next, history: [...pf.history, hist('Système', `Statut → ${PROFORMA_STATUS_LABEL[next]}`)] };
      }
      return pf;
    }),
  };
}

// ---------------------------------------------------------------------------
// Contrôle des droits : chaque action est vérifiée ici, quelle que soit l'interface.

const ACTION_PERM: Partial<Record<Action['type'], Perm>> = {
  signProforma: 'proforma.sign',
  // Le statut avance tout seul (signature, conteneurs, réception) ; seuls Direction et Pilote le forcent
  setProformaStatus: 'proforma.sign',
  payDeposit: 'finance.pay',
  payBalance: 'finance.pay',
  requestDieCut: 'pack.design',
  uploadArtwork: 'pack.design',
  forwardPack: 'pack.design',
  requestPlan: 'logistics.plan',
  proposeLoadingDate: 'logistics.booking',
  setLoadingDate: 'logistics.booking',
  confirmBooking: 'logistics.booking',
  ship: 'logistics.booking',
  receive: 'logistics.booking',
  reviseEta: 'logistics.booking',
  advanceDev: 'dev.advance',
  toggleUrgent: 'dev.advance',
  markDeveloped: 'dev.advance',
  reassignPack: 'pack.assign',
  setUserRole: 'users.manage',
  setTempRole: 'users.manage',
  setCapacity: 'users.manage',
  setDefaultCapacity: 'users.manage',
  setFx: 'finance.pay',
  setCompany: 'proforma.sign',
  setCompanyCga: 'proforma.sign',
  setDriveClientId: 'users.manage',
  setMailVia: 'users.manage',
  setProformaCurrency: 'proforma.edit',
  setForwarder: 'logistics.plan',
  remindBooking: 'logistics.booking',
  cancelBooking: 'logistics.booking',
  toggleUser: 'users.manage',
};

/** Infos d'un conteneur saisies sur la proforma : références, client destinataire, ports */
export interface ContainerInfo {
  label?: string;
  supplierRef?: string;
  clientRef?: string;
  client?: string;
  portFrom?: string;
  portTo?: string;
}
/** Clients destinataires proposés (saisie libre possible) */
export const CONTAINER_CLIENTS = ['JONAS', 'RAVATE', 'MAA'];
/** Ports de chargement proposés (Asie, Turquie, Maghreb) ; complétés par ceux des fournisseurs et des conteneurs */
export const LOADING_PORTS = [
  'Ningbo',
  'Shanghai',
  'Yantian',
  'Shekou',
  'Shenzhen',
  'Nansha',
  'Guangzhou',
  'Xiamen',
  'Fuzhou',
  'Qingdao',
  'Tianjin',
  'Dalian',
  'Hong Kong',
  'Busan',
  'Ho Chi Minh',
  'Haiphong',
  'Chittagong',
  'Nhava Sheva',
  'Mundra',
  'Karachi',
  'Istanbul',
  'Mersin',
  'Tanger Med',
  'Casablanca',
];
/** Ports de destination proposés */
export const DEST_PORTS = ['Le Havre', 'Fos-sur-Mer', 'Marseille', 'Dunkerque', 'Anvers', 'Rotterdam', 'Hambourg', 'Barcelone', 'Valence', 'Gênes'];
/** Liste d'un menu de ports : la liste de base, puis les ports déjà utilisés (sans doublon) */
export function portOptions(s: State, kind: 'from' | 'to'): string[] {
  const used = kind === 'from' ? [...s.suppliers.map((x) => x.port), ...s.containers.map((c) => c.portFrom)] : s.containers.map((c) => c.portTo);
  const out: string[] = [];
  for (const v of [...(kind === 'from' ? LOADING_PORTS : DEST_PORTS), ...used]) if (v?.trim() && !out.some((x) => x.toLowerCase() === v.trim().toLowerCase())) out.push(v.trim());
  return out;
}
const INFO_LABEL: Record<keyof ContainerInfo, string> = {
  label: 'Nom',
  supplierRef: 'Réf. fournisseur',
  clientRef: 'Réf. JONAS / client',
  client: 'Client',
  portFrom: 'Port de chargement',
  portTo: 'Port de destination',
};

/** Conteneur modifiable par un fournisseur : le sien, pas encore booké, plan non validé */
function supplierOwnsOpenContainer(s: State, u: User, containerId: string) {
  const c = s.containers.find((x) => x.id === containerId);
  return !!c && c.supplierId === u.supplierId && OPEN_STATUSES.includes(c.status) && !c.planValidated;
}
/** Le plan de chargement suit son propre circuit, en parallèle de la demande de container */
const OPEN_STATUSES: Container['status'][] = ['a_booker', 'booking_demande', 'booke'];

export function isAllowed(s: State, a: Action): boolean {
  const u = currentUser(s);
  // Compte désactivé : plus aucune action (y compris fournisseurs et transitaires)
  if (a.type !== 'reset' && a.type !== 'login' && !u.active) return false;
  // Circuit du display : seulement si le produit en a un
  if ('target' in a && a.target === 'display' && 'productId' in a && !s.products.find((x) => x.id === a.productId)?.display) return false;
  switch (a.type) {
    case 'reset':
    case 'login':
      return true;
    case 'validatePack': {
      const p = s.products.find((x) => x.id === a.productId);
      if (!p) return false;
      const tr = trackOf(p, a.target);
      const step = VALIDATION_STEPS.find((st) => tr.validations[st].state !== 'done');
      if (!step || !canValidateStep(u, step)) return false;
      return step !== 'fournisseur' || u.role === 'pilote' || (p.supplierId === u.supplierId && tr.sentToSupplier);
    }
    case 'resendPack': {
      const p = s.products.find((x) => x.id === a.productId);
      const tr = p && trackOf(p, a.target);
      if (!p || !tr || isSupplier(u) || isForwarder(u) || !tr.sentToSupplier || tr.validations.fournisseur.state === 'done') return false;
      return u.role === 'pilote' || can(u, 'pack.design') || can(u, 'pack.reject');
    }
    case 'validateLegal': {
      const p = s.products.find((x) => x.id === a.productId);
      if (!p || p.pack.validations.moinard.state !== 'pending' || !can(u, 'pack.legal')) return false;
      return a.via === 'force' || legalByIaOk(p);
    }
    case 'rejectPack': {
      const p = s.products.find((x) => x.id === a.productId);
      if (!p) return false;
      const tr = trackOf(p, a.target);
      if (isSupplier(u)) return p.supplierId === u.supplierId && tr.validations.fournisseur.state === 'pending' && tr.sentToSupplier;
      return can(u, 'pack.reject');
    }
    case 'setProductPhoto':
    case 'setProductPhotos':
      return canEditPhotos(s, u, a.productId);
    case 'addProductPhotos':
      return a.items.length > 0 && a.items.every((i) => canEditPhotos(s, u, i.productId) && (!i.main || i.photos.some((x) => x.fileId === i.main)));
    case 'setVisuals':
      return canEditPhotos(s, u, a.productId) && (a.photos ?? []).every((x) => !!x.kind);
    case 'setDesignations':
      // Traductions de la désignation pour les packs : l'équipe qui modifie les fiches et les designers
      return s.products.some((p) => p.id === a.productId) && canDesignations(u);
    case 'editDesignation':
      // Complète et / ou courte ; en français, seulement la courte (la complète est la désignation du produit)
      return (
        s.products.some((p) => p.id === a.productId) && canDesignations(u) && (a.text !== undefined || a.short !== undefined) && !(a.lang === 'fr' && a.text !== undefined)
      );
    case 'setProductText':
      return !!a.name.trim() && canEditProduct(u) && s.products.some((p) => p.id === a.productId);
    case 'clearErpUpdate':
      return canEditProduct(u) && !!s.products.find((x) => x.id === a.productId)?.erpUpdate;
    case 'setMatrix': {
      // Matrice de référencement : JONAS remplit tout ; le fournisseur seulement sa part (pas les champs JONAS ni les champs calculés)
      const p = s.products.find((x) => x.id === a.productId);
      const codes = Object.keys(a.values);
      if (!p || !codes.length || !codes.every((c) => MATRIX_CODE_RX.test(c) && !isAutoCode(c))) return false;
      // Carton (tenu par la fiche) : nombre positif ou vide
      for (const c of codes) if (c in LINKED_CARTON && a.values[c].trim() && !(Number(a.values[c].replace(',', '.')) > 0 && Number(a.values[c].replace(',', '.')) < 10000)) return false;
      if (a.proposed && isSupplier(u)) return false;
      // Valeurs incohérentes (négatives, nulles, net > brut) : refusées, quel que soit l'écran
      if (matrixErrors(a.values, p.matrix?.values ?? {}).length) return false;
      if (isSupplier(u)) return p.supplierId === u.supplierId && codes.every((c) => !isJonasCode(c));
      if (canEditProduct(u)) return true;
      // Entrepôt (Logistique) : seulement la palette
      return can(u, 'product.pallet') && codes.every((c) => PALLET_CODES.has(c));
    }
    case 'addLot':
    case 'removeLot': {
      // Lots : JONAS ou le fournisseur du produit
      const p = s.products.find((x) => x.id === a.productId);
      if (!p || !(isSupplier(u) ? p.supplierId === u.supplierId : canEditProduct(u))) return false;
      if (a.type === 'removeLot') return !!p.lots?.some((l) => l.id === a.lotId);
      const lot = a.lot.lot.trim();
      return !!lot && !p.lots?.some((l) => l.lot.toLowerCase() === lot.toLowerCase()) && (a.lot.qty === undefined || a.lot.qty > 0);
    }
    case 'checkMatrix': {
      const p = s.products.find((x) => x.id === a.productId);
      return !!p && canEditProduct(u) && (MATRIX_CHECK_CODES.has(a.code) || !!p.matrix?.proposed?.[a.code]) && (!a.ok || !!p.matrix?.values[a.code]?.trim());
    }
    case 'setPackExisting': {
      const p = s.products.find((x) => x.id === a.productId);
      return !!p && (canEditProduct(u) || can(u, 'pack.assign')) && !!p.pack.existing !== a.on;
    }
    case 'updateProducts':
      return canEditProduct(u) && a.items.length > 0 && !productPatchErrors(s, a.items, a.brands).length;
    case 'setList':
      return canEditProduct(u);
    case 'setProductCustoms':
      return canEditProduct(u) && s.products.some((p) => p.id === a.productId) && [a.customs.duty, a.customs.antidumping].every((v) => v === undefined || (v >= 0 && v <= 500));
    case 'setPriceGrid':
      return (
        canPriceGrid(u) && s.products.some((p) => p.id === a.productId) && [a.data.pr, a.data.pvp, a.data.pvpErp, a.data.coef1, a.data.coef7].every((v) => v === undefined || (v >= 0 && v < 100000))
      );
    case 'setPpwr':
      return (
        canPpwr(u) &&
        s.products.some((p) => p.id === a.productId) &&
        (a.data.components ?? []).every((c) => (c.weightG === undefined || (c.weightG >= 0 && c.weightG < 1e6)) && (c.recycledPct === undefined || (c.recycledPct >= 0 && c.recycledPct <= 100))) &&
        (a.data.emptySpacePct == null || (a.data.emptySpacePct >= 0 && a.data.emptySpacePct <= 100)) &&
        (a.data.heavyMetalsMgKg === undefined || a.data.heavyMetalsMgKg >= 0)
      );
    case 'addPpwrDocs':
      return canPpwr(u) && s.products.some((p) => p.id === a.productId) && a.docs.length > 0;
    case 'removePpwrDoc':
      return canPpwr(u) && !!s.products.find((p) => p.id === a.productId)?.ppwr?.docs?.some((d) => d.id === a.docId);
    case 'setPpwrCompany':
      return canPpwr(u) && (can(u, 'proforma.sign') || canEditProduct(u));
    case 'setCompliance':
    case 'addComplianceDocs':
      return canPpwr(u) && s.products.some((p) => p.id === a.productId) && (a.type === 'setCompliance' || a.docs.length > 0);
    case 'removeComplianceDoc':
      return canPpwr(u) && !!s.products.find((p) => p.id === a.productId)?.compliance?.docs?.some((d) => d.id === a.docId);
    case 'requestCompliance':
      return canPpwr(u) && s.products.some((p) => p.id === a.productId) && a.items.length > 0 && a.items.every((k) => !!reqItem(k));
    case 'closeComplianceRequest':
      return canPpwr(u) && !!s.products.find((p) => p.id === a.productId)?.compliance?.request;
    case 'answerCompliance': {
      const p = s.products.find((x) => x.id === a.productId);
      const r = p?.compliance?.request;
      if (!p || !r || r.closedAt || !r.items.includes(a.key)) return false;
      if (!(isSupplier(u) ? p.supplierId === u.supplierId : canPpwr(u))) return false;
      return !!(a.files?.length || a.rows?.length || Object.values(a.values ?? {}).some((v) => v.trim()));
    }
    case 'setPriceParams':
      // Coefs des grilles tarifaires : Direction, Finance, Pilote
      return (can(u, 'proforma.sign') || can(u, 'finance.pay')) && Object.values(a.params).every((v) => v === undefined || (typeof v === 'number' && v >= 0 && v < 100));
    case 'importPriceGrids':
      return canPriceGrid(u) && a.items.length > 0 && a.items.every((i) => s.products.some((p) => p.id === i.productId));
    case 'setLanded':
      // Hypothèses de coût : Direction, Finance, Pilote
      return (can(u, 'proforma.sign') || can(u, 'finance.pay')) && a.landed.fill > 0 && a.landed.fill <= 100 && a.landed.fees >= 0;
    case 'addClassNode':
    case 'removeClassNode':
      return canEditProduct(u) && !!a.rayon.trim() && !!a.famille.trim();
    case 'importClassTree':
      return canEditProduct(u) && a.rayons.length > 0 && Object.keys(a.tree).length > 0;
    case 'renameListValue':
      return canEditProduct(u) && !!a.from.trim() && !!a.to.trim();
    case 'setBrands':
      // Une marque utilisée par un produit ne peut pas être retirée
      return (
        canEditProduct(u) &&
        a.brands.every((b) => b.id && b.name.trim()) &&
        s.products.every((p) => p.brandId === 'jonas' || a.brands.some((b) => b.id === p.brandId) || !s.brands.some((b) => b.id === p.brandId))
      );
    case 'setPackFilePreview': {
      const p = s.products.find((x) => x.id === a.productId);
      const tr = p && trackOf(p, a.target);
      if (!p || !tr?.files?.some((f) => f.id === a.fileId && !f.preview)) return false;
      return isSupplier(u) ? p.supplierId === u.supplierId : !isForwarder(u);
    }
    case 'addPackFiles':
      // Pack existant retrouvé dans Google Drive : importable aussi par l'équipe qui gère les fiches (Direction, acheteurs)
      // Display : die cut, fichier fini (versions) et dossier créa seulement
      if (a.target === 'display' && !['diecut', 'pack', 'crea'].includes(a.kind)) return false;
      return canPackFiles(s, u, a.productId, a.kind) || (!!a.fromDrive && ['pack', 'diecut', 'oldpack', 'quality'].includes(a.kind) && canDriveImport(s, u, a.productId));
    case 'addBrandAssets':
      return canBrandAssets(u) && s.brands.some((b) => b.id === a.brandId) && a.files.length > 0;
    case 'setVisualPrompt':
      return canEditProduct(u) && a.text.length <= 2500;
    case 'setBrandPrompt':
      return canBrandAssets(u) && s.brands.some((b) => b.id === a.brandId) && a.text.length <= 1500;
    case 'removeBrandAsset':
      return canBrandAssets(u) && !!s.brands.find((b) => b.id === a.brandId)?.assets?.some((x) => x.fileId === a.fileId);
    case 'removePackFile': {
      const p = s.products.find((x) => x.id === a.productId);
      const f = p && trackOf(p, a.target).files?.find((x) => x.id === a.fileId);
      // Pack validé par tout le monde : pack, die cut et documents ne se suppriment plus
      // Erreur de dépôt : supprimable par qui peut déposer ce type de fichier, ou par qui l'a déposé (import Drive compris)
      if (!p || !f || packFileLocked(p, f.kind, a.target)) return false;
      return canPackFiles(s, u, a.productId, f.kind) || (u.active && f.uploadedBy === u.name);
    }
    case 'requestNewPack':
      return !!a.reason.trim() && canRequestNewPack(u) && s.products.some((x) => x.id === a.productId);
    case 'setDisplay': {
      const p = s.products.find((x) => x.id === a.productId);
      if (!p || !(canEditProduct(u) || can(u, 'pack.assign'))) return false;
      // Un display déjà travaillé (fichiers ou validations) ne se retire que par la Direction ou le Pilote
      if (a.display === null && p.display && ((p.display.files ?? []).length || VALIDATION_STEPS.some((st) => p.display!.validations[st].state === 'done')))
        return can(u, 'proforma.sign') || u.role === 'pilote';
      return a.display === null || (!!a.display.type.trim() && [a.display.qty, a.display.pcsPerDisplay].every((n) => n === undefined || (n >= 0 && n < 1e7)));
    }
    case 'setPackBrief':
      return canEditProduct(u) && s.products.some((x) => x.id === a.productId);
    case 'startPack':
    case 'planPack': {
      // Le designer du pack (ou le Pilote) annonce son démarrage ; la semaine de réalisation se planifie aussi par l'achat et la Direction
      const p = s.products.find((x) => x.id === a.productId);
      if (a.type === 'planPack' && !!p && can(u, 'pack.assign')) return true;
      return !!p && (u.role === 'pilote' || (u.role === 'designer' && u.designerName === p.pack.designer));
    }
    case 'requestDieCut': {
      // Pack existant : rien à réclamer au fournisseur
      const p = s.products.find((x) => x.id === a.productId);
      if (!p || (a.target !== 'display' && p.pack.existing)) return false;
      return can(u, 'pack.design');
    }
    case 'receiveDieCut': {
      const p = s.products.find((x) => x.id === a.productId);
      if (isSupplier(u)) return !!p && p.supplierId === u.supplierId;
      return can(u, 'pack.design');
    }
    case 'askSupplierInfo': {
      // Équipe JONAS seulement (fiches produit : Pilote, Direction, Acheteur ; packs : designers) ; au moins un article où il manque quelque chose
      if (isSupplier(u) || isForwarder(u) || !(canEditProduct(u) || can(u, 'pack.design'))) return false;
      if (!a.what.length || a.what.some((k) => !SUPPLIER_ASK_KINDS.includes(k))) return false;
      if (a.pfId && !s.proformas.some((pf) => pf.id === a.pfId)) return false;
      const ps = a.productIds.map((id) => s.products.find((p) => p.id === id));
      return ps.length > 0 && ps.every((p) => !!p) && ps.some((p) => supplierAskItems(s, p!, a).length > 0);
    }
    case 'setProformaEtd': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return (
        !!pf &&
        !!a.etd &&
        a.etd !== pf.etd &&
        !isSupplier(u) &&
        pf.status !== 'en_transit' &&
        pf.status !== 'arrive' &&
        (can(u, 'proforma.edit') || can(u, 'proforma.sign') || can(u, 'logistics.plan'))
      );
    }
    case 'setPaymentProof':
      return !isSupplier(u) && (can(u, 'finance.pay') || can(u, 'proforma.sign')) && s.proformas.some((p) => p.id === a.id);
    case 'addPayment': {
      const pf = s.proformas.find((p) => p.id === a.id);
      if (!pf || isSupplier(u) || isForwarder(u) || !(can(u, 'finance.pay') || can(u, 'proforma.sign'))) return false;
      if (!(Number.isFinite(a.amount) && a.amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(a.date)) return false;
      // Pas plus que ce qui reste à payer sur cette échéance (à 1 centime près)
      return a.amount <= paymentLeft(s, pf, a.kind) + 0.01;
    }
    case 'removePayment': {
      const pf = s.proformas.find((p) => p.id === a.id);
      return !!pf?.payments?.some((x) => x.id === a.paymentId) && !isSupplier(u) && (can(u, 'finance.pay') || can(u, 'proforma.sign'));
    }
    case 'deleteContainer': {
      // Supprimer un conteneur prévisionnel : tant qu'il n'est pas booké (ses quantités redeviennent « à affecter »)
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || !['a_booker', 'booking_demande'].includes(c.status) || c.bookingNo || c.planValidated) return false;
      if (isSupplier(u)) return c.supplierId === u.supplierId;
      return can(u, 'logistics.plan');
    }
    case 'setAllocationQty':
    case 'allocate':
    case 'deallocate': {
      if (a.type === 'setAllocationQty' && (!Number.isInteger(a.qty) || a.qty <= 0 || a.qty > maxAllocQty(s, a.containerId, a.proformaId, a.productId))) return false;
      if (isSupplier(u)) return supplierOwnsOpenContainer(s, u, a.containerId);
      // Conteneur booké, parti ou arrivé : correction réservée au droit « corriger un plan validé / en transit »
      const c = s.containers.find((x) => x.id === a.containerId);
      if (c && !['a_booker', 'booking_demande'].includes(c.status) && !can(u, 'logistics.correct')) return false;
      return can(u, 'logistics.plan') || can(u, 'logistics.correct');
    }
    case 'proposePlan':
      return isSupplier(u) ? supplierOwnsOpenContainer(s, u, a.containerId) : false;
    case 'createContainer':
      return isSupplier(u) ? a.supplierId === u.supplierId : can(u, 'logistics.plan');
    case 'autoLoad': {
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      if (!pf) return false;
      if (isSupplier(u)) return pf.supplierId === u.supplierId && bookingOpen(pf) && !pf.booking!.ackAt;
      return can(u, 'logistics.plan');
    }
    case 'requestPfBooking': {
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      // Logistique et acheteurs peuvent demander le booking d'une proforma
      return canAskBooking(u) && !!pf && canRequestBooking(pf) && a.containers > 0;
    }
    case 'remindPfBooking':
    case 'cancelPfBooking': {
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      return can(u, 'logistics.booking') && !!pf && bookingOpen(pf);
    }
    case 'ackPfBooking': {
      // Le fournisseur prend la demande en compte : il faut un plan (au moins un container chargé)
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      if (!pf || bookingStage(pf) !== 'fournisseur') return false;
      if (!(isSupplier(u) ? pf.supplierId === u.supplierId : u.role === 'pilote')) return false;
      return s.containers.some((c) => c.allocations.some((x) => x.proformaId === pf.id) && ['a_booker', 'booking_demande'].includes(c.status));
    }
    case 'cancelProforma': {
      const pf = allPfs(s).find((x) => x.id === a.id);
      return !!pf && !pf.cancelled && !!a.reason.trim() && canCancelProforma(s, u, pf);
    }
    case 'restoreProforma': {
      const pf = allPfs(s).find((x) => x.id === a.id);
      return !!pf?.cancelled && (can(u, 'proforma.edit') || can(u, 'proforma.sign'));
    }
    case 'cancelLine': {
      // Le dernier produit ne s'annule pas seul : on annule alors la proforma
      const pf = s.proformas.find((x) => x.id === a.id);
      return !!pf && canCancelLines(u, pf) && pf.lines.length > 1 && pf.lines.some((l) => l.productId === a.productId);
    }
    case 'setProformaLine': {
      const pf = s.proformas.find((x) => x.id === a.id);
      if (a.qty === undefined && a.price === undefined) return false;
      if (a.qty !== undefined && !(Number.isFinite(a.qty) && a.qty > 0)) return false;
      if (a.price !== undefined && !(Number.isFinite(a.price) && a.price >= 0)) return false;
      // Le fournisseur corrige prix et quantités tant que la commande n'est pas signée ; après : « Demander une modification » (requestLineChange)
      if (isSupplier(u)) return !!pf && pf.supplierId === u.supplierId && !pf.cancelled && !pfLocked(pf) && !shipped(pf) && !pf.split && pf.lines.some((l) => l.productId === a.productId);
      return !!pf && canEditLines(u, pf) && pf.lines.some((l) => l.productId === a.productId);
    }
    case 'addProformaLines': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return !!pf && canCancelLines(u, pf) && pf.status === 'a_signer' && a.lines.length > 0 && importLinesOk(s, pf.supplierId, a.lines);
    }
    case 'restoreLine': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return !!pf && canCancelLines(u, pf) && !!pf.cancelledLines?.some((l) => l.productId === a.productId) && !pf.lines.some((l) => l.productId === a.productId);
    }
    case 'deleteProforma': {
      const pf = allPfs(s).find((x) => x.id === a.id);
      return !!pf && canDeleteProforma(s, u, pf);
    }
    case 'cancelOrder': {
      // Annuler une commande JONAS tant que le fournisseur n'a rien déposé
      const pf = s.proformas.find((x) => x.id === a.id);
      return !!pf?.order && !pf.versions?.length && pf.status === 'a_signer' && (can(u, 'proforma.edit') || can(u, 'proforma.sign'));
    }
    case 'updateSupplier': {
      // Conditions de paiement : seulement Finance / signataires (comme « setSupplierTerms »), acompte entre 0 et 100 %
      const before = s.suppliers.find((x) => x.id === a.supplier.id);
      const terms = a.supplier.terms;
      // Comparé aux conditions en vigueur (celles par défaut si la fiche n'en a pas encore)
      const termsChanged = !!terms && JSON.stringify(terms) !== JSON.stringify(before?.terms ?? DEFAULT_TERMS);
      if (termsChanged && !(can(u, 'finance.pay') || can(u, 'proforma.sign'))) return false;
      if (terms && (terms.depositPct < 0 || terms.depositPct > 100 || terms.balanceDays < 0)) return false;
      return (
        canAddSupplier(u) &&
        !!a.supplier.name.trim() &&
        s.suppliers.some((x) => x.id === a.supplier.id) &&
        !s.suppliers.some((x) => x.id !== a.supplier.id && x.name.trim().toLowerCase() === a.supplier.name.trim().toLowerCase())
      );
    }
    case 'addUser': {
      // Équipe seulement ; la Direction ne crée pas de Pilote ; identifiant et e-mail uniques, pas d'adresse fictive
      const x = a.user;
      if (!can(u, 'users.manage') || ['fournisseur', 'transitaire'].includes(x.role) || (x.role === 'pilote' && u.role !== 'pilote')) return false;
      if (!x.name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email) || /@jonas\.example$/i.test(x.email)) return false;
      return !s.users.some((y) => y.id === x.id || y.email.toLowerCase() === x.email.toLowerCase());
    }
    case 'logPassword':
      return can(u, 'users.manage') && s.users.some((x) => x.id === a.userId);
    case 'setUserRole':
    case 'toggleUser': {
      // La Direction ne modifie pas un compte Pilote et ne donne pas le rôle Pilote ; personne ne se modifie soi-même
      if (!can(u, 'users.manage')) return false;
      const t = s.users.find((x) => x.id === a.userId);
      if (!t || t.id === u.id) return false;
      if (u.role !== 'pilote' && (t.role === 'pilote' || (a.type === 'setUserRole' && a.role === 'pilote'))) return false;
      return true;
    }
    case 'setTempRole': {
      if (!can(u, 'users.manage')) return false;
      const t = s.users.find((x) => x.id === a.userId);
      if (!t || t.role === 'fournisseur' || t.role === 'transitaire') return false;
      // Comme pour le rôle : pas sur soi-même ; seul le Pilote touche un Pilote ou donne le rôle Pilote (règle serveur 0012)
      if (t.id === u.id || (u.role !== 'pilote' && (t.role === 'pilote' || a.role === 'pilote'))) return false;
      if (!a.role) return true;
      return !['fournisseur', 'transitaire'].includes(a.role) && !!a.until && /^\d{4}-\d{2}-\d{2}$/.test(a.until) && a.until >= TODAY;
    }
    case 'setSupplierProfile': {
      if (!s.suppliers.some((x) => x.id === a.supplierId)) return false;
      if (a.incoterm !== undefined && a.incoterm && !/^[A-Z]{3}$/.test(a.incoterm)) return false;
      const before = s.suppliers.find((x) => x.id === a.supplierId);
      if (isSupplier(u)) return u.supplierId === a.supplierId && (a.audit?.lastJonas ?? undefined) === (before?.audit?.lastJonas ?? undefined);
      return canAddSupplier(u) || canEditProduct(u);
    }
    case 'setPortalAccess': {
      if (!canPortalAccess(u) || !s.suppliers.some((x) => x.id === a.supplierId) || !a.name.trim() || !validLogin(a.login)) return false;
      const target = a.userId ? s.users.find((x) => x.id === a.userId) : undefined;
      if (a.userId && (!target || target.role !== 'fournisseur' || target.supplierId !== a.supplierId)) return false;
      // Identifiant unique sur toute la plateforme
      return !s.users.some((x) => x.id !== a.userId && x.login === a.login);
    }
    case 'addSupplier':
      return canAddSupplier(u) && !!a.supplier.id && !!a.supplier.name.trim() && !s.suppliers.some((x) => x.id === a.supplier.id);
    case 'logSupplierMail':
      return !!u && s.suppliers.some((x) => x.id === a.supplierId);
    case 'setSupplierLogo':
      // Le fournisseur pour sa propre fiche (portail), ou l'équipe achats
      return s.suppliers.some((x) => x.id === a.supplierId) && ((isSupplier(u) && u.supplierId === a.supplierId) || canAddSupplier(u));
    case 'setCartQty':
      return canOrder(u) && s.products.some((p) => p.id === a.productId) && a.qty >= 0;
    case 'clearCart':
      return canOrder(u);
    case 'requestQuotes':
      return (
        canQuote(u) &&
        a.quotations.length > 0 &&
        a.quotations.every((q) => q.origin === 'rfq' && q.status === 'demande' && !!q.name.trim() && s.suppliers.some((x) => x.id === q.supplierId) && !s.quotations.some((x) => x.id === q.id))
      );
    case 'quotesMailed':
      return canQuote(u) && a.ids.length > 0 && a.ids.every((id) => s.quotations.some((q) => q.id === id && q.mailPending));
    case 'submitOffer': {
      const q = a.quotation;
      if (q.origin !== 'spontanee' || q.status !== 'en_attente' || !q.name.trim() || !((q.price ?? 0) > 0) || s.quotations.some((x) => x.id === q.id)) return false;
      return isSupplier(u) ? q.supplierId === u.supplierId : canQuote(u) && s.suppliers.some((x) => x.id === q.supplierId);
    }
    case 'answerQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      return !!q && (q.status === 'demande' || q.status === 'negociation') && a.price > 0 && ((isSupplier(u) && u.supplierId === q.supplierId) || canQuote(u));
    }
    case 'counterQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      // Sur une offre reçue, ou pour relancer une négociation en cours (nouvelle contre-offre)
      return !!q && canQuote(u) && (q.status === 'en_attente' || q.status === 'negociation') && a.price > 0;
    }
    case 'acceptCounter': {
      const q = s.quotations.find((x) => x.id === a.id);
      return !!q && q.status === 'negociation' && !!lastCounter(q) && ((isSupplier(u) && u.supplierId === q.supplierId) || canQuote(u));
    }
    case 'acceptQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      if (!q || !canQuote(u) || q.status !== 'en_attente' || !((q.price ?? 0) > 0) || !(a.qty > 0)) return false;
      // Même produit, même fournisseur : on met à jour sa fiche ; sinon nouvelle fiche (codes JONAS libres)
      if (sameSupplierSource(s, q)) return true;
      return !!a.ref && !s.products.some((p) => p.id === a.ref || p.ref === a.ref);
    }
    case 'duplicateProduct': {
      const src = s.products.find((x) => x.id === a.id);
      const ref = a.ref.trim();
      if (!src || !canEditProduct(u) || !ref || !a.name.trim() || !validEan(a.ean)) return false;
      return !s.products.some((p) => p.id === ref || p.ref === ref || p.ean === a.ean);
    }
    case 'refuseQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      if (!q || !['demande', 'en_attente', 'negociation'].includes(q.status)) return false;
      // Le fournisseur décline une demande ou une contre-offre ; JONAS refuse une offre (ou annule sa demande)
      return isSupplier(u) ? u.supplierId === q.supplierId && (q.status === 'demande' || q.status === 'negociation') : canQuote(u);
    }
    case 'deleteQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      return !!q && canQuote(u) && q.status !== 'acceptee';
    }
    case 'setSupplierTerms':
      return !!s.suppliers.find((x) => x.id === a.supplierId) && (can(u, 'finance.pay') || can(u, 'proforma.sign')) && a.terms.depositPct >= 0 && a.terms.depositPct <= 100 && a.terms.balanceDays >= 0;
    case 'createProforma': {
      // JONAS (acheteurs, Direction) ou le fournisseur, qui joint alors sa proforma
      if (s.proformas.some((p) => p.id === a.id)) return false;
      if (!a.title.trim() || !a.etd || !importLinesOk(s, a.supplierId, a.lines)) return false;
      if (isSupplier(u)) return a.supplierId === u.supplierId && !!a.file;
      return can(u, 'proforma.edit') || can(u, 'proforma.sign');
    }
    case 'attachProformaSource':
      return !!a.file.fileId && s.proformas.some((x) => x.id === a.id) && !isSupplier(u) && !isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign'));
    case 'setProformaNumbers':
      return s.proformas.some((x) => x.id === a.id) && !isSupplier(u) && !isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign'));
    case 'renameProforma': {
      // Acheteur / pilote (droit « Modifier les proformas ») ; intitulé non vide, différent de l'actuel
      const pf = s.proformas.find((x) => x.id === a.id);
      const t = a.title.trim();
      return !!pf && !!t && t.length <= TITLE_MAX && t !== (pf.title ?? '').trim() && !isSupplier(u) && !isForwarder(u) && can(u, 'proforma.edit');
    }
    case 'markProformaDelivered': {
      // Réception : droit « Bookings, départ, réception, ETA » (Logistique, Direction, Pilote) ; date valide, pas dans le futur
      const pf = s.proformas.find((x) => x.id === a.id);
      return !!pf && !pf.cancelled && !pf.order?.draft && !isSupplier(u) && !isForwarder(u) && can(u, 'logistics.booking') && !deliveryDateError(a.date) && a.date !== pf.delivered?.on;
    }
    case 'validateAutoCreation': {
      const pf = s.proformas.find((x) => x.id === a.id);
      // Acheteur / pilote, ou droit donné en plus « Valider les créations auto » (sans pouvoir modifier la proforma)
      return !!pf && isAutoToValidate(pf) && !isSupplier(u) && !isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.autovalidate'));
    }
    case 'requestProforma': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return !!pf?.order?.draft && !pf.cancelled && pf.lines.length > 0 && !isSupplier(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign'));
    }
    case 'requestSplit': {
      // Expédition partielle : le fournisseur (problème usine) ou JONAS (priorité) la demande, l'autre l'accepte
      const pf = s.proformas.find((x) => x.id === a.id);
      if (!pf || pf.splitRequest || !['en_dev', 'en_production', 'booke'].includes(pf.status)) return false;
      if (!(isSupplier(u) ? pf.supplierId === u.supplierId : canAskBooking(u) || can(u, 'proforma.sign'))) return false;
      if (!a.reason.trim() || !a.etdLater) return false;
      const ok = pf.lines.every((l) => {
        const now = a.lines.find((x) => x.productId === l.productId)?.qtyNow ?? l.qty;
        return now >= shippedQty(s, pf.id, l.productId) && now <= l.qty;
      });
      const now = pf.lines.reduce((t, l) => t + (a.lines.find((x) => x.productId === l.productId)?.qtyNow ?? l.qty), 0);
      const all = pf.lines.reduce((t, l) => t + l.qty, 0);
      return ok && now > 0 && now < all;
    }
    case 'acceptSplit':
    case 'refuseSplit': {
      const pf = s.proformas.find((x) => x.id === a.id);
      const r = pf?.splitRequest;
      if (!pf || !r) return false;
      const supplierSide = isSupplier(u) && pf.supplierId === u.supplierId;
      const jonasSide = !isSupplier(u) && !isForwarder(u) && (canAskBooking(u) || can(u, 'proforma.sign'));
      if (!supplierSide && !jonasSide) return false;
      // Accepter : l'autre partie (le pilote peut tout) ; refuser / annuler : les deux
      if (a.type === 'refuseSplit') return true;
      // Accepter répartit l'acompte et crée le reliquat avec ses prix : côté JONAS, réservé à qui voit les prix
      if (!supplierSide && pricesHidden(u)) return false;
      return u.role === 'pilote' || (r.side === 'fournisseur' ? jonasSide : supplierSide);
    }
    case 'uploadProforma': {
      // Le fournisseur dépose sa proforma ; une fois signée, une nouvelle version = demande de modification (motif obligatoire)
      const pf = s.proformas.find((x) => x.id === a.id);
      // JONAS (acheteurs, Direction, pilote) peut aussi déposer la proforma reçue du fournisseur (e-mail, WeChat…)
      if (!pf || !(isSupplier(u) ? pf.supplierId === u.supplierId : u.role === 'pilote' || (!isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign'))))) return false;
      if (['en_transit', 'arrive'].includes(pf.status) || (pf.split && pf.split.part > 1)) return false;
      // Brouillon : le fournisseur ne le voit pas tant que la commande n'est pas validée
      if (isSupplier(u) && pf.order?.draft) return false;
      if (a.lines && !importLinesOk(s, pf.supplierId, a.lines)) return false;
      return !signedVersion(pf) || !!a.reason?.trim();
    }
    case 'reviewPrice': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return (
        !!pf &&
        !isSupplier(u) &&
        !isForwarder(u) &&
        (can(u, 'proforma.edit') || can(u, 'proforma.sign')) &&
        a.productIds.length > 0 &&
        a.productIds.every((id) => pf.priceReview?.some((r) => r.productId === id))
      );
    }
    case 'requestPaymentProof': {
      const pf = s.proformas.find((x) => x.id === a.id);
      if (!pf || !isSupplier(u) || pf.supplierId !== u.supplierId) return false;
      const proof = a.kind === 'deposit' ? pf.depositProof : pf.balanceProof;
      return !proof && !pf.proofRequests?.some((r) => r.kind === a.kind);
    }
    case 'supplierReschedule': {
      const pf = s.proformas.find((x) => x.id === a.id);
      if (!pf || !isSupplier(u) || pf.supplierId !== u.supplierId || pf.cancelled || ['en_transit', 'arrive'].includes(pf.status)) return false;
      return /^\d{4}-\d{2}-\d{2}$/.test(a.etd) && a.etd >= TODAY && a.reason.trim().length >= 3;
    }
    case 'requestLineChange': {
      // Fournisseur : demande de modification à JONAS ; JONAS : avenant à faire accepter par le fournisseur
      const pf = s.proformas.find((x) => x.id === a.id);
      const line = pf?.lines.find((l) => l.productId === a.productId);
      if (!pf || !line) return false;
      if (isSupplier(u)) {
        if (pf.supplierId !== u.supplierId || !pfLocked(pf) || shipped(pf) || pf.cancelled) return false;
      } else if (!canProposeAmendment(u, pf)) return false;
      if (a.qty === undefined && a.price === undefined) return false;
      // Quantité 0 : annulation du produit (une fois acceptée, la ligne passe « ANNULÉ »)
      if (a.qty !== undefined && !(Number.isFinite(a.qty) && a.qty >= 0)) return false;
      if (a.price !== undefined && !(Number.isFinite(a.price) && a.price >= 0)) return false;
      return a.reason.trim().length >= 3 && !pf.changeRequests?.some((r) => r.productId === a.productId && r.status === 'pending');
    }
    case 'decideLineChange': {
      // Demande du fournisseur : décidée par JONAS ; avenant de JONAS : accepté ou refusé par le fournisseur
      const pf = s.proformas.find((x) => x.id === a.id);
      const r = pf?.changeRequests?.find((x) => x.id === a.requestId && x.status === 'pending');
      if (!pf || !r || pf.cancelled || shipped(pf)) return false;
      if (r.side === 'jonas') {
        if (isSupplier(u)) return pf.supplierId === u.supplierId && a.forSupplier === undefined;
        // Accord (ou refus) du fournisseur reçu hors portail (e-mail, WeChat…) : enregistré par la Direction / le Pilote, en disant comment
        return !isForwarder(u) && can(u, 'proforma.sign') && (a.forSupplier?.trim().length ?? 0) >= 3;
      }
      return !isSupplier(u) && !isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign')) && a.forSupplier === undefined;
    }
    case 'unsignProforma': {
      // Signature posée par erreur (ex. traitement automatique) : retirée par la Direction / le Pilote, avec un motif, avant le départ
      const pf = s.proformas.find((x) => x.id === a.id);
      return (
        !!pf && !pf.cancelled && !shipped(pf) && !pf.split && !!signedVersion(pf) && !pendingVersion(pf) && !isSupplier(u) && !isForwarder(u) && can(u, 'proforma.sign') && a.reason.trim().length >= 5
      );
    }
    case 'signProforma':
    case 'refuseProformaVersion': {
      // JONAS signe la version déposée ; une modification est signée (ou refusée) par la Direction
      const pf = s.proformas.find((x) => x.id === a.id);
      if (!pf || !pendingVersion(pf) || !can(u, 'proforma.sign')) return false;
      if (a.type === 'refuseProformaVersion') return !!a.reason.trim();
      // Prix du fournisseur différents de la commande : à valider ou refuser avant de signer
      if (pf.priceReview?.length) return false;
      // Contrôles avant signature (écarts avec le fichier de la PI, prix ou quantité à 0, produit sans EAN…) :
      // un contrôle bloquant empêche la signature ; seule la Direction peut passer outre, avec un motif
      if (a.type === 'signProforma' && signChecks(s, pf).some((c) => c.block)) {
        if (!canForceSign(u) || (a.force ?? '').trim().length < 5) return false;
      }
      return !!a.etdWanted;
    }
    case 'askCarton': {
      // Commande en cours avec des articles sans m³/carton : l'équipe JONAS (commande, signature ou logistique) le demande au fournisseur
      const pf = s.proformas.find((x) => x.id === a.id);
      // Brouillon : la demande part avec la commande, quand elle est envoyée
      if (!pf || pf.order?.draft || !cartonAlertOn(pf) || !missingCarton(s, pf).length || isSupplier(u) || isForwarder(u)) return false;
      return can(u, 'proforma.edit') || can(u, 'proforma.sign') || can(u, 'logistics.plan');
    }
    case 'askNewProforma': {
      // Avant la signature : JONAS (acheteurs, Direction, pilote) demande au fournisseur de régénérer sa proforma
      const pf = s.proformas.find((x) => x.id === a.id);
      if (!pf || pf.status !== 'a_signer' || signedVersion(pf) || isSupplier(u) || isForwarder(u)) return false;
      return (can(u, 'proforma.edit') || can(u, 'proforma.sign')) && !!a.reason.trim();
    }
    case 'acceptPfBooking':
    case 'rejectPfBooking': {
      // La proposition du transitaire est acceptée (ou refusée) par le fournisseur et par JONAS
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      if (!pf || bookingStage(pf) !== 'validation') return false;
      if (a.type === 'rejectPfBooking' && !a.reason.trim()) return false;
      const p = pf.booking!.proposal!;
      if (isSupplier(u)) return pf.supplierId === u.supplierId && (a.type === 'rejectPfBooking' || !p.supplierOk);
      if (isForwarder(u)) return false;
      if (u.role === 'pilote' && a.type === 'acceptPfBooking') return !p.jonasOk || !p.supplierOk;
      return canAskBooking(u) && (a.type === 'rejectPfBooking' || !p.jonasOk);
    }
    case 'approveShortBooking': {
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      return !!pf?.booking?.shortNotice && !pf.booking.shortNotice.approvedAt && canAskBooking(u);
    }
    case 'generatePiFromLines': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return !!pf && !isSupplier(u) && !isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign')) && !pf.cancelled && piDiffs(pf).length > 0;
    }
    case 'proposePfBooking': {
      // Le transitaire fait sa proposition ; s'il ne passe pas par l'appli, le fournisseur la saisit pour lui
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      if (!pf || bookingStage(pf) !== 'transitaire') return false;
      // Marchandise prête à moins de 21 jours : pas de proposition avant la validation de JONAS
      if (shortNoticePending(pf)) return false;
      if (isForwarder(u)) {
        if (u.forwarder !== pf.booking!.forwarder) return false;
      } else if (isSupplier(u)) {
        if (pf.supplierId !== u.supplierId) return false;
      } else if (u.role !== 'pilote') return false;
      return s.containers.some((c) => c.allocations.some((x) => x.proformaId === pf.id) && ['a_booker', 'booking_demande'].includes(c.status));
    }
    case 'acceptPlan': {
      // Le fournisseur valide tel quel le plan envoyé par JONAS
      const c = s.containers.find((x) => x.id === a.containerId);
      return isSupplier(u) && supplierOwnsOpenContainer(s, u, a.containerId) && !!c?.planRequested && !c.planProposed && !c.planEdited && c.allocations.length > 0;
    }
    case 'setLoadingDate': {
      const c = s.containers.find((x) => x.id === a.containerId);
      return !!c && !isSupplier(u) && c.status === 'a_booker' && /^\d{4}-\d{2}-\d{2}$/.test(a.date);
    }
    case 'answerLoadingDate': {
      // Le fournisseur confirme la date proposée ou en donne une autre
      const c = s.containers.find((x) => x.id === a.containerId);
      return isSupplier(u) && !!c && c.supplierId === u.supplierId && c.status === 'a_booker' && c.loading?.status === 'proposed';
    }
    case 'requestBooking': {
      // Pas de demande de container à la compagnie sans date de chargement validée par le fournisseur
      const c = s.containers.find((x) => x.id === a.containerId);
      // Vente FOB : le client gère le transport, pas de booking chez un transitaire JONAS
      return can(u, 'logistics.booking') && !!c && c.status === 'a_booker' && c.loading?.status === 'validated' && c.forwarder !== FOB_SALE;
    }
    case 'setFobDoc': {
      const c = s.containers.find((x) => x.id === a.containerId);
      return !!c && canSeeFob(u) && (c.forwarder === FOB_SALE || !a.file);
    }
    case 'validatePlan': {
      const c = s.containers.find((x) => x.id === a.containerId);
      return can(u, 'logistics.plan') && !!c && OPEN_STATUSES.includes(c.status) && !c.planValidated;
    }
    case 'sendProductMessage':
    case 'translateChat':
    case 'readProductChat': {
      // Discussion produit : l'équipe JONAS et le fournisseur du produit (pas les transitaires)
      const p = s.products.find((x) => x.id === a.productId);
      if (!p || isForwarder(u)) return false;
      if (a.type === 'sendProductMessage' && !a.message.text.trim() && !a.message.file && !a.message.files?.length) return false;
      return isSupplier(u) ? p.supplierId === u.supplierId : true;
    }
    case 'setAssortment':
      return canEditProduct(u) && s.products.some((p) => p.id === a.productId) && a.items.every((i) => !!i.name.trim() && Number.isInteger(i.perCarton) && i.perCarton >= 0);
    case 'setPackCheck':
    case 'setColorwayImages':
    case 'setMarketingAdvice':
    case 'setAiResearch':
      return !isSupplier(u) && !isForwarder(u) && s.products.some((p) => p.id === a.productId);
    case 'setLabelAdvice':
      // Avis d'étiquetage, contrôle du pack : toute l'équipe JONAS (pas les fournisseurs ni les transitaires)
      return !isSupplier(u) && !isForwarder(u) && s.products.some((p) => p.id === a.productId);
    case 'setContainerNumber': {
      // N° de conteneur (4 lettres + 7 chiffres, ex. MSKU1234567) : JONAS, le fournisseur ou le transitaire du conteneur
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || !/^[A-Z]{4}\d{7}$/.test(a.number)) return false;
      if (isSupplier(u)) return c.supplierId === u.supplierId;
      if (isForwarder(u)) return forwarderOwns(u, c);
      return can(u, 'logistics.booking') || can(u, 'logistics.plan');
    }
    case 'setBookingNo': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || !a.bookingNo.trim() || a.bookingNo.trim().length > 40 || isSupplier(u)) return false;
      if (isForwarder(u)) return forwarderOwns(u, c);
      return u.role === 'pilote' || can(u, 'logistics.booking') || can(u, 'logistics.plan') || can(u, 'logistics.correct');
    }
    case 'setContainerInfo': {
      // JONAS (logistique, Direction, acheteurs…) ; le fournisseur : seulement sa propre référence de conteneur
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || c.status === 'arrive') return false;
      if (isSupplier(u)) return c.supplierId === u.supplierId && Object.keys(a.info).every((k) => k === 'supplierRef');
      if (isForwarder(u)) return false;
      return can(u, 'logistics.plan') || can(u, 'logistics.booking');
    }
    case 'addContainerDoc': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (isSupplier(u)) return !!c && c.supplierId === u.supplierId;
      if (isForwarder(u)) return !!c && forwarderOwns(u, c);
      // Documents du conteneur (BL, Packing List, Facture, Telex release) : la logistique et les acheteurs (consolidation)
      return can(u, 'logistics.booking') || can(u, 'logistics.plan');
    }
    case 'fwdConfirm':
    case 'ship': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || c.status !== 'booke') return false;
      if (isForwarder(u)) return forwarderOwns(u, c) && (a.type === 'fwdConfirm' || !!c.fwdConfirmedAt);
      return can(u, 'logistics.booking');
    }
    case 'applyBl': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || isSupplier(u)) return false;
      if (a.patch.number && !/^[A-Z]{4}\d{7}$/.test(a.patch.number)) return false;
      if (isForwarder(u)) return forwarderOwns(u, c);
      return u.role === 'pilote' || can(u, 'logistics.booking') || can(u, 'logistics.plan') || can(u, 'logistics.correct');
    }
    case 'mergeContainers': {
      const k = s.containers.find((x) => x.id === a.keepId);
      const d = s.containers.find((x) => x.id === a.dropId);
      if (!k || !d || k.id === d.id || k.supplierId !== d.supplierId || isSupplier(u) || isForwarder(u)) return false;
      return u.role === 'pilote' || can(u, 'logistics.plan') || can(u, 'logistics.booking') || can(u, 'logistics.correct');
    }
    case 'setContainerChecked':
      return s.containers.some((x) => x.id === a.containerId) && !isSupplier(u) && !isForwarder(u);
    case 'setContainerNote': {
      // Note interne JONAS : l'équipe seulement (jamais le fournisseur ni le transitaire), texte court, réellement modifié
      const c = s.containers.find((x) => x.id === a.containerId);
      const text = a.text.trim();
      return !!c && !isSupplier(u) && !isForwarder(u) && text.length <= NOTE_MAX && text !== (c.note?.text ?? '');
    }
    case 'setKnownGap': {
      const c = s.containers.find((x) => x.id === a.containerId);
      const ref = gapKey(a.ref);
      if (!c || !ref || ref.length > 80 || isSupplier(u) || isForwarder(u)) return false;
      return isKnownGap(c, ref) !== a.on;
    }
    case 'applyPackingList': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || !a.items.length || isSupplier(u) || isForwarder(u)) return false;
      if (!a.items.every((it) => c.allocations.some((x) => x.productId === it.productId))) return false;
      return u.role === 'pilote' || can(u, 'logistics.booking') || can(u, 'logistics.plan') || can(u, 'logistics.correct');
    }
    case 'forceArrived': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || c.status === 'arrive' || isSupplier(u) || isForwarder(u)) return false;
      return u.role === 'pilote' || can(u, 'logistics.booking') || can(u, 'logistics.correct');
    }
    case 'portArrival': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || c.status !== 'en_transit' || c.etaReal) return false;
      if (isForwarder(u)) return forwarderOwns(u, c);
      return can(u, 'logistics.booking');
    }
    case 'reviseEta':
    case 'setCustoms':
    case 'planDelivery': {
      const c = s.containers.find((x) => x.id === a.containerId);
      if (!c || !['booke', 'en_transit', 'arrive'].includes(c.status)) return false;
      if (isForwarder(u)) return forwarderOwns(u, c);
      return can(u, 'logistics.booking');
    }
    default: {
      const perm = ACTION_PERM[a.type];
      return perm ? can(u, perm) : false;
    }
  }
}

/** Conteneur suivi par ce transitaire : le sien, une fois booké par le fournisseur */
export const forwarderOwns = (u: User, c: Container) => isForwarder(u) && c.forwarder === u.forwarder && ['booke', 'en_transit', 'arrive'].includes(c.status);

/** Quantité déjà partie (conteneurs en transit ou arrivés) d'une ligne de proforma */
export function shippedQty(s: State, proformaId: string, productId: string) {
  return s.containers
    .filter((c) => ['en_transit', 'arrive'].includes(c.status))
    .reduce((sum, c) => sum + c.allocations.filter((a) => a.proformaId === proformaId && a.productId === productId).reduce((x, a) => x + a.qty, 0), 0);
}
/** Toutes les expéditions d'une proforma (dossier d'origine + reliquats), dans l'ordre */
export function shipmentsOf(s: State, pf: Proforma): Proforma[] {
  const root = pf.split?.root ?? pf.id;
  return s.proformas.filter((p) => p.id === root || p.split?.root === root).sort((a, b) => (a.split?.part ?? 1) - (b.split?.part ?? 1));
}
/** Devise et conditions de paiement d'un fournisseur (par défaut : EUR, 30 % d'acompte, solde à J+7 du départ) */
/** « S05 » : semaine ISO d'une date */
const weekLabelOf = (d: ISODate) => `S${String(isoWeekOf(d)).padStart(2, '0')}`;
function isoWeekOf(iso: ISODate) {
  const d = new Date(`${iso}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
}

/** Proforma avec acompte (0 % : pas d'acompte, donc pas d'échéance d'acompte) */
/** Contrôle IA utilisable à la place de Moinard : fait sur la dernière version du pack et jugé conforme */
export function legalByIaOk(p: Product) {
  const version = Math.max(0, ...(p.pack.files ?? []).filter((f) => f.kind === 'pack').map((f) => f.version ?? 1));
  return !!p.packCheck && p.packCheck.version === version && p.packCheck.verdict === 'conforme';
}
export const hasDeposit = (pf: Pick<Proforma, 'depositPct'>) => (pf.depositPct ?? 0) > 0;
/** Commande envoyée au fournisseur, sans proforma reçue en retour : rien à signer ni à payer */
export const awaitingSupplier = (pf: Proforma) => !!pf.order && !pf.versions?.length && pf.status === 'a_signer';
/** Commande engagée : signée (plus « à signer ») et non annulée */
export const isCommitted = (pf: Proforma) => !pf.cancelled && pf.status !== 'a_signer';
/** Proforma à signer : reçue (ou version fournisseur en attente), non annulée */
export const toSign = (pf: Proforma) => !pf.cancelled && (!!pendingVersion(pf) || (pf.status === 'a_signer' && !awaitingSupplier(pf)));
/** Acompte réellement à régler : acompte prévu, impayé, proforma ni annulée ni en attente du fournisseur */
export const depositToPay = (pf: Proforma) => hasDeposit(pf) && !pf.depositPaid && !pf.cancelled && !awaitingSupplier(pf);
/** Échéance de l'acompte : 7 jours après la signature (date de la proforma à défaut) */
export const depositDue = (pf: Proforma) => addDays(signedVersion(pf)?.signature?.date ?? pf.date, 7);
/** Jours entre le départ et le paiement du solde */
export const balanceDaysOf = (s: State, pf: Proforma) => pf.balanceDays ?? supplierTerms(s, pf.supplierId).balanceDays;
/** Départ réel de la marchandise (dernier conteneur parti), s'il y en a un */
export const realDeparture = (s: State, pf: Proforma) =>
  s.containers
    .filter((c) => c.etdReal && c.allocations.some((x) => x.proformaId === pf.id))
    .map((c) => c.etdReal!)
    .sort()
    .pop();

export const DEFAULT_TERMS: SupplierTerms = { currency: 'EUR', depositPct: 30, balanceDays: 7 };
export const supplierTerms = (s: State, supplierId: string): SupplierTerms => s.suppliers.find((x) => x.id === supplierId)?.terms ?? DEFAULT_TERMS;
/** « 30 % d'acompte · solde à J+7 du départ » */
export const termsLabel = (t: SupplierTerms) => `${t.depositPct} % d’acompte · solde à J+${t.balanceDays} du départ (copie du BL)`;

/** Cours de la devise en € */
const fxRate = (s: State, cur: Currency) => s.settings.fx[cur] ?? 1;
const refKey = (r: string) => r.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Lignes à enregistrer valides : produits du fournisseur, ou nouveaux produits avec une référence inédite */
function importLinesOk(s: State, supplierId: string, lines: ImportLine[]) {
  return importLinesProblem(s, supplierId, lines) === null;
}

/** Deux marques désignent-elles le même produit ? Marque à définir d'un côté : on ne peut pas les distinguer */
const sameBrand = (a?: string, b?: string) => !a || !b || a === b;

/**
 * Ce qui empêche d'enregistrer ces lignes (nouvelle commande, ajout de produits), ou null.
 * Une même réf. fournisseur peut désigner plusieurs produits JONAS d'une marque différente (même article, emballage de chaque marque),
 * jamais deux fois la même marque.
 */
export function importLinesProblem(s: State, supplierId: string, lines: ImportLine[]): string | null {
  if (!lines.length) return 'Aucune ligne à enregistrer.';
  const brandName = (id?: string) => (id ? (s.brands.find((b) => b.id === id)?.name ?? id) : 'marque à définir');
  const seen: { k: string; brand?: string; name: string }[] = [];
  for (const l of lines) {
    if (!(l.qty > 0) || !(l.price >= 0)) return 'Quantité et prix à compléter sur chaque ligne.';
    // Produit JONAS existant (y compris d'un autre fournisseur, reconnu par sa référence JONAS)
    if (l.productId) {
      if (!s.products.some((p) => p.id === l.productId)) return 'Produit introuvable au catalogue.';
      continue;
    }
    const n = l.newProduct;
    // m³/carton facultatif (0 = inconnu à la commande, demandé au fournisseur) ; jamais négatif
    if (!n || !n.name.trim() || !(n.pcb > 0) || !(n.cbmCarton >= 0)) return 'Nouveau produit : désignation et pcs/carton obligatoires.';
    // Une référence JONAS existante désigne ce produit : pas de doublon
    const byRef = n.ref?.trim() ? s.products.find((p) => refKey(p.ref) === refKey(n.ref!)) : undefined;
    if (byRef) return `La réf. JONAS ${byRef.ref} existe déjà (${byRef.name}) : choisissez ce produit au lieu de « Nouveau produit ».`;
    const sr = n.supplierRef?.trim();
    if (!sr) continue;
    const asJonas = s.products.find((p) => refKey(p.ref) === refKey(sr));
    if (asJonas) return `${sr} est la réf. JONAS de ${asJonas.name} : choisissez ce produit au lieu de « Nouveau produit ».`;
    const k = refKey(sr);
    const twin = s.products.find((p) => p.supplierId === supplierId && p.supplierRef && refKey(p.supplierRef) === k && sameBrand(p.brandId, n.brandId));
    if (twin)
      return n.brandId && twin.brandId
        ? `Réf. fournisseur ${sr} : ${twin.ref} existe déjà pour la marque ${brandName(twin.brandId)}. Choisissez ce produit au lieu de « Nouveau produit », ou une autre marque.`
        : `Réf. fournisseur ${sr} déjà utilisée par ${twin.ref} (${brandName(twin.brandId)}) : choisissez la marque du nouveau produit (une réf. fournisseur peut servir à plusieurs marques).`;
    const dup = seen.find((x) => x.k === k && sameBrand(x.brand, n.brandId));
    if (dup) return `Réf. fournisseur ${sr} saisie deux fois (${dup.name}) : une marque différente par ligne.`;
    seen.push({ k, brand: n.brandId, name: n.name.trim() });
  }
  return null;
}

/**
 * Identifiant libre pour une nouvelle fiche : la référence, sauf si une fiche porte déjà cet identifiant
 * (sa réf. a pu être changée depuis) — jamais d'écrasement d'une fiche existante.
 */
export function freeProductId(products: Pick<Product, 'id'>[], ref: string): string {
  const ids = new Set(products.map((p) => p.id));
  if (!ids.has(ref)) return ref;
  for (let i = 2; ; i++) if (!ids.has(`${ref}-${i}`)) return `${ref}-${i}`;
}

/** Chiffre de contrôle EAN-13 */
export function eanCheck(d12: string) {
  const sum = [...d12].reduce((t, c, i) => t + Number(c) * (i % 2 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}

/**
 * Prochaines références JONAS et codes-barres EAN-13 JONAS pour de nouveaux produits d'un fournisseur.
 * Référence : même préfixe que les références habituelles du fournisseur (ex. CP-T → CP-T138).
 * EAN : préfixe GS1 de la société + numéro d'article suivant + chiffre de contrôle.
 */
export function nextJonasCodes(s: State, supplierId: string, n: number): { ref: string; ean: string }[] {
  const pat = /^([A-Z]+-[A-Z]*)(\d+)$/;
  const count = new Map<string, number>();
  for (const p of s.products.filter((x) => x.supplierId === supplierId)) {
    const m = p.ref.match(pat);
    if (m) count.set(m[1], (count.get(m[1]) ?? 0) + 1);
  }
  const prefix = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'JO-N';
  // Références ET identifiants déjà pris : une fiche dont la réf. a été changée garde son identifiant (ex. JO-N044 → BAK025)
  const used = s.products
    .flatMap((p) => [p.ref, p.id])
    .map((r) => r.match(pat))
    .filter((m) => m && m[1] === prefix) as RegExpMatchArray[];
  const width = Math.max(3, ...used.map((m) => m[2].length));
  let next = used.reduce((mx, m) => Math.max(mx, Number(m[2])), 0) + 1;
  const gs1 = (s.settings.company.gs1Prefix || DEFAULT_GS1).replace(/\D/g, '').slice(0, 11);
  const itemLen = 12 - gs1.length;
  let item = s.products.filter((p) => p.ean.length === 13 && p.ean.startsWith(gs1)).reduce((mx, p) => Math.max(mx, Number(p.ean.slice(gs1.length, 12))), 0) + 1;
  const refs = new Set(s.products.flatMap((p) => [p.ref, p.id]));
  const out: { ref: string; ean: string }[] = [];
  while (out.length < n) {
    const ref = `${prefix}${String(next++).padStart(width, '0')}`;
    if (refs.has(ref)) continue;
    const d12 = gs1 + String(item++).padStart(itemLen, '0');
    out.push({ ref, ean: d12 + eanCheck(d12) });
  }
  return out;
}

/**
 * Codes JONAS des nouveaux produits, dans l'ordre : ceux déjà portés par la proforma quand ils sont utilisables
 * (référence JONAS inédite ; EAN-13 valide au préfixe GS1 JONAS, inédit), sinon les suivants de la série.
 */
export function jonasCodesFor(s: State, supplierId: string, given: { ref?: string; ean?: string }[]): { ref: string; ean: string; fromDoc: { ref: boolean; ean: boolean } }[] {
  const gen = nextJonasCodes(s, supplierId, given.length);
  const gs1 = (s.settings.company.gs1Prefix || DEFAULT_GS1).replace(/\D/g, '').slice(0, 11);
  const refs = new Set(s.products.flatMap((p) => [refKey(p.ref), refKey(p.id)]));
  const eans = new Set(s.products.map((p) => p.ean));
  return given.map((g, i) => {
    const r = g.ref?.trim().toUpperCase() ?? '';
    const refOk = !!r && !refs.has(refKey(r));
    const e = (g.ean ?? '').replace(/\D/g, '');
    const eanOk = e.length === 13 && e.startsWith(gs1) && eanCheck(e.slice(0, 12)) === e[12] && !eans.has(e);
    const ref = refOk ? r : gen[i].ref;
    const ean = eanOk ? e : gen[i].ean;
    refs.add(refKey(ref));
    eans.add(ean);
    return { ref, ean, fromDoc: { ref: refOk, ean: eanOk } };
  });
}

/**
 * Codes saisis à la main pour les nouveaux produits (rien n'est généré) : réf. JONAS gardée si elle est libre,
 * gencode (EAN-13 de TCI) gardé s'il est valide et libre ; sinon vide, à saisir sur la fiche.
 */
export function manualCodes(s: State, given: { ref?: string; ean?: string }[]): { ref: string; ean: string }[] {
  const refs = new Set(s.products.flatMap((p) => [refKey(p.ref), refKey(p.id)]));
  const eans = new Set(s.products.map((p) => p.ean).filter(Boolean));
  return given.map((g) => {
    const r = g.ref?.trim().toUpperCase() ?? '';
    const ref = r && !refs.has(refKey(r)) ? r : '';
    const e = (g.ean ?? '').replace(/\D/g, '');
    const ean = e.length === 13 && eanCheck(e.slice(0, 12)) === e[12] && !eans.has(e) ? e : '';
    if (ref) refs.add(refKey(ref));
    if (ean) eans.add(ean);
    return { ref, ean };
  });
}
/** Référence provisoire d'un produit dont la réf. JONAS n'est pas encore saisie */
export const isProvisionalRef = (ref: string) => ref.startsWith('PROV-');

/** Die cut manquant (ni reçu, ni fichier déposé) sur les produits de la proforma : passe à « demandé » */
function requestMissingDieCuts(s: State, pf: Proforma): State {
  const ids = new Set([...pf.lines, ...(pendingVersion(pf)?.lines ?? [])].map((l) => l.productId));
  let changed = false;
  const products = s.products.map((p) => {
    if (!ids.has(p.id) || p.pack.dieCut !== 'none' || (p.pack.files ?? []).some((f) => f.kind === 'diecut')) return p;
    changed = true;
    return { ...p, pack: { ...p.pack, dieCut: 'requested' as const } };
  });
  return changed ? { ...s, products } : s;
}

/** Signature JONAS : réf. et EAN JONAS définitifs pour les produits créés depuis le portail (codes du document gardés s'ils sont libres) */
function assignPendingCodes(s: State, pf: Proforma): State {
  const ids = [...new Set([...pf.lines, ...(pendingVersion(pf)?.lines ?? [])].map((l) => l.productId))];
  const pending = ids.map((id) => s.products.find((p) => p.id === id)).filter((p): p is Product => !!p?.codesPending);
  if (!pending.length) return s;
  // Codes portés par le document seulement (rien n'est généré : la réf. JONAS et le gencode TCI se saisissent sur la fiche)
  const codes = manualCodes(
    s,
    pending.map((p) => p.codesPending!),
  );
  const byId = new Map(pending.map((p, i) => [p.id, codes[i]]));
  return {
    ...s,
    products: s.products.map((p) => {
      const c = byId.get(p.id);
      if (!c) return p;
      const { codesPending: _done, ...rest } = p;
      void _done;
      return { ...rest, ref: c.ref || p.ref, ean: c.ean || p.ean };
    }),
  };
}

/**
 * Transforme les lignes lues sur une proforma en lignes de proforma : crée les nouveaux produits
 * (rayon, marque et designer habituels du fournisseur, pack à définir, à développer).
 */
/** Quantité commandée arrondie au colis supérieur (multiple du colisage PCB) */
export const roundToCarton = (qty: number, pcb?: number) => {
  const k = Math.max(1, Math.round(pcb || 1));
  return qty > 0 ? Math.ceil(qty / k - 1e-9) * k : qty;
};

/** Lignes commandées par JONAS : quantités arrondies au colis supérieur (colisage du produit, ou de la nouvelle fiche) */
export function roundLinesToCarton(s: State, lines: ImportLine[]): ImportLine[] {
  return lines.map((l) => {
    const pcb = l.productId ? s.products.find((p) => p.id === l.productId)?.pcb : l.newProduct?.pcb;
    return { ...l, qty: roundToCarton(l.qty, pcb) };
  });
}

/** Ce que le BL change sur la fiche du conteneur */
export type BlPatch = Partial<Pick<Container, 'number' | 'seal' | 'bookingNo' | 'carrier' | 'forwarder' | 'portFrom' | 'portTo' | 'etdReal' | 'type'>> & {
  bl?: Omit<NonNullable<Container['bl']>, 'at' | 'by'>;
};

const PORT_FR: Record<string, string> = {
  DUNKIRK: 'Dunkerque',
  'LE HAVRE': 'Le Havre',
  LEHAVRE: 'Le Havre',
  FOS: 'Fos-sur-Mer',
  'FOS SUR MER': 'Fos-sur-Mer',
  ANTWERP: 'Anvers',
  ROTTERDAM: 'Rotterdam',
  HAMBURG: 'Hambourg',
  MARSEILLE: 'Marseille',
  GENOA: 'Gênes',
  VALENCIA: 'Valence',
  BARCELONA: 'Barcelone',
};
const portName = (p: string) => {
  const k = p
    .toUpperCase()
    .replace(/,.*$/, '')
    .replace(/\s+(PORT|CHINA|FRANCE)$/, '')
    .trim();
  return PORT_FR[k] ?? k.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
};

/**
 * Infos d'un BL lu pour ce conteneur : ce qui manque ou diffère sur la fiche (n°, plomb, compagnie, transitaire, ports, date d'embarquement,
 * colis / poids / volume). `rows` : « avant → après » à montrer avant d'appliquer.
 */
export function blChanges(
  c: Container,
  info: {
    blNumber: string;
    bookingNumber: string;
    containers: { number: string; seal: string; type: string; packages: number; grossKg: number; cbm: number }[];
    vessel: string;
    voyage: string;
    carrier: string;
    portLoading: string;
    portDischarge: string;
    deliveryAgent: string;
    shippedOnBoard: string;
    freight: string;
  },
): { patch: BlPatch; rows: { label: string; from: string; to: string }[] } {
  const ct = info.containers.find((x) => x.number === c.number) ?? (info.containers.length === 1 ? info.containers[0] : undefined);
  const patch: BlPatch = {};
  const rows: { label: string; from: string; to: string }[] = [];
  const put = <K extends keyof BlPatch>(k: K, label: string, v: BlPatch[K] | undefined, cur: string | undefined) => {
    if (!v || String(v) === (cur ?? '')) return;
    patch[k] = v;
    rows.push({ label, from: cur || '—', to: String(v) });
  };
  if (ct) {
    put('number', 'N° de conteneur', ct.number, c.number);
    put('seal', 'Plomb', ct.seal, c.seal);
    if (ct.type === '40HC' || ct.type === '40' || ct.type === '20') put('type', 'Type', ct.type, c.type);
  }
  if (info.bookingNumber) put('bookingNo', 'N° de booking', info.bookingNumber, c.bookingNo);
  put('carrier', 'Compagnie maritime', info.carrier ? info.carrier.toUpperCase() : undefined, c.carrier?.toUpperCase());
  const fwd = /KUEHNE/i.test(info.deliveryAgent) ? 'Kuehne + Nagel' : /LOGFRET/i.test(info.deliveryAgent) ? 'Logfret' : undefined;
  put('forwarder', 'Transitaire', fwd as Container['forwarder'], c.forwarder);
  put('portFrom', 'Port de chargement', info.portLoading ? portName(info.portLoading) : undefined, c.portFrom);
  put('portTo', 'Port de destination', info.portDischarge ? portName(info.portDischarge) : undefined, c.portTo);
  if (info.shippedOnBoard && info.shippedOnBoard <= TODAY) put('etdReal', 'Départ réel (embarquement)', info.shippedOnBoard, c.etdReal);
  const bl = {
    number: info.blNumber || undefined,
    vessel: info.vessel || undefined,
    voyage: info.voyage || undefined,
    packages: ct?.packages || undefined,
    grossKg: ct?.grossKg || undefined,
    cbm: ct?.cbm || undefined,
    shippedOnBoard: info.shippedOnBoard || undefined,
    deliveryAgent: info.deliveryAgent || undefined,
    freight: info.freight || undefined,
  };
  const old = c.bl ?? {};
  const shown: [keyof typeof bl, string][] = [
    ['number', 'N° de BL'],
    ['vessel', 'Navire'],
    ['voyage', 'Voyage'],
    ['packages', 'Colis'],
    ['grossKg', 'Poids brut (kg)'],
    ['cbm', 'Volume (m³)'],
    ['freight', 'Fret'],
  ];
  let blChanged = false;
  for (const [k, l] of shown) {
    const v = bl[k];
    if (v === undefined || String(v) === String((old as Record<string, unknown>)[k] ?? '')) continue;
    blChanged = true;
    rows.push({ label: l, from: String((old as Record<string, unknown>)[k] ?? '—'), to: String(v) });
  }
  if (blChanged) patch.bl = Object.fromEntries(Object.entries(bl).filter(([, v]) => v !== undefined)) as BlPatch['bl'];
  return { patch, rows };
}

/** Conteneurs en double : même n° de conteneur (4 lettres + 7 chiffres) sur deux fiches du même fournisseur */
export function duplicateContainers(s: State): Container[][] {
  const by = new Map<string, Container[]>();
  for (const c of s.containers) {
    const n = c.number?.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!n || !/^[A-Z]{4}\d{7}$/.test(n)) continue;
    const k = `${c.supplierId}|${n}`;
    by.set(k, [...(by.get(k) ?? []), c]);
  }
  return [...by.values()].filter((g) => g.length > 1);
}

/** Un article de la packing list finale, rapproché d'un produit du conteneur */
export interface PackingItem {
  productId: string;
  /** Pièces expédiées (si lues) */
  qty?: number;
  facts: DocFacts;
}

const n2 = (v: number) => String(Math.round(v * 1000) / 1000).replace('.', ',');
/** Ce que la packing list change : fiche (carton, poids) et quantité expédiée, en « avant → après » */
/** Longueur maximale de la note épinglée d'un conteneur */
export const NOTE_MAX = 1000;
/** Réf. comparée sans casse ni espaces (« dsl 013 » = « DSL013 ») */
export const gapKey = (ref: string) => ref.toUpperCase().replace(/\s+/g, '');
export const isKnownGap = (c: Container, ref: string) => (c.knownGaps ?? []).some((x) => gapKey(x) === gapKey(ref));
/** Lignes d'un document fournisseur absentes du conteneur : écarts à traiter, et écarts normaux déjà connus (non signalés) */
export function splitGaps(c: Container, refs: string[]): { gaps: string[]; known: string[] } {
  // Une seule fois par réf., écrite comme sur sa première ligne
  const first = new Map<string, string>();
  for (const r of refs) if (gapKey(r) && !first.has(gapKey(r))) first.set(gapKey(r), r.trim());
  const uniq = [...first.values()];
  return { gaps: uniq.filter((r) => !isKnownGap(c, r)), known: uniq.filter((r) => isKnownGap(c, r)) };
}

export function packingChanges(s: State, c: Container, it: PackingItem): { patch: Partial<Product>; qty?: number; diffs: string[] } {
  const p = s.products.find((x) => x.id === it.productId);
  if (!p) return { patch: {}, diffs: [] };
  const f = it.facts;
  const patch: Partial<Product> = {};
  const diffs: string[] = [];
  const put = <K extends keyof Product>(k: K, v: Product[K] | undefined, label: string, show: (x: number) => string = n2) => {
    if (v === undefined || v === null || (typeof v === 'number' && !(v > 0))) return;
    const before = p[k] as unknown as number | undefined;
    if (typeof v === 'number' && before !== undefined && Math.abs(before - v) < 1e-6) return;
    patch[k] = v;
    diffs.push(`${label} ${before ? show(before) : '—'} → ${show(v as number)}`);
  };
  put('pcb', f.pcb, 'PCB', String);
  put('cartonL', f.cartonL, 'L');
  put('cartonW', f.cartonW, 'l');
  put('cartonH', f.cartonH, 'H');
  const L = patch.cartonL ?? p.cartonL;
  const W = patch.cartonW ?? p.cartonW;
  const H = patch.cartonH ?? p.cartonH;
  const cbm = f.cbmCarton || (f.cartonL && f.cartonW && f.cartonH && L && W && H ? Math.round(((L * W * H) / 1e6) * 10000) / 10000 : undefined);
  put('cbmCarton', cbm, 'CBM carton');
  put('cartonKg', f.grossKg, 'brut carton (kg)');
  const pcb = patch.pcb ?? p.pcb;
  put('weight', f.netKg && pcb > 0 ? Math.round((f.netKg / pcb) * 1000) / 1000 : undefined, 'net pièce (kg)');
  const allocs = c.allocations.filter((a) => a.productId === p.id);
  let qty: number | undefined;
  if (it.qty && it.qty > 0 && allocs.length === 1 && allocs[0].qty !== it.qty) {
    qty = it.qty;
    diffs.push(`qté expédiée ${allocs[0].qty} → ${it.qty}`);
  }
  return { patch, qty, diffs };
}

/** Marque d'après un nom lu (« Falcon ») ou la désignation du produit (« … - Falcon ») ; '' si aucune marque connue */
export function brandFromText(brands: Brand[], ...texts: (string | undefined)[]): string {
  const k = (x: string) =>
    x
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .trim();
  const known = brands.filter((b) => b.id && b.name.trim().length >= 3);
  for (const t of texts.filter(Boolean).map((x) => k(x!))) {
    const exact = known.find((b) => k(b.name) === t || k(b.id) === t);
    if (exact) return exact.id;
    const inside = known.filter((b) => new RegExp(`(^|[^a-z0-9])${k(b.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t)).sort((a, b) => b.name.length - a.name.length)[0];
    if (inside) return inside.id;
  }
  return '';
}

/**
 * Complète une fiche avec les infos lues sur un document (proforma) : seulement ce qui manque ; jamais d'écrasement.
 * Renvoie la fiche et la liste des champs complétés.
 */
export function fillFromDoc(brands: Brand[], p: Product, f: DocFacts | undefined): { p: Product; filled: string[] } {
  const next: Product = { ...p };
  const filled: string[] = [];
  const set = <K extends keyof Product>(k: K, v: Product[K], label: string) => {
    next[k] = v;
    filled.push(label);
  };
  if (f?.supplierRef && !p.supplierRef) set('supplierRef', f.supplierRef.trim().toUpperCase(), 'réf. fournisseur');
  if (f?.pcb && !(p.pcb > 0)) set('pcb', f.pcb, 'PCB');
  if (f?.cartonL && f.cartonW && f.cartonH && !p.cartonL && !p.cartonW && !p.cartonH) {
    next.cartonL = f.cartonL;
    next.cartonW = f.cartonW;
    next.cartonH = f.cartonH;
    filled.push('dimensions carton');
  }
  if (!(p.cbmCarton > 0)) {
    const cbm = f?.cbmCarton || (next.cartonL && next.cartonW && next.cartonH ? Math.round(((next.cartonL * next.cartonW * next.cartonH) / 1e6) * 10000) / 10000 : 0);
    if (cbm > 0) set('cbmCarton', cbm, 'CBM carton');
  }
  if (f?.grossKg && !p.cartonKg) set('cartonKg', f.grossKg, 'poids brut carton');
  // Poids net à la pièce : net d'un carton ÷ PCB ; remplace le poids par défaut des fiches créées sans document (0,5 kg)
  const pcb = next.pcb > 0 ? next.pcb : 0;
  if (f?.netKg && pcb && (!(p.weight > 0) || p.weight === 0.5)) set('weight', Math.round((f.netKg / pcb) * 1000) / 1000, 'poids net');
  if (!p.brandId) {
    const b = brandFromText(brands, f?.brand, p.name, p.description?.en);
    if (b) set('brandId', b, 'marque');
  }
  return { p: filled.length ? next : p, filled };
}

function materializeLines(s: State, supplierId: string, lines: ImportLine[], etd: ISODate, fx: number, currency: Currency, pfId?: string) {
  const mine = s.products.filter((p) => p.supplierId === supplierId);
  const most = <K extends keyof Product>(k: K, fallback: Product[K]) => {
    const count = new Map<Product[K], number>();
    for (const p of mine) count.set(p[k], (count.get(p[k]) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
  };
  const created: Product[] = [];
  const provisional = isSupplier(currentUser(s));
  // Produits existants sans photo : photo lue sur la proforma
  const photos = new Map<string, ProductPhoto>();
  // PA de la fiche : celui de cette proforma (devise du fournisseur)
  const prices = new Map<string, { price: number; currency: Currency; from?: string }>();
  // Réf. JONAS et gencode TCI : ceux saisis sur la ligne, jamais générés
  const codes = manualCodes(
    s,
    lines.filter((l) => !l.productId).map((l) => (provisional ? {} : { ref: l.newProduct?.ref, ean: l.newProduct?.ean })),
  );
  // Infos lues sur la proforma pour les produits existants (carton, poids, marque, réf. fournisseur) : complètent la fiche
  const facts = new Map<string, DocFacts>();
  const out: ProformaLine[] = lines.map((l) => {
    if (l.productId) {
      if (l.facts) facts.set(l.productId, l.facts);
      if (l.photo) photos.set(l.productId, l.photo);
      prices.set(l.productId, { price: l.price, currency, from: pfId });
      return { productId: l.productId, qty: l.qty, price: l.price };
    }
    const n = l.newProduct!;
    const code = codes.shift()!;
    const deadline = addDays(etd, -35);
    // Réf. JONAS non saisie (ou créé depuis le portail) : référence provisoire, à remplacer sur la fiche par la réf. JONAS
    const prov = provisional || !code.ref ? `PROV-${supplierCode(supplierId)}-${Date.now().toString(36).toUpperCase()}${created.length}` : '';
    const ref = prov || code.ref;
    const ean = provisional ? '' : code.ean;
    const p: Product = {
      id: freeProductId([...s.products, ...created], ref),
      ref,
      ean,
      ...(provisional ? { codesPending: { ref: n.ref?.trim() || undefined, ean: n.ean?.replace(/\D/g, '') || undefined } } : {}),
      ...(n.oldRef?.trim() ? { oldRef: n.oldRef.trim().toUpperCase() } : {}),
      supplierRef: n.supplierRef?.trim().toUpperCase() || undefined,
      name: n.name.trim(),
      // Désignation du fournisseur conservée telle quelle (description anglaise) ; la désignation peut ensuite être simplifiée en français
      description: { en: n.name.trim() },
      // Marque et designer : choisis à la commande, sinon à définir / à attribuer (jamais une valeur par défaut)
      brandId: n.brandId ?? '',
      supplierId,
      rayon: most('rayon', 'Divers'),
      collection: 'Nouveauté',
      gender: 'Mixte',
      // Aucune valeur inventée : vide = « Manquant », réclamé au fournisseur
      material: '',
      emoji: most('emoji', '📦'),
      tint: '#eef1f5',
      pa: Math.round(l.price * fx * 100) / 100,
      paSupplier: { price: l.price, currency, from: pfId },
      ...(pfId ? { createdFrom: pfId } : {}),
      pcb: n.pcb,
      cbmCarton: n.cbmCarton > 0 ? n.cbmCarton : 0,
      weight: 0,
      developed: false,
      devStage: 0,
      devDeadline: addDays(etd, -45),
      nextAction: 'Valider le brief',
      targetQty: l.qty,
      pack: {
        type: 'À définir',
        designer: n.designer?.trim() || UNASSIGNED,
        artworkDeadline: deadline,
        // Rien à valider tant que le designer n'a pas déposé de pack : « À faire »
        validations: { direction: { state: 'todo' }, moinard: { state: 'todo' }, fournisseur: { state: 'todo' } },
        dieCut: 'none',
        artworkVersions: 0,
        sentToSupplier: false,
      },
      stock: { Péronne: 0, Meaux: 0, Lillois: 0 },
      photo: l.photo,
    };
    const doc = fillFromDoc(s.brands, p, l.facts).p;
    created.push(doc);
    return { productId: doc.id, qty: l.qty, price: l.price };
  });
  return { lines: out, created, photos, prices, fx, facts, brands: s.brands, pfId };
}

/** Catalogue après une proforma lue : nouveaux produits, et photos des produits existants qui n'en avaient pas */
function withMaterialized(
  products: Product[],
  mat: {
    created: Product[];
    photos: Map<string, ProductPhoto>;
    prices: Map<string, { price: number; currency: Currency; from?: string }>;
    fx: number;
    facts?: Map<string, DocFacts>;
    brands?: Brand[];
    pfId?: string;
  },
) {
  const out = products.map((p0) => {
    // Infos de la proforma : complètent ce qui manque sur la fiche (jamais d'écrasement)
    const f = mat.facts?.get(p0.id);
    const p = f ? fillFromDoc(mat.brands ?? [], p0, f).p : p0;
    const photo = !p.photo && mat.photos.get(p.id);
    const pa = mat.prices.get(p.id);
    if (!photo && !pa) return p;
    const next = { ...p, ...(photo ? { photo } : {}), ...(pa ? { paSupplier: pa, pa: Math.round(pa.price * mat.fx * 100) / 100 } : {}) };
    return photo ? withVisualsDue(next) : next;
  });
  return [...out, ...mat.created.map(withVisualsDue)];
}

/**
 * Dernier prix payé d'un produit : sa ligne sur la dernière proforma signée (sinon la dernière tout court),
 * converti dans la devise donnée. À défaut, le prix d'achat de la fiche produit.
 */
/**
 * PA affiché, dans la devise du fournisseur et sans conversion : celui de la fiche (saisi par JONAS, ou repris de la
 * dernière proforma enregistrée) ; à défaut, la ligne de la dernière proforma ; à défaut, le PA en euros.
 */
export function purchasePrice(s: State, productId: string): { price: number; currency: Currency; from?: string } {
  const prod = s.products.find((x) => x.id === productId);
  if (prod?.paSupplier) return { ...prod.paSupplier };
  const withLine = s.proformas.filter((p) => p.lines.some((l) => l.productId === productId)).sort((a, b) => cmpDate(b.date, a.date));
  const pf = withLine.find((p) => p.status !== 'a_signer') ?? withLine[0];
  if (pf) return { price: pf.lines.find((x) => x.productId === productId)!.price, currency: pf.currency ?? supplierTerms(s, pf.supplierId).currency, from: pf.id };
  const p = s.products.find((x) => x.id === productId);
  if (p?.paSupplier) return { ...p.paSupplier };
  return { price: p?.pa ?? 0, currency: 'EUR' };
}

/** Hypothèses par défaut du prix de revient (à ajuster dans Paramètres) */
export const DEFAULT_LANDED: LandedSettings = { freight: { '40HC': 3500, '40': 3200, '20': 2200 }, freightCurrency: 'USD', fees: 900, fill: 90, container: '40HC' };
export const landedSettings = (s: State): LandedSettings => ({ ...DEFAULT_LANDED, ...(s.settings.landed ?? {}), freight: { ...DEFAULT_LANDED.freight, ...(s.settings.landed?.freight ?? {}) } });

export interface LandedCost {
  /** PA converti en € */
  pa: number;
  /** Fret maritime par pièce (€) */
  freight: number;
  /** Frais d'approche par pièce (€) */
  fees: number;
  /** Valeur en douane (CIF) : PA + fret */
  customsValue: number;
  duty: number;
  antidumping: number;
  total: number;
  /** Volume d'une pièce (m³) ; 0 si le colisage ou le CBM manque */
  cbmPiece: number;
  dutyPct: number;
  antidumpingPct: number;
  /** Incoterm retenu (fiche fournisseur, FOB par défaut) */
  incoterm: string;
  /** Fournisseur dans l'Union européenne : ni droits de douane ni antidumping */
  eu: boolean;
  /** Pays d'origine (fiche fournisseur) */
  origin: string;
  /** Ce qui n'est pas compté et pourquoi (incoterm, origine UE) */
  notes: string[];
}

/** Pays de l'Union européenne (noms français, anglais, codes) : pas de droits de douane à l'import */
const EU =
  /^(france|fr|allemagne|germany|de|pologne|poland|pl|polska|italie|italy|it|espagne|spain|es|portugal|pt|belgique|belgium|be|pays[- ]bas|netherlands|nl|luxembourg|lu|irlande|ireland|ie|autriche|austria|at|tch[eé]quie|r[ée]publique tch[eè]que|czech( republic)?|czechia|cz|slovaquie|slovakia|sk|hongrie|hungary|hu|roumanie|romania|ro|bulgarie|bulgaria|bg|gr[eè]ce|greece|gr|croatie|croatia|hr|slov[eé]nie|slovenia|si|danemark|denmark|dk|su[eè]de|sweden|se|finlande|finland|fi|estonie|estonia|ee|lettonie|latvia|lv|lituanie|lithuania|lt|chypre|cyprus|cy|malte|malta|mt)$/i;
export const isEuCountry = (c?: string) => !!c && EU.test(c.trim());

/**
 * Prix de revient unitaire rendu entrepôt, hors TVA : PA (converti au taux de change) + fret et frais d'approche
 * répartis au m³ (conteneur de référence × taux de remplissage) + droits de douane et antidumping sur la valeur CIF.
 * L'incoterm du fournisseur décide de ce qui reste à payer : CFR / CIF = fret déjà payé ; DAP / DDU / DPU = livré, rien
 * à ajouter hors douane ; DDP = tout compris. Fournisseur de l'UE : ni droits ni antidumping, pas de fret maritime.
 */
export function landedCost(s: State, p: Product): LandedCost {
  const L = landedSettings(s);
  const pa = purchasePrice(s, p.id);
  const paEur = pa.price * fxRate(s, pa.currency);
  const sup = s.suppliers.find((x) => x.id === p.supplierId);
  const incoterm = (sup?.incoterm || 'FOB').toUpperCase();
  const origin = sup?.country ?? '';
  const eu = isEuCountry(origin);
  const notes: string[] = [];
  const cbmPiece = p.pcb > 0 && p.cbmCarton > 0 ? p.cbmCarton / p.pcb : 0;
  const usable = CONTAINER_CAPACITY[L.container] * (L.fill / 100);
  const delivered = ['DAP', 'DDU', 'DPU', 'DDP'].includes(incoterm);
  const freightPaid = delivered || ['CFR', 'CIF', 'CPT', 'CIP'].includes(incoterm);
  // Fret maritime : à notre charge seulement en EXW / FCA / FOB, et pas pour un fournisseur européen (livré par la route)
  let freight = usable > 0 && !freightPaid && !eu ? ((L.freight[L.container] * fxRate(s, L.freightCurrency)) / usable) * cbmPiece : 0;
  // Frais d'approche : port, transitaire, livraison — sauf marchandise livrée (DAP / DDU / DPU / DDP)
  let fees = usable > 0 && !delivered ? (L.fees / usable) * cbmPiece : 0;
  if (freightPaid) notes.push(`${incoterm} : fret payé par le fournisseur`);
  if (delivered) notes.push(`${incoterm} : livré à l'entrepôt, pas de frais d'approche`);
  if (eu) notes.push(`Origine UE (${origin}) : pas de droits de douane ni d'antidumping`);
  if (eu && !freightPaid) notes.push(`${incoterm} : transport routier depuis ${origin} à préciser (compté dans les frais d'approche)`);
  if (!Number.isFinite(freight)) freight = 0;
  if (!Number.isFinite(fees)) fees = 0;
  const customsValue = paEur + freight;
  const dutyPct = eu || incoterm === 'DDP' ? 0 : (p.customs?.duty ?? 0);
  const antidumpingPct = eu || incoterm === 'DDP' ? 0 : (p.customs?.antidumping ?? 0);
  if (incoterm === 'DDP' && !eu) notes.push('DDP : droits de douane payés par le fournisseur');
  const duty = (customsValue * dutyPct) / 100;
  const antidumping = (customsValue * antidumpingPct) / 100;
  return { pa: paEur, freight, fees, customsValue, duty, antidumping, total: paEur + freight + fees + duty + antidumping, cbmPiece, dutyPct, antidumpingPct, incoterm, eu, origin, notes };
}

export function lastPricePaid(s: State, productId: string, currency: Currency): { price: number; from?: string; date?: ISODate } {
  const fx = (c: Currency) => s.settings.fx[c] ?? 1;
  const withLine = s.proformas.filter((p) => p.lines.some((l) => l.productId === productId)).sort((a, b) => cmpDate(b.date, a.date));
  const pf = withLine.find((p) => p.status !== 'a_signer') ?? withLine[0];
  // 4 décimales : les petits articles se négocient au dixième de centime
  const round = (n: number) => Math.round(n * 10000) / 10000;
  if (pf) {
    const l = pf.lines.find((x) => x.productId === productId)!;
    return { price: round((l.price * fx(pf.currency ?? 'EUR')) / fx(currency)), from: pf.id, date: pf.date };
  }
  const p = s.products.find((x) => x.id === productId);
  return { price: round((p?.pa ?? 0) / fx(currency)) };
}

/** Prochain numéro de proforma (PF-AAAA-NNNN), hors reliquats */
/** Toutes les proformas, annulées comprises (la vue les range à part) */
/** Article présent sur une proforma ou une commande (hors proformas annulées) */
export function orderedProductIds(s: State): Set<string> {
  const ids = new Set<string>();
  for (const pf of s.proformas) if (!pf.cancelled) for (const l of pf.lines) ids.add(l.productId);
  return ids;
}

/**
 * Articles qui disparaissent avec la proforma supprimée : créés par elle (ou, pour les anciens, prix venu d'elle),
 * présents nulle part ailleurs (autre proforma, panier, offre de prix) et sans travail engagé (pack, stock, transit).
 */
export function productsLeftByDelete(s: State, pfId: string): Product[] {
  const pf = allPfs(s).find((x) => x.id === pfId);
  if (!pf) return [];
  const used = new Set<string>();
  for (const o of allPfs(s)) if (o.id !== pfId) for (const l of [...o.lines, ...(o.cancelledLines ?? [])]) used.add(l.productId);
  for (const c of s.carts ?? []) for (const l of c.lines) used.add(l.productId);
  for (const q of s.quotations) if (q.productId) used.add(q.productId);
  const onPf = new Set([...pf.lines, ...(pf.cancelledLines ?? [])].map((l) => l.productId));
  return s.products.filter((p) => {
    if (!onPf.has(p.id) || used.has(p.id)) return false;
    const mine = p.createdFrom ? p.createdFrom === pfId : p.paSupplier?.from === pfId && !p.developed;
    if (!mine) return false;
    const packWork = (p.pack.files?.length ?? 0) > 0 || Object.values(p.pack.validations).some((v) => v.state === 'done');
    const q = productQuantities(s, p.id);
    return !packWork && !q.stock && !q.inTransit;
  });
}

export const allPfs = (s: State): Proforma[] => (s.archived?.length ? [...s.proformas, ...s.archived] : s.proformas);
/** Fait partie d'une expédition partielle (proforma d'origine ou reliquat) : à gérer depuis l'expédition */
const inSplit = (s: State, pf: Proforma) => !!pf.split || allPfs(s).some((x) => x.split?.root === pf.id);
const shipped = (pf: Proforma) => pf.status === 'en_transit' || pf.status === 'arrive';
/** Annuler : l'équipe achats (pilote, Direction, acheteurs), tant que la marchandise n'est pas partie */
export const canCancelProforma = (s: State, u: User, pf: Proforma) => (can(u, 'proforma.edit') || can(u, 'proforma.sign')) && !shipped(pf) && !inSplit(s, pf);
/** Commande engagée : signée, bookée ou payée (acompte ou solde). Elle ne se supprime jamais : on l'annule, avec un motif */
export const pfEngaged = (pf: Proforma) => pf.status !== 'a_signer' || !!signedVersion(pf) || !!pf.booking?.answeredAt || !!pf.depositPaid || !!pf.balancePaid;
/** Supprimer définitivement : pilote et Direction seulement, et seulement une commande pas encore engagée */
export const canDeleteProforma = (s: State, u: User, pf: Proforma) => can(u, 'proforma.sign') && !shipped(pf) && !inSplit(s, pf) && !pfEngaged(pf);
/** Annuler un produit : proforma pas encore signée par JONAS (aucune version signée, quel que soit son statut), pas bookée ni partie, équipe achats */
export const canCancelLines = (u: User | undefined, pf: Proforma) =>
  !!u && (can(u, 'proforma.edit') || can(u, 'proforma.sign')) && !pf.cancelled && !signedVersion(pf) && ['a_signer', 'en_dev', 'en_production'].includes(pf.status) && !pf.split && !pf.booking;
/**
 * Modifier prix / quantités de la commande : équipe achats, tant que la commande n'est pas signée.
 * Après la signature : avenant (requestLineChange côté JONAS : avant, après, motif), accepté par le fournisseur.
 * Seule exception : marchandise partie, correction de la réalité expédiée par une personne qui a le droit « corriger » (journal).
 */
export const canEditLines = (u: User | undefined, pf: Proforma) =>
  !!u &&
  (can(u, 'proforma.edit') || can(u, 'proforma.sign') || can(u, 'logistics.correct')) &&
  !pf.cancelled &&
  (!pfLocked(pf) || (shipped(pf) && can(u, 'logistics.correct'))) &&
  (!shipped(pf) || can(u, 'logistics.correct')) &&
  !pf.split;
/** Proposer un avenant sur une commande signée (équipe achats, marchandise pas partie) */
export const canProposeAmendment = (u: User | undefined, pf: Proforma) =>
  !!u && !isSupplier(u) && !isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign')) && !pf.cancelled && pfLocked(pf) && !shipped(pf) && !pf.split;
/** Vente FOB : documents du client (proforma signée, acompte) visibles par l'équipe JONAS habilitée (achats, Direction, finance) */
export const canSeeFob = (u: User | undefined) => !!u && !isSupplier(u) && !isForwarder(u) && (can(u, 'proforma.edit') || can(u, 'proforma.sign') || can(u, 'finance.view'));
/** Pourquoi on ne peut pas annuler / supprimer (message affiché) */
export const cancelBlock = (s: State, pf: Proforma) =>
  shipped(pf) ? 'Marchandise partie : la proforma ne peut plus être annulée.' : inSplit(s, pf) ? 'Expédition partielle en cours : gérez-la depuis l’onglet Expéditions.' : '';

/** Retire les quantités de la proforma des conteneurs ; supprime les conteneurs prévisionnels restés vides */
function withoutAllocations(s: State, pfId: string): State {
  const containers = s.containers
    .map((c) => (c.allocations.some((x) => x.proformaId === pfId) ? { ...c, allocations: c.allocations.filter((x) => x.proformaId !== pfId), planValidated: false } : c))
    .filter((c) => c.allocations.length > 0 || !s.containers.find((o) => o.id === c.id)!.allocations.some((x) => x.proformaId === pfId) || !['a_booker', 'booking_demande'].includes(c.status));
  return { ...s, containers };
}

const viewCache = new WeakMap<State, State>();
/** Ce que voient les écrans : les proformas annulées sortent des listes et vont dans « archived » */
export function viewState(s: State): State {
  const hit = viewCache.get(s);
  if (hit) return hit;
  // Équipe sans « Voir la finance » : aucun prix dans ce qu'affichent les écrans (lib/prices, même règle que le serveur)
  const hidden = pricesHidden(currentUser(s));
  setPricesMasked(hidden);
  const r = hidden ? redactState(s) : s;
  const off = r.proformas.filter((p) => p.cancelled);
  const v = off.length ? { ...r, proformas: r.proformas.filter((p) => !p.cancelled), archived: off } : r;
  viewCache.set(s, v);
  return v;
}

/** Code court d'un fournisseur dans les numéros qu'il crée (il ne voit pas ceux des autres) : « TOPUNI » */
/** Code fournisseur des numéros créés depuis le portail : l'identifiant entier (unique), pas tronqué —
 * « ningbohome » et « ningbofutur » donnaient tous deux NINGBO et leurs numéros se télescopaient */
export const supplierCode = (supplierId: string) =>
  supplierId
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 16)
    .toUpperCase() || 'FOUR';

/** Numéro d'un nouveau conteneur prévisionnel ; depuis le portail, propre au fournisseur pour ne jamais en écraser un autre */
export function nextContainerId(s: State, supplierId: string, taken: string[] = []) {
  const ids = new Set([...s.containers.map((c) => c.id), ...taken]);
  if (isSupplier(currentUser(s))) {
    const base = `PLAN-${supplierCode(supplierId)}-`;
    let n = 1;
    while (ids.has(base + String(n).padStart(3, '0'))) n++;
    return base + String(n).padStart(3, '0');
  }
  let n = [...ids].reduce((m, id) => Math.max(m, Number(id.match(/^PLAN-(\d+)$/)?.[1] ?? 0)), 30) + 1;
  while (ids.has(`PLAN-${String(n).padStart(3, '0')}`)) n++;
  return `PLAN-${String(n).padStart(3, '0')}`;
}

/** N° de bon de commande : le suivant du plus grand existant (jamais réutilisé après une suppression) */
export function nextPoNumber(s: State) {
  const max = allPfs(s).reduce((m, p) => Math.max(m, Number(p.poNumber?.match(/^PO-JONAS-(\d+)$/)?.[1] ?? 0)), 27000 + s.proformas.length - 1);
  return `PO-JONAS-${max + 1}`;
}

/**
 * Prochain numéro de proforma. `known` : numéros déjà pris en base partagée (lus au moment d'enregistrer) — un navigateur
 * qui n'a pas reçu la dernière proforma d'un collègue ne doit jamais reprendre son numéro (sinon les deux se mélangent).
 */
export function nextProformaId(s: State, known: string[] = []) {
  const year = TODAY.slice(0, 4);
  const me0 = currentUser(s);
  const taken = [...allPfs(s).map((p) => p.id), ...known];
  if (isSupplier(me0) && me0.supplierId) {
    // Le fournisseur ne voit que ses proformas : numéro à son nom, jamais en conflit avec celles des autres
    const base = `PF-${year}-${supplierCode(me0.supplierId)}-`;
    const ids = new Set(taken);
    let n = 1;
    while (ids.has(base + String(n).padStart(2, '0'))) n++;
    return base + String(n).padStart(2, '0');
  }
  const max = taken.reduce((m, id) => {
    const x = id.match(/^PF-(\d{4})-(\d{4})$/);
    return x && x[1] === year ? Math.max(m, +x[2]) : m;
  }, 0);
  return `PF-${year}-${String(max + 1).padStart(4, '0')}`;
}
/**
 * Les 3 numéros d'une commande : proforma du fournisseur, commande fournisseur, commande TCI.
 * Saisis sur la proforma, sinon déduits : PI en tête de l'intitulé importé (« WY262045 · … »), n° TCI = n° à 10 chiffres.
 */
export function pfNumbers(p: Pick<Proforma, 'id' | 'title' | 'poNumber' | 'piNumber' | 'supplierOrder' | 'tciOrder'>): { pi: string; four: string; tci: string } {
  const head = p.title?.split(' · ')[0]?.trim() ?? '';
  const piGuess = /^(PI\s+)?[A-Z0-9][A-Z0-9\-/._]{3,24}$/i.test(head) && /\d/.test(head) ? head.replace(/^PI\s+/i, '') : '';
  const tciGuess = [p.id, p.poNumber].find((x) => /^\d{10}$/.test(x ?? '')) ?? '';
  return { pi: p.piNumber ?? piGuess, four: p.supplierOrder ?? (p.poNumber?.startsWith('PO-') ? p.poNumber : ''), tci: p.tciOrder ?? tciGuess };
}

/** Numéros à afficher en titre : celui du fournisseur (n° de sa proforma, sinon sa commande) en premier, puis le nôtre (commande TCI, sinon n° JONAS) */
export function pfTitleNumbers(p: Pick<Proforma, 'id' | 'title' | 'poNumber' | 'piNumber' | 'supplierOrder' | 'tciOrder'>): { supplier: string; ours: string } {
  const n = pfNumbers(p);
  return { supplier: n.pi || p.supplierOrder || '', ours: n.tci || p.id };
}

/**
 * Texte de recherche d'une proforma : n° JONAS, n° de proforma fournisseur, n° de commande fournisseur / TCI, intitulé,
 * fournisseur, produits (réf., désignation, réf. fournisseur, EAN) et conteneurs (n°, booking, nom) ; un champ par ligne
 */
export function proformaSearchText(s: Pick<State, 'suppliers' | 'products' | 'containers'>, pf: Proforma): string {
  const n = pfNumbers(pf);
  const sup = s.suppliers.find((x) => x.id === pf.supplierId);
  const prods = pf.lines.map((l) => s.products.find((p) => p.id === l.productId)).map((p) => (p ? `${p.ref} ${p.name} ${p.supplierRef ?? ''} ${p.ean ?? ''}` : ''));
  const ctns = s.containers.filter((c) => c.allocations.some((x) => x.proformaId === pf.id)).map((c) => `${c.number ?? ''} ${c.bookingNo ?? ''} ${c.label ?? ''}`);
  return [pf.id, pf.poNumber, pf.title, pf.piNumber, pf.supplierOrder, pf.tciOrder, n.pi, n.four, n.tci, sup?.name, sup?.shortName, ...prods, ...ctns].filter(Boolean).join('\n');
}

/** Reliquat : expédition créée par une expédition partielle (Exp. 2, 3…) */
export const isReliquat = (pf: Proforma) => !!pf.split && pf.split.part > 1;
/** Reliquats pas encore arrivés */
export const openReliquats = (s: State) => s.proformas.filter((p) => isReliquat(p) && p.status !== 'arrive');
/** Retard d'un reliquat : nouvelle date d'expédition − date prévue avant la séparation (jours) */
export const reliquatDelay = (pf: Proforma) => (pf.split?.etdInitial ? diffDays(pf.etd, pf.split.etdInitial) : 0);
/** « Exp. 2/3 » si la proforma part en plusieurs fois, sinon rien */
export function shipmentLabel(s: State, pf: Proforma) {
  const n = shipmentsOf(s, pf).length;
  return n > 1 ? `Exp. ${pf.split?.part ?? 1}/${n}` : '';
}

/**
 * Sépare une proforma : les quantités « maintenant » restent dans ce dossier, le reliquat devient
 * une nouvelle expédition (PF-…-n) avec sa date, son acompte et son solde au prorata.
 * Les quantités en trop dans les conteneurs pas encore partis sont retirées (elles repartiront avec le reliquat).
 */
function applySplit(s: State, pfId: string, me: string): State {
  const pf = s.proformas.find((x) => x.id === pfId)!;
  const r = pf.splitRequest!;
  const root = pf.split?.root ?? pf.id;
  const family = shipmentsOf(s, pf);
  const part = family.reduce((m, p) => Math.max(m, p.split?.part ?? 1), 1) + 1;
  const childId = `${root}-${part}`;
  const nowOf = (productId: string, qty: number) => r.lines.find((x) => x.productId === productId)?.qtyNow ?? qty;
  const nowLines = pf.lines.map((l) => ({ ...l, qty: nowOf(l.productId, l.qty), cbm: l.cbm !== undefined ? (l.cbm * nowOf(l.productId, l.qty)) / l.qty : undefined })).filter((l) => l.qty > 0);
  const laterLines = pf.lines
    .map((l) => ({ ...l, qty: l.qty - nowOf(l.productId, l.qty), cbm: l.cbm !== undefined ? (l.cbm * (l.qty - nowOf(l.productId, l.qty))) / l.qty : undefined }))
    .filter((l) => l.qty > 0);
  const amt = (lines: typeof pf.lines) => lines.reduce((t, l) => t + l.qty * l.price, 0);
  const share = amt(laterLines) / amt(pf.lines);
  const deposit = proformaTotals(s, pf).deposit;
  const round = (n: number) => Math.round(n * 100) / 100;
  const shift = diffDays(r.etdLater, pf.etd);
  const qtyNow = nowLines.reduce((t, l) => t + l.qty, 0);
  const qtyLater = laterLines.reduce((t, l) => t + l.qty, 0);
  const who = r.side === 'fournisseur' ? 'du fournisseur' : 'de JONAS';
  const child: Proforma = {
    ...pf,
    id: childId,
    lines: laterLines,
    status: pf.status === 'en_dev' ? 'en_dev' : 'en_production',
    etd: r.etdLater,
    eta: etaAfterEtd(pf, r.etdLater),
    balanceDue: addDays(pf.balanceDue, Math.max(0, shift)),
    depositAmount: round(deposit * share),
    balancePaid: false,
    booking: undefined,
    versions: undefined,
    splitRequest: undefined,
    split: { root, part, etdInitial: pf.etd, reason: r.reason },
    documents: pf.documents.filter((d) => d.startsWith('Conditions')),
    history: [{ date: TODAY, user: me, text: `Reliquat de ${pf.id} (${qtyLater} pcs), départ prévu ${r.etdLater} · demande ${who} : ${r.reason}` }],
  };
  const parent: Proforma = {
    ...pf,
    lines: nowLines,
    depositAmount: round(deposit * (1 - share)),
    splitRequest: undefined,
    split: { ...pf.split, root, part: pf.split?.part ?? 1 },
    history: [...pf.history, { date: TODAY, user: me, text: `Expédition partielle acceptée : ${qtyNow} pcs partent, reliquat ${qtyLater} pcs → ${childId} (${r.etdLater}) · ${r.reason}` }],
  };
  // Conteneurs pas encore partis : on retire ce qui dépasse les quantités « maintenant »
  const containers = s.containers.map((c) => ({ ...c, allocations: [...c.allocations] }));
  for (const l of nowLines.concat(laterLines.filter((x) => !nowLines.some((n) => n.productId === x.productId)).map((x) => ({ ...x, qty: 0 })))) {
    let excess = containers.reduce((t, c) => t + c.allocations.filter((x) => x.proformaId === pf.id && x.productId === l.productId).reduce((u, x) => u + x.qty, 0), 0) - l.qty;
    for (const c of [...containers].reverse()) {
      if (excess <= 0) break;
      if (['en_transit', 'arrive'].includes(c.status)) continue;
      c.allocations = c.allocations
        .map((x) => {
          if (excess <= 0 || x.proformaId !== pf.id || x.productId !== l.productId) return x;
          const cut = Math.min(excess, x.qty);
          excess -= cut;
          return { ...x, qty: x.qty - cut };
        })
        .filter((x) => x.qty > 0);
    }
  }
  const idx = s.proformas.findIndex((x) => x.id === pf.id);
  const proformas = [...s.proformas];
  proformas.splice(idx, 1, parent, child);
  return syncProformaStatuses({ ...s, proformas, containers });
}

/** Version de proforma déposée, en attente de signature */
export const pendingVersion = (pf: Proforma) => pf.versions?.find((v) => v.status === 'a_signer');
/**
 * Écarts entre les lignes de la commande et celles lues sur le fichier de la PI à signer (quantité, prix, produit en plus ou en moins).
 * Une PI dont les lignes diffèrent du fichier ne peut pas être signée : demander une v2 au fournisseur.
 */
export function piDiffs(pf: Proforma): { productId: string; fileQty?: number; filePrice?: number; qty?: number; price?: number }[] {
  const doc = pf.versions?.find((v) => v.status === 'a_signer');
  // Modification d'une commande déjà signée : les lignes du fichier remplaceront celles de la commande à la signature
  if (!doc?.lines?.length || pf.versions?.some((v) => v.status === 'signee')) return [];
  const out: { productId: string; fileQty?: number; filePrice?: number; qty?: number; price?: number }[] = [];
  const file = new Map(doc.lines.map((l) => [l.productId, l]));
  const app = new Map(pf.lines.map((l) => [l.productId, l]));
  for (const id of new Set([...file.keys(), ...app.keys()])) {
    const f = file.get(id);
    const a = app.get(id);
    if (!f || !a || f.qty !== a.qty || Math.abs(f.price - a.price) > 0.00001) out.push({ productId: id, fileQty: f?.qty, filePrice: f?.price, qty: a?.qty, price: a?.price });
  }
  return out;
}
/** Commande envoyée au fournisseur avec des articles sans m³/carton : la demande part dans le même e-mail (noté sur la commande) */
function cartonWithOrder(s: State, id: string, me: string): State {
  const pf = s.proformas.find((x) => x.id === id);
  const n = pf ? missingCarton(s, pf).length : 0;
  if (!n) return s;
  return mapPF(s, id, (x) => ({ ...x, cartonAsked: { at: nowStamp(), by: me, n, withOrder: true, seq: (x.cartonAsked?.seq ?? 0) + 1 } }));
}
/** Commande à suivre pour le volume : ni annulée ni arrivée */
export const cartonAlertOn = (pf: Proforma) => !pf.cancelled && pf.status !== 'arrive';
/**
 * Articles d'une commande sans m³/carton (CBM) : volume inconnu (souvent à la commande d'un nouveau produit).
 * Le m³/carton et les dimensions du carton sont à obtenir du fournisseur. Une seule fonction pour l'alerte, l'e-mail et le contrôle.
 */
export function missingCarton(s: State, pf: Proforma): Product[] {
  const out: Product[] = [];
  for (const l of pf.lines) {
    const p = s.products.find((x) => x.id === l.productId);
    if (p && !(p.cbmCarton > 0) && !out.includes(p)) out.push(p);
  }
  return out;
}

/** Contrôle avant la signature d'une proforma : bloquant (signature impossible, sauf forçage motivé de la Direction) ou à vérifier */
export interface SignCheck {
  code: 'diff' | 'price0' | 'qty0' | 'noId' | 'ean' | 'brand' | 'piNumber' | 'prov' | 'cbm';
  block: boolean;
  text: string;
  productIds?: string[];
}
/** Seule la Direction peut signer malgré un contrôle bloquant (motif obligatoire, noté au journal) */
export const canForceSign = (u: User | undefined) => u?.role === 'direction';
/**
 * Contrôles avant signature, une seule fonction pour l'écran de contrôle, le bouton « Signer » et la règle d'autorisation.
 * Lignes contrôlées : celles qui seront engagées (lignes du fichier pour une modification d'une commande signée).
 */
export function signChecks(s: State, pf: Proforma): SignCheck[] {
  const doc = pendingVersion(pf);
  const lines = signedVersion(pf) && doc?.lines?.length ? doc.lines : pf.lines;
  const prods = lines.map((l) => s.products.find((p) => p.id === l.productId)).filter((p): p is Product => !!p);
  const out: SignCheck[] = [];
  const diffs = piDiffs(pf);
  if (diffs.length) out.push({ code: 'diff', block: true, text: `${diffs.length} écart(s) entre les lignes et le fichier de la PI`, productIds: diffs.map((d) => d.productId) });
  const price0 = lines.filter((l) => !(l.price > 0));
  if (price0.length) out.push({ code: 'price0', block: true, text: `${price0.length} produit(s) à prix 0`, productIds: price0.map((l) => l.productId) });
  const qty0 = lines.filter((l) => !(l.qty > 0));
  if (qty0.length) out.push({ code: 'qty0', block: true, text: `${qty0.length} produit(s) à quantité 0`, productIds: qty0.map((l) => l.productId) });
  // EAN : celui de la fiche, ou celui lu sur le document et attribué à la signature ; réf. JONAS : pas provisoire (PROV-)
  const hasEan = (p: Product) => validEan(p.ean ?? '') || validEan(p.codesPending?.ean ?? '');
  const hasRef = (p: Product) => (!!p.ref && !/^PROV-/i.test(p.ref)) || !!p.codesPending?.ref;
  const noId = prods.filter((p) => !hasEan(p) && !hasRef(p));
  if (noId.length) out.push({ code: 'noId', block: true, text: `${noId.length} produit(s) sans réf. JONAS ni EAN`, productIds: noId.map((p) => p.id) });
  const noEan = prods.filter((p) => !hasEan(p) && hasRef(p));
  if (noEan.length) out.push({ code: 'ean', block: false, text: `${noEan.length} produit(s) sans EAN valide`, productIds: noEan.map((p) => p.id) });
  const noBrand = prods.filter((p) => !p.brandId);
  if (noBrand.length) out.push({ code: 'brand', block: false, text: `${noBrand.length} produit(s) sans marque`, productIds: noBrand.map((p) => p.id) });
  if (!pf.piNumber?.trim()) out.push({ code: 'piNumber', block: false, text: 'N° de PI du fournisseur non renseigné' });
  const prov = prods.filter((p) => !hasRef(p) && hasEan(p));
  if (prov.length) out.push({ code: 'prov', block: false, text: `${prov.length} produit(s) avec une référence provisoire (pas de réf. JONAS)`, productIds: prov.map((p) => p.id) });
  // Volume inconnu : n'empêche pas de signer, à obtenir du fournisseur avant le chargement
  const noCbm = prods.filter((p, i) => !(p.cbmCarton > 0) && prods.indexOf(p) === i);
  if (noCbm.length) out.push({ code: 'cbm', block: false, text: `${noCbm.length} produit(s) sans m³/carton (CBM et dimensions carton à obtenir du fournisseur)`, productIds: noCbm.map((p) => p.id) });
  return out;
}
/** Version signée en vigueur */
export const signedVersion = (pf: Proforma) => pf.versions?.find((v) => v.status === 'signee');
/**
 * Commande verrouillée (prix et quantités) : signée dans l'application, ou confirmée hors application (statut au-delà de
 * « À signer », ex. commandes importées). Un changement passe alors par un avenant ou une demande de modification.
 */
export const pfLocked = (pf: Proforma) => !!signedVersion(pf) || pf.status !== 'a_signer';
/** Demande de modification en attente (nouvelle version d'une proforma déjà signée) */
export const pendingRevision = (pf: Proforma) => (signedVersion(pf) ? pendingVersion(pf) : undefined);

/** Demande de booking envoyée, booking pas encore effectué */
export const bookingOpen = (pf: Proforma) => !!pf.booking && !pf.booking.answeredAt;
/** Étape du booking : chez le fournisseur (à prendre en compte), chez le transitaire (proposition à faire),
 * en validation (proposition à accepter par le fournisseur et JONAS), ou booké */
export const bookingStage = (pf: Proforma): 'fournisseur' | 'transitaire' | 'validation' | 'booke' | undefined =>
  !pf.booking ? undefined : pf.booking.answeredAt ? 'booke' : pf.booking.proposal ? 'validation' : pf.booking.ackAt ? 'transitaire' : 'fournisseur';
/** Délai demandé par le transitaire entre la marchandise prête et le chargement */
export const SHORT_NOTICE_DAYS = 21;
/** Marchandise prête à moins de 21 jours, pas encore validée par JONAS */
export const shortNoticePending = (pf: Proforma) => !!pf.booking?.shortNotice && !pf.booking.shortNotice.approvedAt;
/** Côté JONAS : qui peut demander, accepter ou refuser un booking (logistique, acheteurs, pilote) */
export const canAskBooking = (u: User) => can(u, 'logistics.booking') || can(u, 'logistics.plan');
/** Transitaire habituel du fournisseur (celui de ses derniers conteneurs) */
export const defaultForwarder = (s: State, supplierId: string): Forwarder => [...s.containers].reverse().find((c) => c.supplierId === supplierId && c.forwarder)?.forwarder ?? 'Logfret';
/** Proforma signée, pas encore partie, sans demande en cours ni réponse */
export const canRequestBooking = (pf: Proforma) => !pf.booking && ['en_dev', 'en_production'].includes(pf.status);
/** Containers d'une proforma (au moins une ligne chargée) */
export const pfContainers = (s: State, pfId: string) => s.containers.filter((c) => c.allocations.some((x) => x.proformaId === pfId));

function applyAction(s: State, a: Action): State {
  if (!isAllowed(s, a)) {
    console.warn(`Action refusée pour ${currentUser(s).name} : ${a.type}`);
    return s;
  }
  return applyTrusted(s, a);
}

/** Effet d'une action déjà autorisée (ex. ligne modifiée par l'acceptation d'un avenant ou d'une demande de modification) */
function applyTrusted(s: State, a: Action): State {
  const me = currentUser(s).name;
  switch (a.type) {
    case 'reset':
      return { ...initialState(), currentUserId: s.currentUserId };
    case 'login':
      return { ...s, currentUserId: a.userId };
    case 'logPassword':
      // login : identifiant réel de connexion (peut différer de l'e-mail affiché)
      return { ...s, users: s.users.map((x) => (x.id === a.userId ? { ...x, accessAt: nowStamp(), ...(a.login ? { login: a.login.trim().toLowerCase() } : {}) } : x)) };
    case 'addUser':
      return { ...s, users: [...s.users, { ...a.user, name: a.user.name.trim(), email: a.user.email.trim().toLowerCase(), title: a.user.title.trim(), active: true }] };
    case 'setUserRole':
      return {
        ...s,
        users: s.users.map((u) => (u.id === a.userId ? { ...u, role: a.role, validationStep: a.validationStep === null ? undefined : (a.validationStep ?? u.validationStep) } : u)),
      };
    case 'setTempRole':
      return {
        ...s,
        users: s.users.map((u) => (u.id === a.userId ? { ...u, tempRole: a.role && a.until ? { role: a.role, until: a.until, by: me, at: nowStamp() } : undefined } : u)),
      };
    case 'setPortalAccess': {
      const sup = s.suppliers.find((x) => x.id === a.supplierId)!;
      const info = { name: a.name.trim(), email: a.email?.trim() || '', login: a.login, accessAt: nowStamp() };
      if (a.userId) return { ...s, users: s.users.map((x) => (x.id === a.userId ? { ...x, ...info, email: info.email || x.email, active: true } : x)) };
      const id = portalUserId(s, a.supplierId);
      return { ...s, users: [...s.users, { id, ...info, role: 'fournisseur', title: `Contact · ${sup.shortName || sup.name}`, supplierId: a.supplierId, active: true }] };
    }
    case 'toggleUser':
      if (a.userId === s.currentUserId) return s;
      return { ...s, users: s.users.map((u) => (u.id === a.userId ? { ...u, active: !u.active } : u)) };
    case 'requestPlan':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        planRequested: true,
        dateHistory: [...c.dateHistory, hist(me, 'Plan de chargement demandé au fournisseur')],
      }));
    case 'proposePlan':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        planProposed: true,
        planRequested: false,
        planEdited: false,
        dateHistory: [...c.dateHistory, hist(me, 'Plan de chargement modifié par le fournisseur')],
      }));
    case 'acceptPlan':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        planValidated: true,
        planRequested: false,
        planProposed: false,
        planValidatedBy: 'fournisseur',
        planEdited: false,
        dateHistory: [...c.dateHistory, hist(me, 'Plan de chargement validé tel quel par le fournisseur')],
      }));
    case 'proposeLoadingDate':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        loading: { date: a.date, status: 'proposed', proposedAt: nowStamp(), proposedBy: me },
        dateHistory: [...c.dateHistory, hist(me, `Date de chargement proposée au fournisseur : ${a.date}`)],
      }));
    case 'setLoadingDate':
      return mapC(s, a.containerId, (c) =>
        departAfterLoading(
          {
            ...c,
            loading: { date: a.date, status: 'validated', proposedAt: nowStamp(), proposedBy: me, validatedAt: nowStamp() },
            dateHistory: [...c.dateHistory, hist(me, c.loading?.date ? `Date de chargement modifiée : ${c.loading.date} → ${a.date}` : `Date de chargement fixée : ${a.date}`)],
          },
          me,
        ),
      );
    case 'answerLoadingDate':
      return mapC(s, a.containerId, (c) => {
        const changed = a.date !== c.loading!.date;
        // Date changée par le fournisseur, à moins de 21 jours : JONAS doit la valider avant toute demande de booking
        if (changed && a.date < addDays(TODAY, 21))
          return {
            ...c,
            loading: { ...c.loading!, date: a.date, status: 'supplier', initialDate: c.loading!.date },
            dateHistory: [...c.dateHistory, hist(me, `Date de chargement proposée par le fournisseur à moins de 21 jours : ${c.loading!.date} → ${a.date} (à valider par JONAS)`)],
          };
        return departAfterLoading(
          {
            ...c,
            loading: { ...c.loading!, date: a.date, status: 'validated', validatedAt: nowStamp(), initialDate: changed ? c.loading!.date : undefined },
            dateHistory: [
              ...c.dateHistory,
              hist(me, changed ? `Date de chargement changée par le fournisseur : ${c.loading!.date} → ${a.date}` : `Date de chargement validée par le fournisseur : ${a.date}`),
            ],
          },
          me,
        );
      });
    case 'setMarketingAdvice':
      // Nouveau conseil : les images de chaque coloris sont à créer (automatiquement) si le produit a une photo
      return mapP(s, a.productId, (p) => ({ ...p, marketing: { ...a.advice, ...(p.photo && a.advice.colorways.length ? { images: 'pending' as const } : {}) } }));
    case 'setAssortment':
      return mapP(s, a.productId, (p) => {
        const items = a.items.map((i) => ({ ...i, name: i.name.trim() }));
        if (items.length) return { ...p, assortment: items };
        const { assortment: _old, ...rest } = p;
        void _old;
        return rest;
      });
    case 'setColorwayImages':
      return mapP(s, a.productId, (p) => {
        // Conseil remplacé entre-temps : résultat ignoré
        if (!p.marketing || p.marketing.at !== a.at) return p;
        if (a.status === 'running') return { ...p, marketing: { ...p.marketing, images: 'running', imagesAt: new Date().toISOString(), imagesTries: (p.marketing.imagesTries ?? 0) + 1 } };
        // Service pas configuré : remise en attente, l'essai n'est pas compté
        if (a.status === 'pending') return { ...p, marketing: { ...p.marketing, images: 'pending', imagesTries: Math.max(0, (p.marketing.imagesTries ?? 1) - 1) } };
        // Échec : nouvel essai plus tard, sauf après le 3e (arrêt définitif)
        if (a.status === 'failed') return { ...p, marketing: { ...p.marketing, images: (p.marketing.imagesTries ?? 1) >= COLORWAY_MAX_TRIES ? 'failed' : 'pending' } };
        const colorways = p.marketing.colorways.map((c, i) => (a.images[i] ? { ...c, image: a.images[i]! } : c));
        return { ...p, marketing: { ...p.marketing, colorways, images: a.status, ...(a.demo ? { imagesDemo: true } : {}) } };
      });
    case 'setLabelAdvice':
      return mapP(s, a.productId, (p) => ({ ...p, labelAdvice: a.advice }));
    case 'setAiResearch':
      return mapP(s, a.productId, (p) => {
        // Douane du prix de revient : complétée seulement là où rien n'est saisi (une saisie JONAS n'est jamais écrasée)
        const r = a.research;
        const c = { ...p.customs };
        if (!c.hs && r.hs) c.hs = r.hs;
        if (c.duty === undefined && Number.isFinite(r.dutyFr) && r.dutyFr >= 0 && r.dutyFr <= 500) c.duty = r.dutyFr;
        if (c.antidumping === undefined && r.antidumping > 0 && r.antidumping <= 500) c.antidumping = r.antidumping;
        // Classification proposée : appliquée d'office quand la fiche n'est pas encore classée (famille vide)
        const cl = r.classification;
        const classify =
          cl && cl.rayon && cl.famille && !p.famille ? { rayon: cl.rayon, famille: cl.famille, sousFamille: cl.sousFamille || undefined, sousSousFamille: cl.sousSousFamille || undefined } : {};
        return { ...p, ...classify, aiResearch: r, customs: Object.keys(c).length ? c : undefined };
      });
    case 'setPackCheck':
      return mapP(s, a.productId, (p) => ({ ...p, packCheck: a.check }));
    case 'sendProductMessage': {
      const side = isSupplier(currentUser(s)) ? 'fournisseur' : 'jonas';
      return mapP(s, a.productId, (p) => ({
        ...p,
        chat: [...(p.chat ?? []), { ...a.message, side, by: currentUser(s).name, text: a.message.text.trim().slice(0, 4000) }],
        // L'auteur a lu tout le fil
        chatRead: { ...(p.chatRead ?? {}), [side]: a.message.at },
      }));
    }
    case 'translateChat':
      return mapP(s, a.productId, (p) => ({
        ...p,
        chat: (p.chat ?? []).map((m) => {
          const its = a.items.filter((i) => i.id === m.id && i.text.trim());
          return its.length ? { ...m, tr: { ...(m.tr ?? {}), ...Object.fromEntries(its.map((i) => [i.lang, i.text.trim().slice(0, 6000)])) } } : m;
        }),
      }));
    case 'readProductChat': {
      const side = isSupplier(currentUser(s)) ? 'fournisseur' : 'jonas';
      return mapP(s, a.productId, (p) => ((p.chatRead?.[side] ?? '') >= a.at ? p : { ...p, chatRead: { ...(p.chatRead ?? {}), [side]: a.at } }));
    }
    case 'setContainerNumber':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        number: a.number,
        seal: a.seal?.trim() ? a.seal.trim().toUpperCase() : c.seal,
        dateHistory: [...c.dateHistory, hist(me, `N° de conteneur : ${a.number}${a.seal?.trim() ? ` · plomb ${a.seal.trim().toUpperCase()}` : ''}`)],
      }));
    case 'setBookingNo': {
      const no = a.bookingNo.trim().toUpperCase();
      return mapC(s, a.containerId, (c) =>
        c.bookingNo === no ? c : { ...c, bookingNo: no, dateHistory: [...c.dateHistory, hist(me, `N° de booking : ${no}${c.bookingNo ? ` (avant : ${c.bookingNo})` : ''}`)] },
      );
    }
    case 'addContainerDoc':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        documents: c.documents.includes(a.doc) ? c.documents : [...c.documents, a.doc],
        docFiles: a.file ? { ...(c.docFiles ?? {}), [a.doc]: { ...a.file, at: nowStamp(), by: me } } : c.docFiles,
        dateHistory: [...c.dateHistory, hist(me, `Document déposé : ${a.doc}${a.file ? ` (${a.file.name})` : ''}`)],
      }));
    case 'attachProformaSource':
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        sourceFiles: [...(pf.sourceFiles ?? []), { ...a.file, at: nowStamp(), by: me }],
        history: [...pf.history, hist(me, `Proforma du fournisseur jointe (fichier source) : ${a.file.name}`)],
      }));
    case 'renameProforma':
      return mapPF(s, a.id, (pf) => {
        const title = a.title.trim();
        return { ...pf, title, history: [...pf.history, hist(me, `Intitulé modifié : « ${pf.title ?? '—'} » → « ${title} »`)] };
      });
    case 'validateAutoCreation':
      return mapPF(s, a.id, (pf) => {
        const title = withoutAutoMark(pf.title ?? '') || undefined;
        return {
          ...pf,
          title,
          autoValidated: { at: nowStamp(), by: me },
          history: [...pf.history, hist(me, `Création auto validée : intitulé « ${pf.title} » → « ${title ?? '—'} »`)],
        };
      });
    case 'setProformaNumbers':
      return mapPF(s, a.id, (pf) => {
        const clean = (v?: string) => v?.trim() || undefined;
        const next = { ...pf, piNumber: clean(a.piNumber), supplierOrder: clean(a.supplierOrder), tciOrder: clean(a.tciOrder) };
        const n = pfNumbers(next);
        return { ...next, history: [...pf.history, hist(me, `N° : proforma ${n.pi || '—'} · commande fournisseur ${n.four || '—'} · commande TCI ${n.tci || '—'}`)] };
      });
    case 'createProforma': {
      const u = currentUser(s);
      const bySupplier = isSupplier(u);
      const terms = supplierTerms(s, a.supplierId);
      // Commande JONAS (sans proforma du fournisseur) : quantités arrondies au colis supérieur
      const mat = materializeLines(s, a.supplierId, bySupplier || a.file ? a.lines : roundLinesToCarton(s, a.lines), a.etd, fxRate(s, terms.currency), terms.currency, a.id);
      const pf: Proforma = {
        id: a.id,
        supplierId: a.supplierId,
        currency: terms.currency,
        title: a.title.trim(),
        poNumber: nextPoNumber(s),
        ...(a.piNumber?.trim() ? { piNumber: a.piNumber.trim() } : {}),
        ...(a.supplierOrder?.trim() ? { supplierOrder: a.supplierOrder.trim() } : {}),
        date: TODAY,
        status: 'a_signer',
        etd: a.etd,
        eta: a.eta || etaFromEtd(a.etd),
        lines: mat.lines,
        depositPct: terms.depositPct,
        depositPaid: false,
        balancePaid: false,
        balanceDue: addDays(a.etd, terms.balanceDays),
        balanceDays: terms.balanceDays,
        documents: ['Conditions d’achat.pdf'],
        order: bySupplier
          ? undefined
          : { at: nowStamp(), by: me, source: a.order?.source ?? 'saisie', file: a.order?.file, ...(a.order?.draft ? { draft: true } : { requestedAt: nowStamp(), requestedBy: me }) },
        versions: a.file
          ? [{ version: 1, fileId: a.file.fileId, name: a.file.name, size: a.file.size, type: a.file.mime, uploadedAt: nowStamp(), uploadedBy: me, status: 'a_signer', lines: mat.lines }]
          : undefined,
        history: [
          {
            date: TODAY,
            user: me,
            text: bySupplier
              ? 'Proforma créée et déposée par le fournisseur'
              : a.order?.draft
                ? `Commande en brouillon (${a.order?.source === 'excel' ? 'import Excel' : a.order?.source === 'bc' ? 'bon de commande' : a.order?.source === 'ia' ? 'assistant IA' : a.order?.source === 'panier' ? 'panier' : 'articles saisis'}) : à travailler avant de demander la proforma`
                : `Commande JONAS passée (${a.order?.source === 'excel' ? 'import Excel' : a.order?.source === 'bc' ? 'bon de commande' : a.order?.source === 'ia' ? 'assistant IA' : 'articles saisis'}) : en attente de la proforma du fournisseur`,
          },
          ...(mat.created.length ? [{ date: TODAY, user: me, text: `${mat.created.length} produit(s) créé(s) depuis la proforma : ${mat.created.map((p) => p.ref).join(', ')}` }] : []),
        ],
      };
      const made = { ...s, products: withMaterialized(s.products, mat), proformas: [...s.proformas, pf] };
      return pf.order && !pf.order.draft ? cartonWithOrder(made, pf.id, me) : made;
    }
    case 'requestProforma':
      return cartonWithOrder(
        mapPF(s, a.id, (pf) => ({
          ...pf,
          order: { ...pf.order!, draft: undefined, requestedAt: nowStamp(), requestedBy: me },
          history: [...pf.history, hist(me, 'Commande validée : bon de commande envoyé, proforma demandée au fournisseur')],
        })),
        a.id,
        me,
      );
    case 'cancelOrder': {
      // Ses quantités sortent aussi des conteneurs prévisionnels (sinon : conteneurs orphelins, pages en erreur)
      const next = withoutAllocations(s, a.id);
      return { ...next, proformas: next.proformas.filter((p) => p.id !== a.id) };
    }
    case 'cancelProforma': {
      const next = withoutAllocations(s, a.id);
      return mapPF(next, a.id, (pf) => ({ ...pf, cancelled: { at: nowStamp(), by: me, reason: a.reason.trim() }, history: [...pf.history, hist(me, `Proforma annulée : ${a.reason.trim()}`)] }));
    }
    case 'restoreProforma':
      return mapPF(s, a.id, (pf) => ({ ...pf, cancelled: undefined, history: [...pf.history, hist(me, 'Proforma rétablie')] }));
    case 'cancelLine': {
      const ref = s.products.find((p) => p.id === a.productId)?.ref ?? a.productId;
      const reason = a.reason?.trim() || undefined;
      // Ses quantités sortent des conteneurs prévisionnels
      const containers = s.containers.map((c) =>
        c.allocations.some((x) => x.proformaId === a.id && x.productId === a.productId)
          ? { ...c, allocations: c.allocations.filter((x) => !(x.proformaId === a.id && x.productId === a.productId)), planValidated: false }
          : c,
      );
      return mapPF({ ...s, containers }, a.id, (pf) => {
        const line = pf.lines.find((l) => l.productId === a.productId)!;
        return {
          ...pf,
          lines: pf.lines.filter((l) => l.productId !== a.productId),
          cancelledLines: [...(pf.cancelledLines ?? []).filter((l) => l.productId !== a.productId), { ...line, at: nowStamp(), by: me, reason }],
          history: [...pf.history, hist(me, `Produit ${ref} annulé (${line.qty} pcs)${reason ? ` : ${reason}` : ''}`)],
        };
      });
    }
    case 'setProformaLine': {
      const prod = s.products.find((p) => p.id === a.productId);
      const ref = prod?.ref ?? a.productId;
      const pf0 = s.proformas.find((x) => x.id === a.id)!;
      const line0 = pf0.lines.find((l) => l.productId === a.productId)!;
      // Quantité commandée : arrondie au colis supérieur
      const qty = a.qty === undefined ? line0.qty : roundToCarton(a.qty, prod?.pcb);
      const price = a.price === undefined ? line0.price : Math.round(a.price * 10000) / 10000;
      if (qty === line0.qty && price === line0.price) return s;
      // Quantité baissée : les conteneurs prévisionnels ne gardent pas plus que la commande (retrait sur les derniers)
      let left = qty;
      const containers = s.containers.map((c) => {
        const al = c.allocations.find((x) => x.proformaId === a.id && x.productId === a.productId);
        if (!al) return c;
        const keep = Math.min(al.qty, left);
        left -= keep;
        if (keep === al.qty) return c;
        const allocations = keep > 0 ? c.allocations.map((x) => (x === al ? { ...x, qty: keep } : x)) : c.allocations.filter((x) => x !== al);
        return { ...c, allocations, planValidated: false };
      });
      const what = [qty !== line0.qty ? `qté ${line0.qty} → ${qty} pcs` : '', price !== line0.price ? `PA ${line0.price} → ${price} ${pf0.currency ?? ''}`.trim() : ''].filter(Boolean).join(', ');
      return mapPF({ ...s, containers }, a.id, (pf) => ({
        ...pf,
        // CBM déclaré de la ligne : suit la quantité
        lines: pf.lines.map((l) => (l.productId === a.productId ? { ...l, qty, price, ...(l.cbm ? { cbm: Math.round(((l.cbm * qty) / line0.qty) * 100) / 100 } : {}) } : l)),
        // Acompte pas encore payé : recalculé au % sur le nouveau montant (un montant négocié ne vaut plus)
        ...(pf.depositPaid ? {} : { depositAmount: undefined }),
        history: [...pf.history, hist(me, `Produit ${ref} modifié : ${what}${pfLocked(pf) ? ' (commande signée : avenant / demande de modification acceptée)' : ''}`)],
      }));
    }
    case 'addProformaLines': {
      const pf0 = s.proformas.find((x) => x.id === a.id)!;
      const cur = pf0.currency ?? supplierTerms(s, pf0.supplierId).currency;
      // Produits ajoutés par JONAS : quantités arrondies au colis supérieur
      const mat = materializeLines(s, pf0.supplierId, roundLinesToCarton(s, a.lines), pf0.etd, fxRate(s, cur), cur, pf0.id);
      const next = { ...s, products: withMaterialized(s.products, mat) };
      const refOf = (id: string) => next.products.find((p) => p.id === id)?.ref ?? id;
      return mapPF(next, a.id, (pf) => {
        // Produit déjà sur la proforma : quantité ajoutée, prix mis à jour ; produit annulé : il revient
        const lines = pf.lines.map((l) => ({ ...l }));
        for (const nl of mat.lines) {
          const ex = lines.find((l) => l.productId === nl.productId);
          if (ex) Object.assign(ex, { qty: ex.qty + nl.qty, price: nl.price });
          else lines.push(nl);
        }
        const added = mat.lines.map((l) => `${refOf(l.productId)} (${l.qty} pcs)`).join(', ');
        return {
          ...pf,
          lines,
          cancelledLines: pf.cancelledLines?.filter((c) => !mat.lines.some((l) => l.productId === c.productId)),
          history: [
            ...pf.history,
            hist(me, `Produit(s) ajouté(s) : ${added}`),
            ...(mat.created.length ? [hist(me, `${mat.created.length} produit(s) créé(s) : ${mat.created.map((p) => p.ref).join(', ')}`)] : []),
          ],
        };
      });
    }
    case 'restoreLine': {
      const ref = s.products.find((p) => p.id === a.productId)?.ref ?? a.productId;
      return mapPF(s, a.id, (pf) => {
        const c = pf.cancelledLines!.find((l) => l.productId === a.productId)!;
        const { at: _at, by: _by, reason: _r, ...line } = c;
        void _at;
        void _by;
        void _r;
        const rest = pf.cancelledLines!.filter((l) => l.productId !== a.productId);
        return {
          ...pf,
          lines: [...pf.lines, line],
          cancelledLines: rest.length ? rest : undefined,
          history: [...pf.history, hist(me, `Produit ${ref} rétabli`)],
        };
      });
    }
    case 'deleteProforma': {
      const next = withoutAllocations(s, a.id);
      // Articles créés par cette proforma et commandés nulle part ailleurs : retirés avec elle (pas de doublons à la réimportation)
      const gone = new Set(productsLeftByDelete(s, a.id).map((p) => p.id));
      return {
        ...next,
        proformas: next.proformas.filter((p) => p.id !== a.id),
        ...(next.archived ? { archived: next.archived.filter((p) => p.id !== a.id) } : {}),
        products: gone.size ? next.products.filter((p) => !gone.has(p.id)) : next.products,
      };
    }
    case 'logSupplierMail': {
      // Trace de l'e-mail : historique de la proforma (le journal reçoit la même ligne)
      if (!a.proformaId) return { ...s };
      const what = a.demo ? `E-mail préparé (démo, non envoyé) : « ${a.subject} »` : a.ok ? `E-mail envoyé à ${a.to.join(', ')} : « ${a.subject} »` : `E-mail NON envoyé : « ${a.subject} »`;
      return mapPF(s, a.proformaId, (pf) => ({ ...pf, history: [...pf.history, hist('JONAS BUYING', what)] }));
    }
    case 'setSupplierLogo':
      return {
        ...s,
        suppliers: s.suppliers.map((x) => {
          if (x.id !== a.supplierId) return x;
          const { logo: _old, ...rest } = x;
          void _old;
          return a.logo ? { ...rest, logo: a.logo } : rest;
        }),
      };
    case 'setCartQty': {
      const p = s.products.find((x) => x.id === a.productId)!;
      const id = cartId(p.supplierId);
      const carts = s.carts ?? [];
      const cur = carts.find((c) => c.id === id);
      const qty = Math.max(0, Math.round(a.qty));
      const at = nowStamp();
      const lines = (cur?.lines ?? []).filter((l) => l.productId !== p.id);
      if (qty > 0) {
        const old = cur?.lines.find((l) => l.productId === p.id);
        const line = { productId: p.id, qty, at: old?.at ?? at, by: old?.by ?? me };
        const k = cur?.lines.findIndex((l) => l.productId === p.id) ?? -1;
        if (k >= 0) lines.splice(k, 0, line);
        else lines.push(line);
      }
      const rest = carts.filter((c) => c.id !== id);
      if (!lines.length) return cur ? { ...s, carts: rest } : s;
      const cart: SupplierCart = { id, kind: 'cart', sup: p.supplierId, lines, updatedAt: at, updatedBy: me };
      return { ...s, carts: cur ? carts.map((c) => (c.id === id ? cart : c)) : [...carts, cart] };
    }
    case 'clearCart': {
      const carts = s.carts ?? [];
      const rest = carts.filter((c) => c.id !== cartId(a.supplierId));
      return rest.length === carts.length ? s : { ...s, carts: rest };
    }
    case 'requestQuotes':
      return { ...s, quotations: [...a.quotations, ...s.quotations] };
    case 'quotesMailed': {
      const ids = new Set(a.ids);
      return { ...s, quotations: s.quotations.map((q) => (ids.has(q.id) ? { ...q, mailPending: undefined } : q)) };
    }
    case 'submitOffer':
      return { ...s, quotations: [a.quotation, ...s.quotations] };
    case 'answerQuote':
      return mapQ(s, a.id, (q) => ({
        ...q,
        price: a.price,
        status: 'en_attente',
        answeredAt: new Date().toISOString(),
        rounds: [...(q.rounds ?? []), round('fournisseur', a.price, me, a.note)],
        ...(a.photos?.length ? { photos: [...q.photos, ...a.photos].slice(0, 10) } : {}),
        ...(a.note?.trim() ? { note: [q.note, a.note.trim()].filter(Boolean).join('\n') } : {}),
      }));
    case 'counterQuote':
      return mapQ(s, a.id, (q) => {
        // Premier prix du fournisseur gardé dans l'historique (offre spontanée, ou prix saisi avant l'historique)
        const first: QuoteRound[] = !q.rounds?.length && q.price ? [{ by: 'fournisseur', price: q.price, at: q.answeredAt ?? q.createdAt, who: byId(s.suppliers, q.supplierId).shortName }] : [];
        return { ...q, status: 'negociation', rounds: [...first, ...(q.rounds ?? []), round('jonas', a.price, me, a.note)] };
      });
    case 'acceptCounter':
      return mapQ(s, a.id, (q) => {
        const price = lastCounter(q)!.price;
        return { ...q, price, status: 'en_attente', answeredAt: new Date().toISOString(), rounds: [...(q.rounds ?? []), { ...round('fournisseur', price, me), agreed: true }] };
      });
    case 'acceptQuote': {
      const q = s.quotations.find((x) => x.id === a.id)!;
      const src = sameSupplierSource(s, q);
      if (src) {
        // Produit déjà au catalogue chez ce fournisseur : nouveau prix d'achat (devise du fournisseur)
        const fx = s.settings.fx[q.currency] ?? 1;
        const next = mapP(s, src.id, (p) => ({ ...p, paSupplier: { price: q.price!, currency: q.currency }, pa: Math.round(q.price! * fx * 100) / 100 }));
        return mapQ(next, a.id, (x) => ({ ...x, status: 'acceptee', decidedAt: new Date().toISOString(), decidedBy: me, productId: src.id }));
      }
      const p = productFromQuotation(s, q, a.ref, a.ean, a.qty, a.pcb);
      const next = mapQ(s, a.id, (x) => ({ ...x, status: 'acceptee', decidedAt: new Date().toISOString(), decidedBy: me, productId: p.id }));
      return { ...next, products: [...next.products, p] };
    }
    case 'duplicateProduct': {
      const src = s.products.find((x) => x.id === a.id)!;
      return { ...s, products: [...s.products, duplicatedProduct(src, a.ref.trim(), a.ean, a.name)] };
    }
    case 'refuseQuote': {
      const side = isSupplier(currentUser(s)) ? 'fournisseur' : 'jonas';
      return mapQ(s, a.id, (q) => ({ ...q, status: 'refusee', decidedAt: new Date().toISOString(), decidedBy: me, refusedBy: side, ...(a.reason?.trim() ? { reason: a.reason.trim() } : {}) }));
    }
    case 'deleteQuote':
      return { ...s, quotations: s.quotations.filter((q) => q.id !== a.id) };
    case 'setSupplierTerms':
      return { ...s, suppliers: s.suppliers.map((x) => (x.id === a.supplierId ? { ...x, terms: a.terms } : x)) };
    case 'addSupplier':
      return { ...s, suppliers: [...s.suppliers, a.supplier] };
    case 'updateSupplier':
      return { ...s, suppliers: s.suppliers.map((x) => (x.id === a.supplier.id ? { ...a.supplier, id: x.id } : x)) };
    case 'setSupplierProfile':
      return {
        ...s,
        suppliers: s.suppliers.map((x) =>
          x.id === a.supplierId
            ? {
                ...x,
                ...(a.incoterm !== undefined ? { incoterm: a.incoterm || undefined } : {}),
                ...(a.port !== undefined ? { port: a.port.trim() } : {}),
                ...(a.audit !== undefined ? { audit: { ...a.audit, at: nowStamp(), by: me } } : {}),
              }
            : x,
        ),
      };
    case 'requestSplit': {
      const u = currentUser(s);
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        splitRequest: { at: nowStamp(), by: me, side: isSupplier(u) ? 'fournisseur' : 'jonas', reason: a.reason.trim(), lines: a.lines, etdLater: a.etdLater },
        history: [...pf.history, hist(me, `Demande d'expédition partielle : ${a.reason.trim()} · reliquat prévu le ${a.etdLater}`)],
      }));
    }
    case 'acceptSplit':
      return applySplit(s, a.id, me);
    case 'refuseSplit':
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        splitRequest: undefined,
        history: [...pf.history, hist(me, `Demande d'expédition partielle ${a.reason ? `refusée : ${a.reason}` : 'annulée'}`)],
      }));
    case 'uploadProforma': {
      const pf0 = s.proformas.find((x) => x.id === a.id)!;
      const mat = a.lines ? materializeLines(s, pf0.supplierId, a.lines, pf0.etd, fxRate(s, pf0.currency ?? 'EUR'), pf0.currency ?? 'EUR', pf0.id) : null;
      // Première version : prix différents de la commande JONAS → à valider par JONAS (la commande et la fiche gardent le prix commandé)
      const review: NonNullable<Proforma['priceReview']> = [];
      if (mat && !signedVersion(pf0)) {
        const n0 = (pf0.versions ?? []).reduce((m, v) => Math.max(m, v.version), 0) + 1;
        for (const l of mat.lines) {
          const before = pf0.lines.find((x) => x.productId === l.productId);
          if (before && before.price > 0 && Math.abs(before.price - l.price) > 0.0001) {
            review.push({ productId: l.productId, ordered: before.price, proposed: l.price, version: n0 });
            mat.prices.delete(l.productId);
          }
        }
      }
      const next = mapPF(s, a.id, (pf) => {
        const versions = pf.versions ?? [];
        const signed = signedVersion(pf);
        const n = versions.reduce((m, v) => Math.max(m, v.version), 0) + 1;
        const doc: ProformaDoc = {
          version: n,
          fileId: a.fileId,
          name: a.name,
          size: a.size,
          type: a.mime,
          uploadedAt: nowStamp(),
          uploadedBy: me,
          reason: signed ? a.reason?.trim() : undefined,
          status: 'a_signer',
          lines: mat?.lines,
        };
        const { newProformaAsked: _asked, ...rest } = pf;
        return {
          ...rest,
          // Une version en attente déposée à nouveau est remplacée
          versions: [...versions.map((v) => (v.status === 'a_signer' ? { ...v, status: 'remplacee' as const } : v)), doc],
          history: [
            ...pf.history,
            hist(
              me,
              signed
                ? `Demande de modification : proforma v${n} déposée (${doc.reason})`
                : `Proforma v${n} déposée ${isSupplier(currentUser(s)) ? 'par le fournisseur' : 'par JONAS (reçue du fournisseur)'} (${a.name})`,
            ),
            ...(mat?.created.length ? [hist(me, `${mat.created.length} produit(s) créé(s) depuis la proforma : ${mat.created.map((p) => p.ref).join(', ')}`)] : []),
          ],
          // Première version : les lignes lues remplacent celles de la proforma ; une modification les applique à la signature
          lines:
            mat && !signed
              ? mat.lines
                  .filter((l) => !pf.cancelledLines?.some((c) => c.productId === l.productId))
                  .map((l) => {
                    const r = review.find((x) => x.productId === l.productId);
                    return r ? { ...l, price: r.ordered } : l;
                  })
              : pf.lines,
          ...(mat && !signed ? { priceReview: review.length ? review : undefined } : {}),
        };
      });
      // Demande de modification : le PA de la fiche ne change qu'à la signature de la nouvelle version
      if (mat && signedVersion(pf0)) mat.prices.clear();
      return mat ? { ...next, products: withMaterialized(next.products, mat) } : next;
    }
    case 'reviewPrice': {
      const pf0 = s.proformas.find((x) => x.id === a.id)!;
      const cur = pf0.currency ?? 'EUR';
      const items = pf0.priceReview!.filter((r) => a.productIds.includes(r.productId));
      const refOf = (id: string) => s.products.find((p) => p.id === id)?.ref ?? id;
      let next = s;
      if (a.accept) {
        const price = new Map(items.map((r) => [r.productId, r.proposed]));
        next = {
          ...s,
          products: s.products.map((p) =>
            price.has(p.id) ? { ...p, paSupplier: { price: price.get(p.id)!, currency: cur, from: pf0.id }, pa: Math.round(price.get(p.id)! * fxRate(s, cur) * 100) / 100 } : p,
          ),
        };
      }
      const txt = items.map((r) => `${refOf(r.productId)} ${r.ordered} → ${r.proposed} ${cur}`).join(', ');
      return mapPF(next, a.id, (pf) => {
        const left = pf.priceReview!.filter((r) => !a.productIds.includes(r.productId));
        return {
          ...pf,
          lines: a.accept ? pf.lines.map((l) => (items.some((r) => r.productId === l.productId) ? { ...l, price: items.find((r) => r.productId === l.productId)!.proposed } : l)) : pf.lines,
          priceReview: left.length ? left : undefined,
          history: [...pf.history, hist(me, a.accept ? `Prix du fournisseur validé(s) : ${txt}` : `Prix du fournisseur refusé(s) (prix de la commande gardé) : ${txt}`)],
        };
      });
    }
    case 'signProforma': {
      const u = currentUser(s);
      const at = nowStamp();
      // Contrôles bloquants passés outre (signature forcée par la Direction), calculés avant la signature
      const pfBefore = s.proformas.find((x) => x.id === a.id);
      const forcedChecks =
        a.force && pfBefore
          ? signChecks(s, pfBefore)
              .filter((c) => c.block)
              .map((c) => c.text)
          : [];
      // Modification signée : le PA des fiches devient celui de la nouvelle version
      const pf1 = s.proformas.find((x) => x.id === a.id);
      const doc1 = pf1 && pendingVersion(pf1);
      if (pf1 && doc1?.lines?.length && signedVersion(pf1)) {
        const cur = pf1.currency ?? 'EUR';
        const price = new Map(doc1.lines.map((l) => [l.productId, l.price]));
        s = {
          ...s,
          products: s.products.map((p) =>
            price.has(p.id) ? { ...p, paSupplier: { price: price.get(p.id)!, currency: cur, from: pf1.id }, pa: Math.round(price.get(p.id)! * fxRate(s, cur) * 100) / 100 } : p,
          ),
        };
      }
      if (pf1) s = assignPendingCodes(s, pf1);
      // Proforma validée : les die cuts manquants de ses produits sont demandés au fournisseur
      if (pf1) s = requestMissingDieCuts(s, pf1);
      return mapPF(s, a.id, (pf) => {
        const doc = pendingVersion(pf)!;
        const prev = signedVersion(pf);
        return {
          ...pf,
          lines: prev && doc.lines?.length ? doc.lines : pf.lines,
          status: pf.status === 'a_signer' ? 'en_dev' : pf.status,
          etd: a.etdWanted,
          eta: etaAfterEtd(pf, a.etdWanted),
          balanceDue: pf.balancePaid || realDeparture(s, pf) ? pf.balanceDue : addDays(a.etdWanted, balanceDaysOf(s, pf)),
          versions: pf.versions!.map((v) =>
            v.version === doc.version
              ? {
                  ...v,
                  status: 'signee',
                  signature: {
                    at,
                    by: me,
                    role: ROLE_DEFS[u.role].label,
                    date: TODAY,
                    etdWanted: a.etdWanted,
                    replaces: prev?.version,
                    ...(forcedChecks.length ? { forced: { reason: a.force!.trim(), checks: forcedChecks } } : {}),
                  },
                }
              : prev && v.version === prev.version
                ? { ...v, status: 'annulee', cancelledBy: { version: doc.version, at } }
                : v,
          ),
          history: [
            ...pf.history,
            hist(
              me,
              prev
                ? `Proforma v${doc.version} signée et tamponnée · expédition demandée ${a.etdWanted} · annule et remplace la v${prev.version}`
                : `Proforma v${doc.version} signée et tamponnée · expédition demandée ${a.etdWanted}`,
            ),
            ...(forcedChecks.length ? [hist(me, `Signature FORCÉE par la Direction malgré : ${forcedChecks.join(' ; ')} · motif : ${a.force!.trim()}`)] : []),
          ],
        };
      });
    }
    case 'requestPaymentProof':
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        proofRequests: [...(pf.proofRequests ?? []), { kind: a.kind, at: nowStamp(), by: me }],
        history: [...pf.history, hist(me, `Copie du virement ${a.kind === 'deposit' ? 'd’acompte' : 'du solde'} demandée par le fournisseur`)],
      }));
    case 'supplierReschedule': {
      const pf0 = s.proformas.find((x) => x.id === a.id)!;
      const delta = diffDays(a.etd, pf0.etd);
      const next = mapPF(s, a.id, (pf) => ({
        ...pf,
        etd: a.etd,
        eta: etaAfterEtd(pf, a.etd),
        balanceDue: pf.balancePaid || realDeparture(s, pf) ? pf.balanceDue : addDays(a.etd, balanceDaysOf(s, pf)),
        reschedules: [...(pf.reschedules ?? []), { at: nowStamp(), by: me, from: pf.etd, to: a.etd, reason: a.reason.trim() }],
        history: [...pf.history, hist(me, `Nouvelle date de départ donnée par le fournisseur : ${pf.etd} → ${a.etd} · motif : ${a.reason.trim()}`)],
      }));
      // Conteneurs pas encore partis, chargés uniquement pour cette commande : même décalage
      return {
        ...next,
        containers: next.containers.map((c) =>
          c.allocations.length && c.allocations.every((x) => x.proformaId === pf0.id) && !c.etdReal && ['a_booker', 'booking_demande', 'booke'].includes(c.status)
            ? { ...c, etdPlanned: a.etd, etaPlanned: addDays(c.etaPlanned, delta), dateHistory: [...c.dateHistory, hist(me, `Départ décalé par le fournisseur au ${a.etd} (${a.reason.trim()})`)] }
            : c,
        ),
      };
    }
    case 'requestLineChange':
      return mapPF(s, a.id, (pf) => {
        const l = pf.lines.find((x) => x.productId === a.productId)!;
        const req: LineChangeRequest = {
          id: `CR-${Date.now().toString(36)}`,
          productId: a.productId,
          ...(a.qty !== undefined ? { qty: a.qty } : {}),
          ...(a.price !== undefined ? { price: a.price } : {}),
          qtyBefore: l.qty,
          priceBefore: l.price,
          reason: a.reason.trim(),
          at: nowStamp(),
          by: me,
          status: 'pending',
          ...(isSupplier(currentUser(s)) ? {} : { side: 'jonas' as const }),
        };
        const before = `${a.qty !== undefined ? `qté ${l.qty} → ${a.qty}` : ''}${a.qty !== undefined && a.price !== undefined ? ', ' : ''}${a.price !== undefined ? `prix ${l.price} → ${a.price}` : ''}`;
        const what =
          req.side === 'jonas'
            ? `Avenant proposé au fournisseur sur ${a.productId} (${before}) : ${a.reason.trim()}`
            : `Demande de modification du fournisseur sur ${a.productId} : ${a.reason.trim()}`;
        return { ...pf, changeRequests: [...(pf.changeRequests ?? []), req], history: [...pf.history, hist(me, what)] };
      });
    case 'decideLineChange': {
      const r = s.proformas.find((x) => x.id === a.id)!.changeRequests!.find((x) => x.id === a.requestId)!;
      const note = a.forSupplier?.trim();
      const next = mapPF(s, a.id, (pf) => ({
        ...pf,
        changeRequests: pf.changeRequests!.map((x) =>
          x.id === a.requestId
            ? { ...x, status: a.accept ? ('accepted' as const) : ('refused' as const), decidedAt: nowStamp(), decidedBy: me, answer: a.answer?.trim() || undefined, ...(note ? { forSupplier: note } : {}) }
            : x,
        ),
        history: [
          ...pf.history,
          hist(
            me,
            note
              ? `Avenant ${a.accept ? 'accepté' : 'refusé'} par le fournisseur (${r.productId}), enregistré par ${me} : ${note}`
              : `${r.side === 'jonas' ? 'Avenant' : 'Demande de modification'} ${a.accept ? 'accepté(e)' : 'refusé(e)'} (${r.productId})${a.answer?.trim() ? ` : ${a.answer.trim()}` : ''}`,
          ),
        ],
      }));
      if (!a.accept) return next;
      // Quantité 0 acceptée : le produit est annulé (ligne « ANNULÉ », sortie des conteneurs prévisionnels)
      if (r.qty === 0)
        return applyTrusted(next, {
          type: 'cancelLine',
          id: a.id,
          productId: r.productId,
          reason: `${r.side === 'jonas' ? `Avenant accepté par le fournisseur${note ? ` (${note})` : ''}` : 'Demande du fournisseur acceptée'} : ${r.reason}`,
        });
      // Acceptée : appliquée comme une modification JONAS de la ligne
      return applyTrusted(next, { type: 'setProformaLine', id: a.id, productId: r.productId, ...(r.qty !== undefined ? { qty: r.qty } : {}), ...(r.price !== undefined ? { price: r.price } : {}) });
    }
    case 'unsignProforma':
      return mapPF(s, a.id, (pf) => {
        // La version signée redevient « à signer » (fichier gardé) ; la commande repasse « À signer » : prix et quantités modifiables
        const v = signedVersion(pf)!;
        const at = nowStamp();
        const reason = a.reason.trim();
        const sig = v.signature;
        const open = (pf.changeRequests ?? []).filter((r) => r.status === 'pending').length;
        return {
          ...pf,
          status: 'a_signer',
          versions: pf.versions!.map((x) => {
            if (x.version !== v.version || x.status !== 'signee') return x;
            const { signature, ...rest } = x;
            return { ...rest, status: 'a_signer' as const, unsigned: { at, by: me, reason, ...(signature ? { signature } : {}) } };
          }),
          // Avenants et demandes en attente : sans objet, la commande se modifie directement
          changeRequests: pf.changeRequests?.map((r) => (r.status === 'pending' ? { ...r, status: 'refused' as const, decidedAt: at, decidedBy: me, answer: 'Signature retirée : la commande se modifie directement' } : r)),
          history: [
            ...pf.history,
            hist(
              me,
              `Signature de la v${v.version} retirée${sig ? ` (signée par ${sig.by}${sig.role ? ` · ${sig.role}` : ''} le ${fdate(sig.date)})` : ''} : ${reason} · statut ${PROFORMA_STATUS_LABEL[pf.status]} → À signer${open ? ` · ${open} avenant(s) / demande(s) en attente clos` : ''}`,
            ),
          ],
        };
      });
    case 'refuseProformaVersion':
      return mapPF(s, a.id, (pf) => {
        const doc = pendingVersion(pf)!;
        return {
          ...pf,
          versions: pf.versions!.map((v) => (v.version === doc.version ? { ...v, status: 'refusee', refused: { at: nowStamp(), by: me, reason: a.reason.trim() } } : v)),
          history: [...pf.history, hist(me, `Proforma v${doc.version} refusée : ${a.reason.trim()}`)],
        };
      });
    case 'askCarton': {
      const n = missingCarton(s, s.proformas.find((x) => x.id === a.id)!).length;
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        cartonAsked: { at: nowStamp(), by: me, n, seq: (pf.cartonAsked?.seq ?? 0) + 1 },
        history: [...pf.history, hist(me, `m³/carton et dimensions carton demandés au fournisseur (${n} article(s))`)],
      }));
    }
    case 'askNewProforma':
      return mapPF(s, a.id, (pf) => {
        // La version déposée (pas encore signée) n'est plus à jour : elle ne peut plus être signée
        const doc = pendingVersion(pf);
        const at = nowStamp();
        return {
          ...pf,
          newProformaAsked: { at, by: me, reason: a.reason.trim() },
          versions: pf.versions?.map((v) =>
            doc && v.version === doc.version ? { ...v, status: 'refusee' as const, refused: { at, by: me, reason: `Nouvelle proforma demandée : ${a.reason.trim()}` } } : v,
          ),
          history: [...pf.history, hist(me, `Nouvelle proforma demandée au fournisseur : ${a.reason.trim()}`)],
        };
      });
    case 'setProformaStatus':
      return mapPF(s, a.id, (pf) => {
        // Statut forcé hors « Arrivé » : la date de livraison posée à la main ne vaut plus
        const { delivered, ...rest } = pf;
        const keep = a.status === 'arrive' && delivered ? { delivered } : {};
        return { ...rest, ...keep, status: a.status, history: [...pf.history, hist(me, `Statut → ${PROFORMA_STATUS_LABEL[a.status]}`)] };
      });
    case 'markProformaDelivered':
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        status: 'arrive' as const,
        delivered: { on: a.date, at: nowStamp(), by: me },
        history: [
          ...pf.history,
          hist(
            me,
            pf.delivered
              ? `Date de livraison : ${fdate(pf.delivered.on)} → ${fdate(a.date)}`
              : `Marquée livrée le ${fdate(a.date)} · statut ${PROFORMA_STATUS_LABEL[pf.status]} → ${PROFORMA_STATUS_LABEL.arrive}`,
          ),
        ],
      }));
    case 'payDeposit':
      return mapPF(s, a.id, (pf) => ({ ...pf, depositPaid: true, history: [...pf.history, hist('Finance', `Acompte ${pf.depositPct} % versé`)] }));
    case 'payBalance':
      return mapPF(s, a.id, (pf) => ({ ...pf, balancePaid: true, history: [...pf.history, hist('Finance', 'Solde réglé')] }));
    case 'addPayment': {
      const pf0 = s.proformas.find((p) => p.id === a.id)!;
      const due = paymentDue(s, pf0, a.kind);
      const amount = Math.round(a.amount * 100) / 100;
      const pay = { id: `pay-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind: a.kind, amount, date: a.date, at: nowStamp(), by: me };
      const payments = [...(pf0.payments ?? []), pay];
      const paidNow = payments.filter((x) => x.kind === a.kind).reduce((t, x) => t + x.amount, 0) >= due - 0.01;
      const label = a.kind === 'deposit' ? 'Acompte' : 'Solde';
      const cur = pf0.currency ?? 'EUR';
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        payments,
        ...(a.kind === 'deposit' ? { depositPaid: pf.depositPaid || paidNow } : { balancePaid: pf.balancePaid || paidNow }),
        history: [...pf.history, hist(me, `${label} : règlement de ${amount} ${cur} du ${a.date}${paidNow ? ` · ${label.toLowerCase()} payé` : ''}`)],
      }));
    }
    case 'removePayment': {
      const pf0 = s.proformas.find((p) => p.id === a.id)!;
      const pay = pf0.payments!.find((x) => x.id === a.paymentId)!;
      const payments = pf0.payments!.filter((x) => x.id !== a.paymentId);
      const paid = payments.filter((x) => x.kind === pay.kind).reduce((t, x) => t + x.amount, 0) >= paymentDue(s, pf0, pay.kind) - 0.01;
      return mapPF(s, a.id, (pf) => ({
        ...pf,
        payments,
        ...(pay.kind === 'deposit' ? { depositPaid: paid } : { balancePaid: paid }),
        history: [...pf.history, hist(me, `Règlement retiré : ${pay.amount} ${pf.currency ?? 'EUR'} du ${pay.date}`)],
      }));
    }
    case 'validatePack':
      return mapP(s, a.productId, (p) => {
        const tr = trackOf(p, a.target);
        const v = { ...tr.validations };
        const idx = VALIDATION_STEPS.findIndex((st) => v[st].state !== 'done');
        if (idx < 0) return p;
        v[VALIDATION_STEPS[idx]] = VALIDATION_STEPS[idx] === 'moinard' && MOINARD_OFF ? { state: 'done', date: TODAY, via: 'off', by: me } : { state: 'done', date: TODAY };
        if (idx + 1 < VALIDATION_STEPS.length) v[VALIDATION_STEPS[idx + 1]] = { state: 'pending' };
        // Moinard désactivé : validé par la Direction, le pack saute l'étape Moinard
        let last = idx;
        if (MOINARD_OFF && VALIDATION_STEPS[idx + 1] === 'moinard') {
          v.moinard = { state: 'done', date: TODAY, via: 'off', by: me };
          v.fournisseur = { state: 'pending' };
          last = idx + 1;
        }
        // Validé par Moinard (avant-dernière étape) : le pack (ou le display) part tout seul chez le fournisseur
        const toSupplier = VALIDATION_STEPS[last + 1] === 'fournisseur' || last === VALIDATION_STEPS.length - 1;
        return putTrack(p, a.target, { validations: v, sentToSupplier: toSupplier ? true : tr.sentToSupplier });
      });
    case 'validateLegal':
      return mapP(s, a.productId, (p) => ({
        ...p,
        pack: {
          ...p.pack,
          validations: { ...p.pack.validations, moinard: { state: 'done', date: TODAY, via: a.via, by: me }, fournisseur: { state: 'pending' } },
          sentToSupplier: true,
        },
      }));
    case 'rejectPack':
      return mapP(s, a.productId, (p) => {
        const tr = trackOf(p, a.target);
        const v = { ...tr.validations };
        const step = VALIDATION_STEPS.find((st) => v[st].state !== 'done');
        VALIDATION_STEPS.forEach((st, i) => (v[st] = i === 0 ? { state: 'pending' } : { state: 'todo' }));
        const version = Math.max(tr.artworkVersions, ...(tr.files ?? []).filter((f) => f.kind === 'pack').map((f) => f.version ?? 0));
        const rejection = a.reason?.trim() ? { at: nowStamp(), by: me, step: step ? VALIDATION_LABELS[step] : '', reason: a.reason.trim(), version } : tr.rejection;
        return putTrack(p, a.target, { validations: v, rejection });
      });
    case 'requestDieCut':
      return mapP(s, a.productId, (p) => putTrack(p, a.target, { dieCut: 'requested' }));
    case 'askSupplierInfo': {
      const ids = new Set(a.productIds);
      return {
        ...s,
        products: s.products.map((p) => {
          const items = ids.has(p.id) ? supplierAskItems(s, p, a) : [];
          if (!items.length) return p;
          let q: Product = {
            ...p,
            infoAsked: { at: nowStamp(), by: me, seq: (p.infoAsked?.seq ?? 0) + 1, what: items.map((i) => i.kind), photosAll: a.photosAll || undefined, pfId: a.pfId },
          };
          // Die cut demandé : l'article passe en « Die cut demandé » (dépôt ouvert dans l'espace du fournisseur, même e-mail)
          if (items.some((i) => i.kind === 'dieCut')) {
            if (q.pack.dieCut === 'none' && trackStatus(q, 'pack').dieCutMissing) q = putTrack(q, 'pack', { dieCut: 'requested' });
            if (q.display?.dieCut === 'none' && trackStatus(q, 'display').dieCutMissing) q = putTrack(q, 'display', { dieCut: 'requested' });
          }
          return q;
        }),
      };
    }
    case 'receiveDieCut':
      return mapP(s, a.productId, (p) => putTrack(p, a.target, { dieCut: 'received' }));
    case 'setDisplay':
      return mapP(s, a.productId, (p) => {
        if (!a.display) return { ...p, display: undefined };
        const info = { type: a.display.type.trim(), qty: a.display.qty, pcsPerDisplay: a.display.pcsPerDisplay, note: a.display.note?.trim() || undefined };
        if (p.display) return { ...p, display: { ...p.display, ...info } };
        return {
          ...p,
          display: {
            ...info,
            validations: { direction: { state: 'todo' }, moinard: { state: 'todo' }, fournisseur: { state: 'todo' } },
            dieCut: 'none',
            artworkVersions: 0,
            sentToSupplier: false,
            at: nowStamp(),
            by: me,
          },
        };
      });
    case 'uploadArtwork':
      return mapP(s, a.productId, (p) => {
        const v = { ...p.pack.validations };
        if (VALIDATION_STEPS.every((st) => v[st].state === 'todo')) v.direction = { state: 'pending' };
        return { ...p, pack: { ...p.pack, artworkVersions: p.pack.artworkVersions + 1, validations: v, startedAt: p.pack.startedAt ?? nowStamp() } };
      });
    case 'forwardPack':
      return mapP(s, a.productId, (p) => putTrack(p, a.target, { sentToSupplier: true }));
    case 'resendPack':
      return mapP(s, a.productId, (p) => putTrack(p, a.target, { resentAt: new Date().toISOString() }));
    case 'allocate': {
      const next = mapC(s, a.containerId, (c) => {
        const existing = c.allocations.find((x) => x.proformaId === a.proformaId && x.productId === a.productId);
        const allocations = existing
          ? c.allocations.map((x) => (x === existing ? { ...x, qty: x.qty + a.qty } : x))
          : [...c.allocations, { proformaId: a.proformaId, productId: a.productId, qty: a.qty }];
        return { ...c, allocations, planValidated: false, planEdited: c.planEdited || isSupplier(currentUser(s)) };
      });
      return syncProformaStatuses(next);
    }
    case 'setProformaEtd':
      return mapPF(s, a.id, (pf) => {
        const balanceDue = pf.balancePaid || realDeparture(s, pf) ? pf.balanceDue : addDays(a.etd, balanceDaysOf(s, pf));
        return {
          ...pf,
          etd: a.etd,
          eta: etaAfterEtd(pf, a.etd),
          balanceDue,
          history: [...pf.history, hist(me, `Semaine d’expédition : ${weekLabelOf(pf.etd)} → ${weekLabelOf(a.etd)} (départ ${a.etd})`)],
        };
      });
    case 'setPaymentProof': {
      const proof = { ...a.file, at: nowStamp(), by: me };
      return mapPF(s, a.id, (pf) =>
        a.kind === 'deposit'
          ? { ...pf, depositProof: proof, depositPaid: true, history: [...pf.history, hist(me, `Copie du virement d’acompte déposée (${a.file.name})${pf.depositPaid ? '' : ' · acompte payé'}`)] }
          : { ...pf, balanceProof: proof, balancePaid: true, history: [...pf.history, hist(me, `Copie du virement de solde déposée (${a.file.name})${pf.balancePaid ? '' : ' · solde payé'}`)] },
      );
    }
    case 'deleteContainer':
      return syncProformaStatuses({ ...s, containers: s.containers.filter((c) => c.id !== a.containerId) });
    case 'setAllocationQty':
      return syncProformaStatuses(
        mapC(s, a.containerId, (c) => ({
          ...c,
          planValidated: false,
          planEdited: c.planEdited || isSupplier(currentUser(s)),
          allocations: c.allocations.map((x) => (x.proformaId === a.proformaId && x.productId === a.productId ? { ...x, qty: a.qty } : x)),
        })),
      );
    case 'deallocate':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        planValidated: false,
        planEdited: c.planEdited || isSupplier(currentUser(s)),
        allocations: c.allocations.filter((x) => !(x.proformaId === a.proformaId && x.productId === a.productId)),
      }));
    case 'autoLoad': {
      // Remplit les conteneurs ouverts du fournisseur, puis crée des 40HC pour le reste
      const pf = s.proformas.find((x) => x.id === a.proformaId);
      if (!pf) return s;
      const supplier = s.suppliers.find((x) => x.id === pf.supplierId)!;
      let containers = s.containers.map((c) => ({ ...c, allocations: [...c.allocations] }));
      const touched = new Set<string>();
      const used = (c: Container) => c.allocations.reduce((t, x) => t + lineCbm(byId(s.products, x.productId), x.qty), 0);
      for (const line of pf.lines) {
        const p = byId(s.products, line.productId);
        let remaining = line.qty - allocatedQty(s, pf.id, p.id);
        while (remaining > 0) {
          let c = containers.find(
            (x) => x.supplierId === pf.supplierId && ['a_booker', 'booking_demande'].includes(x.status) && !x.planValidated && CONTAINER_CAPACITY[x.type] - used(x) >= p.cbmCarton,
          );
          if (!c) {
            c = {
              id: nextContainerId(
                s,
                pf.supplierId,
                containers.map((x) => x.id),
              ),
              type: '40HC',
              status: bookingOpen(pf) ? 'booking_demande' : 'a_booker',
              supplierId: pf.supplierId,
              portFrom: supplier.port,
              portTo: 'Le Havre',
              etdPlanned: pf.etd,
              etaPlanned: pf.eta,
              warehouse: 'Péronne',
              forwarder: 'Logfret',
              planValidated: false,
              allocations: [],
              documents: [],
              dateHistory: [hist(me, `Conteneur créé pour ${pf.id}`)],
            };
            containers = [...containers, c];
          }
          const free = Math.floor((CONTAINER_CAPACITY[c.type] - used(c)) / p.cbmCarton) * p.pcb;
          const qty = Math.min(remaining, free);
          if (qty <= 0) break;
          const ex = c.allocations.find((x) => x.proformaId === pf.id && x.productId === p.id);
          if (ex) c.allocations = c.allocations.map((x) => (x === ex ? { ...x, qty: x.qty + qty } : x));
          else c.allocations.push({ proformaId: pf.id, productId: p.id, qty });
          touched.add(c.id);
          remaining -= qty;
        }
      }
      containers = containers.map((c) => (touched.has(c.id) ? { ...c, dateHistory: [...c.dateHistory, hist(me, `Chargement automatique ${pf.id}`)] } : c));
      return syncProformaStatuses({ ...s, containers });
    }
    case 'requestPfBooking': {
      const next = mapPF(s, a.proformaId, (pf) => ({
        ...pf,
        booking: { requestedAt: nowStamp(), requestedBy: me, containers: a.containers, dateWanted: a.dateWanted, forwarder: a.forwarder, note: a.note, reminders: [] },
        history: [...pf.history, hist(me, `Demande de booking envoyée au fournisseur : ${a.containers} × 40HC, chargement souhaité ${a.dateWanted}, transitaire ${a.forwarder}`)],
      }));
      return {
        ...next,
        containers: next.containers.map((c) =>
          c.status === 'a_booker' && c.allocations.some((x) => x.proformaId === a.proformaId)
            ? { ...c, status: 'booking_demande', dateHistory: [...c.dateHistory, hist(me, 'Booking demandé au fournisseur')] }
            : c,
        ),
      };
    }
    case 'remindPfBooking':
      return mapPF(s, a.proformaId, (pf) => ({
        ...pf,
        booking: { ...pf.booking!, reminders: [...pf.booking!.reminders, nowStamp()] },
        history: [...pf.history, hist(me, `Relance booking envoyée ${pf.booking!.ackAt ? `à ${pf.booking!.forwarder} et au fournisseur` : 'au fournisseur'}`)],
      }));
    case 'ackPfBooking': {
      const next = mapPF(s, a.proformaId, (pf) => ({
        ...pf,
        booking: {
          ...pf.booking!,
          ackAt: nowStamp(),
          ackBy: me,
          readyDate: a.readyDate,
          ackNote: a.note,
          reminders: [],
          shortNotice: a.readyDate < addDays(TODAY, SHORT_NOTICE_DAYS) ? { date: a.readyDate } : undefined,
        },
        history: [...pf.history, hist(me, `Booking pris en compte : marchandise prête le ${a.readyDate}, demande transmise à ${pf.booking!.forwarder}`)],
      }));
      const fwdAck = s.proformas.find((x) => x.id === a.proformaId)!.booking!.forwarder;
      return {
        ...next,
        containers: next.containers.map((c) =>
          ['a_booker', 'booking_demande'].includes(c.status) && c.allocations.some((x) => x.proformaId === a.proformaId)
            ? {
                ...c,
                status: 'booking_demande',
                forwarder: fwdAck,
                planValidated: true,
                planValidatedBy: 'fournisseur',
                planRequested: false,
                planProposed: false,
                booking: { reminders: [], ...(c.booking ?? {}), requestedAt: nowStamp(), requestedBy: me },
                dateHistory: [...c.dateHistory, hist(me, `Demande transmise à ${fwdAck} · marchandise prête le ${a.readyDate}`)],
              }
            : c,
        ),
      };
    }
    case 'cancelPfBooking': {
      const next = mapPF(s, a.proformaId, (pf) => ({ ...pf, booking: undefined, history: [...pf.history, hist(me, 'Demande de booking annulée')] }));
      return {
        ...next,
        containers: next.containers.map((c) => (c.status === 'booking_demande' && c.allocations.some((x) => x.proformaId === a.proformaId) ? { ...c, status: 'a_booker' } : c)),
      };
    }
    case 'generatePiFromLines':
      return mapPF(s, a.id, (pf) => {
        const doc = pendingVersion(pf)!;
        const at = nowStamp();
        const version = Math.max(...pf.versions!.map((v) => v.version)) + 1;
        return {
          ...pf,
          versions: [
            ...pf.versions!.map((v) =>
              v.version === doc.version ? { ...v, status: 'refusee' as const, refused: { at, by: me, reason: `Remplacée par la v${version}, générée par JONAS depuis les lignes de la commande` } } : v,
            ),
            {
              version,
              fileId: a.file.fileId,
              name: a.file.name,
              size: a.file.size,
              type: 'application/pdf',
              uploadedAt: at,
              uploadedBy: me,
              status: 'a_signer' as const,
              lines: pf.lines.map((l) => ({ productId: l.productId, qty: l.qty, price: l.price })),
              generated: { by: me, at, replaces: doc.version },
            },
          ],
          history: [...pf.history, hist(me, `PI v${version} générée depuis les lignes de la commande (la v${doc.version} du fournisseur différait des lignes) : à faire confirmer par le fournisseur`)],
        };
      });
    case 'approveShortBooking':
      return mapPF(s, a.proformaId, (pf) => ({
        ...pf,
        booking: { ...pf.booking!, shortNotice: { ...pf.booking!.shortNotice!, approvedAt: nowStamp(), approvedBy: me } },
        history: [...pf.history, hist(me, `Date de marchandise prête à moins de 21 jours validée (${pf.booking!.shortNotice!.date})`)],
      }));
    case 'proposePfBooking': {
      const u = currentUser(s);
      const enteredBy = isForwarder(u) ? 'transitaire' : isSupplier(u) ? 'fournisseur' : 'jonas';
      const at = nowStamp();
      return mapPF(s, a.proformaId, (pf) => ({
        ...pf,
        booking: {
          ...pf.booking!,
          proposal: {
            at,
            by: me,
            enteredBy,
            carrier: a.carrier,
            bookingNo: a.bookingNo,
            vessel: a.vessel,
            cutoff: a.cutoff,
            loadingDate: a.loadingDate,
            etd: a.etd,
            eta: a.eta,
            note: a.note,
            // Saisie par le fournisseur pour son transitaire : il l'accepte de fait
            supplierOk: enteredBy === 'fournisseur' ? { at, by: me } : undefined,
          },
        },
        history: [
          ...pf.history,
          hist(
            me,
            `Proposition de booking ${enteredBy === 'transitaire' ? `de ${pf.booking!.forwarder}` : `saisie pour ${pf.booking!.forwarder}`} : ${a.carrier} ${a.bookingNo}, départ ${a.etd}, arrivée ${a.eta}`,
          ),
        ],
      }));
    }
    case 'rejectPfBooking': {
      const u = currentUser(s);
      return mapPF(s, a.proformaId, (pf) => {
        const p = pf.booking!.proposal!;
        return {
          ...pf,
          booking: {
            ...pf.booking!,
            proposal: undefined,
            rejections: [...(pf.booking!.rejections ?? []), { at: nowStamp(), by: me, side: isSupplier(u) ? 'fournisseur' : 'jonas', reason: a.reason.trim(), carrier: p.carrier, etd: p.etd }],
          },
          history: [...pf.history, hist(me, `Proposition de booking refusée (${p.carrier}, départ ${p.etd}) : ${a.reason.trim()}`)],
        };
      });
    }
    case 'acceptPfBooking': {
      const u = currentUser(s);
      const at = nowStamp();
      const ok = { at, by: me };
      const pf0 = s.proformas.find((x) => x.id === a.proformaId)!;
      const p0 = pf0.booking!.proposal!;
      // Le pilote peut accepter pour les deux côtés
      const p: BookingProposal = {
        ...p0,
        supplierOk: p0.supplierOk ?? (isSupplier(u) || u.role === 'pilote' ? ok : undefined),
        jonasOk: p0.jonasOk ?? (!isSupplier(u) ? ok : undefined),
      };
      if (!p.supplierOk || !p.jonasOk)
        return mapPF(s, a.proformaId, (pf) => ({
          ...pf,
          booking: { ...pf.booking!, proposal: p },
          history: [...pf.history, hist(me, `Proposition de booking acceptée par ${isSupplier(u) ? 'le fournisseur' : 'JONAS'}`)],
        }));
      // Accepté des deux côtés : booké
      const fwd = pf0.booking!.forwarder ?? 'le transitaire';
      const who = p.enteredBy === 'transitaire' ? `Booké par ${fwd}` : `Booking saisi ${p.enteredBy === 'fournisseur' ? 'par le fournisseur' : 'par JONAS'} pour ${fwd}`;
      const next = mapPF(s, a.proformaId, (pf) => ({
        ...pf,
        etd: p.etd,
        eta: p.eta,
        booking: {
          ...pf.booking!,
          proposal: p,
          answeredAt: at,
          answeredBy: p.by,
          bookedBy: p.enteredBy,
          loadingDate: p.loadingDate,
          etd: p.etd,
          eta: p.eta,
          carrier: p.carrier,
          bookingNo: p.bookingNo,
          vessel: p.vessel,
          cutoff: p.cutoff,
          supplierNote: p.note,
        },
        history: [...pf.history, hist(me, `${who}, accepté par le fournisseur et JONAS : chargement ${p.loadingDate}, départ ${p.etd}, arrivée ${p.eta}`)],
      }));
      return syncProformaStatuses({
        ...next,
        containers: next.containers.map((c) =>
          ['a_booker', 'booking_demande'].includes(c.status) && c.allocations.some((x) => x.proformaId === a.proformaId)
            ? {
                ...c,
                status: 'booke',
                etdPlanned: p.etd,
                etaPlanned: p.eta,
                carrier: p.carrier,
                bookingNo: p.bookingNo,
                forwarder: pf0.booking!.forwarder ?? c.forwarder,
                planValidated: true,
                planValidatedBy: c.planValidatedBy ?? 'fournisseur',
                planRequested: false,
                planProposed: false,
                fwdConfirmedAt: at,
                loading: { date: p.loadingDate, status: 'validated', validatedAt: at },
                booking: { reminders: [], ...(c.booking ?? {}), confirmedAt: at, vessel: p.vessel, cutoff: p.cutoff },
                dateHistory: [...c.dateHistory, hist(me, `${who} · chargement ${p.loadingDate} · ETD ${p.etd} · ETA ${p.eta}`)],
              }
            : c,
        ),
      });
    }
    case 'createContainer': {
      const supplier = s.suppliers.find((x) => x.id === a.supplierId)!;
      const c: Container = {
        id: nextContainerId(s, a.supplierId),
        type: '40HC',
        status: 'a_booker',
        supplierId: a.supplierId,
        portFrom: supplier.port,
        portTo: 'Le Havre',
        etdPlanned: a.etd,
        etaPlanned: a.eta,
        warehouse: 'Péronne',
        forwarder: 'Logfret',
        planValidated: false,
        allocations: [],
        documents: [],
        dateHistory: [hist(me, 'Conteneur créé')],
      };
      return { ...s, containers: [...s.containers, c] };
    }
    case 'validatePlan':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        planValidated: true,
        planProposed: false,
        planRequested: false,
        planValidatedBy: 'jonas',
        planEdited: false,
        dateHistory: [...c.dateHistory, hist(me, c.planProposed ? 'Modifications du fournisseur validées' : 'Plan de chargement validé')],
      }));
    case 'requestBooking': {
      return mapC(s, a.containerId, (c) => {
        const fwd = a.forwarder ?? c.forwarder ?? 'Logfret';
        return {
          ...c,
          status: 'booking_demande',
          forwarder: fwd,
          booking: { reminders: [], ...(c.booking ?? {}), requestedAt: nowStamp(), requestedBy: me, etdWanted: a.etdWanted ?? c.etdPlanned },
          dateHistory: [...c.dateHistory, hist(me, `Demande de booking envoyée à ${fwd}${a.etdWanted ? ` · départ souhaité ${a.etdWanted}` : ''}`)],
        };
      });
    }
    case 'remindBooking':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        booking: { ...(c.booking ?? {}), reminders: [...(c.booking?.reminders ?? []), nowStamp()] },
        dateHistory: [...c.dateHistory, hist(me, `Relance booking envoyée à ${c.forwarder ?? 'transitaire'}`)],
      }));
    case 'cancelBooking':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        status: 'a_booker',
        booking: { reminders: [] },
        dateHistory: [...c.dateHistory, hist(me, 'Demande de booking annulée')],
      }));
    case 'confirmBooking':
      return syncProformaStatuses(
        mapC(s, a.containerId, (c) => ({
          ...c,
          status: 'booke',
          bookingNo: a.bookingNo || c.bookingNo || `BK-${98750 + s.containers.indexOf(c)}`,
          carrier: a.carrier || c.carrier || 'MSC',
          etdPlanned: a.etd ?? c.etdPlanned,
          number: c.number ?? `MSCU${7845300 + s.containers.indexOf(c)}`,
          seal: c.seal ?? `SL${400100 + s.containers.indexOf(c)}`,
          documents: [...new Set([...c.documents, 'Booking confirmation.pdf'])],
          booking: { reminders: [], ...(c.booking ?? {}), confirmedAt: nowStamp(), vessel: a.vessel || c.booking?.vessel, cutoff: a.cutoff ?? c.booking?.cutoff },
          dateHistory: [
            ...c.dateHistory,
            hist(c.forwarder ?? 'Transitaire', `Booking confirmé${a.bookingNo ? ` ${a.bookingNo}` : ''}${a.vessel ? ` · ${a.vessel}` : ''}${a.etd && a.etd !== c.etdPlanned ? ` · ETD ${a.etd}` : ''}`),
          ],
        })),
      );
    case 'ship': {
      const shipped = mapC(s, a.containerId, (c) => ({
        ...c,
        status: 'en_transit',
        etdReal: TODAY,
        // BL, Invoice et Packing List ne sont plus notés d'office : ils doivent être déposés (fournisseur ou transitaire)
        dateHistory: [...c.dateHistory, hist(me, `Chargé le ${TODAY} : en transit`)],
      }));
      // Échéance du solde : départ réel + délai du fournisseur
      const ids = new Set(shipped.containers.find((c) => c.id === a.containerId)?.allocations.map((x) => x.proformaId) ?? []);
      const withDue = {
        ...shipped,
        proformas: shipped.proformas.map((pf) => {
          if (!ids.has(pf.id) || pf.balancePaid) return pf;
          const due = addDays(realDeparture(shipped, pf) ?? TODAY, balanceDaysOf(shipped, pf));
          return due === pf.balanceDue ? pf : { ...pf, balanceDue: due, history: [...pf.history, hist('Système', `Échéance du solde recalculée sur le départ réel : ${due}`)] };
        }),
      };
      return syncProformaStatuses(withDue);
    }
    case 'receive': {
      const c = s.containers.find((x) => x.id === a.containerId)!;
      // Quantités reçues : saisies au contrôle, sinon conformes à l'attendu
      const lines: ReceptionLine[] = a.lines ?? c.allocations.map((al) => ({ proformaId: al.proformaId, productId: al.productId, expected: al.qty, received: al.qty }));
      const gaps = lines.filter((l) => l.received !== l.expected);
      let next = mapC(s, a.containerId, (x) => ({
        ...x,
        status: 'arrive',
        etaReal: TODAY,
        receivedOn: TODAY,
        reception: { at: nowStamp(), by: me, lines, note: a.note },
        dateHistory: [...x.dateHistory, hist(me, `Réceptionné à ${x.warehouse}${gaps.length ? ` · ${gaps.length} écart(s)` : ' · conforme'}${a.note ? ` · ${a.note}` : ''}`)],
      }));
      for (const l of lines) {
        next = mapP(next, l.productId, (p) => ({ ...p, stock: { ...p.stock, [c.warehouse]: (p.stock[c.warehouse] ?? 0) + l.received } }));
      }
      return syncProformaStatuses(next);
    }
    case 'applyBl':
      return mapC(s, a.containerId, (c) => {
        const { bl, ...rest } = a.patch;
        const lines = Object.entries(rest).map(([k, v]) => `${k} ${v}`);
        return {
          ...c,
          ...rest,
          ...(bl ? { bl: { ...(c.bl ?? {}), ...bl, at: nowStamp(), by: me } } : {}),
          ...(bl?.vessel ? { booking: { reminders: [], ...(c.booking ?? {}), vessel: bl.vessel } } : {}),
          dateHistory: [...c.dateHistory, hist(me, `Infos du BL appliquées${bl?.number ? ` (BL ${bl.number})` : ''}${lines.length ? ` · ${lines.join(' · ')}` : ''}`)],
        };
      });
    case 'mergeContainers': {
      const k = s.containers.find((x) => x.id === a.keepId)!;
      const d = s.containers.find((x) => x.id === a.dropId)!;
      const order: Container['status'][] = ['a_booker', 'booking_demande', 'booke', 'en_transit', 'arrive'];
      // Le plus avancé des deux donne le statut ; les infos manquantes de l'un sont reprises de l'autre
      const ahead = order.indexOf(d.status) > order.indexOf(k.status) ? d : k;
      const allocations = [...k.allocations];
      for (const al of d.allocations) {
        const same = allocations.findIndex((x) => x.proformaId === al.proformaId && x.productId === al.productId);
        if (same >= 0) allocations[same] = { ...allocations[same], qty: allocations[same].qty + al.qty };
        else allocations.push(al);
      }
      const merged: Container = {
        ...d,
        ...k,
        status: ahead.status,
        number: k.number ?? d.number,
        bookingNo: k.bookingNo ?? d.bookingNo,
        seal: k.seal ?? d.seal,
        carrier: k.carrier ?? d.carrier,
        forwarder: k.forwarder ?? d.forwarder,
        booking: k.booking ?? d.booking,
        etdReal: k.etdReal ?? d.etdReal,
        etaReal: k.etaReal ?? d.etaReal,
        etaRevised: k.etaRevised ?? d.etaRevised,
        receivedOn: k.receivedOn ?? d.receivedOn,
        ...(ahead === d ? { etdPlanned: d.etdPlanned, etaPlanned: d.etaPlanned } : {}),
        allocations,
        documents: [...new Set([...k.documents, ...d.documents])],
        docFiles: { ...(d.docFiles ?? {}), ...(k.docFiles ?? {}) },
        dateHistory: [...k.dateHistory, ...d.dateHistory.map((h) => ({ ...h, text: `[${d.id}] ${h.text}` })), hist(me, `Fusionné avec ${d.id} (même conteneur ${k.number ?? d.number ?? ''})`)],
      };
      const next = {
        ...s,
        containers: s.containers.filter((x) => x.id !== d.id).map((x) => (x.id === k.id ? merged : x)),
        // Lots rattachés au conteneur retiré : passent sur celui qu'on garde
        products: s.products.map((p) => (p.lots?.some((l) => l.containerId === d.id) ? { ...p, lots: p.lots.map((l) => (l.containerId === d.id ? { ...l, containerId: k.id } : l)) } : p)),
      };
      return syncProformaStatuses(next);
    }
    case 'setContainerChecked':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        checked: a.on ? { at: nowStamp(), by: me } : undefined,
        dateHistory: [...c.dateHistory, hist(me, a.on ? 'CTN contrôlé' : 'Contrôle du CTN retiré')],
      }));
    case 'setContainerNote':
      return mapC(s, a.containerId, (c) => {
        const text = a.text.trim();
        return { ...c, note: text ? { text, at: nowStamp(), by: me } : undefined, dateHistory: [...c.dateHistory, hist(me, text ? 'Note épinglée modifiée' : 'Note épinglée retirée')] };
      });
    case 'setKnownGap':
      return mapC(s, a.containerId, (c) => {
        const ref = gapKey(a.ref);
        const rest = (c.knownGaps ?? []).filter((x) => gapKey(x) !== ref);
        const knownGaps = a.on ? [...rest, a.ref.trim()] : rest;
        return { ...c, knownGaps: knownGaps.length ? knownGaps : undefined, dateHistory: [...c.dateHistory, hist(me, a.on ? `Écart normal : ${a.ref.trim()}` : `Écart normal retiré : ${a.ref.trim()}`)] };
      });
    case 'applyPackingList': {
      const c = s.containers.find((x) => x.id === a.containerId)!;
      const lines: string[] = [];
      let next = s;
      const qtys = new Map<string, number>();
      for (const it of a.items) {
        const ch = packingChanges(s, c, it);
        if (!ch.diffs.length) continue;
        const ref = s.products.find((p) => p.id === it.productId)?.ref ?? it.productId;
        lines.push(`${ref} : ${ch.diffs.join(', ')}`);
        if (Object.keys(ch.patch).length) next = mapP(next, it.productId, (p) => ({ ...p, ...ch.patch }));
        if (ch.qty) qtys.set(it.productId, ch.qty);
      }
      if (!lines.length) return s;
      return mapC(next, a.containerId, (x) => ({
        ...x,
        allocations: x.allocations.map((al) => (qtys.has(al.productId) ? { ...al, qty: qtys.get(al.productId)! } : al)),
        dateHistory: [...x.dateHistory, hist(me, `Packing list finale appliquée · ${lines.join(' · ')}`)],
      }));
    }
    case 'forceArrived': {
      // Rattrapage : booking, chargement, transit et arrivée validés d'un coup, aux dates prévues (pas de mouvement de stock :
      // le stock vient de l'ERP)
      const forced = mapC(s, a.containerId, (c) => {
        const eta = c.etaReal ?? (containerEta(c) <= TODAY ? containerEta(c) : TODAY);
        const etd = c.etdReal ?? (containerEtd(c) <= eta ? containerEtd(c) : eta);
        return {
          ...c,
          status: 'arrive' as const,
          booking: { reminders: [], ...(c.booking ?? {}), confirmedAt: c.booking?.confirmedAt ?? nowStamp() },
          etdReal: etd,
          etaReal: eta,
          receivedOn: c.receivedOn ?? eta,
          dateHistory: [...c.dateHistory, hist(me, `Arrivée forcée (rattrapage) : étapes booking, chargement et transit validées · départ ${etd} · arrivée ${eta}`)],
        };
      });
      const ids = new Set(forced.containers.find((c) => c.id === a.containerId)?.allocations.map((x) => x.proformaId) ?? []);
      return syncProformaStatuses({
        ...forced,
        proformas: forced.proformas.map((pf) => {
          if (!ids.has(pf.id) || pf.balancePaid) return pf;
          const due = addDays(realDeparture(forced, pf) ?? TODAY, balanceDaysOf(forced, pf));
          return due === pf.balanceDue ? pf : { ...pf, balanceDue: due, history: [...pf.history, hist('Système', `Échéance du solde recalculée sur le départ réel : ${due}`)] };
        }),
      });
    }
    case 'setContainerInfo':
      return mapC(s, a.containerId, (c) => {
        const next = { ...c };
        const changes: string[] = [];
        for (const k of Object.keys(a.info) as (keyof ContainerInfo)[]) {
          const v = (a.info[k] ?? '').trim();
          const cur = (c[k] as string | undefined) ?? '';
          if (v === cur) continue;
          if (k === 'portFrom' || k === 'portTo') next[k] = v || c[k];
          else if (v) next[k] = k === 'client' ? v.toUpperCase() : v;
          else delete next[k];
          changes.push(`${INFO_LABEL[k]} : ${v || '—'}`);
        }
        return changes.length ? { ...next, dateHistory: [...c.dateHistory, hist(me, changes.join(' · '))] } : c;
      });
    case 'setFobDoc':
      return mapC(s, a.containerId, (c) => {
        const fob = { ...c.fob };
        if (a.file) fob[a.kind] = { ...a.file, at: nowStamp(), by: me };
        else delete fob[a.kind];
        const what = a.kind === 'clientPi' ? 'Proforma signée du client' : 'Preuve d’acompte du client';
        return { ...c, fob: Object.keys(fob).length ? fob : undefined, dateHistory: [...c.dateHistory, hist(me, a.file ? `${what} déposée (${a.file.name})` : `${what} retirée`)] };
      });
    case 'setForwarder':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        forwarder: a.forwarder,
        dateHistory: [...c.dateHistory, hist(me, `Transitaire → ${a.forwarder}`)],
      }));
    case 'setCapacity': {
      const capacity = { ...s.settings.capacity };
      if (a.capacity === null) delete capacity[a.designer];
      else capacity[a.designer] = a.capacity;
      return { ...s, settings: { ...s.settings, capacity } };
    }
    case 'setDefaultCapacity':
      return { ...s, settings: { ...s.settings, defaultCapacity: a.capacity } };
    case 'setFx':
      return { ...s, settings: { ...s.settings, fx: { ...s.settings.fx, [a.currency]: a.rate } } };
    case 'setCompany':
      // Les CGA se changent à part (setCompanyCga) : gardées
      return { ...s, settings: { ...s.settings, company: { ...a.company, ...(s.settings.company.cga ? { cga: s.settings.company.cga } : {}) } } };
    case 'setCompanyCga': {
      const { cga: _old, ...company } = s.settings.company;
      return { ...s, settings: { ...s.settings, company: a.file ? { ...company, cga: { ...a.file, at: nowStamp(), by: currentUser(s).name } } : company } };
    }
    case 'setMailVia':
      return { ...s, settings: { ...s.settings, mailVia: a.via } };
    case 'setDriveClientId':
      return { ...s, settings: { ...s.settings, driveClientId: a.clientId.trim() || undefined } };
    case 'setProformaCurrency':
      return mapPF(s, a.id, (pf) => {
        // Même valeur en € : les prix de ligne sont convertis dans la nouvelle devise
        const from = s.settings.fx[pf.currency ?? 'EUR'];
        const to = s.settings.fx[a.currency];
        return {
          ...pf,
          currency: a.currency,
          lines: pf.lines.map((l) => ({ ...l, price: (l.price * from) / to })),
          history: [...pf.history, hist(me, `Devise → ${a.currency}`)],
        };
      });
    case 'startPack':
      return mapP(s, a.productId, (p) => (p.pack.startedAt ? p : { ...p, pack: { ...p.pack, startedAt: nowStamp() } }));
    case 'planPack':
      return mapP(s, a.productId, (p) => ({ ...p, pack: { ...p.pack, plannedStart: a.date ?? undefined } }));
    case 'setProductPhoto':
      return mapP(s, a.productId, (p) => withPhotos(p, a.photo ? [a.photo, ...allPhotos(p).slice(1)] : allPhotos(p).slice(1)));
    case 'setProductPhotos':
      return mapP(s, a.productId, (p) => withPhotos(p, a.photos));
    case 'updateProducts': {
      const brands = [...s.brands, ...(a.brands ?? []).filter((b) => !s.brands.some((x) => x.id === b.id))];
      const patches = new Map(a.items.map((i) => [i.productId, i.patch]));
      // Valeurs nouvelles (rayon, collection…) : ajoutées aux listes déroulantes
      const lists = { ...(s.settings.lists ?? {}) };
      for (const { patch } of a.items)
        for (const [k, v] of [
          ['univers', patch.univers],
          ['rayon', patch.rayon],
          ['famille', patch.famille],
          ['sousFamille', patch.sousFamille],
          ['collection', patch.collection],
          ['saison', patch.saison],
          ['gamme', patch.gamme],
          ['gender', patch.gender],
          ['material', patch.material],
          ['sizes', patch.sizes],
          ['packType', patch.packType],
        ] as [ListKey, string | undefined][]) {
          const cur = lists[k] ?? listValues(s, k);
          if (v?.trim() && !cur.some((x) => x.toLowerCase() === v.trim().toLowerCase())) lists[k] = [...cur, v.trim()];
        }
      let classTree = s.settings.classTree;
      let leaves = s.settings.classLeaves;
      const products = s.products.map((p) => {
        const patch = patches.get(p.id);
        if (!patch) return p;
        const next: Product = { ...p, ...patch };
        if (patch.paSupplier) next.pa = Math.round(patch.paSupplier.price * fxRate(s, patch.paSupplier.currency) * 100) / 100;
        if (patch.description) {
          const en = patch.description.en?.trim();
          const fr = patch.description.fr?.trim();
          next.description = en || fr ? { ...(en ? { en } : {}), ...(fr ? { fr } : {}) } : undefined;
        }
        if (patch.supplierRef !== undefined) next.supplierRef = patch.supplierRef.trim() || undefined;
        if (patch.oldRef !== undefined) next.oldRef = patch.oldRef.trim().toUpperCase() || undefined;
        if (patch.ean !== undefined && !patch.ean) next.ean = '';
        // Champs du pack et du développement
        const { packType, designer, artworkDeadline } = patch;
        delete (next as Partial<ProductPatch>).packType;
        delete (next as Partial<ProductPatch>).designer;
        delete (next as Partial<ProductPatch>).artworkDeadline;
        if (packType !== undefined || designer !== undefined || artworkDeadline !== undefined)
          next.pack = {
            ...p.pack,
            ...(packType !== undefined ? { type: packType } : {}),
            ...(designer !== undefined ? { designer } : {}),
            ...(artworkDeadline !== undefined ? { artworkDeadline } : {}),
          };
        if (patch.sizes !== undefined) next.sizes = patch.sizes.trim() || undefined;
        if (patch.reappro !== undefined) next.reappro = patch.reappro.trim().toUpperCase() || undefined;
        if (patch.color !== undefined) next.color = patch.color.trim() || undefined;
        if (patch.pantone !== undefined) next.pantone = patch.pantone.trim().toUpperCase() || undefined;
        if (patch.colorHex !== undefined) next.colorHex = patch.colorHex || undefined;
        // Familles et sous-familles rattachées à leur rayon (arborescence de la fiche)
        if (next.rayon && next.famille && (patch.rayon !== undefined || patch.famille !== undefined || patch.sousFamille !== undefined))
          classTree = treeAdd(classTree, next.rayon, next.famille, next.sousFamille);
        if (patch.sousSousFamille !== undefined) next.sousSousFamille = patch.sousSousFamille.trim() || undefined;
        if (next.rayon && next.famille && next.sousFamille && next.sousSousFamille && patch.sousSousFamille !== undefined)
          leaves = leafAdd(leaves, next.rayon, next.famille, next.sousFamille, next.sousSousFamille);
        return next;
      });
      return { ...s, brands, settings: { ...s.settings, lists, ...(classTree ? { classTree } : {}), ...(leaves ? { classLeaves: leaves } : {}) }, products };
    }
    case 'setPriceGrid':
      return mapP(s, a.productId, (p) => ({ ...p, priceGrid: { ...a.data, at: TODAY } }));
    case 'importPriceGrids': {
      const by = new Map(a.items.map((i) => [i.productId, i.data]));
      return { ...s, products: s.products.map((p) => (by.has(p.id) ? { ...p, priceGrid: { ...p.priceGrid, ...by.get(p.id)!, source: a.source, at: TODAY } } : p)) };
    }
    case 'setProductCustoms':
      return mapP(s, a.productId, (p) => {
        const c: ProductCustoms = {
          ...(a.customs.hs?.trim() ? { hs: a.customs.hs.trim() } : {}),
          ...(a.customs.duty !== undefined ? { duty: a.customs.duty } : {}),
          ...(a.customs.antidumping ? { antidumping: a.customs.antidumping } : {}),
        };
        return { ...p, customs: Object.keys(c).length ? c : undefined };
      });
    case 'setLanded':
      return { ...s, settings: { ...s.settings, landed: a.landed } };
    case 'setPriceParams':
      return { ...s, settings: { ...s.settings, priceParams: a.params } };
    case 'setPpwr':
      return mapP(s, a.productId, (p) => ({ ...p, ppwr: { ...p.ppwr, ...a.data, at: nowStamp(), by: me } }));
    case 'addPpwrDocs':
      return mapP(s, a.productId, (p) => ({
        ...p,
        ppwr: { ...p.ppwr, docs: [...(p.ppwr?.docs ?? []), ...a.docs.map((d) => ({ ...d, uploadedAt: nowStamp(), uploadedBy: me }))] },
      }));
    case 'removePpwrDoc':
      return mapP(s, a.productId, (p) => ({ ...p, ppwr: { ...p.ppwr, docs: (p.ppwr?.docs ?? []).filter((d) => d.id !== a.docId) } }));
    case 'setCompliance':
      return mapP(s, a.productId, (p) => ({ ...p, compliance: { ...p.compliance, ...a.data } }));
    case 'addComplianceDocs':
      return mapP(s, a.productId, (p) => ({
        ...p,
        compliance: { ...p.compliance, docs: [...(p.compliance?.docs ?? []), ...a.docs.map((d) => ({ ...d, uploadedAt: nowStamp(), uploadedBy: me }))] },
      }));
    case 'removeComplianceDoc':
      return mapP(s, a.productId, (p) => ({ ...p, compliance: { ...p.compliance, docs: (p.compliance?.docs ?? []).filter((d) => d.id !== a.docId) } }));
    case 'requestCompliance':
      return mapP(s, a.productId, (p) => {
        const prev = p.compliance?.request;
        // Une demande encore ouverte est complétée (réponses gardées) ; sinon nouvelle demande
        const keep = prev && !prev.closedAt ? prev : undefined;
        const items = [...new Set([...(keep?.items ?? []), ...a.items])].sort((x, y) => REQUEST_ITEMS.findIndex((i) => i.key === x) - REQUEST_ITEMS.findIndex((i) => i.key === y));
        return { ...p, compliance: { ...p.compliance, request: { at: nowStamp(), by: me, items, note: a.note?.trim() || keep?.note, answers: keep?.answers } } };
      });
    case 'closeComplianceRequest':
      return mapP(s, a.productId, (p) => ({ ...p, compliance: { ...p.compliance, request: p.compliance?.request && { ...p.compliance.request, closedAt: nowStamp() } } }));
    case 'answerCompliance':
      return mapP(s, a.productId, (p) => {
        const def = reqItem(a.key)!;
        const r = p.compliance!.request!;
        const ans = { values: a.values, rows: a.rows, files: a.files?.map((f) => f.id), at: nowStamp(), by: me };
        const docs = (a.files ?? []).map((f) => ({ ...f, docType: def.docType ?? 'Autre', uploadedAt: nowStamp(), uploadedBy: me }));
        let ppwr: PpwrData = p.ppwr ?? {};
        let compliance: ComplianceData = { ...p.compliance, request: { ...r, answers: { ...r.answers, [a.key]: ans } } };
        if (docs.length) {
          if (def.area === 'ppwr') ppwr = { ...ppwr, docs: [...(ppwr.docs ?? []), ...docs] };
          else compliance = { ...compliance, docs: [...(compliance.docs ?? []), ...docs.map((d) => ({ ...d, area: def.area }))] };
        }
        const applied = applyAnswer(a.key, ans, ppwr, compliance);
        return { ...p, ppwr: applied.ppwr, compliance: applied.compliance };
      });
    case 'setPpwrCompany':
      return {
        ...s,
        settings: {
          ...s.settings,
          ppwr: Object.fromEntries(
            Object.entries(a.company)
              .map(([k, v]) => [k, (v ?? '').trim()])
              .filter(([, v]) => v),
          ),
        },
      };
    case 'addClassNode': {
      const classTree = treeAdd(s.settings.classTree, a.rayon, a.famille, a.sousFamille);
      if (!a.sousFamille || !a.sousSousFamille) return { ...s, settings: { ...s.settings, classTree } };
      return { ...s, settings: { ...s.settings, classTree, classLeaves: leafAdd(s.settings.classLeaves, a.rayon, a.famille, a.sousFamille, a.sousSousFamille) } };
    }
    case 'importClassTree': {
      // Rayons du fichier en tête de liste, puis les autres rayons connus (toujours utilisables)
      const old = s.settings.lists?.rayon ?? DEFAULT_LISTS.rayon;
      const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
      // Rayons d'un précédent import remplacé : retirés s'ils ne sont plus dans le fichier ni utilisés par un produit
      const dropped = (r: string) => (a.dropRayons ?? []).some((d) => same(d, r)) && !s.products.some((p) => same(p.rayon ?? '', r));
      const rayon = [...a.rayons, ...old.filter((r) => !a.rayons.some((x) => same(x, r)) && !dropped(r))];
      return { ...s, settings: { ...s.settings, classTree: a.tree, classCodes: a.codes, classLeaves: a.leaves ?? {}, lists: { ...(s.settings.lists ?? {}), rayon } } };
    }
    case 'removeClassNode': {
      if (a.sousFamille && a.sousSousFamille) {
        const k = classKey(a.rayon, a.famille, a.sousFamille);
        const leaves = { ...(s.settings.classLeaves ?? {}) };
        leaves[k] = (leaves[k] ?? []).filter((x) => x !== a.sousSousFamille);
        return { ...s, settings: { ...s.settings, classLeaves: leaves } };
      }
      const tree = structuredClone(s.settings.classTree ?? {});
      const fam = tree[a.rayon] ?? {};
      if (a.sousFamille) fam[a.famille] = (fam[a.famille] ?? []).filter((x) => x !== a.sousFamille);
      else delete fam[a.famille];
      tree[a.rayon] = fam;
      return { ...s, settings: { ...s.settings, classTree: tree } };
    }
    case 'setList':
      return { ...s, settings: { ...s.settings, lists: { ...(s.settings.lists ?? {}), [a.key]: [...new Set(a.values.map((v) => v.trim()).filter(Boolean))] } } };
    case 'renameListValue': {
      const from = a.from.trim().toLowerCase();
      const to = a.to.trim();
      const values = listValues(s, a.key);
      const merged = values.some((v) => v.toLowerCase() === to.toLowerCase() && v.toLowerCase() !== from);
      const list = merged ? values.filter((v) => v.toLowerCase() !== from) : values.map((v) => (v.toLowerCase() === from ? to : v));
      const same = (v?: string) => v?.trim().toLowerCase() === from;
      const products = s.products.map((p) => {
        if (a.key === 'packType') return same(p.pack.type) ? { ...p, pack: { ...p.pack, type: to } } : p;
        const k = a.key;
        return same(p[k]) ? { ...p, [k]: to } : p;
      });
      return { ...s, products, settings: { ...s.settings, lists: { ...(s.settings.lists ?? {}), [a.key]: list } } };
    }
    case 'setBrands':
      // Les fichiers de l'espace marque sont conservés (la liste des marques ne les porte pas toujours)
      return {
        ...s,
        brands: a.brands.map((b) => {
          const old = s.brands.find((x) => x.id === b.id);
          const assets = b.assets ?? old?.assets;
          const mockupPrompt = b.mockupPrompt ?? old?.mockupPrompt;
          return { ...b, name: b.name.trim(), tagline: b.tagline.trim(), ...(assets ? { assets } : {}), ...(mockupPrompt ? { mockupPrompt } : {}) };
        }),
      };
    case 'addBrandAssets': {
      const stamp = nowStamp();
      return {
        ...s,
        brands: s.brands.map((b) => (b.id === a.brandId ? { ...b, assets: [...(b.assets ?? []), ...a.files.map((f) => ({ ...f, kind: a.kind, uploadedAt: stamp, uploadedBy: me }))] } : b)),
      };
    }
    case 'setVisualPrompt': {
      const visualPrompts = { ...(s.settings.visualPrompts ?? {}) };
      if (a.text.trim()) visualPrompts[a.kind] = a.text.trim();
      else delete visualPrompts[a.kind];
      return { ...s, settings: { ...s.settings, visualPrompts } };
    }
    case 'setBrandPrompt':
      return {
        ...s,
        brands: s.brands.map((b) => {
          if (b.id !== a.brandId) return b;
          const { mockupPrompt: _old, ...rest } = b;
          void _old;
          return a.text.trim() ? { ...rest, mockupPrompt: a.text.trim() } : rest;
        }),
      };
    case 'removeBrandAsset':
      return { ...s, brands: s.brands.map((b) => (b.id === a.brandId ? { ...b, assets: (b.assets ?? []).filter((x) => x.fileId !== a.fileId) } : b)) };
    case 'setProductText':
      return mapP(s, a.productId, (p) => {
        const en = a.description.en?.trim();
        const fr = a.description.fr?.trim();
        return { ...p, name: a.name.trim(), description: en || fr ? { ...(en ? { en } : {}), ...(fr ? { fr } : {}) } : undefined };
      });
    case 'setDesignations':
      return mapP(s, a.productId, (p) => {
        // Résultat pour une ancienne désignation (elle a changé entre-temps) : ignoré, une nouvelle traduction suivra
        if (a.designations.status === 'done' && a.designations.source !== p.name.trim()) return p;
        const prev = p.designations;
        // Corrections à la main gardées tant que la désignation est la même
        const same = !!prev && prev.source === a.designations.source;
        const keep = same ? (prev.edited ?? []) : [];
        const keepShort = same ? (prev.editedShort ?? []) : [];
        const texts = { ...a.designations.texts };
        for (const l of keep) if (prev?.texts[l]) texts[l] = prev.texts[l];
        const short = a.designations.short ? { ...a.designations.short } : same ? prev.short && { ...prev.short } : undefined;
        if (short) for (const l of keepShort) if (prev?.short?.[l]) short[l] = prev.short[l];
        return {
          ...p,
          designations: {
            ...a.designations,
            texts,
            short: short && Object.keys(short).length ? short : undefined,
            edited: keep.length ? keep : undefined,
            editedShort: keepShort.length ? keepShort : undefined,
          },
        };
      });
    case 'editDesignation':
      return mapP(s, a.productId, (p) => {
        const d = p.designations ?? { source: p.name.trim(), texts: {}, status: 'done' as const, at: nowStamp() };
        let next = d;
        if (a.text !== undefined && a.lang !== 'fr') {
          const lang = a.lang;
          const text = a.text.trim();
          const edited = [...new Set([...(d.edited ?? []).filter((l) => l !== lang), ...(text ? [lang] : [])])];
          next = { ...next, texts: { ...next.texts, [lang]: text || undefined }, edited: edited.length ? edited : undefined };
        }
        if (a.short !== undefined) {
          const text = a.short.trim();
          const editedShort = [...new Set([...(d.editedShort ?? []).filter((l) => l !== a.lang), ...(text ? [a.lang] : [])])];
          next = { ...next, short: { ...next.short, [a.lang]: text || undefined }, editedShort: editedShort.length ? editedShort : undefined };
        }
        return { ...p, designations: next };
      });
    case 'setVisuals':
      return mapP(s, a.productId, (p) => {
        // Résultat pour une photo qui n'est plus la source demandée : ignoré (une nouvelle création suivra).
        // Une nouvelle demande (« Recréer », prise en charge) peut, elle, changer de photo source.
        const request = a.visuals.status === 'pending' || a.visuals.status === 'running';
        if (!request && p.visuals?.source && p.visuals.source !== a.visuals.source) return p;
        const kinds = new Set((a.photos ?? []).map((x) => x.kind));
        // Les nouveaux visuels remplacent les anciens du même type, à la fin de la galerie (après les photos déposées)
        const rest = allPhotos(p).filter((x) => !(x.kind && kinds.has(x.kind)));
        const list = [...rest, ...(a.photos ?? [])];
        const seen = new Set<string>();
        const uniq = list.filter((x) => !seen.has(x.fileId) && seen.add(x.fileId));
        return { ...p, photo: uniq[0], photos: uniq.length > 1 ? uniq.slice(1) : undefined, visuals: a.visuals };
      });
    case 'addProductPhotos': {
      const add = new Map(a.items.map((i) => [i.productId, i]));
      return {
        ...s,
        products: s.products.map((p) => {
          const i = add.get(p.id);
          if (!i) return p;
          const list = [...allPhotos(p), ...i.photos];
          const main = i.main ? list.find((x) => x.fileId === i.main) : undefined;
          return withPhotos(p, main ? [main, ...list.filter((x) => x !== main)] : list);
        }),
      };
    }
    case 'setPackFilePreview':
      return mapP(s, a.productId, (p) => {
        const tr = trackOf(p, a.target);
        return putTrack(p, a.target, { files: (tr.files ?? []).map((f) => (f.id === a.fileId ? { ...f, preview: a.preview, previewSize: a.previewSize } : f)) });
      });
    case 'addPackFiles':
      if (a.target === 'display')
        return mapP(s, a.productId, (p) => {
          const d = p.display!;
          const files = d.files ?? [];
          const stamp = nowStamp();
          let version = Math.max(d.artworkVersions, ...files.filter((f) => f.kind === 'pack').map((f) => f.version ?? 0));
          const added: PackFile[] = a.files.map((f) => ({ ...f, kind: a.kind, version: a.kind === 'pack' ? ++version : undefined, uploadedAt: stamp, uploadedBy: me }));
          const next = {
            ...d,
            files: [...files, ...added],
            startedAt: a.kind === 'pack' || a.kind === 'crea' ? (d.startedAt ?? stamp) : d.startedAt,
            dieCut: a.kind === 'diecut' ? ('received' as const) : d.dieCut,
          };
          // Nouvelle version du display : le circuit (re)part de la Direction
          if (a.kind === 'pack')
            return {
              ...p,
              display: {
                ...next,
                validations: { direction: { state: 'pending' }, moinard: { state: 'todo' }, fournisseur: { state: 'todo' } },
                sentToSupplier: false,
                artworkVersions: Math.max(d.artworkVersions, version),
              },
            };
          return { ...p, display: next };
        });
      return mapP(s, a.productId, (p) => {
        const files = p.pack.files ?? [];
        const stamp = nowStamp();
        // Numérotation à la suite des versions déjà déclarées (pas de V1 après une V3)
        let version = Math.max(p.pack.artworkVersions, ...files.filter((f) => f.kind === 'pack').map((f) => f.version ?? 0));
        const added: PackFile[] = a.files.map((f) => ({
          ...f,
          kind: a.kind,
          version: a.kind === 'pack' ? ++version : undefined,
          uploadedAt: stamp,
          uploadedBy: me,
        }));
        // Seul le travail du designer (pack, dossier) vaut démarrage du pack ; un die cut déposé = reçu
        const pack = {
          ...p.pack,
          files: [...files, ...added],
          startedAt: a.kind === 'pack' || a.kind === 'crea' ? (p.pack.startedAt ?? stamp) : p.pack.startedAt,
          dieCut: a.kind === 'diecut' ? ('received' as const) : p.pack.dieCut,
        };
        if (a.kind === 'pack') {
          // Nouvelle version du pack = soumise au circuit (Direction)
          // Pack uploadé = envoyé en validation : le circuit (re)part de la Direction, la nouvelle version repasse chez chacun
          const v = { direction: { state: 'pending' as const }, moinard: { state: 'todo' as const }, fournisseur: { state: 'todo' as const } };
          return { ...p, pack: { ...pack, validations: v, sentToSupplier: false, newRequest: undefined, artworkVersions: Math.max(p.pack.artworkVersions, version) } };
        }
        return { ...p, pack };
      });
    case 'requestNewPack':
      return mapP(s, a.productId, (p) => ({
        ...p,
        pack: {
          ...p.pack,
          // Le pack actuel devient la référence « ancien pack » du designer
          files: (p.pack.files ?? []).map((f) => (f.kind === 'pack' ? { ...f, kind: 'oldpack' as const, name: `V${f.version ?? ''} - ${f.name}` } : f)),
          validations: { direction: { state: 'todo' }, moinard: { state: 'todo' }, fournisseur: { state: 'todo' } },
          sentToSupplier: false,
          rejection: undefined,
          newRequest: { at: nowStamp(), by: me, reason: a.reason.trim() },
        },
      }));
    case 'setPackBrief':
      return mapP(s, a.productId, (p) => ({ ...p, pack: { ...p.pack, brief: a.brief.trim() || undefined } }));
    case 'removePackFile':
      return mapP(s, a.productId, (p) => putTrack(p, a.target, { files: (trackOf(p, a.target).files ?? []).filter((f) => f.id !== a.fileId) }));
    case 'reassignPack':
      return mapP(s, a.productId, (p) => {
        let deadline = p.pack.artworkDeadline;
        if (a.deadline) deadline = a.deadline;
        else if (a.weekOf) {
          // Même jour ouvré dans la semaine cible
          const day = Math.min(4, (parse(deadline).getUTCDay() + 6) % 7);
          deadline = addDays(weekStart(a.weekOf), day);
        }
        return {
          ...p,
          devDeadline: a.weekOf || a.deadline ? deadline : p.devDeadline,
          pack: { ...p.pack, designer: a.designer ?? p.pack.designer, artworkDeadline: deadline },
        };
      });
    case 'toggleUrgent':
      return mapP(s, a.productId, (p) => ({ ...p, urgent: !p.urgent }));
    case 'clearErpUpdate':
      return mapP(s, a.productId, (p) => ({ ...p, erpUpdate: undefined }));
    case 'setMatrix':
      return mapP(s, a.productId, (p) => {
        const checked = { ...p.matrix?.checked };
        for (const c of Object.keys(a.values)) {
          // Une valeur modifiée par le fournisseur doit être revalidée ; saisie par JONAS, elle vaut validation
          if (!MATRIX_CHECK_CODES.has(c)) continue;
          if (isSupplier(currentUser(s)) || !a.values[c].trim()) delete checked[c];
          else checked[c] = { at: nowStamp(), by: me };
        }
        const values = { ...p.matrix?.values };
        const proposed = { ...p.matrix?.proposed };
        const patch: Partial<Product> = {};
        for (const [c, v] of Object.entries(a.values)) {
          // Carton : la valeur va sur la fiche produit (une seule valeur dans l'app)
          if (c in LINKED_CARTON) {
            const n = Number(v.replace(',', '.'));
            if (n > 0) (patch as Record<string, number>)[LINKED_CARTON[c]] = LINKED_CARTON[c] === 'pcb' ? Math.round(n) : n;
            continue;
          }
          if (v.trim()) values[c] = v.trim();
          else delete values[c];
          if (a.proposed && v.trim()) proposed[c] = true;
          else delete proposed[c];
        }
        const q = { ...p, ...patch };
        if ((patch.cartonL || patch.cartonW || patch.cartonH) && q.cartonL && q.cartonW && q.cartonH) q.cbmCarton = Math.round(((q.cartonL * q.cartonW * q.cartonH) / 1e6) * 10000) / 10000;
        return { ...q, matrix: { values, checked, proposed: Object.keys(proposed).length ? proposed : undefined, at: nowStamp(), by: me } };
      });
    case 'addLot':
      return mapP(s, a.productId, (p) => ({
        ...p,
        lots: [...(p.lots ?? []), { ...a.lot, lot: a.lot.lot.trim(), id: `LOT-${Date.now().toString(36)}-${(p.lots?.length ?? 0) + 1}`, at: nowStamp(), by: me }],
      }));
    case 'removeLot':
      return mapP(s, a.productId, (p) => ({ ...p, lots: (p.lots ?? []).filter((l) => l.id !== a.lotId) }));
    case 'checkMatrix':
      return mapP(s, a.productId, (p) => {
        const checked = { ...p.matrix?.checked };
        // Valeur proposée (IA, règles) vérifiée par JONAS : elle devient une valeur normale
        if (p.matrix?.proposed?.[a.code]) {
          const proposed = { ...p.matrix.proposed };
          if (a.ok) delete proposed[a.code];
          return { ...p, matrix: { ...p.matrix, proposed: Object.keys(proposed).length ? proposed : undefined } };
        }
        if (a.ok) checked[a.code] = { at: nowStamp(), by: me };
        else delete checked[a.code];
        return { ...p, matrix: { values: { ...p.matrix?.values }, ...p.matrix, checked } };
      });
    case 'setPackExisting':
      return mapP(s, a.productId, (p) => {
        if (a.on) {
          const prev = { validations: p.pack.validations, developed: p.developed, devStage: p.devStage, nextAction: p.nextAction };
          const validations = Object.fromEntries(VALIDATION_STEPS.map((st) => [st, { state: 'done' as const, date: TODAY }])) as Product['pack']['validations'];
          return {
            ...p,
            developed: true,
            urgent: false,
            devStage: DEV_STAGES.length - 1,
            nextAction: 'Passer commande',
            pack: { ...p.pack, validations, existing: { at: nowStamp(), by: me, prev } },
          };
        }
        const prev = p.pack.existing!.prev;
        const { existing: _e, ...pack } = p.pack;
        return { ...p, developed: prev.developed, devStage: prev.devStage, nextAction: prev.nextAction, pack: { ...pack, validations: prev.validations } };
      });
    case 'markDeveloped':
      return mapP(s, a.productId, (p) => ({ ...p, developed: true, devForced: true, urgent: false, devStage: DEV_STAGES.length - 1, nextAction: 'Passer commande' }));
    case 'advanceDev':
      return mapP(s, a.productId, (p) => {
        const devStage = Math.min(p.devStage + 1, DEV_STAGES.length - 1);
        const developed = devStage >= DEV_STAGES.length - 2; // lancé = référencé
        return {
          ...p,
          devStage,
          developed,
          nextAction: developed ? 'Passer commande' : ['Valider le brief', 'Valider le concept', 'Recevoir l’échantillon', 'Valider l’échantillon', 'Négocier le prix', 'Lancer'][devStage],
        };
      });
    case 'reviseEta':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        etaRevised: a.eta,
        dateHistory: [...c.dateHistory, hist(me, `ETA révisée : ${containerEta(c)} → ${a.eta}`)],
      }));
    case 'fwdConfirm':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        number: a.number,
        seal: a.seal || c.seal,
        etdPlanned: a.etd,
        fwdConfirmedAt: nowStamp(),
        booking: { reminders: [], ...(c.booking ?? {}), vessel: a.vessel, cutoff: a.cutoff ?? c.booking?.cutoff },
        dateHistory: [...c.dateHistory, hist(me, `Conteneur ${a.number}${a.seal ? ` · plomb ${a.seal}` : ''} · ${a.vessel} · ETD ${a.etd}`)],
      }));
    case 'portArrival':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        etaReal: TODAY,
        dateHistory: [...c.dateHistory, hist(me, `Arrivé au port de ${c.portTo} le ${TODAY}`)],
      }));
    case 'setCustoms':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        customs: a.status,
        dateHistory: [...c.dateHistory, hist(me, a.status === 'dedouane' ? 'Marchandise dédouanée' : 'Dédouanement lancé')],
      }));
    case 'planDelivery':
      return mapC(s, a.containerId, (c) => ({
        ...c,
        deliveryDate: a.date,
        dateHistory: [...c.dateHistory, hist(me, `Livraison planifiée à ${c.warehouse} le ${a.date}`)],
      }));
  }
}

// ---------------------------------------------------------------------------
// Journal d'activité : chaque action acceptée est tracée (qui, quoi, quand)

const JOURNAL_MAX = 3000;
let journalSeq = Date.now();

/** Création automatique des images des coloris : arrêt après 3 essais */
export const COLORWAY_MAX_TRIES = 3;
/** Actions lancées par l'application (automatismes) : notées au journal au nom de « Système », pas de l'utilisateur connecté */
const SYSTEM_ACTIONS = new Set<Action['type']>(['setColorwayImages']);

function describe(s: State, a: Action): { target?: string; text: string } | null {
  const ref = (id: string) => s.products.find((p) => p.id === id)?.ref ?? id;
  const ctn = (id: string) => s.containers.find((x) => x.id === id)?.number ?? id;
  switch (a.type) {
    case 'login':
    case 'reset':
      return null;
    case 'signProforma':
      return {
        target: a.id,
        text: `Proforma signée et tamponnée (expédition demandée ${a.etdWanted})${a.force ? ` · SIGNATURE FORCÉE malgré les contrôles : ${a.force.trim()}` : ''}`,
      };
    case 'attachProformaSource':
      return { target: a.id, text: `Proforma du fournisseur jointe : ${a.file.name}` };
    case 'renameProforma':
      return { target: a.id, text: `Intitulé de la proforma modifié : « ${a.title.trim()} »` };
    case 'validateAutoCreation':
      return { target: a.id, text: `Création auto validée (mention retirée de l'intitulé)` };
    case 'setProformaNumbers':
      return { target: a.id, text: `N° de proforma / commande fournisseur / commande TCI mis à jour` };
    case 'createProforma':
      return { target: a.id, text: `Nouvelle proforma ${a.id} : ${a.title}${a.file ? ' (déposée par le fournisseur)' : ''}` };
    case 'cancelProforma':
      return { target: a.id, text: `Proforma annulée : ${a.reason.trim()}` };
    case 'restoreProforma':
      return { target: a.id, text: 'Proforma rétablie' };
    case 'addProformaLines':
      return { target: a.id, text: `${a.id} : ${a.lines.length} produit(s) ajouté(s)` };
    case 'cancelLine':
      return { target: a.id, text: `Produit ${ref(a.productId)} annulé sur la proforma${a.reason?.trim() ? ` : ${a.reason.trim()}` : ''}` };
    case 'restoreLine':
      return { target: a.id, text: `Produit ${ref(a.productId)} rétabli sur la proforma` };
    case 'setProformaLine': {
      // Valeurs réellement enregistrées : quantité arrondie au colis complet, prix à 4 décimales
      const l0 = s.proformas.find((x) => x.id === a.id)?.lines.find((l) => l.productId === a.productId);
      const pcb = s.products.find((p) => p.id === a.productId)?.pcb;
      const qty = a.qty !== undefined ? roundToCarton(a.qty, pcb) : undefined;
      const price = a.price !== undefined ? Math.round(a.price * 10000) / 10000 : undefined;
      return {
        target: a.id,
        text: `Produit ${ref(a.productId)} modifié sur la commande${qty !== undefined ? ` · qté ${l0?.qty ?? '—'} → ${qty}${qty !== a.qty ? ` (saisi ${a.qty}, arrondi au colis de ${pcb})` : ''}` : ''}${price !== undefined ? ` · PA ${l0?.price ?? '—'} → ${price}` : ''}`,
      };
    }
    case 'deleteProforma':
      return { target: a.id, text: 'Proforma supprimée définitivement' };
    case 'cancelOrder':
      return { target: a.id, text: 'Commande JONAS annulée avant proforma' };
    case 'setProductPhoto':
      return { target: a.productId, text: a.photo ? 'Photo du produit ajoutée' : 'Photo du produit retirée' };
    case 'setProductPhotos':
      return { target: a.productId, text: `Photos du produit : ${a.photos.length}` };
    case 'setDesignations':
      return a.designations.status === 'done'
        ? { target: a.productId, text: `Désignation traduite pour les packs (${Object.keys(a.designations.texts).length} langues)` }
        : a.designations.status === 'failed'
          ? { target: a.productId, text: 'Traduction de la désignation impossible' }
          : null;
    case 'editDesignation':
      return {
        target: a.productId,
        text: [
          a.text !== undefined ? `Désignation ${a.lang.toUpperCase()} corrigée : ${a.text.trim()}` : '',
          a.short !== undefined ? `Désignation courte ${a.lang.toUpperCase()} corrigée : ${a.short.trim()}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      };
    case 'setVisuals':
      return a.visuals.status === 'done'
        ? { target: a.productId, text: `Visuels créés automatiquement : fond blanc et ambiance${a.visuals.demo ? ' (aperçu démo)' : ''}` }
        : a.visuals.status === 'failed'
          ? { target: a.productId, text: `Création des visuels impossible${a.visuals.error ? ` : ${a.visuals.error}` : ''}` }
          : null;
    case 'setProductText':
      return { target: a.productId, text: `Désignation et description mises à jour : ${a.name.trim()}` };
    case 'setList':
      return { text: `Liste « ${LIST_LABELS[a.key]} » : ${a.values.length} valeur(s)` };
    case 'renameListValue':
      return { text: `${LIST_LABELS[a.key]} : « ${a.from} » renommé en « ${a.to} » (${listUsage(s, a.key, a.from)} produit(s))` };
    case 'setVisualPrompt':
      return { text: `Consigne ChatGPT « ${a.kind === 'blanc' ? 'Fond blanc' : a.kind === 'ambiance' ? 'Ambiance' : 'Mockup marque'} » ${a.text.trim() ? 'modifiée' : 'remise par défaut'}` };
    case 'setBrandPrompt':
      return { target: a.brandId, text: `${s.brands.find((b) => b.id === a.brandId)?.name} : consigne ChatGPT de la marque ${a.text.trim() ? 'modifiée' : 'retirée'}` };
    case 'addBrandAssets':
      return { target: a.brandId, text: `${s.brands.find((b) => b.id === a.brandId)?.name} · ${BRAND_ASSET_LABEL[a.kind]} : ${a.files.length} fichier(s) déposé(s)` };
    case 'removeBrandAsset': {
      const f = s.brands.find((b) => b.id === a.brandId)?.assets?.find((x) => x.fileId === a.fileId);
      return { target: a.brandId, text: `${s.brands.find((b) => b.id === a.brandId)?.name} : fichier retiré (${f?.name ?? ''})` };
    }
    case 'setBrands':
      return { text: `Marques : ${a.brands.map((b) => b.name).join(', ') || 'aucune'}` };
    case 'updateProducts': {
      if (a.items.length === 1) {
        const fields = Object.keys(a.items[0].patch).map((k) => PATCH_LABELS[k as keyof ProductPatch] ?? k);
        return { target: a.items[0].productId, text: `Fiche produit modifiée${a.source === 'excel' ? ' (import Excel)' : ''} : ${fields.join(', ')}` };
      }
      return { text: `${a.items.length} fiches produit mises à jour${a.source === 'excel' ? ' par import Excel' : ''}` };
    }
    case 'addProductPhotos': {
      const n = a.items.reduce((t, i) => t + i.photos.length, 0);
      const mains = a.items.filter((i) => i.main).length;
      return {
        target: a.items.length === 1 ? a.items[0].productId : undefined,
        text: `${n} photo(s) importée(s) pour ${a.items.length} produit(s)${mains ? ` · photo principale choisie d’après le nom du fichier (${mains})` : ''}`,
      };
    }
    case 'updateSupplier':
      return { target: a.supplier.id, text: `Fournisseur modifié : ${a.supplier.name}` };
    case 'requestProforma':
      return { target: a.id, text: 'Commande validée : proforma demandée au fournisseur' };
    case 'setSupplierProfile': {
      const b = s.suppliers.find((x) => x.id === a.supplierId);
      const diff = (l: string, x?: string, y?: string) => ((x ?? '').trim() !== (y ?? '').trim() ? `${l} : ${(x ?? '').trim() || '—'} → ${(y ?? '').trim() || '—'}` : '');
      const changes = [diff('Incoterm', b?.incoterm, a.incoterm), diff('Port', b?.port, a.port), diff('Audit social', b?.audit?.social, a.audit?.social)].filter(Boolean);
      return { target: a.supplierId, text: `Conditions / usine mises à jour${changes.length ? ` · ${changes.join(' ; ')}` : ''}` };
    }
    case 'addSupplier':
      return { target: a.supplier.id, text: `Nouveau fournisseur : ${a.supplier.name} (${a.supplier.city}, ${a.supplier.country})` };
    case 'logSupplierMail':
      return {
        target: a.proformaId ?? a.supplierId,
        text: a.demo ? `E-mail fournisseur préparé (démo) : ${a.subject}` : a.ok ? `E-mail envoyé à ${a.to.join(', ')} : ${a.subject}` : `Échec de l'envoi : ${a.subject}`,
      };
    case 'requestQuotes':
      return {
        target: a.quotations[0].group ?? a.quotations[0].id,
        text: `Demande de prix « ${a.quotations[0].name} »${a.quotations.length > 1 && new Set(a.quotations.map((q) => q.name)).size > 1 ? ` (+${new Set(a.quotations.map((q) => q.name)).size - 1} autre(s))` : ''} ${a.quotations.some((q) => q.mailPending) ? 'enregistrée, e-mail à envoyer, pour' : 'envoyée à'} ${[...new Set(a.quotations.map((q) => s.suppliers.find((x) => x.id === q.supplierId)?.shortName ?? q.supplierId))].join(', ')}`,
      };
    case 'quotesMailed':
      return { target: a.ids[0], text: `Demandes de prix envoyées par e-mail en un seul envoi : ${a.ids.length} demande(s)` };
    case 'submitOffer':
      return { target: a.quotation.id, text: `Offre de ${s.suppliers.find((x) => x.id === a.quotation.supplierId)?.shortName} : ${a.quotation.name} à ${a.quotation.price} ${a.quotation.currency}` };
    case 'answerQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      return { target: a.id, text: `Prix reçu de ${s.suppliers.find((x) => x.id === q?.supplierId)?.shortName} : ${q?.name} à ${a.price} ${q?.currency}` };
    }
    case 'counterQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      return { target: a.id, text: `Contre-offre à ${s.suppliers.find((x) => x.id === q?.supplierId)?.shortName} : ${q?.name} à ${a.price} ${q?.currency} (au lieu de ${q?.price})` };
    }
    case 'acceptCounter': {
      const q = s.quotations.find((x) => x.id === a.id);
      return { target: a.id, text: `${s.suppliers.find((x) => x.id === q?.supplierId)?.shortName} accepte la contre-offre : ${q?.name} à ${q && lastCounter(q)?.price} ${q?.currency}` };
    }
    case 'acceptQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      if (q && sameSupplierSource(s, q)) return { target: q.sourceProductId!, text: `Offre acceptée : ${q.name} → nouveau prix d'achat ${q.price} ${q.currency}, ${a.qty} pcs au panier` };
      return { target: a.ref, text: `Offre acceptée : ${q?.name} (${s.suppliers.find((x) => x.id === q?.supplierId)?.shortName}) → produit ${a.ref} créé, ${a.qty} pcs au panier` };
    }
    case 'duplicateProduct': {
      const src = s.products.find((x) => x.id === a.id);
      return { target: a.ref.trim(), text: `Produit ${src?.ref} dupliqué → ${a.ref.trim()} « ${a.name.trim()} » (EAN ${a.ean})` };
    }
    case 'refuseQuote': {
      const q = s.quotations.find((x) => x.id === a.id);
      return { target: a.id, text: `${q?.status === 'demande' ? 'Demande de prix déclinée' : 'Offre refusée'} : ${q?.name}${a.reason?.trim() ? ` (${a.reason.trim()})` : ''}` };
    }
    case 'deleteQuote':
      return { target: a.id, text: `Offre supprimée : ${s.quotations.find((x) => x.id === a.id)?.name}` };
    case 'setSupplierLogo':
      return { target: a.supplierId, text: `${s.suppliers.find((x) => x.id === a.supplierId)?.shortName} : logo ${a.logo ? 'mis à jour' : 'retiré'}` };
    case 'setSupplierTerms':
      return { text: `${s.suppliers.find((x) => x.id === a.supplierId)?.shortName} : devise ${a.terms.currency}, acompte ${a.terms.depositPct} %, solde J+${a.terms.balanceDays}` };
    case 'requestSplit':
      return { target: a.id, text: `Demande d'expédition partielle : ${a.reason}` };
    case 'acceptSplit':
      return { target: a.id, text: 'Expédition partielle acceptée : reliquat créé' };
    case 'refuseSplit':
      return { target: a.id, text: a.reason ? `Expédition partielle refusée : ${a.reason}` : 'Demande d’expédition partielle annulée' };
    case 'reviewPrice':
      return { target: a.id, text: `${a.productIds.length} prix fournisseur ${a.accept ? 'validé(s)' : 'refusé(s)'}` };
    case 'askNewProforma':
      return { target: a.id, text: `Nouvelle proforma demandée au fournisseur : ${a.reason.trim()}` };
    case 'askCarton': {
      const pf = s.proformas.find((x) => x.id === a.id);
      const miss = pf ? missingCarton(s, pf) : [];
      return { target: a.id, text: `m³/carton et dimensions carton demandés au fournisseur par e-mail : ${miss.map((p) => p.ref).join(', ')}` };
    }
    case 'uploadProforma':
      return { target: a.id, text: a.reason ? `Demande de modification déposée : ${a.reason}` : `Proforma déposée (${a.name})` };
    case 'requestPaymentProof':
      return { target: a.id, text: `Copie du virement ${a.kind === 'deposit' ? 'd’acompte' : 'du solde'} demandée par le fournisseur` };
    case 'supplierReschedule': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return { target: a.id, text: `Commande en retard : départ ${pf?.etd ?? '—'} → ${a.etd} · motif : ${a.reason.trim()}` };
    }
    case 'requestLineChange': {
      // Avant → après (valeurs de la commande au moment de la demande)
      const l0 = s.proformas.find((x) => x.id === a.id)?.lines.find((l) => l.productId === a.productId);
      const jonas = !isSupplier(currentUser(s));
      return {
        target: a.id,
        text: `${jonas ? 'Avenant proposé au fournisseur' : 'Demande de modification du fournisseur'} : ${ref(a.productId)}${a.qty !== undefined ? ` · qté ${l0?.qty ?? '—'} → ${a.qty}` : ''}${a.price !== undefined ? ` · prix ${l0?.price ?? '—'} → ${a.price}` : ''} · motif : ${a.reason.trim()}`,
      };
    }
    case 'decideLineChange': {
      const r = s.proformas.find((x) => x.id === a.id)?.changeRequests?.find((x) => x.id === a.requestId);
      return {
        target: a.id,
        text: `${r?.side === 'jonas' ? 'Avenant' : 'Demande de modification'} ${a.accept ? 'accepté(e) et appliqué(e)' : 'refusé(e)'}${r ? ` (${ref(r.productId)})` : ''}${a.forSupplier?.trim() ? ` · pour le fournisseur, accord reçu : ${a.forSupplier.trim()}` : ''}`,
      };
    }
    case 'unsignProforma': {
      const v = s.proformas.find((x) => x.id === a.id)?.versions?.find((x) => x.status === 'signee');
      return { target: a.id, text: `Signature retirée${v ? ` (v${v.version}${v.signature ? `, signée par ${v.signature.by}` : ''})` : ''} · motif : ${a.reason.trim()} · statut → À signer` };
    }
    case 'refuseProformaVersion':
      return { target: a.id, text: `Version de proforma refusée : ${a.reason}` };
    case 'setProformaStatus': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return { target: a.id, text: `Statut : ${pf ? PROFORMA_STATUS_LABEL[pf.status] : '—'} → ${PROFORMA_STATUS_LABEL[a.status]}` };
    }
    case 'markProformaDelivered': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return {
        target: a.id,
        text: pf?.delivered ? `Date de livraison : ${fdate(pf.delivered.on)} → ${fdate(a.date)}` : `Livrée le ${fdate(a.date)} · statut : ${pf ? PROFORMA_STATUS_LABEL[pf.status] : '—'} → ${PROFORMA_STATUS_LABEL.arrive}`,
      };
    }
    case 'payDeposit':
    case 'payBalance': {
      // Paiement : montant et devise notés (non payé → payé)
      const pf = s.proformas.find((x) => x.id === a.id);
      const t = pf ? proformaTotals(s, pf) : undefined;
      const dep = a.type === 'payDeposit';
      const amt = t ? (dep ? (pf!.depositAmount ?? (t.amountCur * pf!.depositPct) / 100) : t.amountCur - (pf!.depositAmount ?? (t.amountCur * pf!.depositPct) / 100)) : undefined;
      return { target: a.id, text: `${dep ? 'Acompte' : 'Solde'} : non payé → payé${amt !== undefined ? ` (${Math.round(amt * 100) / 100} ${t!.currency})` : ''}` };
    }
    case 'addPayment':
      return { target: a.id, text: `Règlement ${a.kind === 'deposit' ? 'd’acompte' : 'de solde'} : ${a.amount} (${a.date})` };
    case 'removePayment':
      return { target: a.id, text: 'Règlement retiré' };
    case 'validatePack': {
      const p = s.products.find((x) => x.id === a.productId);
      const st = p && VALIDATION_STEPS.find((v) => p.pack.validations[v].state !== 'done');
      const st2 = p && a.target === 'display' && p.display ? VALIDATION_STEPS.find((v) => p.display!.validations[v].state !== 'done') : st;
      const skip =
        MOINARD_OFF && st2 === 'direction' ? ' — Moinard désactivé, envoyé directement au fournisseur' : MOINARD_OFF && st2 === 'moinard' ? ' — Moinard désactivé, envoyé au fournisseur' : '';
      return { target: ref(a.productId), text: `${a.target === 'display' ? 'Display' : 'Pack'} validé${st2 ? ` (étape ${VALIDATION_LABELS[st2]})` : ''}${skip}` };
    }
    case 'validateLegal':
      return { target: ref(a.productId), text: a.via === 'ia' ? 'Partie légale validée par le contrôle IA du pack (à la place de Moinard)' : 'Validation légale forcée (sans Moinard)' };
    case 'rejectPack':
      return {
        target: ref(a.productId),
        text: `${a.target === 'display' ? 'Display' : 'Pack'} refusé, retour au designer${a.reason?.trim() ? ` — modifications demandées : ${a.reason.trim()}` : ''}`,
      };
    case 'requestDieCut':
      return { target: ref(a.productId), text: a.target === 'display' ? 'Die cut du display demandé' : 'Die cut demandé' };
    case 'askSupplierInfo': {
      const asked = a.productIds.map((id) => s.products.find((p) => p.id === id)).filter((p): p is Product => !!p && supplierAskItems(s, p, a).length > 0);
      const what = SUPPLIER_ASK_KINDS.filter((k) => a.what.includes(k)).map((k) => SUPPLIER_ASK_LABELS[k]);
      return {
        target: a.pfId ?? (asked.length === 1 ? asked[0].ref : undefined),
        text: `Demandé au fournisseur par e-mail (${what.join(', ')}${a.photosAll ? ', photos HD de tous les articles' : ''}) : ${asked.map((p) => p.ref).join(', ')}`,
      };
    }
    case 'receiveDieCut':
      return { target: ref(a.productId), text: a.target === 'display' ? 'Die cut du display reçu' : 'Die cut reçu' };
    case 'uploadArtwork':
      return { target: ref(a.productId), text: 'Nouvelle version d’artwork' };
    case 'forwardPack':
      return { target: ref(a.productId), text: a.target === 'display' ? 'Display transmis au fournisseur' : 'Pack transmis au fournisseur' };
    case 'resendPack':
      return { target: ref(a.productId), text: a.target === 'display' ? 'Display renvoyé au fournisseur' : 'Pack renvoyé au fournisseur' };
    case 'setDisplay':
      return {
        target: ref(a.productId),
        text: a.display ? `Display : ${a.display.type}${a.display.qty ? ` × ${a.display.qty}` : ''}${a.display.pcsPerDisplay ? ` (${a.display.pcsPerDisplay} pcs/display)` : ''}` : 'Display retiré',
      };
    case 'allocate':
      return { target: ctn(a.containerId), text: `${a.qty} pcs ${ref(a.productId)} affectées (${a.proformaId})` };
    case 'deallocate':
      return { target: ctn(a.containerId), text: `${ref(a.productId)} retiré du conteneur` };
    case 'setProformaEtd': {
      const pf = s.proformas.find((x) => x.id === a.id);
      return { target: a.id, text: `Date de départ : ${pf ? `${pf.etd} (${weekLabelOf(pf.etd)})` : '—'} → ${a.etd} (${weekLabelOf(a.etd)})` };
    }
    case 'setPaymentProof':
      return { target: a.id, text: `Copie du virement ${a.kind === 'deposit' ? 'd’acompte' : 'de solde'} déposée : ${a.file.name}` };
    case 'deleteContainer': {
      const c = s.containers.find((x) => x.id === a.containerId);
      const n = c?.allocations.reduce((t, x) => t + x.qty, 0) ?? 0;
      return { text: `Conteneur ${c?.number ?? a.containerId} supprimé${n ? ` (${n} pcs remises à affecter)` : ''}` };
    }
    case 'setAllocationQty':
      return { target: ctn(a.containerId), text: `${ref(a.productId)} : ${a.qty} pcs dans le conteneur (${a.proformaId})` };
    case 'createContainer':
      return { text: 'Conteneur créé' };
    case 'autoLoad':
      return { text: `Plan de chargement préparé pour ${a.proformaId}` };
    case 'requestPfBooking':
      return { text: `${a.proformaId} : booking demandé au fournisseur (${a.containers} × 40HC, ${a.dateWanted})` };
    case 'remindPfBooking':
      return { text: `${a.proformaId} : relance booking` };
    case 'cancelPfBooking':
      return { text: `${a.proformaId} : demande de booking annulée` };
    case 'ackPfBooking':
      return { text: `${a.proformaId} : booking pris en compte par le fournisseur (marchandise prête le ${a.readyDate})` };
    case 'approveShortBooking':
      return { text: `${a.proformaId} : date de marchandise prête à moins de 21 jours validée par JONAS` };
    case 'generatePiFromLines':
      return { target: a.id, text: `PI générée depuis les lignes de la commande (${a.file.name}) : remplace le fichier du fournisseur, à faire confirmer par lui` };
    case 'proposePfBooking':
      return { text: `${a.proformaId} : proposition de booking ${a.carrier} ${a.bookingNo} (départ ${a.etd})` };
    case 'acceptPfBooking':
      return { text: `${a.proformaId} : proposition de booking acceptée` };
    case 'rejectPfBooking':
      return { text: `${a.proformaId} : proposition de booking refusée (${a.reason})` };
    case 'validatePlan':
      return { target: ctn(a.containerId), text: 'Plan de chargement validé' };
    case 'requestPlan':
      return { target: ctn(a.containerId), text: 'Plan de chargement demandé au fournisseur' };
    case 'proposePlan':
      return { target: ctn(a.containerId), text: 'Plan de chargement modifié par le fournisseur' };
    case 'acceptPlan':
      return { target: ctn(a.containerId), text: 'Plan de chargement validé par le fournisseur' };
    case 'proposeLoadingDate':
      return { target: ctn(a.containerId), text: `Date de chargement proposée : ${a.date}` };
    case 'setLoadingDate': {
      const prev = s.containers.find((c) => c.id === a.containerId)?.loading?.date;
      return { target: ctn(a.containerId), text: `Date de chargement fixée par JONAS : ${prev ?? '—'} → ${a.date}` };
    }
    case 'answerLoadingDate': {
      const prev = s.containers.find((c) => c.id === a.containerId)?.loading?.date;
      return { target: ctn(a.containerId), text: prev && prev !== a.date ? `Date de chargement changée par le fournisseur : ${prev} → ${a.date}` : `Date de chargement validée : ${a.date}` };
    }
    case 'sendProductMessage':
      return {
        target: ref(a.productId),
        text: `Message : ${a.message.text.slice(0, 80)}${
          [a.message.file, ...(a.message.files ?? [])].filter(Boolean).length
            ? ` (📎 ${[a.message.file, ...(a.message.files ?? [])]
                .filter(Boolean)
                .map((f) => f!.name)
                .join(', ')})`
            : ''
        }`,
      };
    case 'readProductChat':
    case 'translateChat':
      return null;
    case 'setPackCheck':
      return {
        target: ref(a.productId),
        text: `Contrôle du pack v${a.check.version} : ${a.check.verdict === 'conforme' ? 'conforme' : a.check.verdict === 'a_corriger' ? 'à corriger' : 'non conforme'}`,
      };
    case 'setAssortment':
      return {
        target: a.productId,
        text: a.items.length
          ? `Assortiment du colis : ${a.items.map((x) => `${x.name} ${x.perCarton}`).join(' · ')} (${a.items.reduce((t, x) => t + x.perCarton, 0)} pcs)`
          : 'Assortiment du colis retiré',
      };
    case 'setColorwayImages': {
      // Tâche automatique : seuls le résultat (créées) et l'échec définitif (3 essais) sont notés, au nom de « Système »
      if (a.status === 'done') return { target: a.productId, text: `Images des coloris créées (${a.images.filter(Boolean).length})${a.demo ? ' · aperçu démo' : ''}` };
      if (a.status !== 'failed') return null;
      const tries = s.products.find((p) => p.id === a.productId)?.marketing?.imagesTries ?? 1;
      return {
        target: a.productId,
        text: tries >= COLORWAY_MAX_TRIES ? `Images des coloris : création impossible après ${tries} essais, arrêt` : `Images des coloris : échec de l'essai ${tries}/${COLORWAY_MAX_TRIES}`,
      };
    }
    case 'setMarketingAdvice':
      return { target: a.productId, text: `Conseil du directeur marketing ${a.advice.brand} : ${a.advice.colorways.map((c) => `${c.name} ${c.share} %`).join(', ')}` };
    case 'setLabelAdvice':
      return { target: ref(a.productId), text: `Avis d'étiquetage : ${a.advice.category}` };
    case 'setContainerNumber':
      return { target: a.containerId, text: `N° de conteneur ${a.number}${a.seal ? ` · plomb ${a.seal}` : ''}` };
    case 'setBookingNo': {
      const prev = s.containers.find((c) => c.id === a.containerId)?.bookingNo;
      return { target: ctn(a.containerId), text: `N° de booking : ${prev ?? '—'} → ${a.bookingNo.trim().toUpperCase()}` };
    }
    case 'addContainerDoc':
      return { target: ctn(a.containerId), text: `Document déposé : ${a.doc}` };
    case 'requestBooking':
      return { target: ctn(a.containerId), text: `Booking demandé à ${a.forwarder ?? s.containers.find((c) => c.id === a.containerId)?.forwarder ?? 'transitaire'}` };
    case 'remindBooking':
      return { target: ctn(a.containerId), text: 'Relance booking' };
    case 'cancelBooking':
      return { target: ctn(a.containerId), text: 'Demande de booking annulée' };
    case 'confirmBooking':
      return { target: ctn(a.containerId), text: 'Booking confirmé' };
    case 'ship': {
      const c = s.containers.find((x) => x.id === a.containerId);
      return {
        target: ctn(a.containerId),
        text: `Départ : ${c ? CONTAINER_STATUS_LABEL[c.status] : '—'} → En transit (départ prévu ${c?.etdPlanned ?? '—'}${c?.etdReal ? `, réel ${c.etdReal}` : ''})`,
      };
    }
    case 'applyBl':
      return { target: ctn(a.containerId), text: `Infos du BL appliquées${a.patch.bl?.number ? ` (BL ${a.patch.bl.number})` : ''}` };
    case 'mergeContainers':
      return { target: ctn(a.keepId), text: `Conteneurs fusionnés : ${a.dropId} → ${a.keepId}` };
    case 'setContainerChecked':
      return { target: ctn(a.containerId), text: a.on ? 'CTN contrôlé' : 'Contrôle du CTN retiré' };
    case 'setContainerNote':
      return { target: ctn(a.containerId), text: a.text.trim() ? `Note épinglée : ${a.text.trim().slice(0, 120)}` : 'Note épinglée retirée' };
    case 'setKnownGap':
      return { target: ctn(a.containerId), text: a.on ? `Écart normal : ${a.ref.trim()}` : `Écart normal retiré : ${a.ref.trim()}` };
    case 'applyPackingList': {
      const c = s.containers.find((x) => x.id === a.containerId);
      const parts = c
        ? a.items
            .map((it) => ({ ref: s.products.find((p) => p.id === it.productId)?.ref ?? it.productId, d: packingChanges(s, c, it).diffs }))
            .filter((x) => x.d.length)
            .map((x) => `${x.ref} : ${x.d.join(', ')}`)
        : [];
      return { target: ctn(a.containerId), text: `Packing list finale appliquée${parts.length ? ` · ${parts.join(' · ')}` : ' (aucun écart)'}` };
    }
    case 'forceArrived':
      return { target: ctn(a.containerId), text: 'Arrivée forcée (rattrapage) : toutes les étapes validées' };
    case 'receive': {
      const gaps = (a.lines ?? []).filter((l) => l.received !== l.expected).length;
      return { target: ctn(a.containerId), text: `Réception${gaps ? ` avec ${gaps} écart(s)` : ' conforme'}` };
    }
    case 'reviseEta': {
      const c = s.containers.find((x) => x.id === a.containerId);
      return { target: ctn(a.containerId), text: `ETA : ${c?.etaRevised ?? c?.etaPlanned ?? '—'} → ${a.eta}` };
    }
    case 'fwdConfirm':
      return { target: ctn(a.containerId), text: `N° de conteneur ${a.number} saisi par le transitaire` };
    case 'setCustoms':
      return { target: ctn(a.containerId), text: a.status === 'dedouane' ? 'Dédouané' : 'Dédouanement lancé' };
    case 'portArrival':
      return { target: ctn(a.containerId), text: 'Arrivé au port' };
    case 'planDelivery':
      return { target: ctn(a.containerId), text: `Livraison planifiée le ${a.date}` };
    case 'advanceDev':
      return { target: ref(a.productId), text: 'Développement : étape suivante' };
    case 'toggleUrgent': {
      const p = s.products.find((x) => x.id === a.productId);
      return { target: ref(a.productId), text: p?.urgent ? 'Retiré de PUSH URGENT' : 'Poussé en urgent' };
    }
    case 'markDeveloped':
      return { target: ref(a.productId), text: 'Marqué développé' };
    case 'clearErpUpdate':
      return { target: ref(a.productId), text: 'ERP mis à jour (tag retiré)' };
    case 'setMatrix': {
      const n = Object.keys(a.values).length;
      // Saisie du fournisseur : on écrit l'ancienne et la nouvelle valeur, pour que JONAS voie exactement ce qui a changé
      if (isSupplier(currentUser(s)) && !a.proposed) {
        const p = s.products.find((x) => x.id === a.productId);
        const label = (c: string) => MATRIX_FIELDS.find((f) => f.code === c)?.fr ?? c;
        const changes = Object.entries(a.values)
          .filter(([c, v]) => (p?.matrix?.values?.[c] ?? '').trim() !== v.trim())
          .map(([c, v]) => `${label(c)} : ${(p?.matrix?.values?.[c] ?? '').trim() || '—'} → ${v.trim() || '—'}`);
        return { target: ref(a.productId), text: `Modifié par le fournisseur · ${changes.join(' ; ') || 'aucun changement'}` };
      }
      return {
        target: ref(a.productId),
        text: `Référencement : ${n} champ${n > 1 ? 's' : ''} ${a.proposed ? 'proposé(s) automatiquement, à vérifier' : 'mis à jour'} (${Object.keys(a.values).slice(0, 8).join(', ')}${n > 8 ? '…' : ''})`,
      };
    }
    case 'addLot':
      return { target: ref(a.productId), text: `Lot ${a.lot.lot.trim()} enregistré${a.lot.qty ? ` · ${a.lot.qty} pcs` : ''}${a.lot.containerId ? ` · ${a.lot.containerId}` : ''}` };
    case 'removeLot':
      return { target: ref(a.productId), text: `Lot ${s.products.find((p) => p.id === a.productId)?.lots?.find((l) => l.id === a.lotId)?.lot ?? a.lotId} retiré` };
    case 'checkMatrix':
      return { target: ref(a.productId), text: `Référencement : ${a.code} ${a.ok ? 'validé par JONAS' : 'à revoir'}` };
    case 'setPackExisting':
      return { target: ref(a.productId), text: a.on ? 'Déjà développé · pack existant : étapes pack sautées' : 'Pack à gérer de nouveau (étapes pack rétablies)' };
    case 'reassignPack':
      return {
        target: ref(a.productId),
        text: a.deadline ? `Date de rendu artwork → ${a.deadline}` : `Réaffecté${a.designer ? ` à ${a.designer}` : ''}${a.weekOf ? ` · semaine du ${a.weekOf}` : ''}`,
      };
    case 'startPack':
      return { target: ref(a.productId), text: 'Pack commencé' };
    case 'planPack':
      return { target: ref(a.productId), text: a.date ? `Début prévu le ${a.date}` : 'Début prévu retiré' };
    case 'addPackFiles': {
      const where: Record<PackFileKind, string> = { brief: 'au brief marketing', diecut: 'au die cut', oldpack: 'à l’ancien pack', pack: '', crea: 'au dossier pack', quality: 'aux fiches qualité' };
      if (a.target === 'display')
        return {
          target: ref(a.productId),
          text: a.kind === 'pack' ? `Display uploadé (${a.files[0]?.name ?? ''})` : `${a.files.length} fichier(s) ajouté(s) ${a.kind === 'diecut' ? 'au die cut du display' : 'au dossier display'}`,
        };
      return { target: ref(a.productId), text: a.kind === 'pack' ? `Pack uploadé (${a.files[0]?.name ?? ''})` : `${a.files.length} fichier(s) ajouté(s) ${where[a.kind]}` };
    }
    case 'setPackBrief':
      return { target: ref(a.productId), text: 'Brief marketing mis à jour' };
    case 'requestNewPack':
      return { target: ref(a.productId), text: `Nouveau pack demandé : ${a.reason.trim()}` };
    case 'removePackFile':
      return { target: ref(a.productId), text: 'Fichier supprimé' };
    case 'setUserRole': {
      const t = s.users.find((x) => x.id === a.userId);
      return { target: a.userId, text: `Rôle de ${t?.name ?? a.userId} : ${t?.role ?? '—'} → ${a.role}` };
    }
    case 'setTempRole':
      return { target: a.userId, text: a.role ? `Accès temporaire ${a.role} jusqu'au ${a.until}` : 'Accès temporaire retiré' };
    case 'toggleUser': {
      const t = s.users.find((x) => x.id === a.userId);
      return { target: a.userId, text: `Compte ${t?.name ?? a.userId} : ${t?.active ? 'actif → désactivé' : 'désactivé → actif'}` };
    }
    case 'logPassword':
      return { target: a.userId, text: `Nouveau mot de passe donné à ${s.users.find((x) => x.id === a.userId)?.name ?? a.userId}${a.login ? ` (identifiant ${a.login})` : ''}` };
    case 'addUser':
      return { target: a.user.id, text: `Utilisateur créé : ${a.user.name} (${a.user.email}) · rôle ${a.user.role}` };
    case 'setPortalAccess':
      return { target: a.supplierId, text: `Accès plateforme ${a.userId ? 'mis à jour' : 'créé'} pour ${a.name.trim()} (identifiant ${a.login})` };
    case 'setCapacity':
      return { target: a.designer, text: a.capacity === null ? 'Capacité par défaut' : `Capacité → ${a.capacity} packs / semaine` };
    case 'setDefaultCapacity':
      return { text: `Capacité par défaut → ${a.capacity} packs / semaine` };
    case 'setFx':
      return { text: `Cours ${a.currency} → ${a.rate} €` };
    case 'setAiResearch':
      return {
        target: ref(a.productId),
        text: `Recherche IA : NC ${a.research.hs || '—'} · droits ${a.research.dutyFr} %${a.research.antidumping ? ` · antidumping ${a.research.antidumping} %` : ''}`,
      };
    case 'setPpwr':
      return { target: ref(a.productId), text: `PPWR : ${a.label ?? 'fiche emballage modifiée'}` };
    case 'addPpwrDocs':
      return { target: ref(a.productId), text: `PPWR : ${a.docs.map((d) => `${d.docType} (${d.name})`).join(', ')} ajouté(s)` };
    case 'removePpwrDoc':
      return { target: ref(a.productId), text: `PPWR : document retiré (${s.products.find((p) => p.id === a.productId)?.ppwr?.docs?.find((d) => d.id === a.docId)?.name ?? a.docId})` };
    case 'setPpwrCompany':
      return { text: 'PPWR : données producteur (UID, éco-organisme) modifiées' };
    case 'setCompliance':
      return { target: ref(a.productId), text: `Conformité : ${a.label}` };
    case 'addComplianceDocs':
      return { target: ref(a.productId), text: `Conformité : ${a.docs.map((d) => `${d.docType} (${d.name})`).join(', ')} ajouté(s)` };
    case 'removeComplianceDoc':
      return { target: ref(a.productId), text: `Conformité : document retiré (${s.products.find((p) => p.id === a.productId)?.compliance?.docs?.find((d) => d.id === a.docId)?.name ?? a.docId})` };
    case 'requestCompliance':
      return { target: ref(a.productId), text: `Conformité : demandé au fournisseur — ${a.items.map((k) => reqItem(k)?.label.fr ?? k).join(', ')}` };
    case 'closeComplianceRequest':
      return { target: ref(a.productId), text: 'Conformité : demande au fournisseur close' };
    case 'answerCompliance':
      return {
        target: ref(a.productId),
        text: `Conformité : réponse du fournisseur — ${reqItem(a.key)?.label.fr ?? a.key}${a.files?.length ? ` (${a.files.length} fichier(s))` : ''}`,
      };
    case 'setPriceGrid':
      return { target: ref(a.productId), text: `Grille tarifaire modifiée${a.data.pvp ? ` · PVP ${a.data.pvp} € TTC` : ''}${a.data.pr ? ` · PR ${a.data.pr} €` : ''}` };
    case 'setPriceParams':
      return {
        text: `Grilles tarifaires : paramètres modifiés (${
          Object.entries(a.params)
            .map(([k, v]) => `${k} ${v}`)
            .join(', ') || 'valeurs par défaut'
        })`,
      };
    case 'importPriceGrids':
      return { text: `Grilles tarifaires importées : ${a.items.length} produit(s) (${a.source})` };
    case 'setProductCustoms':
      return {
        target: ref(a.productId),
        text: `Douane : ${a.customs.hs ? `SH ${a.customs.hs} · ` : ''}droits ${a.customs.duty ?? 0} %${a.customs.antidumping ? ` · antidumping ${a.customs.antidumping} %` : ''}`,
      };
    case 'setLanded':
      return { text: `Prix de revient : fret ${a.landed.container} ${a.landed.freight[a.landed.container]} ${a.landed.freightCurrency}, frais ${a.landed.fees} €, remplissage ${a.landed.fill} %` };
    case 'addClassNode':
      if (a.sousSousFamille) return { text: `Sous-sous-famille « ${a.sousSousFamille} » ajoutée : ${a.rayon} › ${a.famille} › ${a.sousFamille}` };
      return { text: a.sousFamille ? `Sous-famille « ${a.sousFamille} » ajoutée : ${a.rayon} › ${a.famille}` : `Famille « ${a.famille} » ajoutée au rayon ${a.rayon}` };
    case 'importClassTree': {
      const fams = Object.values(a.tree).flatMap((r) => Object.values(r));
      const n4 = Object.values(a.leaves ?? {}).reduce((t, l) => t + l.length, 0);
      return {
        text: `Arborescence importée : ${a.rayons.length} rayons, ${fams.length} familles, ${fams.reduce((t, l) => t + l.length, 0)} sous-familles${n4 ? `, ${n4} sous-sous-familles` : ''}`,
      };
    }
    case 'removeClassNode':
      if (a.sousSousFamille) return { text: `Sous-sous-famille « ${a.sousSousFamille} » retirée : ${a.rayon} › ${a.famille} › ${a.sousFamille}` };
      return { text: a.sousFamille ? `Sous-famille « ${a.sousFamille} » retirée : ${a.rayon} › ${a.famille}` : `Famille « ${a.famille} » retirée du rayon ${a.rayon}` };
    case 'setMailVia':
      return { text: a.via === 'gmail' ? 'E-mails fournisseurs envoyés par Gmail' : 'E-mails fournisseurs envoyés par Resend' };
    case 'setDriveClientId':
      return { text: a.clientId.trim() ? 'Google Drive connecté (identifiant client enregistré)' : 'Google Drive déconnecté' };
    case 'setCompanyCga':
      return { text: a.file ? `Conditions générales d’achat déposées : ${a.file.name}` : 'Conditions générales d’achat retirées' };
    case 'setCompany':
      return { text: `Tampon société : ${a.company.name} · TVA ${a.company.vat || '—'}` };
    case 'setProformaCurrency':
      return { target: a.id, text: `Devise → ${a.currency}` };
    case 'setContainerInfo':
      return {
        target: a.containerId,
        text: `Conteneur : ${Object.entries(a.info)
          .map(([k, v]) => `${INFO_LABEL[k as keyof ContainerInfo]} ${v || '—'}`)
          .join(' · ')}`,
      };
    case 'setForwarder':
      return { target: ctn(a.containerId), text: `Transitaire → ${a.forwarder}` };
    case 'setFobDoc':
      return { target: ctn(a.containerId), text: `Vente FOB : ${a.kind === 'clientPi' ? 'proforma signée du client' : 'preuve d’acompte du client'} ${a.file ? 'déposée' : 'retirée'}` };
  }
  return null;
}

/**
 * Lien packs → proforma : une proforma « En dev » passe « En production » dès que les packs
 * de tous ses produits sont validés (Direction, Moinard, Fournisseur). Si un pack est rouvert
 * (nouveau pack, refus, nouvelle version) avant le booking, elle revient « En dev ».
 */
export function syncPackStatuses(prev: State, next: State, a?: Action): State {
  if (a?.type === 'setProformaStatus') return next; // un statut posé à la main reste tel quel
  if (prev.products === next.products && prev.proformas === next.proformas) return next;
  const before = new Map(prev.products.map((p) => [p.id, p]));
  const ids = new Set(next.products.filter((p) => before.get(p.id) !== p).map((p) => p.id));
  // proformas qui viennent d'entrer « En dev » (signature) : les packs sont peut-être déjà validés
  const prevStatus = new Map(prev.proformas.map((pf) => [pf.id, pf.status]));
  const entered = new Set(next.proformas.filter((pf) => pf.status === 'en_dev' && prevStatus.get(pf.id) !== 'en_dev').map((pf) => pf.id));
  if (!ids.size && !entered.size) return next;
  const doneNow = (id: string) => {
    const p = next.products.find((x) => x.id === id);
    return !!p && packDone(p);
  };
  let touched = false;
  const proformas = next.proformas.map((pf) => {
    if (!pf.lines.length || (!entered.has(pf.id) && !pf.lines.some((l) => ids.has(l.productId)))) return pf;
    const allDone = pf.lines.every((l) => doneNow(l.productId));
    if (pf.status === 'en_dev' && allDone) {
      touched = true;
      return { ...pf, status: 'en_production' as const, history: [...pf.history, hist('Système', `Tous les packs validés (${pf.lines.length}/${pf.lines.length}) : statut → En production`)] };
    }
    if (pf.status === 'en_production' && !pf.booking && !allDone) {
      const reopened = pf.lines.map((l) => before.get(l.productId)).filter((p): p is Product => !!p && ids.has(p.id) && packDone(p) && !doneNow(p.id));
      if (!reopened.length) return pf;
      touched = true;
      return { ...pf, status: 'en_dev' as const, history: [...pf.history, hist('Système', `Pack rouvert (${reopened.map((p) => p.ref).join(', ')}) : statut → En dev`)] };
    }
    return pf;
  });
  return touched ? { ...next, proformas } : next;
}

/** Produits dont une proforma est signée (hors proformas annulées) */
function signedProductIds(s: State) {
  const ids = new Set<string>();
  for (const pf of s.proformas) if (pf.status !== 'a_signer' && !pf.cancelled) for (const l of pf.lines) ids.add(l.productId);
  return ids;
}

/** Développé si : forcé à la main, ou étape ≥ Lancement, ou pack validé (Direction, Moinard, fournisseur) ET proforma signée */
export function devStatusOf(p: Product, signed: Set<string>): boolean {
  return !!p.devForced || p.devStage >= DEV_STAGES.length - 2 || (packDone(p) && signed.has(p.id));
}

/**
 * Pastille « Développement » de la fiche produit : où en est le produit et ce qui manque pour être « Développé »
 * (même règle que devStatusOf : forcé, étape ≥ Lancement, ou pack validé + commande signée).
 */
export function devSummary(s: State, p: Product): { done: boolean; text: string; why: string } {
  const last = DEV_STAGES.length - 1;
  const stage = Math.min(Math.max(p.devStage ?? 0, 0), last);
  if (p.developed) {
    const why = p.devForced ? 'Marqué « Développé » à la main' : p.devStage >= DEV_STAGES.length - 2 ? `Étape « ${DEV_STAGES[stage]} » atteinte` : 'Pack validé et commande signée';
    return { done: true, text: 'Développé', why };
  }
  const signed = signedProductIds(s).has(p.id);
  const pack = packDone(p);
  const rule = `« Développé » à l'étape « ${DEV_STAGES[DEV_STAGES.length - 2]} », ou dès que le pack est validé et la commande signée.`;
  if (signed && !pack) return { done: false, text: 'En développement · reste le pack à valider', why: `Commande signée, pack pas encore validé. ${rule}` };
  if (pack && !signed) return { done: false, text: 'En développement · reste la commande à signer', why: `Pack validé, commande pas encore signée. ${rule}` };
  return { done: false, text: `En développement · ${DEV_STAGES[stage]} (${stage + 1}/${DEV_STAGES.length})`, why: `Étape ${stage + 1} sur ${DEV_STAGES.length}. ${rule}` };
}

/** Commandes en cours d'un produit (non annulées, pas encore arrivées) : n°, statut, quantité commandée ; les plus anciennes d'abord */
export function openOrdersOf(s: State, productId: string): { id: string; status: ProformaStatus; qty: number }[] {
  return s.proformas
    .filter((pf) => !pf.cancelled && pf.status !== 'arrive' && pf.lines.some((l) => l.productId === productId))
    .map((pf) => ({ id: pf.id, status: pf.status, qty: pf.lines.filter((l) => l.productId === productId).reduce((t, l) => t + l.qty, 0) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Toutes les commandes (proformas) qui contiennent un produit, pour la liste « Commandes » de la fenêtre produit :
 * quantité et montant du produit dans chaque commande ; en cours d'abord (départ le plus proche), puis arrivées (plus récentes d'abord), annulées à la fin.
 */
export function productOrderRows(s: State, productId: string): { pf: Proforma; qty: number; amount: number; open: boolean; cancelled: boolean }[] {
  const rank = (r: { open: boolean; cancelled: boolean }) => (r.cancelled ? 2 : r.open ? 0 : 1);
  return s.proformas
    .filter((pf) => pf.lines.some((l) => l.productId === productId))
    .map((pf) => {
      const lines = pf.lines.filter((l) => l.productId === productId);
      return {
        pf,
        qty: lines.reduce((t, l) => t + l.qty, 0),
        amount: lines.reduce((t, l) => t + l.qty * (l.price ?? 0), 0),
        open: !pf.cancelled && pf.status !== 'arrive',
        cancelled: !!pf.cancelled,
      };
    })
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? cmpDate(a.pf.etd, b.pf.etd) : cmpDate(b.pf.etd, a.pf.etd)) || a.pf.id.localeCompare(b.pf.id));
}

/** Recalcule « Développé / En dév. » des produits ; les anciens produits déjà développés restent développés (forcés) */
export function syncDevStatus(s: State): State {
  const signed = signedProductIds(s);
  let touched = false;
  const products = s.products.map((p) => {
    // Anciennes fiches sans « devForced » : un produit déjà développé le reste
    const forced = p.devForced ?? p.developed;
    const developed = devStatusOf({ ...p, devForced: forced }, signed);
    if (developed === p.developed) return p; // rien n'est réécrit tant que le statut ne change pas
    touched = true;
    return { ...p, devForced: forced, developed, nextAction: developed ? 'Passer commande' : p.nextAction };
  });
  return touched ? { ...s, products } : s;
}

export function reducer(s: State, a: Action): State {
  let next = syncDevStatus(syncPackStatuses(s, applyAction(s, a), a));
  // Sans « Voir la finance » : aucun prix ne change, quoi que contienne l'action (même règle que le serveur, 0013)
  if (next !== s && a.type !== 'login' && a.type !== 'reset' && pricesHidden(currentUser(s))) next = restoreState(s, next);
  if (next === s) return s;
  const d = describe(s, a);
  if (!d) return next;
  const u = currentUser(s);
  const sys = SYSTEM_ACTIONS.has(a.type);
  const entry: JournalEntry = { id: ++journalSeq, at: nowStamp(), user: sys ? 'Système' : u.name, role: sys ? 'Système' : u.role, type: a.type, ...d };
  return { ...next, journal: [entry, ...(next.journal ?? [])].slice(0, JOURNAL_MAX) };
}

export const StoreContext = createContext<{ state: State; dispatch: (a: Action) => void } | null>(null);

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('StoreProvider manquant');
  return { state: viewState(ctx.state), dispatch: ctx.dispatch };
}

// ---------------------------------------------------------------------------
// Libellés
/** Date de livraison d'une proforma : jour qui existe (AAAA-MM-JJ), pas après aujourd'hui (heure de Paris). Renvoie le problème, sinon null */
export function deliveryDateError(date: string, today: ISODate = TODAY): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Date de livraison à saisir';
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return 'Date de livraison invalide';
  if (date > today) return 'La date de livraison ne peut pas être dans le futur';
  return null;
}
export const PROFORMA_STATUS_LABEL: Record<ProformaStatus, string> = {
  a_signer: 'À signer',
  en_dev: 'En dev',
  en_production: 'En production',
  booke: 'Booké',
  en_transit: 'En transit',
  arrive: 'Arrivé',
};
export const CONTAINER_STATUS_LABEL: Record<ContainerStatus, string> = {
  a_booker: 'À booker',
  booking_demande: 'Booking demandé',
  booke: 'Booké',
  en_transit: 'En transit',
  arrive: 'Arrivé',
};

// ---------------------------------------------------------------------------
// Sélecteurs / règles de calcul

/** Libellés des listes de la fiche produit */
export const LIST_LABELS: Record<ListKey, string> = {
  univers: 'Univers',
  rayon: 'Rayons',
  famille: 'Familles',
  sousFamille: 'Sous-familles',
  collection: 'Collections',
  saison: 'Saisons',
  gamme: 'Gammes',
  gender: 'Genres',
  material: 'Matières',
  sizes: 'Tailles',
  packType: 'Types de pack',
};
/** Listes de la fiche produit, dans l'ordre de la classification */
export const LIST_KEYS: ListKey[] = ['univers', 'rayon', 'famille', 'sousFamille', 'collection', 'saison', 'gamme', 'gender', 'material', 'sizes', 'packType'];
/** Valeurs proposées au départ (avant toute personnalisation dans Paramètres) */
const DEFAULT_LISTS: Record<ListKey, string[]> = {
  univers: [
    'Maison',
    'Cuisine & table',
    'Hygiène & beauté',
    'Parfumerie',
    'Mode & accessoires',
    'Textile',
    'Chaussures',
    'Bagagerie',
    'Épicerie',
    'Bricolage & jardin',
    'Loisirs & enfant',
    'Fêtes & saisonnier',
  ],
  // Rayons de la plateforme, puis ceux de la base TCI
  rayon: [
    'Accessoires',
    'Bagagerie',
    'Beauté',
    'Chaussures',
    'Divers',
    'Jardin',
    'Maison',
    'Parfumerie',
    'ARTICLES MENAGERS',
    'ACCESSOIRES BEAUTE',
    'ART DE LA TABLE',
    'HYGIENE DU QUOTIDIEN',
    'PARFUMERIE',
    'PARAPHARMACIE',
    'ACCESSOIRES DE MODE FEMME',
    'ACCESSOIRES DE MODE HOMME',
    'SOIN CORPS ET CHEVEUX',
    'PAPETERIE',
    'BRICOLAGE',
    "PRODUITS D'ENTRETIEN",
    'USTENSILE DE CUISINE',
    'RANGEMENT & BUANDERIE',
    'CUISSON',
    'CONSERVATION',
    'CHAUSSURE FEMME',
    'CHAUSSURE HOMME',
    'CHAUSSURE ENFANT',
    'LINGE DE MAISON & LITERIE',
    'SALLE DE BAIN & WC',
    'DÉCORATION',
    'MAROQUINERIE',
    'MAQUILLAGE',
    'VALISES',
    'ACCESSOIRES DE BAGAGES',
    'CHARIOTS ET SACS',
    'JEUX ET JOUETS',
    'FESTIF',
    'PLEIN AIR',
    'MOBILIER',
    'APPAREIL DE CUISINE',
    'ELECTRICITE ECLAIRAGE',
    'EMBALLAGES',
    'JETABLE',
    'EPICERIE SUCREE',
    'EPICERIE SALEE',
    'SOIN DU LINGE',
  ],
  famille: [],
  sousFamille: [],
  saison: ['Permanent', 'Printemps-Été', 'Automne-Hiver', 'Noël', 'Ramadan', 'Rentrée', 'Saint-Valentin', 'Fête des mères', 'Fête des pères', 'Halloween', 'Pâques'],
  gamme: ['Premier prix', 'Cœur de gamme', 'Premium'],
  collection: ['Nouveauté', 'Permanent'],
  gender: ['Femme', 'Homme', 'Mixte', 'Enfant', 'Bébé'],
  material: ['À préciser', 'ABS', 'Bambou', 'Bois', 'Céramique', 'Coton', 'Cuir', 'EVA', 'Métal', 'Papier / carton', 'Plastique', 'Polycarbonate', 'Polyester', 'PVC', 'Textile', 'Verre'],
  sizes: [],
  packType: ['À définir', 'Bandeau', 'Boîte', 'Boîte + papier de soie', 'Carte + crochet', 'Carton imprimé', 'Coffret rigide', 'Étiquette volante', 'Étui', 'Hangtag', 'Polybag'],
};
export const PRODUCT_FIELD: Record<ListKey, (p: Product) => string | undefined> = {
  univers: (p) => p.univers,
  famille: (p) => p.famille,
  sousFamille: (p) => p.sousFamille,
  saison: (p) => p.saison,
  gamme: (p) => p.gamme,
  rayon: (p) => p.rayon,
  collection: (p) => p.collection,
  gender: (p) => p.gender,
  material: (p) => p.material,
  sizes: (p) => p.sizes,
  packType: (p) => p.pack.type,
};
/** Clé d'un nœud de l'arborescence : « RAYON › FAMILLE › SOUS-FAMILLE » */
export const classKey = (...parts: string[]) => parts.join(' › ');
/** Ajoute une sous-sous-famille (4e niveau) sous sa sous-famille */
export function leafAdd(leaves: Record<string, string[]> | undefined, rayon: string, famille: string, sousFamille: string, leaf: string): Record<string, string[]> {
  const k = classKey(rayon.trim(), famille.trim(), sousFamille.trim());
  const v = leaf.trim();
  if (!v || leaves?.[k]?.includes(v)) return leaves ?? {};
  return { ...(leaves ?? {}), [k]: [...(leaves?.[k] ?? []), v] };
}
/** Ajoute une famille (et une sous-famille) sous son rayon dans l'arborescence */
export function treeAdd(tree: ClassTree | undefined, rayon: string, famille: string, sousFamille?: string): ClassTree {
  const r = rayon.trim();
  const f = famille.trim();
  const sf = sousFamille?.trim();
  const cur = tree?.[r]?.[f];
  if (cur && (!sf || cur.includes(sf))) return tree!;
  const next = { ...(tree ?? {}) };
  next[r] = { ...(next[r] ?? {}), [f]: [...(cur ?? []), ...(sf && !cur?.includes(sf) ? [sf] : [])] };
  return next;
}
const uniq = (vs: (string | undefined)[]) => {
  const out: string[] = [];
  for (const v of vs) if (v?.trim() && !out.some((x) => x.toLowerCase() === v.trim().toLowerCase())) out.push(v.trim());
  return out.sort((a, b) => a.localeCompare(b, 'fr'));
};
/** Familles proposées pour un rayon : celles de l'arborescence et celles déjà utilisées avec ce rayon */
export function familleOptions(s: State, rayon: string): string[] {
  if (!rayon) return [];
  return uniq([...Object.keys(s.settings.classTree?.[rayon] ?? {}), ...s.products.filter((p) => p.rayon === rayon).map((p) => p.famille)]);
}
/** Sous-familles proposées pour une famille d'un rayon */
export function sousFamilleOptions(s: State, rayon: string, famille: string): string[] {
  if (!rayon || !famille) return [];
  return uniq([...(s.settings.classTree?.[rayon]?.[famille] ?? []), ...s.products.filter((p) => p.rayon === rayon && p.famille === famille).map((p) => p.sousFamille)]);
}

/** Sous-sous-familles proposées pour une sous-famille */
export function sousSousFamilleOptions(s: State, rayon: string, famille: string, sousFamille: string): string[] {
  if (!rayon || !famille || !sousFamille) return [];
  return uniq([
    ...(s.settings.classLeaves?.[classKey(rayon, famille, sousFamille)] ?? []),
    ...s.products.filter((p) => p.rayon === rayon && p.famille === famille && p.sousFamille === sousFamille).map((p) => p.sousSousFamille),
  ]);
}

/** Valeurs d'une liste de la fiche : celles des Paramètres (sinon par défaut), plus celles déjà utilisées */
export function listValues(s: State, key: ListKey): string[] {
  const base = s.settings.lists?.[key] ?? DEFAULT_LISTS[key];
  const used = s.products.map(PRODUCT_FIELD[key]).filter((v): v is string => !!v?.trim());
  const out: string[] = [];
  for (const v of [...base, ...used]) if (!out.some((x) => x.toLowerCase() === v.trim().toLowerCase())) out.push(v.trim());
  return out;
}
/** Nombre de produits qui utilisent une valeur de liste */
export const listUsage = (s: State, key: ListKey, v: string) => s.products.filter((p) => PRODUCT_FIELD[key](p)?.toLowerCase() === v.toLowerCase()).length;

/**
 * Espace pack : qui dépose quoi.
 * Brief : marketing (Pilote, Direction, acheteurs). Die cut, ancien pack, fiches qualité : idem + le fournisseur du produit.
 * Pack et dossier pack : le designer du produit (et le Pilote).
 */
/** Import d'un pack existant depuis Google Drive */
/** Import depuis Google Drive (docs existants) : l'équipe qui gère les fiches, et le designer du pack pour ses produits */
export const canDriveImport = (s: State, u: User, productId: string) => {
  const p = s.products.find((x) => x.id === productId);
  return !!p && u.active && (canEditProduct(u) || (u.role === 'designer' && !!u.designerName && u.designerName === p.pack.designer));
};

/** Recherche des docs existants dans Google Drive (un produit, ou une sélection) : qui peut importer die cut, ancien pack ou documents du produit */
export const canDriveSearch = (s: State, u: User, productId: string) => canPackFiles(s, u, productId, 'oldpack') || canPackFiles(s, u, productId, 'diecut') || canDriveImport(s, u, productId);
/** Peut chercher dans Google Drive pour au moins une partie des produits (cases de sélection du catalogue) */
export const canDriveSearchSome = (u: User) => u.active && !isSupplier(u) && (canEditProduct(u) || (u.role === 'designer' && !!u.designerName));

export function canPackFiles(s: State, u: User, productId: string, kind: PackFileKind) {
  const p = s.products.find((x) => x.id === productId);
  if (!p || !u.active) return false;
  if (kind === 'pack' || kind === 'crea') return u.role === 'pilote' || (u.role === 'designer' && u.designerName === p.pack.designer);
  if (kind === 'brief') return canEditProduct(u);
  return canEditProduct(u) || (isSupplier(u) && u.supplierId === p.supplierId);
}

/** Pack validé par tout le circuit : pack, die cut et documents verrouillés (plus de suppression) */
export const packFileLocked = (p: Product, kind: PackFileKind, t: PackTarget = 'pack') => trackDone(p, t) && (kind === 'pack' || kind === 'diecut' || kind === 'quality');
/** Demande de nouveau pack : Direction et acheteurs (et le Pilote) */
export const canRequestNewPack = (u: User) => u.active && ['direction', 'acheteur', 'pilote'].includes(u.role);

/** Suivi du pack (page Développement) : die cut manquant, et où en est le pack */
export type PackTrack = 'a_faire' | 'attente' | 'a_refaire' | 'valide';
export const PACK_TRACK_LABELS: Record<PackTrack, string> = { a_faire: 'Pack à faire', attente: 'Pack en attente de validation', a_refaire: 'Pack à refaire', valide: 'Pack validé' };
/** Suivi d'un circuit (pack ou display) */
export function trackStatus(p: Product, t: PackTarget = 'pack'): { dieCutMissing: boolean; status: PackTrack } {
  const tr = trackOf(p, t);
  const files = tr.files ?? [];
  // Pack existant (produit déjà développé) : pas de die cut à réclamer
  const dieCutMissing = !files.some((f) => f.kind === 'diecut') && tr.dieCut !== 'received' && !(t === 'pack' && p.pack.existing);
  const lastPack = Math.max(tr.artworkVersions, ...files.filter((f) => f.kind === 'pack').map((f) => f.version ?? 0));
  const hasPack = files.some((f) => f.kind === 'pack') || (!(t === 'pack' && p.pack.newRequest) && tr.artworkVersions > 0);
  let status: PackTrack = 'a_faire';
  if (trackDone(p, t)) status = 'valide';
  else if (tr.rejection && tr.rejection.version >= lastPack) status = 'a_refaire';
  else if (hasPack && VALIDATION_STEPS.some((st) => tr.validations[st].state !== 'todo')) status = 'attente';
  return { dieCutMissing, status };
}
/** Circuit en attente de validation : l'étape qui doit valider maintenant (Direction, Moinard ou fournisseur) ; null s'il n'est pas en attente */
export function trackWaitingStep(p: Product, t: PackTarget = 'pack'): ValidationStep | null {
  if (trackStatus(p, t).status !== 'attente') return null;
  return VALIDATION_STEPS.find((st) => trackOf(p, t).validations[st].state !== 'done') ?? null;
}
/** Produit en attente de validation : l'étape attendue pour le pack, sinon pour le display */
export function packWaitingStep(p: Product): ValidationStep | null {
  return trackWaitingStep(p, 'pack') ?? (p.display ? trackWaitingStep(p, 'display') : null);
}
/** Le fournisseur peut-il valider un pack ? Il lui faut un accès actif à son espace, ou au moins une adresse e-mail pour être prévenu */
export function supplierCanBeAsked(s: State, supplierId: string): { account: boolean; email: boolean } {
  const sup = s.suppliers.find((x) => x.id === supplierId);
  const account = s.users.some((u) => u.active && u.role === 'fournisseur' && u.supplierId === supplierId);
  const email = !!sup && [sup.contact, ...(sup.contacts ?? [])].some((c) => c && c.mail !== false && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((c.email ?? '').trim()));
  return { account, email };
}

/** Suivi du produit : pack et display réunis (le plus en retard l'emporte) */
export function packTrack(p: Product): { dieCutMissing: boolean; status: PackTrack } {
  const pk = trackStatus(p, 'pack');
  if (!p.display) return pk;
  const ds = trackStatus(p, 'display');
  const status: PackTrack = [pk.status, ds.status].includes('a_refaire')
    ? 'a_refaire'
    : pk.status === 'valide' && ds.status === 'valide'
      ? 'valide'
      : [pk.status, ds.status].includes('attente')
        ? 'attente'
        : 'a_faire';
  return { dieCutMissing: pk.dieCutMissing || ds.dieCutMissing, status };
}

/** Filtre « Suivi pack » : tous, die cut manquant, ou un statut du pack */
export type TrackFilter = 'all' | 'diecut' | 'diecut_req' | PackTrack;
/** Die cut demandé au fournisseur et pas encore reçu (pack ou display) */
/** Die cut réclamé au fournisseur : demandé, pas reçu, et pas pour un pack existant (produit déjà développé) */
export const dieCutAsked = (p: Product, t: PackTarget = 'pack') => (t === 'pack' ? p.pack.dieCut === 'requested' && !p.pack.existing : p.display?.dieCut === 'requested');
export const dieCutRequested = (p: Product) => dieCutAsked(p) || dieCutAsked(p, 'display');

/** Demande au fournisseur : ce qu'il met à jour dans son espace, dans l'ordre de l'e-mail */
export const SUPPLIER_ASK_KINDS: SupplierAskKind[] = ['dieCut', 'photos', 'carton', 'fields', 'compliance'];
export const SUPPLIER_ASK_LABELS: Record<SupplierAskKind, string> = {
  dieCut: 'Die cut',
  photos: 'Photos HD',
  carton: 'm³ et dimensions carton',
  fields: 'Fiche technique',
  compliance: 'Conformité',
};
export interface SupplierAskItem {
  kind: SupplierAskKind;
  /** Fiche technique, conformité : nombre d'informations manquantes */
  n?: number;
  /** Fiche technique : libellés des informations manquantes */
  fields?: { fr: string; en: string }[];
}
/** Dimensions du carton : couvertes par la ligne « m³ et dimensions carton », pas répétées dans la fiche technique */
const ASK_CARTON_CODES = new Set(['CT03', 'CT04', 'CT05']);
/** Vraie photo du produit (pas un visuel créé automatiquement) */
export const hasProductPhoto = (p: Product) => allPhotos(p).some((x) => !x.kind);

/**
 * Ce qui manque sur un article et que le fournisseur peut mettre à jour dans son espace (règle unique : bouton, e-mail, journal) :
 * die cut (pack à faire, sans die cut reçu, pack existant exclu), photos HD (aucune photo, ou toutes si `photosAll`),
 * m³/carton, champs obligatoires de la fiche technique à sa charge, éléments de conformité. Rien d'inventé : seulement ce qui est vide.
 */
export function supplierAskItems(s: State, p: Product, opts: { what?: SupplierAskKind[]; photosAll?: boolean } = {}): SupplierAskItem[] {
  const want = new Set(opts.what ?? SUPPLIER_ASK_KINDS);
  const out: SupplierAskItem[] = [];
  if (want.has('dieCut') && !packDone(p) && packTrack(p).dieCutMissing) out.push({ kind: 'dieCut' });
  if (want.has('photos') && (opts.photosAll || !hasProductPhoto(p))) out.push({ kind: 'photos' });
  const carton = want.has('carton') && !(p.cbmCarton > 0);
  if (carton) out.push({ kind: 'carton' });
  if (want.has('fields')) {
    const v = matrixView(p, s.suppliers.find((x) => x.id === p.supplierId), brandOf(s.brands, p.brandId).name);
    const miss = v.fields.filter((f) => f.req && f.who !== 'a' && f.who !== 'j' && !fieldFilled(f, v.values) && !(carton && ASK_CARTON_CODES.has(f.code)));
    if (miss.length) out.push({ kind: 'fields', n: miss.length, fields: miss.map((f) => ({ fr: f.fr, en: f.en })) });
  }
  if (want.has('compliance')) {
    const n = complianceTodo(p).length;
    if (n) out.push({ kind: 'compliance', n });
  }
  return out;
}
export const TRACK_ORDER: Record<PackTrack, number> = { a_refaire: 0, attente: 1, a_faire: 2, valide: 3 };
/** Filtres « Suivi pack » (avec compteurs) */
export const TRACK_CHIPS: readonly (readonly [TrackFilter, string, string])[] = [
  ['all', 'Tous', ''],
  ['diecut', 'Die cut manquant', 'red'],
  ['diecut_req', 'Die cut demandé (attente fournisseur)', 'orange'],
  ['attente', 'Pack en attente de validation', 'orange'],
  ['a_refaire', 'Pack à refaire', 'red'],
  ['valide', 'Pack validé', 'green'],
] as const;

export const matchTrack = (p: Product, f: TrackFilter) => f === 'all' || (f === 'diecut' ? packTrack(p).dieCutMissing : f === 'diecut_req' ? dieCutRequested(p) : packTrack(p).status === f);

/** Fiches produit : Pilote, Direction et acheteurs */
/** Paniers et commandes : acheteurs, Direction, Pilote (droit de créer ou de signer une proforma) */
export const canOrder = (u: User) => u.active && (can(u, 'proforma.edit') || can(u, 'proforma.sign'));
export const cartId = (supplierId: string) => `CART-${supplierId}`;

export const canEditProduct = (u: User) => u.active && ['pilote', 'direction', 'acheteur'].includes(u.role);
/** Traductions de la désignation (packs) : équipe produit et designers */
export const canDesignations = (u: User) => u.active && ['pilote', 'direction', 'acheteur', 'designer'].includes(u.role);

export const PATCH_LABELS: Record<keyof ProductPatch, string> = {
  ref: 'Réf. interne',
  ean: 'EAN',
  supplierRef: 'Réf. fournisseur',
  oldRef: 'Ancienne réf.',
  name: 'Désignation',
  brandId: 'Marque',
  supplierId: 'Fournisseur',
  univers: 'Univers',
  rayon: 'Rayon',
  famille: 'Famille',
  sousFamille: 'Sous-famille',
  sousSousFamille: 'Sous-sous-famille',
  collection: 'Collection',
  saison: 'Saison',
  reappro: 'Codification (type réappro X3)',
  gamme: 'Gamme',
  gender: 'Genre',
  material: 'Matière',
  sizes: 'Tailles',
  paSupplier: 'PA unitaire',
  packType: 'Type de pack',
  designer: 'Designer',
  artworkDeadline: 'Date limite artwork',
  devStage: 'Étape de développement',
  devDeadline: 'Date limite développement',
  nextAction: 'Prochaine action',
  targetQty: 'Quantité cible',
  pcb: 'PCB',
  weight: 'Poids net produit',
  cbmCarton: 'CBM carton',
  cartonL: 'Longueur carton',
  cartonW: 'Largeur carton',
  cartonH: 'Hauteur carton',
  cartonKg: 'Poids brut carton',
  color: 'Couleur',
  pantone: 'N° Pantone',
  colorHex: 'Teinte',
  description: 'Description',
};

/**
 * Contrôle de modifications de fiches : réf. et EAN uniques (EAN-13 valide), désignation non vide,
 * nombres positifs, fournisseur et marque connus. Rend la liste des erreurs (vide si tout est bon).
 */
export function productPatchErrors(s: State, items: { productId: string; patch: ProductPatch }[], newBrands: Brand[] = []): string[] {
  const errs: string[] = [];
  const ids = new Set(items.map((i) => i.productId));
  const patchOf = new Map(items.map((i) => [i.productId, i.patch]));
  // Réf. et EAN après modification, pour vérifier l'unicité sur tout le catalogue
  const refs = new Map<string, string>();
  const eans = new Map<string, string>();
  for (const p of s.products) {
    const patch = patchOf.get(p.id);
    const ref = refKey(patch?.ref ?? p.ref);
    const ean = patch?.ean ?? p.ean;
    if (refs.has(ref) && (ids.has(p.id) || ids.has(refs.get(ref)!))) errs.push(`Réf. ${patch?.ref ?? p.ref} : déjà utilisée par ${refs.get(ref)}`);
    else refs.set(ref, p.id);
    if (ean && eans.has(ean) && (ids.has(p.id) || ids.has(eans.get(ean)!))) errs.push(`EAN ${ean} : déjà utilisé par ${eans.get(ean)}`);
    else if (ean) eans.set(ean, p.id);
  }
  const brands = new Set([...s.brands.map((b) => b.id), ...newBrands.map((b) => b.id), ...s.products.map((p) => p.brandId)]);
  for (const { productId, patch } of items) {
    const p = s.products.find((x) => x.id === productId);
    if (!p) {
      errs.push(`${productId} : produit inconnu`);
      continue;
    }
    const tag = patch.ref ?? p.ref;
    if (patch.ref !== undefined && !patch.ref.trim()) errs.push(`${tag} : réf. interne vide`);
    if (patch.name !== undefined && !patch.name.trim()) errs.push(`${tag} : désignation vide`);
    if (patch.ean !== undefined && patch.ean !== '' && !(/^\d{13}$/.test(patch.ean) && eanCheck(patch.ean.slice(0, 12)) === patch.ean[12]))
      errs.push(`${tag} : EAN ${patch.ean} invalide (13 chiffres, clé de contrôle)`);
    if (patch.supplierId !== undefined && !s.suppliers.some((x) => x.id === patch.supplierId)) errs.push(`${tag} : fournisseur inconnu`);
    // Cohérence : pas de valeur négative ; colisage, dimensions et poids carton > 0 ; poids net du carton ≤ poids brut
    const pp = patch as Partial<Product>;
    for (const k of ['pcb', 'cartonL', 'cartonW', 'cartonH', 'cartonKg', 'cbmCarton'] as const)
      if (pp[k] !== undefined && pp[k] !== null && !((pp[k] as number) > 0)) errs.push(`${tag} : ${k} doit être supérieur à 0`);
    for (const k of ['weight', 'targetQty', 'pa'] as const) if (pp[k] !== undefined && pp[k] !== null && (pp[k] as number) < 0) errs.push(`${tag} : ${k} négatif`);
    const w = pp.weight ?? p.weight;
    const pcb = pp.pcb ?? p.pcb;
    const kg = pp.cartonKg ?? p.cartonKg;
    if ((pp.weight !== undefined || pp.pcb !== undefined || pp.cartonKg !== undefined) && w > 0 && pcb > 0 && kg && w * pcb > kg + 1e-6)
      errs.push(`${tag} : poids net du carton (${Math.round(w * pcb * 100) / 100} kg) supérieur au poids brut (${kg} kg)`);
    if (patch.reappro && !REAPPRO_TYPES.some((x) => x.code === patch.reappro!.trim().toUpperCase()))
      errs.push(`${tag} : codification ${patch.reappro} inconnue (${REAPPRO_TYPES.map((x) => x.code).join(', ')})`);
    if (patch.brandId !== undefined && !brands.has(patch.brandId)) errs.push(`${tag} : marque inconnue`);
    if (patch.pcb !== undefined && !(Number.isInteger(patch.pcb) && patch.pcb > 0)) errs.push(`${tag} : PCB invalide`);
    if (patch.cbmCarton !== undefined && !(patch.cbmCarton > 0)) errs.push(`${tag} : CBM carton invalide`);
    if (patch.weight !== undefined && !(patch.weight >= 0)) errs.push(`${tag} : poids invalide`);
    if (patch.colorHex && !/^#[0-9a-f]{6}$/i.test(patch.colorHex)) errs.push(`${tag} : teinte invalide`);
    for (const d of [patch.cartonL, patch.cartonW, patch.cartonH, patch.cartonKg]) if (d !== undefined && !(d > 0 && d < 10000)) errs.push(`${tag} : dimension / poids du carton invalide`);
    if (patch.designer !== undefined && !s.users.some((x) => x.role === 'designer' && x.designerName === patch.designer)) errs.push(`${tag} : designer inconnu`);
    for (const d of [patch.artworkDeadline, patch.devDeadline]) if (d !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(d)) errs.push(`${tag} : date invalide`);
    if (patch.devStage !== undefined && !(Number.isInteger(patch.devStage) && patch.devStage >= 0 && patch.devStage < DEV_STAGES.length)) errs.push(`${tag} : étape de développement invalide`);
    if (patch.targetQty !== undefined && !(Number.isInteger(patch.targetQty) && patch.targetQty >= 0)) errs.push(`${tag} : quantité cible invalide`);
    if (patch.paSupplier && !(patch.paSupplier.price >= 0 && ['EUR', 'USD', 'CNY'].includes(patch.paSupplier.currency))) errs.push(`${tag} : PA invalide`);
  }
  return errs;
}

/** Photos d'un produit, la principale en premier */
export const allPhotos = (p: Pick<Product, 'photo' | 'photos'>): ProductPhoto[] => [...(p.photo ? [p.photo] : []), ...(p.photos ?? [])];
/** Produit avec cette galerie (doublons retirés ; la première devient la principale) */
function withPhotos(p: Product, list: ProductPhoto[]): Product {
  const seen = new Set<string>();
  const uniq = list.filter((x) => !seen.has(x.fileId) && seen.add(x.fileId));
  return withVisualsDue({ ...p, photo: uniq[0], photos: uniq.length > 1 ? uniq.slice(1) : undefined });
}
/**
 * Nouvelle photo principale (déposée, pas un visuel créé) : les visuels fond blanc + ambiance sont à créer,
 * automatiquement (AutoVisuals). Les produits dont la photo ne change pas ne sont pas concernés.
 */
export function withVisualsDue(p: Product): Product {
  const main = p.photo;
  if (!main || main.kind || p.visuals?.source === main.fileId) return p;
  return { ...p, visuals: { source: main.fileId, status: 'pending' } };
}
/** Photos d'un produit : équipe JONAS (hors finance et transitaires) ; un fournisseur pour ses produits */
function canEditPhotos(s: State, u: User, productId: string) {
  const p = s.products.find((x) => x.id === productId);
  if (!p || !u.active) return false;
  if (isSupplier(u)) return p.supplierId === u.supplierId;
  return !['transitaire', 'finance'].includes(u.role);
}

export const byId = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id)!;
/** Marque d'un produit ; une marque absente de la liste (base vierge) s'affiche sans bloquer l'écran */
/** Designer d'un pack pas encore attribué */
export const UNASSIGNED = 'À attribuer';
export const brandOf = (brands: Brand[], id: string): Brand => brands.find((b) => b.id === id) ?? { id, name: id === 'jonas' ? 'JONAS' : id ? id.toUpperCase() : 'À définir', tagline: '' };

/** Départ prévu avant la date de chargement validée : le départ (et l'arrivée, même transit) suit le chargement */
export function departAfterLoading(c: Container, me: string): Container {
  const d = c.loading?.status === 'validated' ? c.loading.date : undefined;
  if (!d || c.etdReal || !c.etdPlanned || c.etdPlanned >= d) return c;
  const shift = diffDays(d, c.etdPlanned);
  const eta = c.etaPlanned ? addDays(c.etaPlanned, shift) : c.etaPlanned;
  return { ...c, etdPlanned: d, etaPlanned: eta, dateHistory: [...c.dateHistory, hist(me, `Départ prévu recalé sur le chargement : ETD ${c.etdPlanned} → ${d}, ETA ${c.etaPlanned} → ${eta}`)] };
}

export function lineCbm(p: Product | undefined, qty: number) {
  if (!p || !(p.pcb > 0) || !(p.cbmCarton > 0)) return 0;
  return (qty / p.pcb) * p.cbmCarton;
}

export type PackState = 'ok' | 'en_cours' | 'a_faire';

/** Créer un fournisseur : l'équipe achats (pilote, Direction, acheteurs) */
/** Espace marque : équipe JONAS qui travaille les produits et les packs (acheteurs, Direction, Pilote, designers) */
export const canBrandAssets = (u: User) => u.active && !isSupplier(u) && u.role !== 'transitaire' && (canEditProduct(u) || can(u, 'pack.design'));
export const BRAND_ASSET_LABEL: Record<BrandAssetKind, string> = { charte: 'Charte graphique', produit: 'Images produit', pack: 'Packs' };

/** Identifiant applicatif du prochain contact fournisseur ayant un accès */
export function portalUserId(s: State, supplierId: string) {
  let id = `sup-${supplierId}`;
  for (let i = 2; s.users.some((x) => x.id === id); i++) id = `sup-${supplierId}-${i}`;
  return id;
}

/** Donner un identifiant et un mot de passe à un fournisseur : Pilote, Direction, gestion des utilisateurs */
export const canPortalAccess = (u: User) => u.active && !isSupplier(u) && u.role !== 'transitaire' && (u.role === 'pilote' || can(u, 'users.manage') || can(u, 'proforma.sign'));
export const canAddSupplier = (u: User) => u.active && !isSupplier(u) && u.role !== 'transitaire' && (u.role === 'pilote' || can(u, 'proforma.edit') || can(u, 'proforma.sign'));

/** Identifiant libre pour un nouveau fournisseur, tiré de son nom */
export function newSupplierId(s: State, name: string) {
  const base =
    name
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 20) || 'fournisseur';
  let id = base;
  for (let i = 2; s.suppliers.some((x) => x.id === id); i++) id = `${base}${i}`;
  return id;
}

/** Un pack est terminé uniquement après les quatre validations. */
/** Circuit pack (par défaut) ou display d'un produit */
export const trackOf = (p: Product, t: PackTarget = 'pack'): Pack | Display => (t === 'display' && p.display ? p.display : p.pack);
/** Modifie le circuit visé (pack ou display) */
function putTrack(p: Product, t: PackTarget | undefined, patch: Partial<Pack & Display>): Product {
  if (t === 'display') return p.display ? { ...p, display: { ...p.display, ...patch } } : p;
  return { ...p, pack: { ...p.pack, ...patch } };
}
/** Pack (ou display) validé par tout le circuit */
export const trackDone = (p: Product, t: PackTarget = 'pack') => {
  const tr = trackOf(p, t);
  return VALIDATION_STEPS.every((st) => tr.validations[st].state === 'done');
};
/** Le produit a un display, pas encore validé */
export const displayPending = (p: Product) => !!p.display && !trackDone(p, 'display');

/** État du pack… et du display : le produit n'est terminé que quand les deux sont validés */
export function packState(p: Product): PackState {
  const tracks: (Pack | Display)[] = p.display ? [p.pack, p.display] : [p.pack];
  if (tracks.every((tr) => VALIDATION_STEPS.every((st) => tr.validations[st].state === 'done'))) return 'ok';
  const done = tracks.some((tr) => VALIDATION_STEPS.some((st) => tr.validations[st].state === 'done'));
  // « En cours » seulement quand le designer a commencé (bouton Commencer) ou déposé un pack / un display
  const started = tracks.some((tr) => !!tr.startedAt || tr.artworkVersions > 0 || (tr.files ?? []).some((f) => f.kind === 'pack' || f.kind === 'crea'));
  return done || started ? 'en_cours' : 'a_faire';
}
export function packDone(p: Product) {
  return packState(p) === 'ok';
}
export function packLate(p: Product) {
  return !packDone(p) && p.pack.artworkDeadline < TODAY;
}
export function currentValidator(p: Product): ValidationStep | null {
  return VALIDATION_STEPS.find((s) => p.pack.validations[s].state !== 'done') ?? null;
}
export function currentValidatorLabel(p: Product) {
  const s = currentValidator(p);
  return s ? VALIDATION_LABELS[s] : null;
}

/** Charge utile maximale (kg) par type de conteneur */
export const CONTAINER_PAYLOAD: Record<Container['type'], number> = { '40HC': 26500, '40': 26700, '20': 21700 };
/** Poids de la marchandise chargée (kg) */
export function containerWeight(s: State, c: Container) {
  return c.allocations.reduce((sum, a) => sum + a.qty * (s.products.find((p) => p.id === a.productId)?.weight ?? 0), 0);
}

/** Capacité hebdomadaire d'un designer (packs) */
export const capacityOf = (s: State, designer: string) => s.settings?.capacity?.[designer] ?? s.settings?.defaultCapacity ?? 40;

/** Cours de la devise de la proforma (1 unité = x €) */
export const fxOf = (s: State, pf: Proforma) => s.settings?.fx?.[pf.currency ?? 'EUR'] ?? 1;

/** Une échéance de solde : une par conteneur parti (date réelle du BL + délai du fournisseur), plus le reste pas encore chargé */
export interface BalanceDue {
  proformaId: string;
  containerId?: string;
  number?: string;
  /** Montant dans la devise de la proforma */
  amountCur: number;
  currency: string;
  /** Date de départ retenue : BL (embarquement), sinon départ réel, sinon départ prévu */
  from: ISODate;
  /** La date vient du BL ou du départ réel (sinon : prévue) */
  real: boolean;
  due: ISODate;
  paid: boolean;
  overdue: boolean;
}

/** Échéances du solde, conteneur par conteneur ; un solde échu et non payé est « en retard » (overdue) */
export function balanceSchedule(s: State, pf: Proforma, today: ISODate = TODAY): BalanceDue[] {
  const t = proformaTotals(s, pf);
  const days = balanceDaysOf(s, pf);
  const total = t.amountCur || 1;
  const share = t.balanceCur / total; // part du montant qui reste à payer au solde (après acompte)
  const price = new Map(pf.lines.map((l) => [l.productId, l.price]));
  const rows: Omit<BalanceDue, 'paid' | 'overdue'>[] = [];
  let loaded = 0;
  for (const c of s.containers.filter((x) => x.allocations.some((a) => a.proformaId === pf.id))) {
    const v = c.allocations.filter((a) => a.proformaId === pf.id).reduce((n, a) => n + a.qty * (price.get(a.productId) ?? 0), 0);
    if (!v) continue;
    loaded += v;
    const bl = c.bl?.shippedOnBoard ?? c.etdReal;
    const from = bl ?? c.etdPlanned;
    rows.push({ proformaId: pf.id, containerId: c.id, number: c.number, amountCur: v * share, currency: t.currency, from, real: !!bl, due: addDays(from, days) });
  }
  const rest = t.amountCur - loaded;
  // Reste pas encore chargé : pas d'échéance tant qu'il n'est pas parti (due vide)
  if (rest > 0.01) rows.push({ proformaId: pf.id, amountCur: rest * share, currency: t.currency, from: pf.etd, real: false, due: '' });
  rows.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  // Règlements partiels du solde : imputés aux échéances les plus anciennes
  let paidLeft = pf.balancePaid ? Infinity : paymentPaid(pf, 'balance');
  return rows.map((r) => {
    const paid = paidLeft >= r.amountCur - 0.01;
    paidLeft = Math.max(0, paidLeft - r.amountCur);
    return { ...r, paid, overdue: !paid && !!r.due && r.due < today };
  });
}

export function proformaTotals(s: State, pf: Proforma) {
  const fx = fxOf(s, pf);
  let amountCur = 0;
  let amount = 0;
  let qty = 0;
  let cbm = 0;
  let packsOk = 0;
  for (const l of pf.lines) {
    // Produit absent de la liste (fournisseur qui ne voit pas un produit d'un autre fournisseur) : la ligne compte, sans bloquer l'écran
    const p = s.products.find((x) => x.id === l.productId);
    amountCur += l.qty * l.price;
    amount += l.qty * l.price * fx;
    qty += l.qty;
    cbm += l.cbm ?? lineCbm(p, l.qty);
    if (p && packDone(p)) packsOk++;
  }
  const deposit = pf.depositAmount ?? (amount * pf.depositPct) / 100;
  // Acompte et solde dans la devise de la proforma (celle du fournisseur)
  const toCur = amount ? amountCur / amount : fx ? 1 / fx : 1;
  return {
    amount,
    amountCur,
    depositCur: deposit * toCur,
    balanceCur: (amount - deposit) * toCur,
    currency: pf.currency ?? 'EUR',
    qty,
    cbm,
    eq40: cbm / CONTAINER_CAPACITY['40HC'],
    deposit,
    balance: amount - deposit,
    packsOk,
    packsTotal: pf.lines.length,
  };
}

/**
 * Avancement des packs d'une proforma, par produit : die cut reçu, pack fait (au moins une version déposée), pack validé.
 * Un pack existant (produit déjà développé) ou déjà validé compte comme fait à chaque étape.
 * Seuls les produits visibles comptent (côté JONAS : tous ; côté fournisseur : les siens).
 */
export function packProgress(s: State, pf: Proforma) {
  let dieCut = 0;
  let made = 0;
  let valid = 0;
  let total = 0;
  for (const l of pf.lines) {
    // Produit absent de la liste (portail : produit d'un autre fournisseur sur la même PI) : pas compté, sans bloquer l'écran
    const p = s.products.find((x) => x.id === l.productId);
    if (!p) continue;
    total++;
    const done = packDone(p) || !!p.pack.existing;
    const files = p.pack.files ?? [];
    // Un pack déjà fait a forcément eu son die cut
    const isMade = done || p.pack.artworkVersions > 0 || files.some((f) => f.kind === 'pack');
    if (isMade || p.pack.dieCut === 'received' || files.some((f) => f.kind === 'diecut')) dieCut++;
    if (isMade) made++;
    if (done) valid++;
  }
  return { dieCut, made, valid, total };
}

/** Quantité maximale d'une ligne dans ce conteneur : quantité de la proforma moins ce qui est déjà dans les autres conteneurs */
export function maxAllocQty(s: State, containerId: string, proformaId: string, productId: string) {
  const line = s.proformas.find((p) => p.id === proformaId)?.lines.find((l) => l.productId === productId);
  if (!line) return 0;
  const elsewhere = s.containers
    .filter((c) => c.id !== containerId)
    .reduce((t, c) => t + c.allocations.filter((x) => x.proformaId === proformaId && x.productId === productId).reduce((u, x) => u + x.qty, 0), 0);
  return Math.max(0, line.qty - elsewhere);
}

export function allocatedQty(s: State, proformaId: string, productId: string) {
  return s.containers.reduce((sum, c) => sum + c.allocations.filter((a) => a.proformaId === proformaId && a.productId === productId).reduce((x, a) => x + a.qty, 0), 0);
}

export function containerCbm(s: State, c: Container) {
  return c.allocations.reduce((sum, a) => sum + lineCbm(byId(s.products, a.productId), a.qty), 0);
}
export function containerQty(c: Container) {
  return c.allocations.reduce((sum, a) => sum + a.qty, 0);
}
/** Valeur d'un conteneur par devise (devise de chaque proforma, sans conversion) */
export function containerValueCur(s: State, c: Container): CurSum {
  return goodsValue(ctnGoods(s, c));
}

export function containerValue(s: State, c: Container) {
  return c.allocations.reduce((sum, a) => {
    const pf = byId(s.proformas, a.proformaId);
    const line = pf.lines.find((l) => l.productId === a.productId);
    return sum + a.qty * (line?.price ?? 0) * fxOf(s, pf);
  }, 0);
}
export const containerEta = (c: Container) => c.etaReal ?? c.etaRevised ?? c.etaPlanned;

/** Départ (ETD) et arrivée (ETA) d'une proforma : dates réelles ou révisées de ses conteneurs si connues, sinon celles de la proforma */
export function proformaDates(s: State, p: Proforma) {
  const cs = s.containers.filter((c) => c.allocations.some((x) => x.proformaId === p.id));
  const etdReal = realDeparture(s, p);
  const etas = cs.map((c) => containerEta(c)).sort();
  const eta = etas.length ? etas[etas.length - 1] : p.eta;
  return { etd: etdReal ?? p.etd, etdReal: !!etdReal, eta, etaChanged: eta !== p.eta, arrived: cs.length > 0 && cs.every((c) => !!c.etaReal) };
}
export const containerEtd = (c: Container) => c.etdReal ?? c.etdPlanned;
export const containerCapacity = (c: Container) => CONTAINER_CAPACITY[c.type];
export function containerProformas(c: Container) {
  return [...new Set(c.allocations.map((a) => a.proformaId))];
}

/** Quantités d'une référence, suivies par commande, conteneur et réception (pas de double comptage). */
export function productQuantities(s: State, productId: string) {
  let ordered = 0;
  let open = 0; // commandé non encore arrivé
  for (const pf of s.proformas) {
    if (pf.cancelled) continue;
    for (const l of pf.lines) {
      if (l.productId !== productId) continue;
      ordered += l.qty;
    }
  }
  let inTransit = 0;
  let received = 0;
  let nextArrival: ISODate | null = null;
  for (const c of s.containers) {
    for (const a of c.allocations) {
      if (a.productId !== productId) continue;
      if (c.status === 'en_transit') inTransit += a.qty;
      // Arrivé : quantité réellement reçue au contrôle de réception (un manquant reste « à recevoir »)
      if (c.status === 'arrive') {
        const rl = c.reception?.lines.find((x) => x.productId === productId && x.proformaId === a.proformaId);
        received += rl ? Math.min(rl.received, a.qty) : a.qty;
      }
      if (c.status !== 'arrive') {
        const eta = containerEta(c);
        if (!nextArrival || eta < nextArrival) nextArrival = eta;
      }
    }
  }
  open = ordered - received;
  if (!nextArrival) {
    const pfs = s.proformas.filter((pf) => pf.status !== 'arrive' && pf.lines.some((l) => l.productId === productId));
    nextArrival = pfs.map((p) => p.eta).sort()[0] ?? null;
  }
  const p = byId(s.products, productId);
  const stock = Object.values(p.stock).reduce((a, b) => a + b, 0);
  return { ordered, open, inTransit, received, stock, nextArrival };
}

export function supplierStats(s: State, supplierId: string) {
  const prods = s.products.filter((p) => p.supplierId === supplierId);
  const pfs = s.proformas.filter((p) => p.supplierId === supplierId);
  const cs = s.containers.filter((c) => c.supplierId === supplierId);
  let amount = 0;
  let depositPaid = 0;
  let balanceOpen = 0;
  // Mêmes totaux dans la devise des proformas (celle du fournisseur) : ce sont eux qu'on affiche
  const amountCur: CurSum = {};
  const depositPaidCur: CurSum = {};
  const balanceOpenCur: CurSum = {};
  for (const pf of pfs) {
    // Une proforma annulée reste dans la liste du fournisseur mais ne compte ni dans le montant des commandes ni dans le reste à payer
    if (pf.cancelled) continue;
    const t = proformaTotals(s, pf);
    amount += t.amount;
    addCur(amountCur, t.currency, t.amountCur);
    if (pf.depositPaid) {
      depositPaid += t.deposit;
      addCur(depositPaidCur, t.currency, t.depositCur);
    }
    balanceOpen += pf.balancePaid ? 0 : pf.depositPaid ? t.balance : t.amount;
    addCur(balanceOpenCur, t.currency, pf.balancePaid ? 0 : pf.depositPaid ? t.balanceCur : t.amountCur);
  }
  const cbm = cs.reduce((sum, c) => sum + containerCbm(s, c), 0);
  return { prods, pfs, cs, amount, depositPaid, balanceOpen, amountCur, depositPaidCur, balanceOpenCur, cbm };
}

/** Pays d'un fournisseur pour les filtres ; vide ou inconnu : « À préciser » */
export const NO_COUNTRY = 'À préciser';
export const supplierCountry = (sup: Pick<Supplier, 'country'>) => sup.country?.trim() || NO_COUNTRY;
/** Texte de recherche d'un fournisseur : nom, nom court, pays, ville, port, contacts (nom, fonction, e-mail, WeChat) ; un champ par ligne */
export function supplierSearchText(sup: Supplier): string {
  const contacts = [sup.contact, ...(sup.contacts ?? [])].filter(Boolean).map((c) => [c.name, c.role, c.email, c.wechat].filter(Boolean).join(' '));
  return [sup.name, sup.shortName, supplierCountry(sup), sup.city, sup.port, ...contacts].filter(Boolean).join('\n');
}
export type SupplierSort = 'nom' | 'pays' | 'contact' | 'produits' | 'proformas' | 'conteneurs' | 'cbm' | 'montant' | 'statut';
/** Colonnes triées du plus grand au plus petit au premier clic (les autres : de A à Z ; statut : actifs d'abord) */
export const SUPPLIER_SORT_DESC: readonly SupplierSort[] = ['produits', 'proformas', 'conteneurs', 'cbm', 'montant'];
/** Bornes d'un filtre numérique (comprises) ; vide : pas de borne */
export interface NumRange {
  min?: number;
  max?: number;
}
/** Filtres posés sur les en-têtes de la liste des fournisseurs ; un filtre vide ne filtre rien */
export interface SupplierColFilters {
  /** Nom ou nom court contient */
  nom?: string;
  /** Pays, ville ou port contient */
  lieu?: string;
  /** Nom, fonction ou e-mail d'un contact contient */
  contact?: string;
  produits?: NumRange;
  proformas?: NumRange;
  conteneurs?: NumRange;
  cbm?: NumRange;
  /** Seulement les N plus gros montants de commandes de la liste (contre-valeur en euros au taux des paramètres) */
  top?: number;
  statut?: 'actif' | 'inactif';
}
const inRange = (v: number, r?: NumRange) => !r || ((r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max));
const contactText = (sup: Supplier) =>
  [sup.contact, ...(sup.contacts ?? [])]
    .filter(Boolean)
    .map((c) => [c.name, c.role, c.email, c.wechat].filter(Boolean).join(' '))
    .join('\n');
/**
 * Page Fournisseurs : recherche par mot-clé, filtre par pays ('all' : tous), filtres des en-têtes de colonnes, tri.
 * Pays : ordre alphabétique, « À préciser » à la fin, puis nom ; produits, proformas, conteneurs, CBM, montant : du plus grand au plus petit, puis nom ;
 * statut : actifs d'abord, puis nom. `reverse` inverse l'ordre (deuxième clic sur l'en-tête).
 * Montant : contre-valeur en euros au taux des paramètres (une liste qui mélange USD et euros se classe sur la même base).
 */
export function supplierRows(s: State, opts: { q?: string; country?: string; sort?: SupplierSort; reverse?: boolean; cols?: SupplierColFilters }) {
  const byName = (a: Supplier, b: Supplier) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  const countryKey = (x: Supplier) => (supplierCountry(x) === NO_COUNTRY ? '\uffff' : supplierCountry(x));
  const f = opts.cols ?? {};
  let rows = s.suppliers
    .filter((x) => !opts.country || opts.country === 'all' || supplierCountry(x) === opts.country)
    .filter((x) => !opts.q?.trim() || matchesKeywords(supplierSearchText(x), opts.q))
    .filter((x) => !f.nom?.trim() || matchesKeywords([x.name, x.shortName].filter(Boolean).join('\n'), f.nom))
    .filter((x) => !f.lieu?.trim() || matchesKeywords([supplierCountry(x), x.city, x.port].filter(Boolean).join('\n'), f.lieu))
    .filter((x) => !f.contact?.trim() || matchesKeywords(contactText(x), f.contact))
    .filter((x) => !f.statut || (f.statut === 'actif') === !!x.active)
    .map((sup) => ({ sup, st: supplierStats(s, sup.id) }))
    .filter(
      (r) => inRange(r.st.prods.length, f.produits) && inRange(r.st.pfs.length, f.proformas) && inRange(r.st.cs.length, f.conteneurs) && inRange(r.st.cbm, f.cbm),
    );
  if (f.top && f.top > 0) {
    const keep = new Set(
      rows
        .filter((r) => r.st.amount > 0)
        .sort((a, b) => b.st.amount - a.st.amount || byName(a.sup, b.sup))
        .slice(0, f.top)
        .map((r) => r.sup.id),
    );
    rows = rows.filter((r) => keep.has(r.sup.id));
  }
  const sort = opts.sort ?? 'nom';
  const num = (r: (typeof rows)[number]) =>
    sort === 'montant'
      ? r.st.amount
      : sort === 'proformas'
        ? r.st.pfs.length
        : sort === 'produits'
          ? r.st.prods.length
          : sort === 'conteneurs'
            ? r.st.cs.length
            : sort === 'cbm'
              ? r.st.cbm
              : sort === 'statut'
                ? r.sup.active
                  ? 1
                  : 0
                : 0;
  const contactKey = (x: Supplier) => x.contact?.name?.trim() || '\uffff';
  const dir = opts.reverse ? -1 : 1;
  return rows.sort((a, b) => {
    const k =
      sort === 'pays'
        ? countryKey(a.sup).localeCompare(countryKey(b.sup), 'fr')
        : sort === 'contact'
          ? contactKey(a.sup).localeCompare(contactKey(b.sup), 'fr', { sensitivity: 'base' })
          : sort === 'nom'
            ? byName(a.sup, b.sup)
            : num(b) - num(a);
    return dir * k || byName(a.sup, b.sup);
  });
}
/**
 * Rang des fournisseurs en montant de commandes (1 = le plus gros), parmi tous les fournisseurs qui ont des commandes ;
 * seuls les `n` premiers sont rendus. Montant : contre-valeur en euros au taux des paramètres.
 */
export function supplierAmountRanks(s: State, n = 5): Map<string, number> {
  const ranked = s.suppliers
    .map((sup) => ({ sup, amount: supplierStats(s, sup.id).amount }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.sup.name.localeCompare(b.sup.name, 'fr', { sensitivity: 'base' }))
    .slice(0, n);
  return new Map(ranked.map((r, i) => [r.sup.id, i + 1]));
}
/** Pays présents dans les fournisseurs (avec drapeau et nombre), dans l'ordre alphabétique, « À préciser » à la fin */
export function supplierCountries(s: State): { country: string; flag: string; n: number }[] {
  const m = new Map<string, { country: string; flag: string; n: number }>();
  for (const x of s.suppliers) {
    const c = supplierCountry(x);
    const cur = m.get(c) ?? { country: c, flag: c === NO_COUNTRY ? '' : x.flag, n: 0 };
    cur.n++;
    m.set(c, cur);
  }
  return [...m.values()].sort((a, b) => (a.country === NO_COUNTRY ? 1 : b.country === NO_COUNTRY ? -1 : a.country.localeCompare(b.country, 'fr')));
}

/** Montant d'une échéance (acompte ou solde) dans la devise de la proforma */
export function paymentDue(s: State, pf: Proforma, kind: 'deposit' | 'balance') {
  const t = proformaTotals(s, pf);
  return kind === 'deposit' ? t.depositCur : t.balanceCur;
}
/** Déjà réglé sur une échéance (somme des règlements) */
export const paymentPaid = (pf: Proforma, kind: 'deposit' | 'balance') => (pf.payments ?? []).filter((x) => x.kind === kind).reduce((t, x) => t + x.amount, 0);
/** Reste à payer sur une échéance (0 si marquée payée) */
export function paymentLeft(s: State, pf: Proforma, kind: 'deposit' | 'balance') {
  if (kind === 'deposit' ? pf.depositPaid : pf.balancePaid) return 0;
  return Math.max(0, paymentDue(s, pf, kind) - paymentPaid(pf, kind));
}

/** Échéancier financier dérivé des proformas (acompte puis solde). */
export interface Payment {
  proformaId: string;
  supplierId: string;
  kind: 'Acompte' | 'Solde';
  amount: number;
  /** Devise de la proforma (celle du fournisseur) et montant dans cette devise : c'est lui qu'on affiche */
  currency: string;
  amountCur: number;
  due: ISODate;
  paid: boolean;
  /** Déjà réglé (règlements partiels), dans la devise de la proforma */
  paidCur: number;
}
export function payments(s: State): Payment[] {
  const out: Payment[] = [];
  for (const pf of s.proformas) {
    if (pf.cancelled || awaitingSupplier(pf)) continue;
    const t = proformaTotals(s, pf);
    const c = t.currency;
    if (hasDeposit(pf))
      out.push({
        proformaId: pf.id,
        supplierId: pf.supplierId,
        kind: 'Acompte',
        amount: t.deposit,
        currency: c,
        amountCur: t.depositCur,
        due: depositDue(pf),
        paid: pf.depositPaid,
        paidCur: paymentPaid(pf, 'deposit'),
      });
    out.push({
      proformaId: pf.id,
      supplierId: pf.supplierId,
      kind: 'Solde',
      amount: t.balance,
      currency: c,
      amountCur: t.balanceCur,
      due: pf.balanceDue,
      paid: pf.balancePaid,
      paidCur: paymentPaid(pf, 'balance'),
    });
  }
  return out.sort((a, b) => cmpDate(a.due, b.due));
}

// ---------------------------------------------------------------------------
// Session : utilisateur courant et droits

export function useAuth() {
  const { state } = useStore();
  const user = currentUser(state);
  return {
    user,
    can: (p: Perm) => can(user, p),
    canSee: (m: Module) => canSee(user, m),
    canStep: (st: ValidationStep) => canValidateStep(user, st),
    /** L'action serait-elle acceptée par le store ? (sert à afficher / masquer les boutons) */
    allowed: (a: Action) => isAllowed(state, a),
  };
}
