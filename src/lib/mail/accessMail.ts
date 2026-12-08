// E-mail d'accès envoyé au fournisseur depuis la plateforme : présentation, ce que JONAS attend, identifiant et mot de passe.
// Trois langues (français, anglais, chinois) dans le même e-mail. Le mot de passe n'est mis que dans l'e-mail lui-même.
import type { Company } from '../../data/types';

export interface AccessMail {
  contact: string;
  login: string;
  password: string;
  url: string;
  sender: string;
  company: Pick<Company, 'name' | 'address' | 'city'>;
}

type Block = { h?: string; p?: string; ol?: string[]; ul?: string[] };
type Lang = {
  title: string;
  hello: (n: string) => string;
  intro: string;
  access: string;
  created: string;
  fields: [string, string, string];
  how: string;
  steps: string[];
  important: string;
  rules: string[];
  expect: string;
  expectIntro: string;
  items: [string, string][];
  rhythm: string;
  guide: string;
  thanks: string;
};

const T: Record<'fr' | 'en' | 'zh', Lang> = {
  fr: {
    title: 'FRANÇAIS',
    hello: (n) => `Bonjour ${n},`,
    intro:
      'Pour travailler plus vite et plus simplement avec vous, JONAS passe sur une plateforme en ligne : <b>JONAS BUYING</b>. Désormais, les proformas, les packs, les documents de conformité et les expéditions passent par cette plateforme, et non plus par e-mail.',
    access: '1. VOS ACCÈS',
    created: 'Nous avons créé votre compte : vous n’avez rien à créer.',
    fields: ['Adresse', 'Identifiant', 'Mot de passe'],
    how: 'Pour vous connecter :',
    steps: [
      'Ouvrez l’adresse ci-dessus, sur ordinateur ou téléphone.',
      'Dans le champ « E-mail ou identifiant », saisissez votre <b>identifiant</b>.',
      'Saisissez votre <b>mot de passe</b>, puis cliquez sur <b>« Se connecter »</b>.',
      'Choisissez votre langue en haut de l’écran : <b>FR / EN / 中文</b>.',
    ],
    important: 'Important :',
    rules: [
      'Ce compte est personnel. Ne communiquez pas votre mot de passe.',
      'Vous ne voyez que <b>vos</b> produits, proformas et conteneurs.',
      'Mot de passe perdu ou personne en plus à connecter : écrivez-nous, nous vous enverrons un nouvel accès.',
    ],
    expect: '2. CE QUE NOUS ATTENDONS DE VOUS',
    expectIntro: 'En arrivant, le tableau de bord liste tout ce qui vous attend. Les chiffres rouges du menu indiquent les actions en attente.',
    items: [
      [
        'Proformas',
        'déposez votre proforma (PDF ou Excel) dans « Mes proformas ». Nous la vérifions et la signons, puis vous recevez le bon de commande signé et tamponné. Pour toute modification (prix, quantités, dates), déposez une nouvelle version avec le motif.',
      ],
      [
        'Packs & die cuts',
        'quand nous demandons un die cut, déposez-le sur le produit. Vérifiez ensuite les fichiers de pack de nos designers (format, code-barres, textes), puis cliquez sur « Valider » ou « Refuser » avec un motif clair. Certains produits ont aussi un display (PLV), qui suit les mêmes étapes. <b>La production ne démarre que lorsque le pack (et le display) est validé.</b>',
      ],
      [
        'Conformité',
        'répondez à nos demandes (composants d’emballage avec poids et % recyclé, rapports d’essai, FDS, déclarations, certificats, origine des matières) et joignez les fichiers demandés.',
      ],
      ['Fiches produit', 'complétez le colisage (pièces par carton, dimensions et poids du carton) et les photos.'],
      ['Expédition', 'indiquez la date de marchandise prête, acceptez la proposition de booking, puis déposez le B/L, la facture et la packing list pour chaque conteneur.'],
      ['Discussion', 'chaque produit a sa discussion avec JONAS, traduite automatiquement. Posez-y vos questions plutôt que par e-mail.'],
    ],
    rhythm: 'Nous comptons sur vous pour vous connecter <b>au moins une fois par jour ouvré</b> et traiter les actions en attente sous <b>48 heures</b>.',
    guide: 'Un mode d’emploi détaillé est disponible sur demande. Pour toute question, répondez simplement à ce message.',
    thanks: 'Merci pour votre collaboration,',
  },
  en: {
    title: 'ENGLISH',
    hello: (n) => `Dear ${n},`,
    intro:
      'To work faster and more simply with you, JONAS is moving to an online platform: <b>JONAS BUYING</b>. From now on, proformas, packaging, compliance documents and shipments go through the platform instead of e-mail.',
    access: '1. YOUR ACCESS',
    created: 'We have created your account, so there is nothing for you to set up.',
    fields: ['Link', 'Login', 'Password'],
    how: 'How to log in:',
    steps: [
      'Open the link above on a computer or a phone.',
      'In the “E-mail ou identifiant” field, type your <b>login</b>.',
      'Type your <b>password</b>, then click <b>“Se connecter”</b> (Log in).',
      'Choose your language at the top of the screen: <b>FR / EN / 中文</b>.',
    ],
    important: 'Important:',
    rules: [
      'This account is personal. Please do not share your password.',
      'You only see <b>your own</b> products, proformas and containers.',
      'If you lose your password or need access for another colleague, write to us and we will send you a new access.',
    ],
    expect: '2. WHAT WE EXPECT FROM YOU',
    expectIntro: 'Your dashboard lists everything waiting for you. Red numbers in the menu show pending actions.',
    items: [
      [
        'Proformas',
        'upload your proforma (PDF or Excel) in “My proformas”. We check and sign it, and you receive the signed and stamped purchase order. For any change (price, quantity, dates), upload a new version with the reason.',
      ],
      [
        'Packs & die cuts',
        'when we request a die cut, upload it on the product. Then check our designers’ packaging files (format, barcode, texts) and click “Approve” or “Reject” with a clear reason. Some products also have a display (POS), which follows the same steps. <b>Production only starts once the pack (and display) is approved.</b>',
      ],
      ['Compliance', 'answer our requests (packaging components with weight and % recycled, test reports, SDS, declarations, certificates, origin of materials) and attach the requested files.'],
      ['Product sheets', 'complete the packing information (pieces per carton, carton dimensions and weight) and the photos.'],
      ['Shipping', 'give the cargo-ready date, accept the booking proposal, then upload the B/L, invoice and packing list for each container.'],
      ['Chat', 'each product has its own chat with JONAS, automatically translated. Please ask your questions there rather than by e-mail.'],
    ],
    rhythm: 'We count on you to log in <b>at least once every working day</b> and handle pending actions within <b>48 hours</b>.',
    guide: 'A detailed user guide is available on request. For any question, simply reply to this e-mail.',
    thanks: 'Thank you for your cooperation,',
  },
  zh: {
    title: '中文',
    hello: (n) => `${n} 您好：`,
    intro: '为了与您的合作更高效、更简单，JONAS 启用了在线平台 <b>JONAS BUYING</b>。今后，形式发票、包装、合规文件和出货都将通过该平台处理，不再通过电子邮件。',
    access: '一、您的账号',
    created: '我们已为您创建账号，您无需注册。',
    fields: ['网址', '用户名', '密码'],
    how: '登录步骤：',
    steps: [
      '在电脑或手机上打开上述网址。',
      '在 “E-mail ou identifiant” 一栏输入您的<b>用户名</b>。',
      '输入<b>密码</b>，点击 <b>“Se connecter”</b>（登录）。',
      '在页面顶部选择语言：<b>FR / EN / 中文</b>。',
    ],
    important: '注意事项：',
    rules: ['账号仅限本人使用，请勿泄露密码。', '您只能看到<b>贵公司</b>的产品、形式发票和集装箱。', '如忘记密码或需要为其他同事开通账号，请联系我们，我们会为您重新发送。'],
    expect: '二、我们需要您做的事情',
    expectIntro: '首页会列出所有待办事项，菜单中的红色数字表示待处理的操作。',
    items: [
      ['形式发票', '在 “我的形式发票” 中上传形式发票（PDF 或 Excel）。我们审核并签字后，您将收到盖章签字的采购订单。如需修改（价格、数量、日期），请上传新版本并说明原因。'],
      [
        '包装与刀模',
        '我们要求刀模时，请在对应产品上上传刀模。然后检查我们设计师的包装文件（尺寸、条形码、文字），点击 “确认” 或 “拒绝” 并写明原因。部分产品还有陈列架（展示盒），流程相同。<b>包装（及陈列架）确认后才能开始生产。</b>',
      ],
      ['合规', '回复我们的合规要求（包装组件的重量和回收材料比例、检测报告、SDS 安全技术说明书、声明、证书、原材料产地），并附上所需文件。'],
      ['产品资料', '完善装箱信息（每箱数量、外箱尺寸和重量）和产品照片。'],
      ['出货', '填写货好日期，确认订舱方案，并为每个集装箱上传提单、发票和装箱单。'],
      ['对话', '每个产品都有与 JONAS 的对话窗口，自动翻译。请在平台上提问，不要通过电子邮件。'],
    ],
    rhythm: '请您<b>每个工作日至少登录一次</b>，并在 <b>48 小时内</b>处理待办事项。',
    guide: '如需详细使用指南，请告诉我们。如有任何问题，请直接回复本邮件。',
    thanks: '感谢您的合作！',
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const accessMailSubject = 'JONAS BUYING – Votre accès à notre plateforme fournisseurs / Your access to our supplier platform / 您的 JONAS BUYING 供应商平台账号';

/** E-mail HTML (trois langues), avec l'adresse, l'identifiant et le mot de passe */
export function accessMailHtml(m: AccessMail) {
  const codes = (l: Lang) => `
    <table style="border-collapse:collapse;margin:10px 0;background:#eef7f1;border-radius:8px">
      ${[m.url, m.login, m.password]
        .map(
          (v, i) =>
            `<tr><td style="padding:6px 14px;color:#555">${l.fields[i]}</td><td style="padding:6px 14px;font-family:Consolas,Menlo,monospace;font-size:15px;font-weight:bold">${i === 0 ? `<a href="${esc(v)}">${esc(v)}</a>` : esc(v)}</td></tr>`,
        )
        .join('')}
    </table>`;
  const sign = `<p>${esc(m.sender)}<br>${esc(m.company.name)} – ${esc(m.company.address)}, ${esc(m.company.city)}</p>`;
  const part = (l: Lang) => {
    const blocks: Block[] = [
      { p: esc(l.hello(m.contact)) },
      { p: l.intro },
      { h: l.access },
      { p: l.created },
      { p: codes(l) },
      { p: l.how, ol: l.steps },
      { p: l.important, ul: l.rules },
      { h: l.expect },
      { p: l.expectIntro, ul: l.items.map(([k, v]) => `<b>${k}</b> : ${v}`) },
      { p: l.rhythm },
      { p: l.guide },
      { p: l.thanks },
    ];
    return `<h2 style="font-size:15px;color:#1a7f4b;border-bottom:2px solid #1a7f4b;padding-bottom:4px;margin-top:28px">${l.title}</h2>${blocks
      .map(
        (b) =>
          (b.h ? `<h3 style="font-size:14px;margin:18px 0 6px">${b.h}</h3>` : '') +
          (b.p ? `<p style="margin:8px 0">${b.p}</p>` : '') +
          (b.ol ? `<ol>${b.ol.map((x) => `<li>${x}</li>`).join('')}</ol>` : '') +
          (b.ul ? `<ul>${b.ul.map((x) => `<li style="margin:4px 0">${x}</li>`).join('')}</ul>` : ''),
      )
      .join('')}${sign}`;
  };
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222;max-width:680px">${part(T.fr)}${part(T.en)}${part(T.zh)}</div>`;
}

/** Version courte en texte brut (messagerie de l'ordinateur, WeChat) */
export function accessMailText(m: AccessMail) {
  return `${m.contact},

JONAS BUYING – plateforme fournisseurs / supplier platform / 供应商平台

Adresse / Link / 网址 : ${m.url}
Identifiant / Login / 用户名 : ${m.login}
Mot de passe / Password / 密码 : ${m.password}

FR : saisissez l'identifiant dans « E-mail ou identifiant », puis le mot de passe, et cliquez sur « Se connecter ». Proformas, packs, conformité et expéditions passent désormais par la plateforme. Merci de vous connecter chaque jour ouvré et de traiter les actions en attente sous 48 h.
EN: type the login in “E-mail ou identifiant”, then the password, and click “Se connecter”. Proformas, packaging, compliance and shipments now go through the platform. Please log in every working day and handle pending actions within 48 hours.
中文：在 “E-mail ou identifiant” 输入用户名，再输入密码，点击 “Se connecter”。形式发票、包装、合规和出货今后均通过平台处理。请每个工作日登录，并在 48 小时内处理待办事项。

${m.sender}
${m.company.name}`;
}
