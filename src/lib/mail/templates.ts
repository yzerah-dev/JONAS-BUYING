// E-mails aux fournisseurs : textes (langue du fournisseur + anglais) et mise en page HTML aux couleurs de JONAS BUYING.
// Mise en page en tableaux et styles en ligne : lisible dans Gmail, Outlook, Apple Mail et les messageries chinoises.
import type { SupplierAskItem } from '../../data/store';

export type MailLang = 'fr' | 'en' | 'zh';
export type MailKind = 'order' | 'signed' | 'diecut' | 'deposit' | 'pack' | 'loading' | 'quote' | 'counter' | 'revise' | 'carton' | 'infos';

export interface MailItem {
  ref: string;
  name: string;
  sub?: string;
  /** Sous-titre dans chaque langue de l'e-mail (ex. ce qui manque sur l'article) */
  subs?: Partial<Record<MailLang, string>>;
}

export interface MailData {
  kind: MailKind;
  supplierName: string;
  contactName?: string;
  pfId?: string;
  pfTitle?: string;
  /** Montant déjà formaté dans la devise du fournisseur */
  amount?: string;
  /** Semaine de chargement souhaitée, ex. « S05 · 2027-02-04 » */
  loading?: string;
  /** Conteneur (plan de chargement) : « 40HC · MSCU1234567 · 26,5 / 69 m³ » */
  container?: string;
  items?: MailItem[];
  /** Pièces jointes (noms) et documents trop lourds laissés sur la plateforme */
  attached: string[];
  onPlatform: string[];
  link: string;
  company: { name: string; address?: string; city?: string };
  /** Personne de JONAS qui déclenche l'envoi (signature) */
  sender?: string;
  /** Message de JONAS (ex. les modifications apportées à la commande) */
  note?: string;
  /** Commande : articles sans m³/carton, dont le CBM et les dimensions carton sont demandés */
  cartonItems?: MailItem[];
}

interface Copy {
  subject: (d: MailData) => string;
  title: string;
  intro: (d: MailData) => string;
  button: string;
}

const T: Record<
  MailLang,
  {
    hello: (n?: string) => string;
    regards: string;
    attached: string;
    onPlatform: string;
    pf: string;
    ctn: string;
    amount: string;
    loading: string;
    items: string;
    linkHelp: string;
    auto: string;
    /** Demande du m³/carton et des dimensions carton (dans l'e-mail de commande) */
    cartonAsk: string;
    /** Demande de mise à jour des articles : ce qui manque (die cut, photos HD, carton, fiche technique, conformité) */
    ask: { dieCut: string; photos: string; carton: string; fields: (n: number, names: string) => string; compliance: (n: number) => string };
    kinds: Record<MailKind, Copy>;
  }
> = {
  fr: {
    hello: (n) => (n ? `Bonjour ${n},` : 'Bonjour,'),
    regards: 'Cordialement,',
    attached: 'Pièces jointes',
    onPlatform: 'Disponible sur la plateforme',
    pf: 'Proforma',
    ctn: 'Conteneur',
    amount: 'Montant',
    loading: 'Chargement souhaité',
    items: 'Articles',
    linkHelp: 'Le bouton ouvre directement la bonne page de votre espace fournisseur JONAS BUYING.',
    auto: 'E-mail envoyé automatiquement par JONAS BUYING.',
    cartonAsk: 'À nous communiquer dès que possible (sur votre proforma ou dans la fiche technique de chaque article) : le volume d’un carton (m³) et les dimensions du carton (L × l × H en cm) de ces articles',
    ask: {
      dieCut: 'Die cut (gabarit de découpe)',
      photos: 'Photos HD du produit',
      carton: 'm³ et dimensions du carton',
      fields: (n, names) => `Fiche technique : ${n} information(s) à compléter (${names})`,
      compliance: (n) => `Conformité : ${n} élément(s) à fournir`,
    },
    kinds: {
      order: {
        subject: (d) => `Nouvelle commande ${d.pfId} – merci d’envoyer votre proforma`,
        title: 'Nouvelle commande',
        intro: (d) => `JONAS INTERNATIONAL vous adresse une nouvelle commande (${d.items?.length ?? 0} article(s)). Merci d’établir votre proforma et de la déposer dans votre espace fournisseur.`,
        button: 'Déposer ma proforma',
      },
      signed: {
        subject: (d) => `Proforma ${d.pfId} signée – confirmation de commande`,
        title: 'Commande confirmée',
        intro: () => 'Nous avons signé votre proforma : la commande est confirmée. Vous trouverez la proforma signée et nos conditions d’achat en pièce jointe.',
        button: 'Voir la commande',
      },
      diecut: {
        subject: (d) => `Die cut demandé – ${d.items?.length ?? 0} article(s)`,
        title: 'Die cut demandé',
        intro: () => 'Merci de nous envoyer le die cut (gabarit de découpe) des articles ci-dessous pour démarrer la création des packs.',
        button: 'Déposer les die cuts',
      },
      deposit: {
        subject: (d) => `Acompte payé – ${d.pfId}`,
        title: 'Acompte payé',
        intro: (d) => `Nous avons réglé l’acompte${d.amount ? ` de ${d.amount}` : ''} pour la proforma ${d.pfId}.`,
        button: 'Voir mes paiements',
      },
      pack: {
        subject: (d) => `Pack validé par JONAS – à vérifier (${d.items?.length ?? 0} article(s))`,
        title: 'Pack à valider',
        intro: () => 'Le pack des articles ci-dessous est validé par JONAS. Merci de le vérifier et de le valider dans votre espace avant la production.',
        button: 'Valider le pack',
      },
      loading: {
        subject: (d) => `Plan de chargement ${d.container ?? ''}`.trim(),
        title: 'Plan de chargement',
        intro: () => 'Voici le plan de chargement prévu par JONAS (fichier Excel joint). Merci de le vérifier et de le valider, ou de proposer vos modifications, dans votre espace.',
        button: 'Voir le plan de chargement',
      },
      quote: {
        subject: (d) => ((d.items?.length ?? 0) > 1 ? `Demande de prix – ${d.items!.length} articles` : `Demande de prix – ${d.items?.[0]?.name ?? ''}`),
        title: 'Demande de prix',
        intro: (d) =>
          `JONAS INTERNATIONAL vous demande votre meilleur prix pour ${(d.items?.length ?? 0) > 1 ? `les ${d.items!.length} articles ci-dessous` : 'l’article ci-dessous'} (photos jointes). Merci d’indiquer votre prix unitaire dans votre espace fournisseur.`,
        button: 'Donner mon prix',
      },
      counter: {
        subject: (d) => `Contre-offre JONAS – ${d.items?.[0]?.name ?? ''}`,
        title: 'Contre-offre de JONAS',
        intro: () => 'JONAS vous propose un autre prix pour l’article ci-dessous. Merci d’accepter ce prix ou de proposer le vôtre dans votre espace fournisseur.',
        button: 'Répondre à la contre-offre',
      },
      revise: {
        subject: (d) => `Commande ${d.pfId} modifiée – merci d’envoyer une nouvelle proforma`,
        title: 'Nouvelle proforma demandée',
        intro: (d) =>
          `Nous avons modifié la commande ${d.pfId} avant de la signer${d.note ? ` : ${d.note}` : ''}. Merci de régénérer votre proforma d’après le bon de commande mis à jour (en pièce jointe) et de la déposer dans votre espace fournisseur.`,
        button: 'Déposer la nouvelle proforma',
      },
      carton: {
        subject: (d) => `Commande ${d.pfId} – m³ et dimensions carton à nous communiquer (${d.items?.length ?? 0} article(s))`,
        title: 'Cartons à renseigner',
        intro: (d) =>
          `Pour préparer le chargement de la commande ${d.pfId}, il nous manque le volume d’un carton (m³) et les dimensions du carton (L × l × H en cm) des articles ci-dessous. Merci de les renseigner dans votre espace fournisseur, sur la page de la commande.`,
        button: 'Renseigner les cartons',
      },
      infos: {
        subject: (d) => `${d.pfId ? `Commande ${d.pfId} – ` : ''}die cut, photos HD et informations à mettre à jour (${d.items?.length ?? 0} article(s))`,
        title: 'Articles à mettre à jour',
        intro: (d) =>
          `Pour avancer sur les packagings et les fiches produit${d.pfId ? ` de la commande ${d.pfId}` : ''}, merci de mettre à jour dans votre espace fournisseur JONAS BUYING ce qui manque pour chaque article ci-dessous : die cut (gabarit de découpe), photos HD du produit et informations manquantes. Les photos peuvent être déposées toutes en une fois depuis « Mes produits » : nommez chaque fichier avec la référence de l’article (référence JONAS, EAN ou votre référence).`,
        button: 'Mettre à jour mes articles',
      },
    },
  },
  en: {
    hello: (n) => (n ? `Dear ${n},` : 'Hello,'),
    regards: 'Best regards,',
    attached: 'Attachments',
    onPlatform: 'Available on the platform',
    pf: 'Proforma',
    ctn: 'Container',
    amount: 'Amount',
    loading: 'Requested loading',
    items: 'Items',
    linkHelp: 'The button opens the right page of your JONAS BUYING supplier space.',
    auto: 'E-mail sent automatically by JONAS BUYING.',
    cartonAsk: 'Please send us as soon as possible (on your proforma or in the technical sheet of each item): the volume of one carton (m³) and the carton dimensions (L × W × H in cm) of these items',
    ask: {
      dieCut: 'Die cut (cutting template)',
      photos: 'HD product photos',
      carton: 'Carton volume (m³) and dimensions',
      fields: (n, names) => `Technical sheet: ${n} missing field(s) (${names})`,
      compliance: (n) => `Compliance: ${n} item(s) to provide`,
    },
    kinds: {
      order: {
        subject: (d) => `New order ${d.pfId} – please send your proforma`,
        title: 'New order',
        intro: (d) => `JONAS INTERNATIONAL sends you a new order (${d.items?.length ?? 0} item(s)). Please prepare your proforma invoice and upload it in your supplier space.`,
        button: 'Upload my proforma',
      },
      signed: {
        subject: (d) => `Proforma ${d.pfId} signed – order confirmation`,
        title: 'Order confirmed',
        intro: () => 'We have signed your proforma: the order is confirmed. Please find the signed proforma and our purchase conditions attached.',
        button: 'View the order',
      },
      diecut: {
        subject: (d) => `Die cut requested – ${d.items?.length ?? 0} item(s)`,
        title: 'Die cut requested',
        intro: () => 'Please send us the die cut (cutting template) of the items below so that we can start the packaging artwork.',
        button: 'Upload the die cuts',
      },
      deposit: {
        subject: (d) => `Deposit paid – ${d.pfId}`,
        title: 'Deposit paid',
        intro: (d) => `We have paid the deposit${d.amount ? ` of ${d.amount}` : ''} for proforma ${d.pfId}.`,
        button: 'View my payments',
      },
      pack: {
        subject: (d) => `Packaging approved by JONAS – please check (${d.items?.length ?? 0} item(s))`,
        title: 'Packaging to approve',
        intro: () => 'The packaging artwork of the items below is approved by JONAS. Please check it and approve it in your space before production.',
        button: 'Approve the packaging',
      },
      loading: {
        subject: (d) => `Loading plan ${d.container ?? ''}`.trim(),
        title: 'Loading plan',
        intro: () => 'Please find the loading plan prepared by JONAS (Excel file attached). Please check and confirm it, or propose your changes, in your supplier space.',
        button: 'View the loading plan',
      },
      quote: {
        subject: (d) => ((d.items?.length ?? 0) > 1 ? `Price request – ${d.items!.length} items` : `Price request – ${d.items?.[0]?.name ?? ''}`),
        title: 'Price request',
        intro: (d) =>
          `JONAS INTERNATIONAL asks for your best price for ${(d.items?.length ?? 0) > 1 ? `the ${d.items!.length} items below` : 'the item below'} (photos attached). Please enter your unit price in your supplier space.`,
        button: 'Give my price',
      },
      counter: {
        subject: (d) => `JONAS counter-offer – ${d.items?.[0]?.name ?? ''}`,
        title: 'JONAS counter-offer',
        intro: () => 'JONAS proposes another price for the item below. Please accept it or propose your own price in your supplier space.',
        button: 'Answer the counter-offer',
      },
      revise: {
        subject: (d) => `Order ${d.pfId} changed – please send a new proforma`,
        title: 'New proforma requested',
        intro: (d) =>
          `We have changed order ${d.pfId} before signing it${d.note ? `: ${d.note}` : ''}. Please regenerate your proforma from the updated purchase order (attached) and upload it to your supplier space.`,
        button: 'Upload the new proforma',
      },
      carton: {
        subject: (d) => `Order ${d.pfId} – carton volume and dimensions needed (${d.items?.length ?? 0} item(s))`,
        title: 'Carton details needed',
        intro: (d) =>
          `To prepare the loading of order ${d.pfId}, we still need the volume of one carton (m³) and the carton dimensions (L × W × H in cm) of the items below. Please enter them in your supplier space, on the order page.`,
        button: 'Enter the carton details',
      },
      infos: {
        subject: (d) => `${d.pfId ? `Order ${d.pfId} – ` : ''}die cut, HD photos and information to update (${d.items?.length ?? 0} item(s))`,
        title: 'Items to update',
        intro: (d) =>
          `To move forward with the packaging and the product sheets${d.pfId ? ` of order ${d.pfId}` : ''}, please update in your JONAS BUYING supplier space what is missing for each item below: die cut (cutting template), HD product photos and missing information. You can upload all the photos at once from “My products”: name each file with the item reference (JONAS reference, EAN or your own reference).`,
        button: 'Update my items',
      },
    },
  },
  zh: {
    hello: (n) => (n ? `${n}，您好：` : '您好：'),
    regards: '此致敬礼',
    attached: '附件',
    onPlatform: '可在平台上查看',
    pf: '形式发票',
    ctn: '集装箱',
    amount: '金额',
    loading: '期望装柜',
    items: '产品',
    linkHelp: '点击按钮可直接打开您在 JONAS BUYING 供应商门户中的相应页面。',
    auto: '此邮件由 JONAS BUYING 自动发送。',
    cartonAsk: '请尽快告知以下产品的单箱体积（立方米）和外箱尺寸（长 × 宽 × 高，厘米），可写在形式发票上或填写在每个产品的技术资料中',
    ask: {
      dieCut: '刀模（切割模板）',
      photos: '高清产品图片',
      carton: '外箱体积（立方米）和尺寸',
      fields: (n, names) => `产品技术资料：${n} 项待填写（${names}）`,
      compliance: (n) => `合规资料：${n} 项待提供`,
    },
    kinds: {
      order: {
        subject: (d) => `新订单 ${d.pfId} – 请提交形式发票`,
        title: '新订单',
        intro: (d) => `JONAS INTERNATIONAL 向您下了新订单（${d.items?.length ?? 0} 个产品）。请制作形式发票并上传到您的供应商门户。`,
        button: '上传形式发票',
      },
      signed: {
        subject: (d) => `形式发票 ${d.pfId} 已签署 – 订单确认`,
        title: '订单已确认',
        intro: () => '我们已签署您的形式发票，订单正式确认。附件为已签署的形式发票及我们的采购条款。',
        button: '查看订单',
      },
      diecut: {
        subject: (d) => `请提供刀模 – ${d.items?.length ?? 0} 个产品`,
        title: '请提供刀模',
        intro: () => '请发送以下产品的刀模（切割模板），以便我们开始包装设计。',
        button: '上传刀模',
      },
      deposit: {
        subject: (d) => `定金已支付 – ${d.pfId}`,
        title: '定金已支付',
        intro: (d) => `我们已支付形式发票 ${d.pfId} 的定金${d.amount ? `（${d.amount}）` : ''}。`,
        button: '查看付款',
      },
      pack: {
        subject: (d) => `包装设计已由 JONAS 确认 – 请审核（${d.items?.length ?? 0} 个产品）`,
        title: '请确认包装',
        intro: () => '以下产品的包装设计已由 JONAS 确认。请在生产前在您的门户中检查并确认。',
        button: '确认包装',
      },
      loading: {
        subject: (d) => `装柜计划 ${d.container ?? ''}`.trim(),
        title: '装柜计划',
        intro: () => '附件为 JONAS 制定的装柜计划（Excel 文件）。请在您的供应商门户中核对并确认，或提出修改。',
        button: '查看装柜计划',
      },
      quote: {
        subject: (d) => ((d.items?.length ?? 0) > 1 ? `询价 – ${d.items!.length} 个产品` : `询价 – ${d.items?.[0]?.name ?? ''}`),
        title: '询价',
        intro: () => 'JONAS INTERNATIONAL 请您为以下产品提供最优价格（附照片）。请在您的供应商门户中填写单价。',
        button: '填写报价',
      },
      counter: {
        subject: (d) => `JONAS 还价 – ${d.items?.[0]?.name ?? ''}`,
        title: 'JONAS 还价',
        intro: () => 'JONAS 对以下产品提出了新的价格。请在您的供应商门户中接受该价格或提出您的报价。',
        button: '回复还价',
      },
      revise: {
        subject: (d) => `订单 ${d.pfId} 已修改 – 请重新提供形式发票`,
        title: '请重新提供形式发票',
        intro: (d) => `我们在签署前修改了订单 ${d.pfId}${d.note ? `：${d.note}` : ''}。请根据更新后的采购订单（见附件）重新生成形式发票，并上传到您的供应商门户。`,
        button: '上传新的形式发票',
      },
      carton: {
        subject: (d) => `订单 ${d.pfId} – 请提供外箱体积和尺寸（${d.items?.length ?? 0} 个产品）`,
        title: '请填写外箱信息',
        intro: (d) => `为安排订单 ${d.pfId} 的装柜，我们还缺少以下产品的单箱体积（立方米）和外箱尺寸（长 × 宽 × 高，厘米）。请在您的供应商门户的订单页面中填写。`,
        button: '填写外箱信息',
      },
      infos: {
        subject: (d) => `${d.pfId ? `订单 ${d.pfId} – ` : ''}请更新刀模、高清图片和缺失资料（${d.items?.length ?? 0} 个产品）`,
        title: '请更新产品资料',
        intro: (d) =>
          `为推进${d.pfId ? `订单 ${d.pfId} 的` : ''}包装设计和产品资料，请在您的 JONAS BUYING 供应商门户中补充以下每个产品缺少的内容：刀模（切割模板）、高清产品图片以及缺失的资料。图片可在“我的产品”中一次性上传：请用产品编号（JONAS 编号、EAN 或贵司编号）命名每个文件。`,
        button: '更新我的产品',
      },
    },
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Langues de l'e-mail : celle du fournisseur puis l'anglais (une seule si c'est l'anglais) */
export const mailLangs = (lang: MailLang): MailLang[] => (lang === 'en' ? ['en'] : [lang, 'en']);

export function mailSubject(d: MailData, lang: MailLang) {
  const langs = mailLangs(lang);
  // Objet : langue du fournisseur / anglais
  return langs.map((l) => T[l].kinds[d.kind].subject(d)).join(' / ');
}

const GREEN = '#0f7a5c';
const GREEN_DARK = '#0b5e47';
const INK = '#14201c';
const MUTED = '#5f6d68';
const LINE = '#e3e9e6';
const ACCENT: Record<MailKind, string> = {
  order: '#1d6fd8',
  signed: GREEN,
  diecut: '#e0701a',
  deposit: '#7b2cbf',
  pack: GREEN,
  loading: '#2a63c7',
  quote: '#0f766e',
  counter: '#e0701a',
  revise: '#e0701a',
  carton: '#e0701a',
  infos: '#e0701a',
};

/** Ce qui manque sur un article, dans la langue de l'e-mail (fiche technique : les 4 premières informations, puis « … ») */
export function askLine(items: SupplierAskItem[], l: MailLang) {
  const a = T[l].ask;
  return items
    .map((i) => {
      if (i.kind === 'fields') {
        const names = (i.fields ?? []).map((f) => (l === 'fr' ? f.fr : f.en));
        return a.fields(i.n ?? names.length, names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : ''));
      }
      if (i.kind === 'compliance') return a.compliance(i.n ?? 1);
      return a[i.kind];
    })
    .join(' · ');
}

function section(d: MailData, l: MailLang, first: boolean) {
  const t = T[l];
  const k = t.kinds[d.kind];
  const rows: [string, string][] = [];
  if (d.pfId) rows.push([t.pf, `${esc(d.pfId)}${d.pfTitle ? ` · ${esc(d.pfTitle)}` : ''}`]);
  if (d.container) rows.push([t.ctn, esc(d.container)]);
  if (d.amount) rows.push([t.amount, esc(d.amount)]);
  if (d.loading) rows.push([t.loading, esc(d.loading)]);
  const items = (d.items ?? []).slice(0, 30);
  return `
  <tr><td style="padding:${first ? '28px' : '8px'} 32px 0 32px;">
    ${first ? '' : `<div style="border-top:1px dashed ${LINE};margin:18px 0 22px 0;"></div>`}
    <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:${ACCENT[d.kind]}1a;color:${ACCENT[d.kind]};font-size:12px;font-weight:700;letter-spacing:.3px;">${esc(k.title.toUpperCase())}</div>
    <p style="margin:18px 0 6px 0;font-size:16px;color:${INK};">${esc(t.hello(d.contactName))}</p>
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.55;color:${INK};">${esc(k.intro(d))}</p>
    ${
      rows.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#f4f8f6;border-radius:12px;margin:0 0 14px 0;">${rows
            .map(
              ([a, b]) =>
                `<tr><td style="padding:9px 16px;font-size:13px;color:${MUTED};width:38%;">${esc(a)}</td><td style="padding:9px 16px;font-size:14px;font-weight:700;color:${INK};">${b}</td></tr>`,
            )
            .join('')}</table>`
        : ''
    }
    ${
      items.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:12px;margin:0 0 14px 0;"><tr><td style="padding:10px 16px 4px 16px;font-size:12px;font-weight:700;color:${MUTED};text-transform:uppercase;">${esc(t.items)}</td></tr>${items
            .map(
              (i) =>
                `<tr><td style="padding:6px 16px;border-top:1px solid ${LINE};font-size:14px;color:${INK};"><b style="color:${GREEN_DARK};">${esc(i.ref)}</b> &nbsp;${esc(i.name)}${(i.subs?.[l] ?? i.sub) ? `<br><span style="font-size:12px;color:${MUTED};">${esc(i.subs?.[l] ?? i.sub ?? '')}</span>` : ''}</td></tr>`,
            )
            .join('')}${(d.items?.length ?? 0) > items.length ? `<tr><td style="padding:6px 16px;font-size:12px;color:${MUTED};">+ ${(d.items?.length ?? 0) - items.length}</td></tr>` : ''}</table>`
        : ''
    }
    ${
      d.cartonItems?.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #f3c79b;background:#fff6ec;border-radius:12px;margin:0 0 14px 0;"><tr><td style="padding:10px 16px 6px 16px;font-size:13.5px;font-weight:700;color:#9a4a07;">📦 ${esc(t.cartonAsk)} :</td></tr>${d.cartonItems
            .slice(0, 30)
            .map((i) => `<tr><td style="padding:5px 16px;border-top:1px solid #f6dcc0;font-size:14px;color:${INK};"><b style="color:#9a4a07;">${esc(i.ref)}</b> &nbsp;${esc(i.name)}</td></tr>`)
            .join('')}${d.cartonItems.length > 30 ? `<tr><td style="padding:5px 16px;font-size:12px;color:${MUTED};">+ ${d.cartonItems.length - 30}</td></tr>` : ''}</table>`
        : ''
    }
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 10px 0;"><tr><td style="border-radius:12px;background:${GREEN};">
      <a href="${esc(d.link)}" style="display:inline-block;padding:14px 26px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${esc(k.button)} &rarr;</a>
    </td></tr></table>
    <p style="margin:0 0 10px 0;font-size:12px;color:${MUTED};">${esc(t.linkHelp)}</p>
    ${
      d.attached.length || d.onPlatform.length
        ? `<p style="margin:12px 0 4px 0;font-size:12px;font-weight:700;color:${MUTED};text-transform:uppercase;">📎 ${esc(t.attached)}</p>
           <p style="margin:0 0 6px 0;font-size:13px;color:${INK};line-height:1.6;">${d.attached.map(esc).join('<br>')}${
             d.onPlatform.length ? `${d.attached.length ? '<br>' : ''}<span style="color:${MUTED};">${esc(t.onPlatform)} : ${d.onPlatform.map(esc).join(', ')}</span>` : ''
           }</p>`
        : ''
    }
    <p style="margin:16px 0 0 0;font-size:14px;color:${INK};">${esc(t.regards)}<br><b>${esc(d.sender ? `${d.sender} – ` : '')}${esc(d.company.name || 'JONAS INTERNATIONAL')}</b></p>
  </td></tr>`;
}

/** E-mail complet (HTML) : en-tête JONAS INTERNATIONAL, langue du fournisseur, puis anglais */
export function mailHtml(d: MailData, lang: MailLang) {
  const langs = mailLangs(lang);
  const addr = [d.company.address, d.company.city]
    .filter(Boolean)
    .map((x) => esc(x!))
    .join(' · ');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(mailSubject(d, lang))}</title></head>
<body style="margin:0;padding:0;background:#eef3f1;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,'PingFang SC','Microsoft YaHei',sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f1;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 4px 18px rgba(16,40,32,.08);">
  <tr><td align="center" style="padding:24px 32px 16px 32px;background:#ffffff;">
    <div style="font-family:'Arial Black',Arial,Helvetica,sans-serif;font-size:34px;line-height:1;font-weight:900;letter-spacing:7px;color:${INK};padding-left:7px;">JONAS</div>
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1;font-weight:700;letter-spacing:6.5px;color:${GREEN};margin-top:8px;padding-left:6.5px;">INTERNATIONAL</div>
  </td></tr>
  <tr><td style="background:linear-gradient(135deg,${GREEN},${GREEN_DARK});background-color:${GREEN};padding:11px 32px;text-align:center;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;letter-spacing:.6px;">
    JONAS BUYING &nbsp;·&nbsp; <b>${esc(d.supplierName)}</b>
  </td></tr>
  ${langs.map((l, i) => section(d, l, i === 0)).join('')}
  <tr><td style="padding:26px 32px 26px 32px;">
    <div style="border-top:1px solid ${LINE};padding-top:14px;font-size:11.5px;color:${MUTED};line-height:1.6;">
      <span style="font-family:'Arial Black',Arial,sans-serif;font-weight:900;letter-spacing:3px;color:${INK};">JONAS</span> <span style="font-weight:700;letter-spacing:3px;color:${GREEN};">INTERNATIONAL</span>${addr ? ` · ${addr}` : ''}<br>${langs.map((l) => esc(T[l].auto)).join(' · ')}
    </div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}
