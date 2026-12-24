/**
 * Suivi (tracking) d'un conteneur maritime par son numéro.
 *
 * Numéro ISO 6346 : 4 lettres (3 pour le propriétaire + « U ») puis 7 chiffres, le dernier étant un chiffre de contrôle.
 * La compagnie est déduite du préfixe quand le conteneur appartient à la compagnie (CMAU → CMA CGM, EGSU → Evergreen…) ;
 * pour un conteneur de loueur (TGBU, SEGU, TCNU…), on prend la compagnie saisie sur la fiche, sinon une page de suivi générique.
 * Les sites des compagnies bloquent les robots : le suivi s'ouvre dans le navigateur de l'utilisateur (nouvel onglet)
 * et le numéro est copié pour pouvoir le coller si la page ne le reprend pas.
 */

/** Pages de suivi officielles. `{n}` est remplacé par le numéro ; sans `{n}`, la page demande de coller le numéro. */
export const CARRIER_TRACKING: Record<string, string> = {
  'CMA CGM': 'https://www.cma-cgm.com/ebusiness/tracking/search?SearchBy=Container&Reference={n}',
  APL: 'https://www.apl.com/ebusiness/tracking/search?SearchBy=Container&Reference={n}',
  MSC: 'https://www.msc.com/en/track-a-shipment?trackingNumber={n}',
  Maersk: 'https://www.maersk.com/tracking/{n}',
  Evergreen: 'https://ct.shipmentlink.com/servlet/TDB1_CargoTracking.do',
  COSCO: 'https://elines.coscoshipping.com/ebusiness/cargoTracking?trackingType=CONTAINER&number={n}',
  OOCL: 'https://www.oocl.com/eng/ourservices/eservices/cargotracking/Pages/cargotracking.aspx',
  'Hapag-Lloyd': 'https://www.hapag-lloyd.com/en/online-business/track/track-by-container-solution.html?container={n}',
  ONE: 'https://ecomm.one-line.com/one-ecom/manage-shipment/cargo-tracking?trkNoParam={n}',
  ZIM: 'https://www.zim.com/tools/track-a-shipment?consnumber={n}',
  'Yang Ming': 'https://www.yangming.com/e-service/track_trace/track_trace_cargo_tracking.aspx',
  HMM: 'https://www.hmm21.com/e-service/general/trackNTrace/TrackNTrace.do',
};

/** Page générique (toutes compagnies) quand la compagnie n'est pas connue : le numéro est à coller. */
export const GENERIC_TRACKING = 'https://www.track-trace.com/container';

/** Préfixes propriétaires des compagnies (codes BIC). Les conteneurs de loueurs (TGBU, SEGU, TCNU, TLLU…) n'y sont pas. */
const OWNER_PREFIX: Record<string, string> = {
  CMAU: 'CMA CGM',
  CGMU: 'CMA CGM',
  ECMU: 'CMA CGM',
  APHU: 'APL',
  APZU: 'APL',
  APLU: 'APL',
  MSCU: 'MSC',
  MEDU: 'MSC',
  MSDU: 'MSC',
  MSBU: 'MSC',
  MSMU: 'MSC',
  MSNU: 'MSC',
  MSKU: 'Maersk',
  MRKU: 'Maersk',
  MAEU: 'Maersk',
  MRSU: 'Maersk',
  MSFU: 'Maersk',
  SUDU: 'Maersk',
  EGSU: 'Evergreen',
  EGHU: 'Evergreen',
  EITU: 'Evergreen',
  EISU: 'Evergreen',
  EMCU: 'Evergreen',
  CSNU: 'COSCO',
  CBHU: 'COSCO',
  CCLU: 'COSCO',
  CSLU: 'COSCO',
  OOCU: 'OOCL',
  OOLU: 'OOCL',
  HLXU: 'Hapag-Lloyd',
  HLBU: 'Hapag-Lloyd',
  HAMU: 'Hapag-Lloyd',
  UACU: 'Hapag-Lloyd',
  ONEU: 'ONE',
  NYKU: 'ONE',
  MOLU: 'ONE',
  KKFU: 'ONE',
  ZIMU: 'ZIM',
  ZCSU: 'ZIM',
  YMLU: 'Yang Ming',
  YMMU: 'Yang Ming',
  HDMU: 'HMM',
};

/** Nom de compagnie saisi sur la fiche → compagnie connue (« CMA-CGM », « cma cgm », « Evergreen Line »…). */
const CARRIER_ALIASES: [RegExp, string][] = [
  [/cma/i, 'CMA CGM'],
  [/\bapl\b/i, 'APL'],
  [/\bmsc\b|mediterranean/i, 'MSC'],
  [/maersk|hamburg\s*s[uü]d|sealand/i, 'Maersk'],
  [/evergreen|shipmentlink/i, 'Evergreen'],
  [/cosco/i, 'COSCO'],
  [/oocl/i, 'OOCL'],
  [/hapag|hlag/i, 'Hapag-Lloyd'],
  [/\bone\b|ocean network/i, 'ONE'],
  [/\bzim\b/i, 'ZIM'],
  [/yang\s*ming/i, 'Yang Ming'],
  [/\bhmm\b|hyundai/i, 'HMM'],
];

/** Valeurs des lettres pour le chiffre de contrôle ISO 6346 (A = 10, les multiples de 11 sont sautés). */
const LETTER_VALUE: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  let v = 10;
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (v % 11 === 0) v++;
    out[ch] = v++;
  }
  return out;
})();

/** Numéro nettoyé : majuscules, sans espaces, tirets ni points (« msdu 741503-5 » → « MSDU7415035 »). */
export function normalizeContainerNumber(raw: string | undefined | null): string {
  return (raw ?? '').toUpperCase().replace(/[\s\-./]/g, '');
}

/** Forme ISO 6346 : 3 lettres + U, J ou Z, puis 7 chiffres. */
export function isContainerNumberFormat(n: string): boolean {
  return /^[A-Z]{3}[UJZ]\d{7}$/.test(n);
}

/** Chiffre de contrôle ISO 6346 attendu pour les 10 premiers caractères. */
export function containerCheckDigit(first10: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = first10[i];
    const v = /[A-Z]/.test(ch) ? LETTER_VALUE[ch] : Number(ch);
    sum += v * 2 ** i;
  }
  return (sum % 11) % 10;
}

/** Vrai si le numéro respecte la forme ISO 6346 et son chiffre de contrôle (détecte les fautes de frappe). */
export function isValidContainerNumber(raw: string | undefined | null): boolean {
  const n = normalizeContainerNumber(raw);
  return isContainerNumberFormat(n) && containerCheckDigit(n.slice(0, 10)) === Number(n[10]);
}

/** Compagnie maritime du conteneur : préfixe propriétaire d'abord, sinon la compagnie saisie sur la fiche. */
export function containerCarrier(raw: string | undefined | null, carrierField?: string | null): string | null {
  const n = normalizeContainerNumber(raw);
  const byPrefix = OWNER_PREFIX[n.slice(0, 4)];
  if (byPrefix) return byPrefix;
  const field = (carrierField ?? '').trim();
  if (!field) return null;
  return CARRIER_ALIASES.find(([re]) => re.test(field))?.[1] ?? null;
}

export interface ContainerTracking {
  /** Numéro nettoyé */
  number: string;
  /** Respecte ISO 6346 (forme + chiffre de contrôle) */
  valid: boolean;
  /** Compagnie reconnue, ou null (page générique) */
  carrier: string | null;
  /** Page de suivi à ouvrir */
  url: string;
  /** La page ne reprend pas le numéro : il faut le coller */
  needsPaste: boolean;
  /** Libellé du lien (« Suivre sur CMA CGM ») */
  label: string;
}

/**
 * Suivi d'un conteneur : page à ouvrir et compagnie. Renvoie null sans numéro au format conteneur
 * (numéro à venir, camion…) : il n'y a alors rien à suivre.
 */
export function containerTracking(raw: string | undefined | null, carrierField?: string | null): ContainerTracking | null {
  const number = normalizeContainerNumber(raw);
  if (!isContainerNumberFormat(number)) return null;
  const carrier = containerCarrier(number, carrierField);
  const template = carrier ? CARRIER_TRACKING[carrier] : GENERIC_TRACKING;
  const needsPaste = !template.includes('{n}');
  return {
    number,
    valid: isValidContainerNumber(number),
    carrier,
    url: needsPaste ? template : template.replace('{n}', encodeURIComponent(number)),
    needsPaste,
    label: carrier ? `Suivre sur ${carrier}` : 'Suivre (toutes compagnies)',
  };
}
