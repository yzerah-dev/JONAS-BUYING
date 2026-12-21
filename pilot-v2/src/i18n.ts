/** Textes destinés aux partenaires externes (fournisseurs, transitaires) : français, anglais, chinois simplifié */
import { useAuth } from './auth';

const T = {
  'portal.title': { fr: 'Portail partenaire', en: 'Partner portal', zh: '合作伙伴门户' },
  'portal.welcome': { fr: 'Bonjour', en: 'Hello', zh: '您好' },
  'portal.actions': { fr: 'À faire en priorité', en: 'Priority actions', zh: '优先事项' },
  'portal.noActions': { fr: 'Rien en attente : merci !', en: 'Nothing pending: thank you!', zh: '暂无待办事项，谢谢！' },
  'portal.orders': { fr: 'Mes commandes', en: 'My orders', zh: '我的订单' },
  'portal.rfqs': { fr: 'Demandes de prix', en: 'Requests for quotation', zh: '询价' },
  'portal.bats': { fr: 'BAT à appliquer', en: 'Artwork to apply', zh: '待执行的印刷稿' },
  'portal.documents': { fr: 'Mes documents', en: 'My documents', zh: '我的文件' },
  'portal.upload': { fr: 'Déposer un document', en: 'Upload a document', zh: '上传文件' },
  'portal.confirm': { fr: 'Confirmer la commande', en: 'Confirm the order', zh: '确认订单' },
  'portal.production': { fr: 'Déclarer l’avancement', en: 'Report production progress', zh: '报告生产进度' },
  'portal.delay': { fr: 'Signaler un retard', en: 'Report a delay', zh: '报告延误' },
  'portal.offer': { fr: 'Envoyer une offre', en: 'Send an offer', zh: '提交报价' },
  'portal.factoryOk': { fr: 'Confirmer le BAT usine', en: 'Confirm factory artwork', zh: '确认工厂印刷稿' },
  'portal.loadingDate': { fr: 'Date de chargement', en: 'Loading date', zh: '装柜日期' },
  'portal.qtyOrdered': { fr: 'Qté commandée', en: 'Qty ordered', zh: '订购数量' },
  'portal.qtyProduced': { fr: 'Qté produite', en: 'Qty produced', zh: '已生产数量' },
  'portal.reason': { fr: 'Motif', en: 'Reason', zh: '原因' },
  'portal.newDate': { fr: 'Nouvelle date proposée', en: 'Proposed new date', zh: '建议的新日期' },
  'portal.comment': { fr: 'Commentaire', en: 'Comment', zh: '备注' },
  'portal.send': { fr: 'Envoyer', en: 'Send', zh: '发送' },
  'portal.cancel': { fr: 'Annuler', en: 'Cancel', zh: '取消' },
  'portal.messages': { fr: 'Messages', en: 'Messages', zh: '消息' },
  'portal.status': { fr: 'Statut', en: 'Status', zh: '状态' },
  'portal.product': { fr: 'Article', en: 'Item', zh: '产品' },
  'portal.price': { fr: 'Prix unitaire', en: 'Unit price', zh: '单价' },
  'portal.moq': { fr: 'Minimum de commande', en: 'MOQ', zh: '最小起订量' },
  'portal.leadTime': { fr: 'Délai (jours)', en: 'Lead time (days)', zh: '交货期（天）' },
  'portal.due': { fr: 'Échéance', en: 'Due', zh: '截止日期' },
  'portal.containers': { fr: 'Mes expéditions', en: 'My shipments', zh: '我的货运' },
  'portal.save': { fr: 'Enregistrer', en: 'Save', zh: '保存' },
  'portal.dateProposed': {
    fr: 'Une date différente est transmise à l’acheteur comme proposition : elle n’est pas appliquée automatiquement.',
    en: 'A different date is sent to the buyer as a proposal: it is not applied automatically.',
    zh: '不同的日期将作为建议发送给采购员，不会自动生效。',
  },
  'portal.type': { fr: 'Type de document', en: 'Document type', zh: '文件类型' },
  'portal.file': { fr: 'Fichier', en: 'File', zh: '文件' },
  'portal.expires': { fr: 'Date d’expiration', en: 'Expiry date', zh: '有效期' },
  'portal.linkedOrder': { fr: 'Commande concernée', en: 'Related order', zh: '相关订单' },
  'nav.logout': { fr: 'Se déconnecter', en: 'Sign out', zh: '退出登录' },
  'nav.collapse': { fr: 'Réduire le menu', en: 'Collapse menu', zh: '收起菜单' },
  'nav.expand': { fr: 'Déplier', en: 'Expand', zh: '展开' },
  'env.preview.tag': { fr: 'APERÇU', en: 'PREVIEW', zh: '预览' },
  'env.preview': {
    fr: 'Aperçu V2 Beta : données entièrement fictives, calculées dans votre navigateur. Rien n’est envoyé ni enregistré sur un serveur.',
    en: 'V2 Beta preview: entirely fictitious data, computed in your browser. Nothing is sent to or stored on a server.',
    zh: 'V2 测试版预览：全部为虚构数据，仅在您的浏览器中运行，不会发送或保存到任何服务器。',
  },
} as const;
export type TKey = keyof typeof T;

export function useT() {
  const { me } = useAuth();
  const lang = me?.locale ?? 'fr';
  return (k: TKey) => T[k][lang] ?? T[k].fr;
}
