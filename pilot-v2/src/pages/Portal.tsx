/**
 * Portail partenaire (fournisseurs) en français, anglais et chinois simplifié.
 * Le fournisseur ne voit que ses propres dossiers. Il voit le montant et l'acompte de SES commandes, dans la devise
 * de la commande, comme en V1 (décision de la direction du 21/12/2026) ; jamais un montant converti en € ni un prix interne JONAS.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileText, Package, Send, Ship, Upload, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { CONTAINER_STATUS, DOC_STATUS, ORDER_STATUS, STEP_STATUS, daysFromToday, fmtDate, fmtMoney, fmtNum, todayParis } from '../format';
import { ApiImage, Bar, Card, Empty, ErrorBox, Field, Loading, Modal, Pill, useAction, useApi, useToast } from '../ui';
import { openFile } from './Design';
import { fmtSize, type DocType } from './Documents';
import { depositState, lateOrders, portalActionLink, type PortalAction } from '../../shared/portal';

// =====================================================================
// Textes propres au portail (en complément de src/i18n.ts)
// =====================================================================
type Lang = 'fr' | 'en' | 'zh';
type Tr = Record<Lang, string>;
const D = {
  supplier: { fr: 'Fournisseur', en: 'Supplier', zh: '供应商' },
  urgent: { fr: 'Urgent', en: 'Urgent', zh: '紧急' },
  open: { fr: 'Ouvrir', en: 'Open', zh: '打开' },
  download: { fr: 'Télécharger', en: 'Download', zh: '下载' },
  back: { fr: 'Retour', en: 'Back', zh: '返回' },
  code: { fr: 'Commande', en: 'Order', zh: '订单' },
  eta: { fr: 'Arrivée prévue', en: 'Expected arrival', zh: '预计到港' },
  lines: { fr: 'Lignes', en: 'Lines', zh: '行数' },
  progress: { fr: 'Production', en: 'Production', zh: '生产' },
  noOrders: { fr: 'Aucune commande en cours.', en: 'No open orders.', zh: '暂无进行中的订单。' },
  noRfqs: { fr: 'Aucune demande de prix en attente.', en: 'No pending request for quotation.', zh: '暂无待回复的询价。' },
  noBats: { fr: 'Aucun BAT transmis.', en: 'No artwork sent to you.', zh: '暂无发送给您的印刷稿。' },
  targetQty: { fr: 'Quantité visée', en: 'Target quantity', zh: '目标数量' },
  seeAll: { fr: 'Tout voir', en: 'See all', zh: '查看全部' },
  ref: { fr: 'Référence', en: 'Reference', zh: '货号' },
  ean: { fr: 'EAN', en: 'EAN', zh: '条码' },
  orderLines: { fr: 'Articles commandés', en: 'Ordered items', zh: '订购产品' },
  confirmHelp: {
    fr: 'Confirmez la commande et la date de chargement. Si vous ne pouvez pas tenir la date, indiquez celle que vous proposez.',
    en: 'Confirm the order and the loading date. If you cannot meet the date, enter the date you propose.',
    zh: '请确认订单和装柜日期。如无法按期，请填写您建议的日期。',
  },
  confirmed: { fr: 'Commande confirmée : merci !', en: 'Order confirmed: thank you!', zh: '订单已确认，谢谢！' },
  productionHelp: {
    fr: 'Indiquez les quantités déjà produites, ligne par ligne. Au-delà de 110 % de la quantité commandée, la saisie est refusée.',
    en: 'Enter the quantities already produced, line by line. More than 110% of the ordered quantity is refused.',
    zh: '请逐行填写已生产数量。超过订购数量 110% 将被拒绝。',
  },
  qtyTooHigh: { fr: 'Quantité trop élevée (max.', en: 'Quantity too high (max.', zh: '数量过高（最多' },
  qtyInvalid: { fr: 'Quantité invalide', en: 'Invalid quantity', zh: '数量无效' },
  delayHelp: {
    fr: 'Le retard et la nouvelle date sont transmis à l’acheteur : la date n’est pas modifiée automatiquement.',
    en: 'The delay and the new date are sent to the buyer: the date is not changed automatically.',
    zh: '延误及新日期将发送给采购员，日期不会自动修改。',
  },
  reasonMin: { fr: 'Motif : 5 caractères minimum.', en: 'Reason: at least 5 characters.', zh: '原因：至少 5 个字符。' },
  dateRequired: { fr: 'Indiquez la nouvelle date.', en: 'Enter the new date.', zh: '请填写新日期。' },
  productionSaved: { fr: 'Avancement enregistré', en: 'Progress saved', zh: '进度已保存' },
  readOnlyProduction: { fr: 'L’avancement se déclare une fois la commande confirmée.', en: 'Progress can be reported once the order is confirmed.', zh: '订单确认后方可报告进度。' },
  steps: { fr: 'Jalons de la commande', en: 'Order milestones', zh: '订单节点' },
  noSteps: { fr: 'Aucun jalon planifié.', en: 'No milestone planned.', zh: '暂无计划节点。' },
  planned: { fr: 'Prévu', en: 'Planned', zh: '计划' },
  done: { fr: 'Réalisé', en: 'Done', zh: '完成' },
  noContainers: { fr: 'Aucun conteneur associé.', en: 'No container linked.', zh: '暂无关联货柜。' },
  carrier: { fr: 'Compagnie', en: 'Carrier', zh: '船公司' },
  booking: { fr: 'Booking', en: 'Booking', zh: '订舱号' },
  orderDocs: { fr: 'Documents de la commande', en: 'Order documents', zh: '订单文件' },
  noDocs: { fr: 'Aucun document.', en: 'No document.', zh: '暂无文件。' },
  title: { fr: 'Titre', en: 'Title', zh: '标题' },
  optional: { fr: 'facultatif', en: 'optional', zh: '可选' },
  choose: { fr: 'Choisir…', en: 'Choose…', zh: '请选择…' },
  uploaded: { fr: 'Document déposé : il sera vérifié par Jonas.', en: 'Document uploaded: Jonas will review it.', zh: '文件已上传，Jonas 将进行审核。' },
  duplicate: { fr: 'Ce fichier est identique à un document déjà déposé :', en: 'This file is identical to a document already uploaded:', zh: '此文件与已上传的文件相同：' },
  infected: { fr: 'Bloqué par l’antivirus', en: 'Blocked by antivirus', zh: '已被杀毒软件拦截' },
  version: { fr: 'Version', en: 'Version', zh: '版本' },
  newVersion: { fr: 'Nouvelle version', en: 'New version', zh: '新版本' },
  versionNote: { fr: 'Note', en: 'Note', zh: '说明' },
  versionSaved: { fr: 'Nouvelle version déposée', en: 'New version uploaded', zh: '新版本已上传' },
  updated: { fr: 'Mis à jour', en: 'Updated', zh: '更新' },
  noMessages: { fr: 'Aucun message.', en: 'No message.', zh: '暂无消息。' },
  writeMessage: { fr: 'Écrire à l’équipe Jonas…', en: 'Write to the Jonas team…', zh: '给 Jonas 团队留言…' },
  messageSent: { fr: 'Message envoyé', en: 'Message sent', zh: '消息已发送' },
  batOfficial: { fr: 'BAT officiel', en: 'Official artwork', zh: '正式印刷稿' },
  batHelp: {
    fr: 'Appliquez exactement cette version. Confirmez quand l’usine a validé le BAT pour la production.',
    en: 'Apply exactly this version. Confirm when the factory has approved the artwork for production.',
    zh: '请严格按此版本执行。工厂确认可用于生产后，请点击确认。',
  },
  batDone: { fr: 'BAT usine confirmé : merci !', en: 'Factory artwork confirmed: thank you!', zh: '工厂印刷稿已确认，谢谢！' },
  batAlready: { fr: 'BAT usine déjà confirmé.', en: 'Factory artwork already confirmed.', zh: '工厂印刷稿已确认。' },
  noBatFile: { fr: 'Fichier du BAT indisponible : contactez votre acheteur.', en: 'Artwork file unavailable: contact your buyer.', zh: '印刷稿文件不可用，请联系采购员。' },
  dimensions: { fr: 'Dimensions', en: 'Dimensions', zh: '尺寸' },
  pantones: { fr: 'Pantones', en: 'Pantones', zh: '潘通色号' },
  packaging: { fr: 'Conditionnement', en: 'Packing', zh: '包装' },
  pcs: { fr: 'pièces', en: 'pcs', zh: '件' },
  notProvided: { fr: 'Non renseigné', en: 'Not provided', zh: '未填写' },
  forwarderHelp: {
    fr: 'Retrouvez vos expéditions et déposez vos documents de transport (BL, factures de transport…).',
    en: 'Find your shipments and upload your transport documents (B/L, freight invoices…).',
    zh: '查看您的货运并上传运输文件（提单、运费发票等）。',
  },
  offerHelp: {
    fr: 'Votre prix unitaire pour cette demande. Il n’est visible que de l’équipe achats Jonas.',
    en: 'Your unit price for this request. Only the Jonas purchasing team can see it.',
    zh: '您对此询价的单价，仅 Jonas 采购团队可见。',
  },
  currency: { fr: 'Devise', en: 'Currency', zh: '币种' },
  incoterm: { fr: 'Incoterm', en: 'Incoterm', zh: '贸易术语' },
  paymentTerms: { fr: 'Conditions de paiement', en: 'Payment terms', zh: '付款条件' },
  designation: { fr: 'Désignation proposée', en: 'Proposed description', zh: '产品描述' },
  offerSent: { fr: 'Offre envoyée', en: 'Offer sent', zh: '报价已提交' },
  priceInvalid: { fr: 'Indiquez un prix et une devise.', en: 'Enter a price and a currency.', zh: '请填写价格和币种。' },
  all: { fr: 'Tous', en: 'All', zh: '全部' },
  pending: { fr: 'En cours', en: 'In progress', zh: '进行中' },
  noAccess: { fr: 'Cet espace est réservé aux fournisseurs.', en: 'This area is for suppliers only.', zh: '此区域仅供供应商使用。' },
  mine: { fr: 'À moi', en: 'For me', zh: '待我处理' },
  concerned: { fr: 'Commandes concernées', en: 'Orders concerned', zh: '相关订单' },
  showAll: { fr: 'Tout afficher', en: 'Show all', zh: '显示全部' },
  ordersN: { fr: 'commandes', en: 'orders', zh: '个订单' },
  pcs2: { fr: 'pièces', en: 'pcs', zh: '件' },
  produced: { fr: 'produites', en: 'produced', zh: '已生产' },
  volume: { fr: 'Volume', en: 'Volume', zh: '体积' },
  missing: { fr: 'Manquant', en: 'Missing', zh: '缺失' },
  piNo: { fr: 'N° proforma', en: 'Proforma no.', zh: '形式发票号' },
  yourOrder: { fr: 'Votre n° de commande', en: 'Your order no.', zh: '贵方订单号' },
  jonasOrder: { fr: 'Commande JONAS', en: 'JONAS order', zh: 'JONAS 订单号' },
  nextAction: { fr: 'Prochaine action', en: 'Next action', zh: '下一步' },
  nothingToDo: { fr: 'Rien à faire', en: 'Nothing to do', zh: '无待办' },
  late: { fr: 'En retard', en: 'Late', zh: '已延误' },
  amount: { fr: 'Montant', en: 'Amount', zh: '金额' },
  depositWord: { fr: 'Acompte', en: 'Deposit', zh: '定金' },
  upcoming: { fr: 'à venir', en: 'upcoming', zh: '即将到期' },
  paid: { fr: 'payé', en: 'paid', zh: '已付' },
} satisfies Record<string, Tr>;
type DKey = keyof typeof D;

const ACTION_TEXT: Record<string, Tr> = {
  confirmer: { fr: 'Confirmer la commande', en: 'Confirm order', zh: '确认订单' },
  production: { fr: 'Mettre à jour la production', en: 'Update production', zh: '更新生产进度' },
  document: { fr: 'Déposer la packing list', en: 'Upload the packing list', zh: '上传装箱单' },
  rfq: { fr: 'Répondre à la demande de prix', en: 'Answer the request for quotation', zh: '回复询价' },
  bat: { fr: 'Appliquer et confirmer le BAT', en: 'Apply and confirm the artwork', zh: '执行并确认印刷稿' },
  dates: { fr: 'Mettre à jour les dates', en: 'Update the dates', zh: '更新日期' },
};
const ORDER_ST: Record<string, Tr> = {
  brouillon: { fr: 'Brouillon', en: 'Draft', zh: '草稿' },
  a_valider: { fr: 'À valider', en: 'To approve', zh: '待审批' },
  valide: { fr: 'À confirmer', en: 'To confirm', zh: '待确认' },
  envoye: { fr: 'À confirmer', en: 'To confirm', zh: '待确认' },
  confirme: { fr: 'Confirmée', en: 'Confirmed', zh: '已确认' },
  en_production: { fr: 'En production', en: 'In production', zh: '生产中' },
  pret: { fr: 'Prête', en: 'Ready', zh: '已备货' },
  charge: { fr: 'Chargée', en: 'Loaded', zh: '已装柜' },
  en_transit: { fr: 'En transit', en: 'In transit', zh: '运输中' },
  arrive: { fr: 'Arrivée', en: 'Arrived', zh: '已到港' },
  receptionne: { fr: 'Réceptionnée', en: 'Received', zh: '已收货' },
  cloture: { fr: 'Clôturée', en: 'Closed', zh: '已关闭' },
  annule: { fr: 'Annulée', en: 'Cancelled', zh: '已取消' },
};
const STEP_LABEL: Record<string, Tr> = {
  validation: { fr: 'Validation commande', en: 'Order approval', zh: '订单审批' },
  acompte: { fr: 'Acompte', en: 'Deposit', zh: '预付款' },
  echantillon: { fr: 'Échantillon validé', en: 'Sample approved', zh: '样品确认' },
  packaging: { fr: 'Packaging créé', en: 'Packaging created', zh: '包装设计完成' },
  bat: { fr: 'BAT validé', en: 'Artwork approved', zh: '印刷稿确认' },
  conformite: { fr: 'Conformité validée', en: 'Compliance approved', zh: '合规确认' },
  lancement: { fr: 'Lancement production', en: 'Production start', zh: '开始生产' },
  fin_production: { fr: 'Fin de production', en: 'End of production', zh: '生产完成' },
  inspection: { fr: 'Inspection finale', en: 'Final inspection', zh: '最终验货' },
  booking: { fr: 'Booking confirmé', en: 'Booking confirmed', zh: '订舱确认' },
  chargement: { fr: 'Chargement', en: 'Loading', zh: '装柜' },
};
const STEP_ST: Record<string, Tr> = {
  a_venir: { fr: 'À venir', en: 'Upcoming', zh: '未开始' },
  en_cours: { fr: 'En cours', en: 'In progress', zh: '进行中' },
  fait: { fr: 'Fait', en: 'Done', zh: '已完成' },
  en_retard: { fr: 'En retard', en: 'Late', zh: '延误' },
  bloque: { fr: 'Bloqué', en: 'Blocked', zh: '受阻' },
  sans_objet: { fr: 'Sans objet', en: 'Not applicable', zh: '不适用' },
};
const CONT_ST: Record<string, Tr> = {
  a_planifier: { fr: 'À planifier', en: 'To plan', zh: '待计划' },
  a_booker: { fr: 'À booker', en: 'To book', zh: '待订舱' },
  booke: { fr: 'Booké', en: 'Booked', zh: '已订舱' },
  charge: { fr: 'Chargé', en: 'Loaded', zh: '已装柜' },
  en_transit: { fr: 'En mer', en: 'At sea', zh: '海运中' },
  arrive: { fr: 'Arrivé au port', en: 'Arrived at port', zh: '已到港' },
  dedouane: { fr: 'Dédouané', en: 'Cleared', zh: '已清关' },
  livre: { fr: 'Livré', en: 'Delivered', zh: '已送达' },
  receptionne: { fr: 'Réceptionné', en: 'Received', zh: '已收货' },
};
const DOC_ST: Record<string, Tr> = {
  brouillon: { fr: 'Brouillon', en: 'Draft', zh: '草稿' },
  en_validation: { fr: 'En vérification', en: 'Under review', zh: '审核中' },
  valide: { fr: 'Accepté', en: 'Accepted', zh: '已接受' },
  refuse: { fr: 'Refusé', en: 'Rejected', zh: '已拒绝' },
  archive: { fr: 'Archivé', en: 'Archived', zh: '已归档' },
};
const DESIGN_ST: Record<string, Tr> = {
  transmis_fournisseur: { fr: 'À appliquer', en: 'To apply', zh: '待执行' },
  bat_usine_valide: { fr: 'BAT usine confirmé', en: 'Factory artwork confirmed', zh: '工厂已确认' },
};
const LEVEL: Record<string, Tr> = {
  unite: { fr: 'Unité', en: 'Unit', zh: '单品' },
  inner: { fr: 'Inner', en: 'Inner', zh: '内盒' },
  master: { fr: 'Carton', en: 'Master carton', zh: '外箱' },
  display: { fr: 'Présentoir', en: 'Display', zh: '展示盒' },
  palette: { fr: 'Palette', en: 'Pallet', zh: '托盘' },
};

function useL() {
  const { me } = useAuth();
  const lang: Lang = me?.locale ?? 'fr';
  const l = (k: DKey) => D[k][lang] ?? D[k].fr;
  const m = (map: Record<string, Tr>, k: string | null | undefined) => (k ? (map[k]?.[lang] ?? k) : '—');
  /** « Acompte 30 % : à venir » / « Deposit 30 %: paid » / « 定金 30%：已付 » (shared/portal.ts : depositState) */
  const deposit = (o: { deposit_pct?: number | string | null; deposit_amount?: number | string | null; deposit_paid?: boolean | null }, currency: string) => {
    const st = depositState(o);
    if (!st) return null;
    const what = Number(o.deposit_pct) > 0 ? `${fmtNum(o.deposit_pct, 1)}${lang === 'zh' ? '%' : ' %'}` : fmtMoney(o.deposit_amount, currency);
    const state = st === 'paye' ? l('paid') : l('upcoming');
    return { state: st, text: lang === 'zh' ? `${l('depositWord')} ${what}：${state}` : `${l('depositWord')} ${what}${lang === 'en' ? ':' : ' :'} ${state}` };
  };
  return { l, m, lang, deposit };
}
/** Dates numériques (JJ/MM/AAAA), lisibles dans les trois langues, à l'heure de Paris */
const pd = (d?: string | null) => fmtDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' });
const pdt = (d?: string | null) => fmtDate(d, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const isSupplier = (me: { supplierId: string | null; perms: string[] } | null) => !!me?.supplierId && me.perms.includes('portail.fournisseur');
/** Types qu'un partenaire peut déposer (le serveur refuse les types finance / juridique, sauf factures) */
const partnerTypes = (types: DocType[]) => types.filter((t) => !['finance', 'juridique'].includes(t.confidentiality) || t.code === 'facture' || t.code === 'facture_transport');

// ---------- Types ----------
interface HomeData {
  supplier: { id: string; name: string; country: string | null } | null;
  actions: PortalAction[];
  orders: { id: string; code: string; title: string | null; status: string; etd: string | null; eta: string | null; qty_ordered: number; qty_produced: number; lines: number; confirmed: boolean }[];
  rfqs: { id: string; status: string; due_on: string | null; title: string | null; target_qty: number | null }[];
  bats: { id: string; code: string; title: string; status: string; ref: string | null; name: string }[];
}
interface OrderRow {
  id: string;
  code: string;
  title: string | null;
  status: string;
  incoterm: string | null;
  etd: string | null;
  eta: string | null;
  qty_ordered: number;
  qty_produced: number;
  lines: number;
  pi_number: string | null;
  supplier_order: string | null;
  tci_order: string | null;
  cbm: number | string | null;
  photo_file_id: string | null;
  currency: string;
  amount?: number | null;
  deposit_pct?: number | string | null;
  deposit_amount?: number | string | null;
  deposit_paid?: boolean;
}
interface OrderDetail {
  order: { id: string; code: string; title: string | null; status: string; etd: string | null; eta: string | null; incoterm: string | null; pi_number: string | null };
  lines: { id: string; product_id: string; ref: string | null; ean: string | null; name: string; qty_ordered: number; qty_produced: number; qty_shipped: number | null; photo_file_id: string | null }[];
  steps: { id: string; code: string; label: string; planned_on: string | null; actual_on: string | null; status: string; delay_reason: string | null }[];
  containers: { id: string; code: string; number: string | null; size: string | null; status: string; etd: string | null; eta: string | null; pod: string | null; booking_no: string | null; carrier: string | null }[];
  totals: { amount: number | null; currency: string; deposit: number | null; deposit_pct: number | null; deposit_paid: boolean } | null;
}
interface PDoc {
  id: string;
  title: string;
  type_code: string;
  type_label: string;
  status: string;
  current_version: number;
  expires_on: string | null;
  updated_at: string;
  file_id: string;
  original_name: string;
  size_bytes: number | string;
  scan_status: string;
  links: { type: string; id: string }[] | null;
}

// =====================================================================
// Accueil
// =====================================================================
export function PortalHome() {
  const { me } = useAuth();
  const t = useT();
  const { l } = useL();
  if (!isSupplier(me))
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>
              {t('portal.welcome')} {me?.name}
            </h1>
            <div className="sub">{me?.org.name}</div>
          </div>
        </div>
        <Card title={t('portal.title')}>
          <div className="col" style={{ gap: 12 }}>
            <span>{me?.forwarderId ? l('forwarderHelp') : l('noAccess')}</span>
            <div className="row wrap">
              {me?.forwarderId && (
                <Link className="btn primary" to="/logistique">
                  <Ship size={16} /> {t('portal.containers')}
                </Link>
              )}
              <Link className="btn" to="/portail/documents">
                <FileText size={16} /> {t('portal.documents')}
              </Link>
            </div>
          </div>
        </Card>
      </div>
    );
  return <SupplierHome />;
}

function SupplierHome() {
  const { me } = useAuth();
  const t = useT();
  const { l, m } = useL();
  const { data, error, loading, reload } = useApi<HomeData>('/portal/home');
  const [offerFor, setOfferFor] = useState<HomeData['rfqs'][number] | null>(null);
  if (loading && !data) return <div className="page"><Loading rows={6} /></div>;
  if (!data) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  const actionText = (a: HomeData['actions'][number]) => {
    const base = ACTION_TEXT[a.kind] ? m(ACTION_TEXT, a.kind) : a.label;
    const many = (a.ids?.length ?? 0) > 1 ? `${a.ids!.length} ${l('ordersN')}` : null;
    const extra = a.order ?? many ?? (a.kind === 'rfq' ? data.rfqs.find((r) => r.id === a.id)?.title : a.kind === 'bat' ? data.bats.find((b) => b.id === a.id)?.title : null);
    return extra ? `${base} · ${extra}` : base;
  };
  // Une action qui regroupe plusieurs commandes n'ouvre que les commandes concernées (shared/portal.ts)
  const actionLink = portalActionLink;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>
            {t('portal.welcome')} {me?.name}
          </h1>
          <div className="sub">
            {data.supplier?.name ?? me?.org.name}
            {data.supplier?.country ? ` · ${data.supplier.country}` : ''}
          </div>
        </div>
        <div className="actions">
          <Link className="btn" to="/portail/documents">
            <Upload size={16} /> {t('portal.upload')}
          </Link>
        </div>
      </div>

      <Card title={`${t('portal.actions')} (${data.actions.length})`} icon={<AlertTriangle size={16} />} flush>
        {!data.actions.length ? (
          <Empty icon={<CheckCircle2 size={22} />}>{t('portal.noActions')}</Empty>
        ) : (
          <div className="list">
            {data.actions.map((a, i) => {
              const to = actionLink(a);
              const rfq = a.kind === 'rfq' ? data.rfqs.find((r) => r.id === a.id) : undefined;
              return (
                <div key={`${a.kind}${a.id}${i}`} className="list-item" style={{ alignItems: 'center' }}>
                  {a.level === 'urgent' ? <Pill tone="red">{l('urgent')}</Pill> : <Pill tone="blue">{l('pending')}</Pill>}
                  <div className="col" style={{ gap: 2, minWidth: 0 }}>
                    <span className="title">{actionText(a)}</span>
                    {a.due && (
                      <span className="meta" style={{ color: (daysFromToday(a.due) ?? 0) < 0 ? 'var(--red)' : undefined }}>
                        {t('portal.due')} : {pd(a.due)}
                      </span>
                    )}
                  </div>
                  <span className="spacer" />
                  {to ? (
                    <Link className="btn sm primary" to={to}>
                      {l('open')}
                    </Link>
                  ) : rfq ? (
                    <button className="btn sm primary" onClick={() => setOfferFor(rfq)}>
                      {t('portal.offer')}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid g2">
        <Card title={t('portal.orders')} icon={<Package size={16} />} more={<Link to="/portail/commandes">{l('seeAll')}</Link>} flush>
          {!data.orders.length ? (
            <Empty>{l('noOrders')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{l('code')}</th>
                    <th>{t('portal.status')}</th>
                    <th>{t('portal.loadingDate')}</th>
                    <th>{l('progress')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link to={`/portail/commandes/${o.id}`} className="strong mono">
                          {o.code}
                        </Link>
                      </td>
                      <td>
                        <Pill tone={ORDER_STATUS[o.status]?.tone}>{m(ORDER_ST, o.status)}</Pill>
                      </td>
                      <td>{pd(o.etd)}</td>
                      <td style={{ minWidth: 120 }}>
                        <ProdBar produced={o.qty_produced} ordered={o.qty_ordered} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title={t('portal.rfqs')} flush>
            {!data.rfqs.length ? (
              <Empty>{l('noRfqs')}</Empty>
            ) : (
              <div className="list">
                {data.rfqs.map((r) => (
                  <div key={r.id} className="list-item" style={{ alignItems: 'center' }}>
                    <div className="col" style={{ gap: 2, minWidth: 0 }}>
                      <span className="title ellipsis">{r.title ?? '—'}</span>
                      <span className="meta">
                        {r.target_qty != null && `${l('targetQty')} : ${fmtNum(r.target_qty)} · `}
                        {t('portal.due')} : {pd(r.due_on)}
                      </span>
                    </div>
                    <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setOfferFor(r)}>
                      <Send size={14} /> {t('portal.offer')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title={t('portal.bats')} flush>
            {!data.bats.length ? (
              <Empty>{l('noBats')}</Empty>
            ) : (
              <div className="list">
                {data.bats.map((b) => (
                  <Link key={b.id} to={`/portail/bat/${b.id}`} className="list-item" style={{ alignItems: 'center' }}>
                    <div className="col" style={{ gap: 2, minWidth: 0 }}>
                      <span className="title ellipsis">{b.title}</span>
                      <span className="meta">
                        {b.ref ?? '—'} · {b.name}
                      </span>
                    </div>
                    <Pill tone={b.status === 'bat_usine_valide' ? 'green' : 'amber'}>{m(DESIGN_ST, b.status)}</Pill>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
      {offerFor && (
        <OfferModal
          rfq={offerFor}
          onClose={() => setOfferFor(null)}
          onDone={() => {
            setOfferFor(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function ProdBar({ produced, ordered }: { produced: number; ordered: number }) {
  const pct = ordered > 0 ? Math.min(100, Math.round((produced / ordered) * 100)) : 0;
  return (
    <div className="col" style={{ gap: 3 }}>
      <Bar value={pct} tone={pct >= 100 ? 'green' : undefined} />
      <span className="muted small">
        {fmtNum(produced)} / {fmtNum(ordered)} ({pct} %)
      </span>
    </div>
  );
}

function OfferModal({ rfq, onClose, onDone }: { rfq: HomeData['rfqs'][number]; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const { l } = useL();
  const toast = useToast();
  const { run, busy } = useAction();
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('');
  const [incoterm, setIncoterm] = useState('FOB');
  const [moq, setMoq] = useState('');
  const [lead, setLead] = useState('');
  const [terms, setTerms] = useState('');
  const [designation, setDesignation] = useState('');
  const submit = async () => {
    const p = Number(price.replace(',', '.'));
    if (!(p > 0) || currency.length !== 3) return toast(l('priceInvalid'), 'error');
    const body = {
      price: p,
      currency,
      incoterm,
      moq: moq ? Number(moq) : undefined,
      lead_time_days: lead ? Number(lead) : undefined,
      payment_terms: terms.trim() || undefined,
      designation: designation.trim() || undefined,
    };
    const r = await run(() => api.post(`/portal/rfqs/${rfq.id}/offer`, body), l('offerSent'));
    if (r) onDone();
  };
  return (
    <Modal
      title={`${t('portal.offer')} · ${rfq.title ?? ''}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t('portal.cancel')}
          </button>
          <button className="btn primary" disabled={busy} onClick={submit}>
            <Send size={15} /> {t('portal.send')}
          </button>
        </>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        <span className="muted small">{l('offerHelp')}</span>
        <div className="form-grid">
          <Field label={t('portal.price')}>
            <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label={l('currency')}>
            <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="">{l('choose')}</option>
              {['USD', 'EUR', 'CNY'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label={l('incoterm')}>
            <select className="select" value={incoterm} onChange={(e) => setIncoterm(e.target.value)}>
              {['FOB', 'EXW', 'FCA', 'CIF', 'CFR', 'DAP', 'DDP'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label={`${t('portal.moq')} (${l('optional')})`}>
            <input className="input" type="number" min={1} step={1} value={moq} onChange={(e) => setMoq(e.target.value)} />
          </Field>
          <Field label={`${t('portal.leadTime')} (${l('optional')})`}>
            <input className="input" type="number" min={1} max={720} step={1} value={lead} onChange={(e) => setLead(e.target.value)} />
          </Field>
          <Field label={`${l('paymentTerms')} (${l('optional')})`}>
            <input className="input" maxLength={200} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </Field>
          <div className="span2">
            <Field label={`${l('designation')} (${l('optional')})`}>
              <input className="input" maxLength={300} value={designation} onChange={(e) => setDesignation(e.target.value)} />
            </Field>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Commandes
// =====================================================================
export function PortalOrders() {
  const t = useT();
  const { l, m, deposit } = useL();
  const { data, error, loading, reload } = useApi<OrderRow[]>('/orders');
  // Actions du fournisseur (même règle que l'accueil) : « À moi » et « Prochaine action » de chaque commande
  const home = useApi<HomeData>('/portal/home');
  const [params, setParams] = useSearchParams();
  // Lien d'une action groupée (ex. « Mettre à jour les dates ») : seulement les commandes concernées
  const only = (params.get('ids') ?? '').split(',').filter(Boolean);
  const focus = only.length ? params.get('k') : null;
  const [filter, setFilter] = useState<string>('open');
  const all = data ?? [];
  const actions = home.data?.actions ?? [];
  const today = todayParis();
  const late = new Set(lateOrders(all, today).map((o) => o.id));
  const actionsOf = (id: string) => {
    const own = actions.filter((a) => a.kind !== 'rfq' && a.kind !== 'bat' && (a.ids ? a.ids.includes(id) : a.id === id));
    return focus ? [...own.filter((a) => a.kind === focus), ...own.filter((a) => a.kind !== focus)] : own;
  };
  const closed = (o: OrderRow) => ['cloture', 'annule', 'receptionne'].includes(o.status);
  const match = (o: OrderRow, f: string) => (f === 'all' ? true : f === 'open' ? !closed(o) : f === 'mine' ? actionsOf(o.id).length > 0 : o.status === f);
  const statuses = [...new Set(all.map((o) => o.status))];
  const chips: { key: string; label: string }[] = [
    { key: 'mine', label: l('mine') },
    { key: 'open', label: l('pending') },
    { key: 'all', label: l('all') },
    ...statuses.map((st) => ({ key: st, label: m(ORDER_ST, st) })),
  ];
  const rows = only.length ? all.filter((o) => only.includes(o.id)) : all.filter((o) => match(o, filter));
  const showAll = (f?: string) => {
    setParams({}, { replace: true });
    if (f) setFilter(f);
  };
  const qty = rows.reduce((n, o) => n + (Number(o.qty_ordered) || 0), 0);
  const produced = rows.reduce((n, o) => n + (Number(o.qty_produced) || 0), 0);
  const vols = rows.map((o) => (o.cbm == null ? null : Number(o.cbm)));
  const cbm = vols.some((v) => v == null) ? null : vols.reduce<number>((n, v) => n + (v ?? 0), 0);
  // Montant total par devise (jamais converti) ; « Manquant » si un prix manque sur une commande
  const byCur = new Map<string, number>();
  for (const o of rows) if (o.amount != null) byCur.set(o.currency, (byCur.get(o.currency) ?? 0) + Number(o.amount));
  const amountMissing = rows.some((o) => o.amount == null);
  return (
    <div className="page po-page">
      <div className="page-head">
        <div>
          <h1>{t('portal.orders')}</h1>
          <div className="sub po-summary">
            {rows.length} {l('ordersN')} · {fmtNum(qty)} {l('pcs2')} · {fmtNum(produced)} {l('produced')} · {l('volume')} {cbm == null ? <span className="muted">{l('missing')}</span> : `${fmtNum(cbm, 1)} m³`} ·{' '}
            <span className="po-total">
              {l('amount')}{' '}
              {[...byCur].map(([cur, v]) => fmtMoney(v, cur)).join(' + ') || null}
              {amountMissing && <span className="muted"> {byCur.size ? `+ ${l('missing')}` : l('missing')}</span>}
            </span>
          </div>
        </div>
      </div>
      <div className="chips" role="group" aria-label={t('portal.status')}>
        {only.length > 0 && (
          <span className="chip on po-only">
            {l('concerned')} <b className="n">{rows.length}</b>
            <button className="po-only-x" onClick={() => showAll()} aria-label={l('showAll')} title={l('showAll')}>
              <X size={13} />
            </button>
          </span>
        )}
        {chips.map((c) => (
          <button key={c.key} className={`chip ${!only.length && filter === c.key ? 'on' : ''}`} onClick={() => (only.length ? showAll(c.key) : setFilter(c.key))}>
            {c.label} <span className="n">{all.filter((o) => match(o, c.key)).length}</span>
          </button>
        ))}
      </div>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? (
        <Loading rows={6} />
      ) : !rows.length ? (
        <Empty icon={<Package size={22} />}>{l('noOrders')}</Empty>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="tbl po-table">
              <thead>
                <tr>
                  <th>{l('code')}</th>
                  <th className="po-num">{l('piNo')}</th>
                  <th className="po-num">{l('yourOrder')}</th>
                  <th className="po-num">{l('jonasOrder')}</th>
                  <th>{t('portal.status')}</th>
                  <th>
                    {t('portal.loadingDate')} → {l('eta')}
                  </th>
                  <th className="po-prod">{l('progress')}</th>
                  <th className="num">{l('amount')}</th>
                  <th>{l('nextAction')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const next = actionsOf(o.id)[0];
                  const dep = deposit(o, o.currency);
                  return (
                    <tr key={o.id}>
                      <td>
                        <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'nowrap' }}>
                          <ApiImage fileId={o.photo_file_id} alt={o.title ?? o.code} className="thumb po-pic" />
                          <div className="col" style={{ gap: 0, minWidth: 0 }}>
                            <Link to={`/portail/commandes/${o.id}`} className="strong mono">
                              {o.code}
                            </Link>
                            {o.title && <div className="muted small ellipsis" style={{ maxWidth: 240 }}>{o.title}</div>}
                            <div className="muted small po-nums-inline">
                              {[o.pi_number, o.supplier_order, o.tci_order].map((x) => x ?? '—').join(' · ')}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="po-num mono small">{o.pi_number ?? '—'}</td>
                      <td className="po-num mono small">{o.supplier_order ?? '—'}</td>
                      <td className="po-num mono small">{o.tci_order ?? '—'}</td>
                      <td>
                        <Pill tone={ORDER_STATUS[o.status]?.tone}>{m(ORDER_ST, o.status)}</Pill>
                        {late.has(o.id) && (
                          <div>
                            <Pill tone="red">{l('late')}</Pill>
                          </div>
                        )}
                      </td>
                      <td className="small" style={{ whiteSpace: 'nowrap', color: late.has(o.id) ? 'var(--red)' : undefined }}>
                        {pd(o.etd)} → {pd(o.eta)}
                      </td>
                      <td className="po-prod" style={{ minWidth: 130 }}>
                        <ProdBar produced={Number(o.qty_produced) || 0} ordered={Number(o.qty_ordered) || 0} />
                      </td>
                      <td className="num po-amount">
                        {o.amount == null ? <span className="muted">{l('missing')}</span> : <strong>{fmtMoney(o.amount, o.currency)}</strong>}
                        {/* Comme en V1 : l'acompte s'affiche tant qu'il reste à payer */}
                        {dep?.state === 'a_venir' && <div className="small po-deposit">{dep.text}</div>}
                      </td>
                      <td>
                        {next ? (
                          <Link className={`btn sm ${next.level === 'urgent' ? 'primary' : ''} po-go`} to={`/portail/commandes/${o.id}`}>
                            {m(ACTION_TEXT, next.kind)}
                          </Link>
                        ) : (
                          <span className="muted small">{l('nothingToDo')}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function PortalOrder() {
  const { id = '' } = useParams();
  const t = useT();
  const { l, m, deposit } = useL();
  const { data, error, loading, reload } = useApi<OrderDetail>(`/orders/${id}`, [id]);
  if (loading && !data) return <div className="page"><Loading rows={8} /></div>;
  if (!data)
    return (
      <div className="page">
        <ErrorBox error={error} retry={reload} />
        <Link to="/portail/commandes">← {l('back')}</Link>
      </div>
    );
  const o = data.order;
  const dep = data.totals ? deposit({ deposit_pct: data.totals.deposit_pct, deposit_amount: data.totals.deposit, deposit_paid: data.totals.deposit_paid }, data.totals.currency) : null;
  const toConfirm = ['valide', 'envoye'].includes(o.status);
  const canProduce = ['confirme', 'en_production', 'pret'].includes(o.status);
  return (
    <div className="page">
      <div>
        <div className="breadcrumb">
          <Link to="/portail/commandes">{t('portal.orders')}</Link> <span>›</span> <span className="mono">{o.code}</span>
        </div>
        <div className="page-head">
          <div>
            <h1>
              {l('code')} {o.code}
            </h1>
            <div className="row wrap sub" style={{ gap: 8 }}>
              <Pill tone={ORDER_STATUS[o.status]?.tone}>{m(ORDER_ST, o.status)}</Pill>
              {o.title && <span>{o.title}</span>}
              <span>
                {t('portal.loadingDate')} : <strong>{pd(o.etd)}</strong>
              </span>
              {o.eta && (
                <span>
                  {l('eta')} : {pd(o.eta)}
                </span>
              )}
              {o.incoterm && <Pill>{o.incoterm}</Pill>}
              {data.totals && (
                <span className="po-amount-head">
                  {l('amount')} : {data.totals.amount == null ? <span className="muted">{l('missing')}</span> : <strong>{fmtMoney(data.totals.amount, data.totals.currency)}</strong>}
                </span>
              )}
              {data.totals && dep && <Pill tone={dep.state === 'paye' ? 'green' : 'amber'}>{dep.text}</Pill>}
            </div>
          </div>
        </div>
      </div>

      {toConfirm && <ConfirmCard order={o} onDone={reload} />}

      <ProductionCard data={data} editable={canProduce} onDone={reload} />

      <div className="grid g2">
        <Card title={l('steps')}>
          {!data.steps.length ? (
            <span className="muted small">{l('noSteps')}</span>
          ) : (
            <div className="timeline">
              {data.steps.map((s) => {
                const late = s.status === 'en_retard' || (!s.actual_on && s.planned_on && s.planned_on < todayParis() && s.status !== 'sans_objet');
                return (
                  <div key={s.id} className="tl-item">
                    <span className={`tl-dot ${s.status === 'fait' ? 'done' : late ? 'late' : s.status === 'en_cours' ? 'now' : ''}`} aria-hidden />
                    <div className="col" style={{ gap: 2 }}>
                      <span className="strong small">{STEP_LABEL[s.code] ? m(STEP_LABEL, s.code) : s.label}</span>
                      <span className="muted small">
                        {l('planned')} : {pd(s.planned_on)}
                        {s.actual_on && ` · ${l('done')} : ${pd(s.actual_on)}`}
                      </span>
                      {s.delay_reason && <span className="small" style={{ color: 'var(--red)' }}>{s.delay_reason}</span>}
                    </div>
                    <Pill tone={STEP_STATUS[s.status]?.tone}>{m(STEP_ST, s.status)}</Pill>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title={t('portal.containers')} icon={<Ship size={16} />} flush>
            {!data.containers.length ? (
              <Empty>{l('noContainers')}</Empty>
            ) : (
              <div className="list">
                {data.containers.map((c) => (
                  <div key={c.id} className="list-item">
                    <div className="col" style={{ gap: 2, minWidth: 0 }}>
                      <span className="title mono">
                        {c.number ?? c.code} {c.size && <span className="muted">· {c.size}</span>}
                      </span>
                      <span className="meta">
                        ETD {pd(c.etd)} · ETA {pd(c.eta)}
                        {c.pod ? ` · ${c.pod}` : ''}
                        {c.carrier ? ` · ${l('carrier')} : ${c.carrier}` : ''}
                        {c.booking_no ? ` · ${l('booking')} : ${c.booking_no}` : ''}
                      </span>
                    </div>
                    <Pill tone={CONTAINER_STATUS[c.status]?.tone}>{m(CONT_ST, c.status)}</Pill>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <OrderDocuments orderId={o.id} />
        </div>
      </div>
      <PartnerMessages entityType="order" entityId={o.id} />
    </div>
  );
}

function ConfirmCard({ order, onDone }: { order: OrderDetail['order']; onDone: () => void }) {
  const t = useT();
  const { l } = useL();
  const { run, busy } = useAction();
  const [etd, setEtd] = useState(order.etd ?? '');
  const [comment, setComment] = useState('');
  const changed = !!etd && etd !== (order.etd ?? '');
  const submit = async () => {
    const r = await run(() => api.post(`/portal/orders/${order.id}/confirm`, { etd: etd || undefined, comment: comment.trim() || undefined }), l('confirmed'));
    if (r) onDone();
  };
  return (
    <div className="card" style={{ borderColor: 'var(--primary)' }}>
      <div className="card-head">
        <h2>{t('portal.confirm')}</h2>
      </div>
      <div className="card-body col" style={{ gap: 12 }}>
        <span className="small">{l('confirmHelp')}</span>
        <div className="form-grid">
          <Field label={t('portal.loadingDate')}>
            <input className="input" type="date" value={etd} onChange={(e) => setEtd(e.target.value)} />
          </Field>
          <Field label={`${t('portal.comment')} (${l('optional')})`}>
            <input className="input" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
        </div>
        {changed && <div className="alert amber small">{t('portal.dateProposed')}</div>}
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={submit} style={{ marginLeft: 'auto' }}>
            <CheckCircle2 size={16} /> {t('portal.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}

function ProductionCard({ data, editable, onDone }: { data: OrderDetail; editable: boolean; onDone: () => void }) {
  const t = useT();
  const { l } = useL();
  const toast = useToast();
  const { run, busy } = useAction();
  const init = () => Object.fromEntries(data.lines.map((x) => [x.id, String(x.qty_produced ?? 0)]));
  const [qty, setQty] = useState<Record<string, string>>(init);
  const [delayOn, setDelayOn] = useState(false);
  const [reason, setReason] = useState('');
  const [newEtd, setNewEtd] = useState('');
  useEffect(() => setQty(init()), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    for (const x of data.lines) {
      const v = qty[x.id];
      const n = Number(v);
      const max = Math.ceil(x.qty_ordered * 1.1);
      if (v === '' || !Number.isInteger(n) || n < 0) e[x.id] = l('qtyInvalid');
      else if (n > max) e[x.id] = `${l('qtyTooHigh')} ${fmtNum(max)})`;
    }
    return e;
  }, [qty, data.lines, l]);
  const save = async () => {
    if (Object.keys(errors).length) return toast(Object.values(errors)[0], 'error');
    if (delayOn && reason.trim().length < 5) return toast(l('reasonMin'), 'error');
    if (delayOn && !newEtd) return toast(l('dateRequired'), 'error');
    const body = {
      lines: data.lines.map((x) => ({ line_id: x.id, qty_produced: Number(qty[x.id]) })),
      delay: delayOn ? { reason: reason.trim(), new_etd: newEtd } : undefined,
    };
    const r = await run(() => api.post(`/portal/orders/${data.order.id}/production`, body), l('productionSaved'));
    if (r) {
      setDelayOn(false);
      setReason('');
      setNewEtd('');
      onDone();
    }
  };
  return (
    <Card title={editable ? t('portal.production') : l('orderLines')} icon={<Package size={16} />}>
      <div className="col" style={{ gap: 12 }}>
        <span className="muted small">{editable ? l('productionHelp') : data.order.status === 'valide' || data.order.status === 'envoye' ? l('readOnlyProduction') : ''}</span>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('portal.product')}</th>
                <th>{l('ean')}</th>
                <th className="num">{t('portal.qtyOrdered')}</th>
                <th className="num">{t('portal.qtyProduced')}</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((x) => (
                <tr key={x.id}>
                  <td>
                    <div className="row">
                      <ApiImage fileId={x.photo_file_id} alt={x.name} />
                      <div className="col" style={{ gap: 0, minWidth: 0 }}>
                        <span className="mono small">{x.ref ?? '—'}</span>
                        <span className="ellipsis" style={{ maxWidth: 320 }}>{x.name}</span>
                      </div>
                    </div>
                  </td>
                  <td className="mono small">{x.ean ?? '—'}</td>
                  <td className="num">{fmtNum(x.qty_ordered)}</td>
                  <td className="num">
                    {editable ? (
                      <div className="col" style={{ gap: 2, alignItems: 'flex-end' }}>
                        <input
                          className="input"
                          style={{ width: 110, textAlign: 'right', borderColor: errors[x.id] ? 'var(--red)' : undefined }}
                          type="number"
                          min={0}
                          max={Math.ceil(x.qty_ordered * 1.1)}
                          step={1}
                          value={qty[x.id] ?? ''}
                          onChange={(e) => setQty({ ...qty, [x.id]: e.target.value })}
                          aria-label={`${t('portal.qtyProduced')} ${x.ref ?? x.name}`}
                          aria-invalid={!!errors[x.id]}
                        />
                        {errors[x.id] && <span className="small" style={{ color: 'var(--red)' }}>{errors[x.id]}</span>}
                      </div>
                    ) : (
                      fmtNum(x.qty_produced)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editable && (
          <>
            <label className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={delayOn} onChange={(e) => setDelayOn(e.target.checked)} /> {t('portal.delay')}
            </label>
            {delayOn && (
              <div className="alert amber" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <span className="small">{l('delayHelp')}</span>
                <div className="form-grid">
                  <Field label={t('portal.reason')}>
                    <input className="input" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                  <Field label={t('portal.newDate')}>
                    <input className="input" type="date" value={newEtd} onChange={(e) => setNewEtd(e.target.value)} />
                  </Field>
                </div>
              </div>
            )}
            <div className="row">
              <button className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy} onClick={save}>
                {t('portal.save')}
              </button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

// =====================================================================
// Messages partenaires (visibles de Jonas et du fournisseur)
// =====================================================================
function PartnerMessages({ entityType, entityId }: { entityType: 'order' | 'design_project'; entityId: string }) {
  const t = useT();
  const { l } = useL();
  const { data, error, reload } = useApi<{ comments: { id: string; body: string; created_at: string; author: string; author_external: boolean; author_org: string }[] }>(`/comments?entity_type=${entityType}&entity_id=${entityId}`, [entityId]);
  const { run, busy } = useAction();
  const [body, setBody] = useState('');
  const send = async () => {
    if (!body.trim()) return;
    const r = await run(() => api.post('/comments', { entity_type: entityType, entity_id: entityId, body: body.trim() }), l('messageSent'));
    if (r) {
      setBody('');
      reload();
    }
  };
  const items = data?.comments ?? [];
  return (
    <Card title={`${t('portal.messages')} (${items.length})`}>
      <div className="col" style={{ gap: 10 }}>
        <ErrorBox error={error} retry={reload} />
        {!items.length && !error && <span className="muted small">{l('noMessages')}</span>}
        {items.map((c) => (
          <div
            key={c.id}
            className="col"
            style={{ gap: 2, padding: '8px 12px', borderRadius: 10, maxWidth: '85%', alignSelf: c.author_external ? 'flex-end' : 'flex-start', background: c.author_external ? 'var(--primary-soft)' : 'var(--surface-2)' }}
          >
            <span className="small">
              <strong>{c.author}</strong> <span className="muted">· {c.author_org} · {pdt(c.created_at)}</span>
            </span>
            <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</span>
          </div>
        ))}
        <textarea className="textarea" value={body} maxLength={8000} onChange={(e) => setBody(e.target.value)} placeholder={l('writeMessage')} aria-label={t('portal.messages')} />
        <div className="row">
          <button className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy || !body.trim()} onClick={send}>
            <Send size={14} /> {t('portal.send')}
          </button>
        </div>
      </div>
    </Card>
  );
}

// =====================================================================
// Documents
// =====================================================================
function DocList({ docs, onVersion }: { docs: PDoc[]; onVersion?: (d: PDoc) => void }) {
  const t = useT();
  const { l, m } = useL();
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>{l('title')}</th>
            <th>{t('portal.type')}</th>
            <th>{t('portal.status')}</th>
            <th>{t('portal.expires')}</th>
            <th>{l('updated')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td style={{ maxWidth: 300 }}>
                <div className="col" style={{ gap: 2 }}>
                  <span className="strong ellipsis">{d.title}</span>
                  <span className="muted small ellipsis">
                    {d.original_name} · {fmtSize(d.size_bytes)} · v{d.current_version}
                  </span>
                </div>
              </td>
              <td className="small">{d.type_label}</td>
              <td>
                <Pill tone={DOC_STATUS[d.status]?.tone}>{m(DOC_ST, d.status)}</Pill>
              </td>
              <td className="small" style={{ color: d.expires_on && (daysFromToday(d.expires_on) ?? 0) < 0 ? 'var(--red)' : undefined }}>
                {pd(d.expires_on)}
              </td>
              <td className="small muted">{pd(d.updated_at)}</td>
              <td>
                <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                  {d.scan_status === 'infecte' ? (
                    <Pill tone="red">{l('infected')}</Pill>
                  ) : (
                    <>
                      <button className="btn ghost icon sm" onClick={() => openFile(d.file_id, d.original_name)} aria-label={`${l('open')} ${d.title}`} title={l('open')}>
                        <ExternalLink size={14} />
                      </button>
                      <button className="btn ghost icon sm" onClick={() => openFile(d.file_id, d.original_name, true)} aria-label={`${l('download')} ${d.title}`} title={l('download')}>
                        <Download size={14} />
                      </button>
                    </>
                  )}
                  {onVersion && (
                    <button className="btn ghost sm" onClick={() => onVersion(d)} aria-label={`${l('newVersion')} : ${d.title}`}>
                      <Upload size={14} /> {l('newVersion')}
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Dépôt d'un document partenaire, éventuellement associé à une commande */
function UploadForm({ orderId, orders, onDone, onCancel }: { orderId?: string; orders?: OrderRow[]; onDone: () => void; onCancel?: () => void }) {
  const t = useT();
  const { l } = useL();
  const toast = useToast();
  const { run, busy } = useAction();
  const types = useApi<DocType[]>('/document-types');
  const allowed = partnerTypes(types.data ?? []);
  const [file, setFile] = useState<File | null>(null);
  const [typeCode, setTypeCode] = useState('');
  const [title, setTitle] = useState('');
  const [expires, setExpires] = useState('');
  const [order, setOrder] = useState(orderId ?? '');
  const [dup, setDup] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const type = allowed.find((x) => x.code === typeCode);
  const submit = async () => {
    if (!file || !typeCode) return toast(`${t('portal.file')} / ${t('portal.type')}`, 'error');
    const fd = new FormData();
    fd.set('file', file);
    fd.set('type_code', typeCode);
    fd.set('title', title.trim() || file.name);
    if (expires) fd.set('expires_on', expires);
    if (order) fd.set('links', JSON.stringify([{ entity_type: 'order', entity_id: order }]));
    const r = await run(() => api.upload<{ id: string; duplicateOf: { id: string; title: string } | null }>('/documents', fd), l('uploaded'));
    if (r) {
      setDup(r.duplicateOf ? r.duplicateOf.title : null);
      setFile(null);
      setTitle('');
      setExpires('');
      setTypeCode('');
      setResetKey((k) => k + 1);
      onDone();
    }
  };
  return (
    <div className="col" style={{ gap: 12 }}>
      {dup && (
        <div className="alert amber small">
          <AlertTriangle size={16} /> {l('duplicate')} « {dup} »
        </div>
      )}
      <div className="form-grid">
        <Field label={t('portal.file')}>
          <input
            key={resetKey}
            className="input"
            type="file"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
            }}
            aria-label={t('portal.file')}
          />
        </Field>
        <Field label={t('portal.type')}>
          <select className="select" value={typeCode} onChange={(e) => setTypeCode(e.target.value)}>
            <option value="">{l('choose')}</option>
            {allowed.map((x) => (
              <option key={x.code} value={x.code}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={l('title')}>
          <input className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={`${t('portal.expires')}${type?.expires ? '' : ` (${l('optional')})`}`}>
          <input className="input" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        {!orderId && orders && (
          <div className="span2">
            <Field label={`${t('portal.linkedOrder')} (${l('optional')})`}>
              <select className="select" value={order} onChange={(e) => setOrder(e.target.value)}>
                <option value="">—</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code}
                    {o.title ? ` · ${o.title}` : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {onCancel && (
          <button className="btn" onClick={onCancel}>
            {t('portal.cancel')}
          </button>
        )}
        <button className="btn primary" disabled={busy || !file || !typeCode} onClick={submit}>
          <Upload size={15} /> {t('portal.upload')}
        </button>
      </div>
    </div>
  );
}

function OrderDocuments({ orderId }: { orderId: string }) {
  const t = useT();
  const { l } = useL();
  const { data, error, reload } = useApi<PDoc[]>(`/documents?entity_type=order&entity_id=${orderId}`, [orderId]);
  const [open, setOpen] = useState(false);
  return (
    <Card
      title={l('orderDocs')}
      icon={<FileText size={16} />}
      more={
        <button className="btn sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Upload size={14} /> {t('portal.upload')}
        </button>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        {open && <UploadForm orderId={orderId} onDone={reload} onCancel={() => setOpen(false)} />}
        <ErrorBox error={error} retry={reload} />
        {data && (data.length ? <DocList docs={data} /> : <span className="muted small">{l('noDocs')}</span>)}
      </div>
    </Card>
  );
}

export function PortalDocuments() {
  const { me } = useAuth();
  const t = useT();
  const { l } = useL();
  const { run, busy } = useAction();
  const { data, error, loading, reload } = useApi<PDoc[]>('/documents');
  const orders = useApi<OrderRow[]>(isSupplier(me) ? '/orders' : null);
  const [versionOf, setVersionOf] = useState<PDoc | null>(null);
  const [vFile, setVFile] = useState<File | null>(null);
  const [vNote, setVNote] = useState('');
  const addVersion = async () => {
    if (!versionOf || !vFile) return;
    const fd = new FormData();
    fd.set('file', vFile);
    if (vNote.trim()) fd.set('note', vNote.trim());
    const r = await run(() => api.upload(`/documents/${versionOf.id}/versions`, fd), l('versionSaved'));
    if (r) {
      setVersionOf(null);
      setVFile(null);
      setVNote('');
      reload();
    }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('portal.documents')}</h1>
        </div>
      </div>
      <Card title={t('portal.upload')} icon={<Upload size={16} />}>
        <UploadForm orders={orders.data ?? undefined} onDone={reload} />
      </Card>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? (
        <Loading rows={5} />
      ) : !data?.length ? (
        <Empty icon={<FileText size={22} />}>{l('noDocs')}</Empty>
      ) : (
        <div className="card">
          <DocList docs={data} onVersion={(d) => setVersionOf(d)} />
        </div>
      )}
      {versionOf && (
        <Modal
          title={`${l('newVersion')} · ${versionOf.title}`}
          onClose={() => setVersionOf(null)}
          footer={
            <>
              <button className="btn" onClick={() => setVersionOf(null)}>
                {t('portal.cancel')}
              </button>
              <button className="btn primary" disabled={busy || !vFile} onClick={addVersion}>
                <Upload size={15} /> {t('portal.send')}
              </button>
            </>
          }
        >
          <div className="col" style={{ gap: 12 }}>
            <Field label={t('portal.file')}>
              <input className="input" type="file" onChange={(e) => setVFile(e.target.files?.[0] ?? null)} aria-label={t('portal.file')} />
            </Field>
            <Field label={`${l('versionNote')} (${l('optional')})`}>
              <input className="input" maxLength={500} value={vNote} onChange={(e) => setVNote(e.target.value)} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// =====================================================================
// BAT officiel
// =====================================================================
interface BatDetail {
  project: { id: string; code: string; title: string; status: string; dimensions: string | null; pantones: string[] | null; approved_version: number | null; is_demo: boolean };
  product: { ref: string | null; ean: string | null; name: string };
  packaging: { level: string; length_cm: string | null; width_cm: string | null; height_cm: string | null; units_per: number | null }[];
  versions: { version: number; file_id: string; locked: boolean; created_at: string; mime: string; original_name: string }[];
  perms: { supplierConfirm: boolean };
}

export function PortalBat() {
  const { id = '' } = useParams();
  const t = useT();
  const { l, m } = useL();
  const { data, error, loading, reload } = useApi<BatDetail>(`/design/projects/${id}`, [id]);
  const { run, busy } = useAction();
  if (loading && !data) return <div className="page"><Loading rows={6} /></div>;
  if (!data)
    return (
      <div className="page">
        <ErrorBox error={error} retry={reload} />
        <Link to="/portail">← {l('back')}</Link>
      </div>
    );
  const { project: pj, product } = data;
  const official = (pj.approved_version != null ? data.versions.find((v) => v.version === pj.approved_version) : undefined) ?? data.versions[0];
  return (
    <div className="page">
      <div>
        <div className="breadcrumb">
          <Link to="/portail">{t('portal.title')}</Link> <span>›</span> <span>{t('portal.bats')}</span>
        </div>
        <div className="page-head">
          <div>
            <h1>{pj.title}</h1>
            <div className="row wrap sub" style={{ gap: 8 }}>
              <Pill tone={pj.status === 'bat_usine_valide' ? 'green' : 'amber'}>{m(DESIGN_ST, pj.status)}</Pill>
              <span className="mono">{product.ref ?? '—'}</span>
              <span>{product.name}</span>
              {product.ean && <span className="mono small">EAN {product.ean}</span>}
            </div>
          </div>
          <div className="actions">
            {data.perms.supplierConfirm && (
              <button className="btn success" disabled={busy} onClick={() => run(() => api.post(`/design/projects/${pj.id}/factory-ok`), l('batDone')).then((r) => r && reload())}>
                <CheckCircle2 size={16} /> {t('portal.factoryOk')}
              </button>
            )}
          </div>
        </div>
      </div>
      {pj.status === 'bat_usine_valide' ? <div className="alert green">{l('batAlready')}</div> : <div className="alert blue">{l('batHelp')}</div>}
      <div className="grid g2">
        <Card title={`${l('batOfficial')}${official ? ` · ${l('version')} ${official.version}` : ''}`} icon={<FileText size={16} />}>
          {!official ? (
            <span className="missing">{l('noBatFile')}</span>
          ) : (
            <div className="col" style={{ gap: 12 }}>
              {official.mime.startsWith('image/') && <ApiImage fileId={official.file_id} alt={pj.title} className="hero-photo" size={280} example={pj.is_demo} />}
              <div className="row" style={{ gap: 10 }}>
                <FileText size={26} color="var(--muted)" />
                <div className="col" style={{ gap: 0, minWidth: 0 }}>
                  <span className="strong ellipsis">{official.original_name}</span>
                  <span className="muted small">{pdt(official.created_at)}</span>
                </div>
              </div>
              <div className="row">
                <button className="btn" onClick={() => openFile(official.file_id, official.original_name)}>
                  <ExternalLink size={15} /> {l('open')}
                </button>
                <button className="btn primary" onClick={() => openFile(official.file_id, official.original_name, true)}>
                  <Download size={15} /> {l('download')}
                </button>
              </div>
            </div>
          )}
        </Card>
        <Card title={l('packaging')}>
          <dl className="kv">
            <dt>{l('dimensions')}</dt>
            <dd>{pj.dimensions ?? <span className="muted">{l('notProvided')}</span>}</dd>
            <dt>{l('pantones')}</dt>
            <dd>{pj.pantones?.length ? pj.pantones.join(', ') : <span className="muted">{l('notProvided')}</span>}</dd>
            {data.packaging.map((p) => (
              <FragmentRow key={p.level} label={m(LEVEL, p.level)} value={[p.length_cm && p.width_cm && p.height_cm ? `${fmtNum(p.length_cm, 1)} × ${fmtNum(p.width_cm, 1)} × ${fmtNum(p.height_cm, 1)} cm` : null, p.units_per ? `${p.units_per} ${l('pcs')}` : null].filter(Boolean).join(' · ') || l('notProvided')} />
            ))}
          </dl>
        </Card>
      </div>
      <PartnerMessages entityType="design_project" entityId={pj.id} />
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}
