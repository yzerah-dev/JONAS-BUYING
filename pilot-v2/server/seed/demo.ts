/**
 * Jeu de données de DÉMONSTRATION (environnements dev / preview / test uniquement).
 * Tout est fictif et marqué : utilisateurs « (démo) » en @demo.invalid, fournisseurs « (démo) », références DEMO-…,
 * EAN en préfixe GS1 20 (usage interne, jamais un vrai produit), documents « EXEMPLE — DOCUMENT FICTIF »,
 * visuels « Visuel d'exemple ». Les articles sont rangés dans la VRAIE classification V1 (aucun nœud inventé).
 * Refuse de tourner en production.
 */
import type { Db } from '../db';
import type { FileStore } from '../files';
import { storeFile } from '../files';
import { emit } from '../workflow';
import { ean13CheckDigit, retroplan, todayParis } from '../../shared/calc';
import { tinyPdf } from './pdf';

export interface SeedOptions {
  env: string;
  files: FileStore;
  /** Visuel d'exemple pour une clé (ex. « mug ») ; null = pas de visuel (on n'en invente pas) */
  loadImage?: (key: string) => Promise<Uint8Array | null>;
  now?: Date;
}

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

const USERS = [
  { key: 'claire', name: 'Claire Martin', role: 'direction_generale', title: 'Directrice générale' },
  { key: 'hugo', name: 'Hugo Bernard', role: 'direction_achats', title: 'Directeur des achats' },
  { key: 'lea', name: 'Léa Petit', role: 'acheteur', title: 'Acheteuse maison & cuisine' },
  { key: 'nicolas', name: 'Nicolas Roux', role: 'acheteur', title: 'Acheteur cuisine (périmètre limité)' },
  { key: 'ines', name: 'Inès Moreau', role: 'chef_produit', title: 'Cheffe de produit' },
  { key: 'sarah', name: 'Sarah Lefèvre', role: 'designer', title: 'Designer packaging' },
  { key: 'thomas', name: 'Thomas Garnier', role: 'designer', title: 'Designer packaging' },
  { key: 'julie', name: 'Julie Fournier', role: 'marketing', title: 'Responsable marketing' },
  { key: 'marc', name: 'Marc Girard', role: 'juridique', title: 'Juriste' },
  { key: 'emma', name: 'Emma Dupont', role: 'reglementaire', title: 'Chargée réglementaire' },
  { key: 'paul', name: 'Paul Lambert', role: 'qualite', title: 'Responsable qualité' },
  { key: 'sophie', name: 'Sophie Bonnet', role: 'finance', title: 'Responsable financière' },
  { key: 'karim', name: 'Karim Haddad', role: 'logistique', title: 'Responsable logistique' },
  { key: 'lucie', name: 'Lucie Mercier', role: 'commercial', title: 'Commerciale grands comptes' },
  { key: 'antoine', name: 'Antoine Faure', role: 'administrateur', title: 'Administrateur Pilot' },
  // Rôles repris de la V1 à l'identique (Pilote, Direction, Validation pack)
  { key: 'yann', name: 'Yann Robert', role: 'pilote', title: 'Pilote de la plateforme' },
  { key: 'nadia', name: 'Nadia Perrin', role: 'direction', title: 'Direction' },
  { key: 'bruno', name: 'Bruno Caron', role: 'validateur', title: 'Validation pack (partie légale)' },
] as const;

const SUPPLIERS = [
  { key: 'nb', code: 'DEMO-NB', name: 'Ningbo Exemple Housewares (démo)', country: 'CN', city: 'Ningbo', currency: 'USD', incoterm: 'FOB', user: { name: 'Wang Lei', locale: 'zh' } },
  { key: 'sz', code: 'DEMO-SZ', name: 'Shenzhen Exemple Toys (démo)', country: 'CN', city: 'Shenzhen', currency: 'USD', incoterm: 'FOB', user: { name: 'Chen Mei', locale: 'en' } },
  { key: 'yw', code: 'DEMO-YW', name: 'Yiwu Exemple Textile (démo)', country: 'CN', city: 'Yiwu', currency: 'USD', incoterm: 'FOB', user: { name: 'Liu Yang', locale: 'zh' } },
  { key: 'pt', code: 'DEMO-PT', name: 'Fábrica Exemplo Porto (démo)', country: 'PT', city: 'Porto', currency: 'EUR', incoterm: 'DAP', user: { name: 'Ana Costa', locale: 'en' } },
] as const;
type SupKey = (typeof SUPPLIERS)[number]['key'];

interface P {
  key: string;
  name: string;
  path: string;
  sup: SupKey;
  brand: 'maison' | 'kids' | 'lic';
  pa: number | null;
  pv: number;
  pvc: number;
  dims: [number, number, number];
  pcb: number;
  kg: number;
  hs: string;
  duty: number;
  material: string;
  color: string;
  status?: string;
  buyer: 'lea' | 'nicolas';
  designer: 'sarah' | 'thomas';
  img: string;
  parent?: string;
  axes?: Record<string, string>;
}

const PRODUCTS: P[] = [
  { key: 'mug', name: 'Mug grès 35 cl', path: 'CUISINE & ART DE LA TABLE › ART DE LA TABLE › Vaisselle', sup: 'nb', brand: 'maison', pa: 0.62, pv: 2.1, pvc: 4.99, dims: [42, 28, 30], pcb: 24, kg: 9.8, hs: '6912002390', duty: 12, material: 'Grès', color: 'Blanc', buyer: 'nicolas', designer: 'sarah', img: 'mug' },
  { key: 'mug_bleu', name: 'Mug grès 35 cl — Bleu nuit', path: 'CUISINE & ART DE LA TABLE › ART DE LA TABLE › Vaisselle', sup: 'nb', brand: 'maison', pa: 0.64, pv: 2.1, pvc: 4.99, dims: [42, 28, 30], pcb: 24, kg: 9.8, hs: '6912002390', duty: 12, material: 'Grès', color: 'Bleu nuit', buyer: 'nicolas', designer: 'sarah', img: 'mug_bleu', parent: 'mug', axes: { couleur: 'Bleu nuit' } },
  { key: 'mug_sauge', name: 'Mug grès 35 cl — Sauge', path: 'CUISINE & ART DE LA TABLE › ART DE LA TABLE › Vaisselle', sup: 'nb', brand: 'maison', pa: 0.64, pv: 2.1, pvc: 4.99, dims: [42, 28, 30], pcb: 24, kg: 9.8, hs: '6912002390', duty: 12, material: 'Grès', color: 'Sauge', buyer: 'nicolas', designer: 'sarah', img: 'mug_sauge', parent: 'mug', axes: { couleur: 'Sauge' } },
  { key: 'assiette', name: 'Assiette plate 27 cm', path: 'CUISINE & ART DE LA TABLE › ART DE LA TABLE › Vaisselle', sup: 'nb', brand: 'maison', pa: 0.85, pv: 2.9, pvc: 5.99, dims: [30, 30, 28], pcb: 24, kg: 14.2, hs: '6912002310', duty: 12, material: 'Grès', color: 'Blanc', buyer: 'nicolas', designer: 'thomas', img: 'assiette' },
  { key: 'poele', name: 'Poêle 28 cm revêtement pierre', path: 'CUISINE & ART DE LA TABLE › CUISSON › Poêles & casseroles', sup: 'nb', brand: 'maison', pa: 3.1, pv: 9.5, pvc: 19.99, dims: [52, 31, 33], pcb: 6, kg: 7.9, hs: '7615109010', duty: 6, material: 'Aluminium', color: 'Noir', buyer: 'nicolas', designer: 'sarah', img: 'poele' },
  { key: 'boite', name: 'Boîte hermétique 1,2 L', path: 'CUISINE & ART DE LA TABLE › CONSERVATION › Boîtes de conservation', sup: 'nb', brand: 'maison', pa: 0.48, pv: 1.6, pvc: 3.49, dims: [45, 35, 40], pcb: 36, kg: 6.1, hs: '3924100090', duty: 6.5, material: 'Polypropylène', color: 'Transparent', buyer: 'nicolas', designer: 'thomas', img: 'boite' },
  { key: 'ustensiles', name: 'Set 3 ustensiles silicone', path: 'CUISINE & ART DE LA TABLE › USTENSILES DE CUISINE › Ustensiles', sup: 'nb', brand: 'maison', pa: 0.92, pv: 3.2, pvc: 6.99, dims: [36, 30, 32], pcb: 48, kg: 8.4, hs: '3924100090', duty: 6.5, material: 'Silicone', color: 'Gris', buyer: 'nicolas', designer: 'thomas', img: 'ustensiles' },
  { key: 'torchon', name: 'Torchons coton x2', path: 'CUISINE & ART DE LA TABLE › LINGE DE TABLE & DE CUISINE › Linge de cuisine', sup: 'yw', brand: 'maison', pa: 0.71, pv: 2.4, pvc: 4.99, dims: [50, 40, 30], pcb: 60, kg: 9.0, hs: '6302910000', duty: 12, material: 'Coton', color: 'Écru', buyer: 'lea', designer: 'thomas', img: 'torchon' },
  { key: 'bougie', name: 'Bougie parfumée verre 200 g', path: 'MAISON & DÉCO › BOUGIES & SENTEURS', sup: 'pt', brand: 'maison', pa: 1.95, pv: 4.9, pvc: 9.99, dims: [40, 30, 22], pcb: 12, kg: 5.6, hs: '3406000000', duty: 0, material: 'Cire végétale', color: 'Ambre', buyer: 'lea', designer: 'sarah', img: 'bougie' },
  { key: 'coussin', name: 'Coussin velours 45 x 45', path: 'MAISON & DÉCO › LINGE DE MAISON', sup: 'yw', brand: 'maison', pa: 1.6, pv: 5.5, pvc: 12.99, dims: [60, 47, 48], pcb: 12, kg: 6.2, hs: '9404909000', duty: 3.7, material: 'Polyester velours', color: 'Terracotta', buyer: 'lea', designer: 'thomas', img: 'coussin' },
  { key: 'panier', name: 'Panier de rangement jacinthe', path: 'MAISON & DÉCO › RANGEMENT', sup: 'nb', brand: 'maison', pa: 2.2, pv: 6.9, pvc: 14.99, dims: [62, 42, 45], pcb: 8, kg: 6.8, hs: '4602191000', duty: 3.7, material: 'Jacinthe d’eau', color: 'Naturel', buyer: 'lea', designer: 'sarah', img: 'panier' },
  { key: 'lampe', name: 'Lampe à poser LED tactile', path: 'MAISON & DÉCO › LUMINAIRE', sup: 'nb', brand: 'maison', pa: 3.4, pv: 10.5, pvc: 24.99, dims: [48, 36, 40], pcb: 8, kg: 7.1, hs: '9405210090', duty: 4.7, material: 'Métal et verre', color: 'Laiton', buyer: 'lea', designer: 'sarah', img: 'lampe', status: 'developpement' },
  { key: 'peluche', name: 'Peluche ourson 30 cm', path: 'JOUETS & LOISIRS CRÉATIFS › JOUETS', sup: 'sz', brand: 'kids', pa: 1.85, pv: 5.9, pvc: 12.99, dims: [60, 40, 45], pcb: 24, kg: 5.4, hs: '9503004100', duty: 4.7, material: 'Polyester', color: 'Caramel', buyer: 'lea', designer: 'thomas', img: 'peluche' },
  { key: 'perles', name: 'Kit perles créatives 500 pièces', path: 'JOUETS & LOISIRS CRÉATIFS › LOISIRS CRÉATIFS', sup: 'sz', brand: 'kids', pa: 1.1, pv: 3.9, pvc: 7.99, dims: [40, 30, 28], pcb: 36, kg: 7.7, hs: '9503007000', duty: 4.7, material: 'Plastique', color: 'Multicolore', buyer: 'lea', designer: 'thomas', img: 'perles' },
  { key: 'puzzle', name: 'Puzzle 100 pièces (licence exemple)', path: 'JOUETS & LOISIRS CRÉATIFS › JOUETS', sup: 'sz', brand: 'lic', pa: 0.95, pv: 3.5, pvc: 7.99, dims: [42, 30, 32], pcb: 24, kg: 8.3, hs: '9503006100', duty: 4.7, material: 'Carton', color: 'Multicolore', buyer: 'lea', designer: 'sarah', img: 'puzzle' },
  { key: 'corde', name: 'Jouet corde pour chien', path: 'ANIMALERIE › ANIMAUX › Chien', sup: 'sz', brand: 'maison', pa: 0.55, pv: 1.9, pvc: 3.99, dims: [45, 35, 30], pcb: 48, kg: 6.0, hs: '4201000000', duty: 2.7, material: 'Coton', color: 'Bleu / blanc', buyer: 'lea', designer: 'thomas', img: 'corde' },
  { key: 'griffoir', name: 'Griffoir carton pour chat', path: 'ANIMALERIE › ANIMAUX › Chat', sup: 'nb', brand: 'maison', pa: 1.2, pv: 3.9, pvc: 7.99, dims: [50, 30, 35], pcb: 12, kg: 6.9, hs: '4823909590', duty: 0, material: 'Carton recyclé', color: 'Kraft', buyer: 'lea', designer: 'thomas', img: 'griffoir' },
  { key: 'yoga', name: 'Tapis de yoga 6 mm', path: 'SPORT › SPORT & FITNESS › Fitness', sup: 'yw', brand: 'maison', pa: 2.6, pv: 7.9, pvc: 16.99, dims: [64, 32, 32], pcb: 10, kg: 9.5, hs: '9506910090', duty: 2.7, material: 'TPE', color: 'Vert sauge', buyer: 'lea', designer: 'sarah', img: 'yoga' },
  { key: 'gourde', name: 'Gourde inox isotherme 750 ml', path: 'SPORT › SPORT & FITNESS', sup: 'nb', brand: 'maison', pa: 2.05, pv: 6.5, pvc: 14.99, dims: [42, 32, 28], pcb: 24, kg: 9.1, hs: '9617000000', duty: 6.7, material: 'Inox 304', color: 'Noir mat', buyer: 'lea', designer: 'sarah', img: 'gourde' },
  { key: 'trousse', name: 'Trousse de toilette', path: 'BAGAGERIE & VOYAGE › ACCESSOIRES DE VOYAGE', sup: 'yw', brand: 'maison', pa: 1.35, pv: 4.5, pvc: 9.99, dims: [55, 40, 35], pcb: 40, kg: 7.2, hs: '4202929100', duty: 2.7, material: 'Polyester recyclé', color: 'Marine', buyer: 'lea', designer: 'thomas', img: 'trousse' },
  { key: 'carnet', name: 'Carnet A5 ligné', path: 'PAPETERIE & BUREAU › PAPETERIE', sup: 'pt', brand: 'maison', pa: 0.9, pv: 2.6, pvc: 5.49, dims: [32, 24, 20], pcb: 20, kg: 6.3, hs: '4820102000', duty: 0, material: 'Papier FSC', color: 'Vert', buyer: 'lea', designer: 'sarah', img: 'carnet' },
  { key: 'guirlande', name: 'Guirlande lumineuse 20 LED', path: 'FÊTES & SAISONNIER › NOËL', sup: 'nb', brand: 'maison', pa: 0.78, pv: 2.9, pvc: 5.99, dims: [45, 30, 30], pcb: 48, kg: 5.5, hs: '9405310010', duty: 3.7, material: 'Cuivre et LED', color: 'Blanc chaud', buyer: 'lea', designer: 'thomas', img: 'guirlande' },
  { key: 'arrosoir', name: 'Arrosoir 5 L', path: 'JARDIN & PLEIN AIR › JARDINAGE', sup: 'nb', brand: 'maison', pa: null, pv: 4.9, pvc: 9.99, dims: [60, 40, 50], pcb: 12, kg: 4.4, hs: '3924900090', duty: 6.5, material: 'Polypropylène', color: 'Vert', buyer: 'lea', designer: 'thomas', img: 'arrosoir', status: 'sourcing' },
  { key: 'brosse', name: 'Brosse à cheveux bambou', path: 'HYGIÈNE & BEAUTÉ › CHEVEUX', sup: 'nb', brand: 'maison', pa: 0.58, pv: 2.2, pvc: 4.99, dims: [40, 30, 25], pcb: 72, kg: 6.5, hs: '9603290000', duty: 3.7, material: 'Bambou', color: 'Naturel', buyer: 'lea', designer: 'sarah', img: 'brosse' },
];

export interface SeedResult {
  skipped: boolean;
  users: number;
  products: number;
  orders: number;
  containers: number;
  documents: number;
  media: number;
  tasks: number;
}

export async function seedDemo(db: Db, opts: SeedOptions): Promise<SeedResult> {
  if (opts.env === 'prod') throw new Error('PILOT : jeu de démonstration interdit en production');
  const already = (await db.query<{ n: number }>('select count(*)::int n from users where is_demo')).rows[0].n;
  if (already > 0) return { skipped: true, users: already, products: 0, orders: 0, containers: 0, documents: 0, media: 0, tasks: 0 };
  const nodes = (await db.query<{ n: number }>('select count(*)::int n from classification_nodes')).rows[0].n;
  if (!nodes) throw new Error('Classification V1 absente : importez-la avant le jeu de démonstration.');
  const today = todayParis(opts.now);
  const d = (n: number) => addDays(today, n);
  const res: SeedResult = { skipped: false, users: 0, products: 0, orders: 0, containers: 0, documents: 0, media: 0, tasks: 0 };

  return db.tx(async (t) => {
    const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await t.query<T>(sql, params)).rows;
    const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await t.query<T>(sql, params)).rows[0];
    const jonas = (await one<{ id: string }>("select id from organizations where kind = 'jonas' order by created_at limit 1"))!.id;

    // ---------- Utilisateurs internes ----------
    const U: Record<string, string> = {};
    for (const u of USERS) {
      const id = (
        await one<{ id: string }>(
          "insert into users (email, display_name, org_id, title, mfa_required, is_demo, avatar_color) values ($1,$2,$3,$4,false,true,$5) returning id",
          [`${u.key}.${u.role.replace(/_/g, '-')}@demo.invalid`, `${u.name} (démo)`, jonas, u.title, ['#6366F1', '#A78BFA', '#10B981', '#F59E0B', '#EF4444', '#0EA5E9'][res.users % 6]],
        )
      )!.id;
      U[u.key] = id;
      await t.query('insert into user_roles (user_id, role_code) values ($1,$2)', [id, u.role]);
      res.users++;
    }

    // ---------- Marques, fournisseurs, transitaire ----------
    const B: Record<string, string> = {};
    for (const [k, code, name, kind, color] of [
      ['maison', 'DEMO-MAISON', 'Maison Exemple (démo)', 'propre', '#6366F1'],
      ['kids', 'DEMO-KIDS', 'Kids Exemple (démo)', 'propre', '#F59E0B'],
      ['lic', 'DEMO-LIC', 'Licence Exemple (démo)', 'licence', '#EC4899'],
    ] as const) {
      B[k] = (await one<{ id: string }>('insert into brands (code, name, kind, color, description, pantones, fonts) values ($1,$2,$3,$4,$5,$6,$7) returning id', [code, name, kind, color, 'Marque fictive de démonstration', ['Pantone 2725 C'], ['Inter']]))!.id;
    }
    await t.query("insert into licenses (brand_id, licensor, territories, starts_on, ends_on, royalty_pct, status) values ($1, 'Concédant Exemple (démo)', '{FR,BE,LU}', $2, $3, 8, 'active')", [B.lic, d(-200), d(165)]);
    const S: Record<string, string> = {};
    const SU: Record<string, string> = {};
    for (const s of SUPPLIERS) {
      S[s.key] = (
        await one<{ id: string }>('insert into suppliers (code, name, country, city, currency, incoterm, payment_terms, families, certifications) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id', [
          s.code,
          s.name,
          s.country,
          s.city,
          s.currency,
          s.incoterm,
          '30 % à la commande, solde à réception des documents',
          [],
          s.country === 'CN' ? ['BSCI'] : ['ISO 9001'],
        ])
      )!.id;
      await t.query('insert into supplier_contacts (supplier_id, name, role, email, is_main) values ($1,$2,$3,$4,true)', [S[s.key], `${s.user.name} (démo)`, 'Sales manager', `${s.key}.sales@demo.invalid`]);
      await t.query("insert into supplier_bank_accounts (supplier_id, iban_or_account, swift, bank_name, beneficiary, status) values ($1,$2,'DEMOXXXX','Banque Exemple (démo)',$3,'verifie')", [S[s.key], `DEMO 0000 0000 0000 ${String(1000 + res.users).slice(-4)}`, s.name]);
      const org = (await one<{ id: string }>("insert into organizations (kind, name, country, supplier_id) values ('fournisseur',$1,$2,$3) returning id", [s.name, s.country, S[s.key]]))!.id;
      SU[s.key] = (
        await one<{ id: string }>('insert into users (email, display_name, org_id, locale, title, mfa_required, is_demo) values ($1,$2,$3,$4,$5,false,true) returning id', [
          `${s.key}.fournisseur@demo.invalid`,
          `${s.user.name} (démo)`,
          org,
          s.user.locale,
          'Contact fournisseur',
        ])
      )!.id;
      await t.query("insert into user_roles (user_id, role_code) values ($1,'fournisseur')", [SU[s.key]]);
      res.users++;
    }
    const fwd = (await one<{ id: string }>("insert into forwarders (code, name, email) values ('DEMO-TR','Transitaire Exemple (démo)','ops@demo.invalid') returning id"))!.id;
    const fwdOrg = (await one<{ id: string }>("insert into organizations (kind, name, country, forwarder_id) values ('transitaire','Transitaire Exemple (démo)','FR',$1) returning id", [fwd]))!.id;
    const fwdUser = (await one<{ id: string }>("insert into users (email, display_name, org_id, title, mfa_required, is_demo) values ('marie.transitaire@demo.invalid','Marie Leroy (démo)',$1,'Opérations transport',false,true) returning id", [fwdOrg]))!.id;
    await t.query("insert into user_roles (user_id, role_code) values ($1,'transitaire')", [fwdUser]);
    res.users++;

    // Périmètre ABAC : Nicolas ne voit que le rayon CUISINE & ART DE LA TABLE
    const cuisine = (await one<{ id: string }>("select id from classification_nodes where level = 1 and label = 'CUISINE & ART DE LA TABLE'"))!;
    await t.query("insert into user_scopes (user_id, scope_type, scope_id) values ($1,'classification',$2)", [U.nicolas, cuisine.id]);

    // ---------- Articles (classification V1 réelle) ----------
    const PR: Record<string, string> = {};
    const warehouses = await q<{ id: string; code: string }>('select id, code from warehouses order by code');
    let n = 0;
    for (const p of PRODUCTS) {
      n++;
      const node = await one<{ id: string; path: string }>('select id, path from classification_nodes where path = $1', [p.path]);
      if (!node) throw new Error(`Chemin de classification V1 introuvable : ${p.path}`);
      const first12 = `2000000${String(n).padStart(5, '0')}`;
      const ean = first12 + ean13CheckDigit(first12);
      const sup = SUPPLIERS.find((s) => s.key === p.sup)!;
      PR[p.key] = (
        await one<{ id: string }>(
          `insert into products (ref, ean, tci_ref, name, description_fr, brand_id, classification_id, univers, collection, saison, status, buyer_id, product_manager_id, designer_id,
             hs_code, duty_pct, antidumping_pct, material, color, country_of_origin, parent_id, variant_axes, v1_classification, is_demo, created_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,0,$17,$18,$19,$20,$21,$22,true,$23) returning id`,
          [
            `DEMO-${String(n).padStart(4, '0')}`,
            ean,
            `TCI-DEMO-${String(n).padStart(4, '0')}`,
            p.name,
            `${p.name} — fiche d'exemple (démo). Matière : ${p.material.toLowerCase()}, coloris ${p.color.toLowerCase()}.`,
            B[p.brand],
            node.id,
            null,
            null,
            null,
            p.status ?? 'actif',
            U[p.buyer],
            U.ines,
            U[p.designer],
            p.hs,
            p.duty,
            p.material,
            p.color,
            sup.country,
            p.parent ? PR[p.parent] : null,
            JSON.stringify(p.axes ?? {}),
            null,
            U.ines,
          ],
        )
      )!.id;
      const id = PR[p.key];
      await t.query('insert into product_suppliers (product_id, supplier_id, supplier_ref, is_main, moq, lead_time_days) values ($1,$2,$3,true,$4,$5)', [id, S[p.sup], `${sup.code}-${100 + n}`, p.pcb * 50, sup.country === 'PT' ? 30 : 55]);
      await t.query("insert into packaging_levels (product_id, level, length_cm, width_cm, height_cm, gross_kg, units_per) values ($1,'master',$2,$3,$4,$5,$6)", [id, ...p.dims, p.kg, p.pcb]);
      await t.query("insert into packaging_levels (product_id, level, length_cm, width_cm, height_cm, gross_kg, units_per) values ($1,'unite',$2,$3,$4,$5,1)", [id, Math.round(p.dims[0] / 4), Math.round(p.dims[1] / 3), Math.round(p.dims[2] / 2), Math.round((p.kg / p.pcb) * 1000) / 1000]);
      if (p.pa != null) await t.query("insert into product_prices (product_id, kind, amount, currency, incoterm, supplier_id, valid_from, created_by) values ($1,'achat',$2,$3,$4,$5,$6,$7)", [id, p.pa, sup.currency, sup.incoterm, S[p.sup], d(-120), U[p.buyer]]);
      await t.query("insert into product_prices (product_id, kind, amount, currency, valid_from, created_by) values ($1,'vente_ht',$2,'EUR',$3,$4)", [id, p.pv, d(-120), U.ines]);
      await t.query("insert into product_prices (product_id, kind, amount, currency, valid_from, created_by) values ($1,'pvc',$2,'EUR',$3,$4)", [id, p.pvc, d(-120), U.ines]);
      res.products++;
    }
    // Un article encore non classé (idée) : apparaît dans « À classer », jamais rangé d'office
    await t.query("insert into products (ref, name, status, buyer_id, is_demo, created_by) values ('DEMO-0099','Lot 4 verres à eau (idée)','idee',$1,true,$1)", [U.lea]);
    res.products++;

    // ---------- Visuels d'exemple (DAM) ----------
    if (opts.loadImage) {
      for (const p of PRODUCTS) {
        const bytes = await opts.loadImage(p.img);
        if (!bytes) continue;
        const f = await storeFile(t, opts.files, `exemple-${p.img}.jpg`, bytes, U.julie, false);
        const a = (
          await one<{ id: string }>(
            "insert into media_assets (title, kind, tags, brand_id, is_official, is_example, credit, usage_rights, status, created_by) values ($1,'packshot',$2,$3,true,true,$4,'Démonstration uniquement','actif',$5) returning id",
            [`Visuel d'exemple — ${p.name}`, ['exemple', 'packshot'], B[p.brand], "Visuel d'exemple généré pour la démonstration — non contractuel", U.julie],
          )
        )!.id;
        await t.query('insert into media_versions (asset_id, version, file_id, note, created_by) values ($1,1,$2,$3,$4)', [a, f.id, "Visuel d'exemple", U.julie]);
        await t.query("insert into media_links (asset_id, entity_type, entity_id, role, sort_order) values ($1,'product',$2,'principale',0)", [a, PR[p.key]]);
        res.media++;
      }
    }

    // ---------- Documents d'exemple (GED) ----------
    const doc = async (o: { title: string; type: string; conf: string; status: string; owner: string; supplier?: string; forwarder?: string; expires?: string; by: string; lines: string[]; links: [string, string][] }) => {
      const pdf = tinyPdf(o.title, o.lines);
      const f = await storeFile(t, opts.files, `${o.type}-exemple.pdf`, pdf, o.by, false);
      const id = (
        await one<{ id: string }>(
          'insert into documents (title, type_code, status, confidentiality, owner_org_id, supplier_id, forwarder_id, expires_on, doc_date, is_example, created_by, tags) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11) returning id',
          [o.title, o.type, o.status, o.conf, o.owner, o.supplier ?? null, o.forwarder ?? null, o.expires ?? null, d(-30), o.by, ['exemple']],
        )
      )!.id;
      await t.query('insert into document_versions (document_id, version, file_id, note, created_by, locked) values ($1,1,$2,$3,$4,$5)', [id, f.id, 'Version d’exemple', o.by, o.status === 'valide']);
      for (const [et, eid] of o.links) await t.query('insert into document_links (document_id, entity_type, entity_id) values ($1,$2,$3)', [id, et, eid]);
      res.documents++;
      return id;
    };
    const orgOf = async (supKey: SupKey) => (await one<{ id: string }>('select id from organizations where supplier_id = $1', [S[supKey]]))!.id;
    await doc({ title: 'Certificat EN 71 — Peluche ourson (exemple)', type: 'certificat', conf: 'partenaire', status: 'valide', owner: await orgOf('sz'), supplier: S.sz, expires: d(20), by: SU.sz, lines: ['Norme : EN 71-1/2/3', 'Laboratoire : Labo Exemple (démo)', `Valable jusqu'au ${d(20)}`], links: [['product', PR.peluche]] });
    await doc({ title: 'Rapport de test LFGB — Gourde inox (exemple)', type: 'rapport_test', conf: 'partenaire', status: 'valide', owner: await orgOf('nb'), supplier: S.nb, expires: d(300), by: SU.nb, lines: ['Contact alimentaire : conforme', 'Laboratoire : Labo Exemple (démo)'], links: [['product', PR.gourde]] });
    await doc({ title: 'FDS — Bougie parfumée (exemple)', type: 'fds', conf: 'partenaire', status: 'valide', owner: await orgOf('pt'), supplier: S.pt, expires: d(-5), by: SU.pt, lines: ['Fiche de données de sécurité', 'Révision à renouveler'], links: [['product', PR.bougie]] });
    await doc({ title: 'Déclaration de conformité — Lampe LED (exemple)', type: 'declaration_conformite', conf: 'interne', status: 'en_validation', owner: jonas, by: U.emma, lines: ['Directives : basse tension, CEM, RoHS', 'À valider par le réglementaire'], links: [['product', PR.lampe]] });

    // ---------- Commandes ----------
    const O: Record<string, string> = {};
    const order = async (code: string, sup: SupKey, status: string, o: { date: number; etd: number; eta: number; buyer: string; lines: [string, number, number | null][]; title: string; v1?: string }) => {
      const s = SUPPLIERS.find((x) => x.key === sup)!;
      const id = (
        await one<{ id: string }>(
          `insert into purchase_orders (code, supplier_id, title, currency, incoterm, status, po_number, pi_number, order_date, etd, eta, deposit_pct, payment_terms, buyer_id, is_demo, created_by, signed_at, signed_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,30,$12,$13,true,$13,$14,$15) returning id`,
          [code, S[sup], o.title, s.currency, s.incoterm, status, `PO-${code.slice(-4)}`, ['brouillon', 'a_valider'].includes(status) ? null : `PI-${s.code.slice(-2)}-${code.slice(-4)}`, d(o.date), d(o.etd), d(o.eta), '30 % à la commande, solde à réception des documents', U[o.buyer], ['brouillon', 'a_valider'].includes(status) ? null : d(o.date) + 'T09:00:00Z', ['brouillon', 'a_valider'].includes(status) ? null : U.hugo],
        )
      )!.id;
      let i = 0;
      for (const [pk, qty, price] of o.lines) {
        const p = PRODUCTS.find((x) => x.key === pk)!;
        const cbm = Math.round(((p.dims[0] * p.dims[1] * p.dims[2]) / 1e6) * Math.ceil(qty / p.pcb) * 1000) / 1000;
        await t.query('insert into order_lines (order_id, product_id, qty_ordered, unit_price, cbm, sort_order) values ($1,$2,$3,$4,$5,$6)', [id, PR[pk], qty, price, cbm, i++]);
      }
      O[code] = id;
      res.orders++;
      return id;
    };
    // 1. En production, BAT en retard
    const o1 = await order('DEMO-PF-0001', 'nb', 'en_production', { date: -40, etd: 22, eta: 57, buyer: 'nicolas', title: 'Arts de la table printemps', lines: [['mug', 6000, 0.62], ['mug_bleu', 3000, 0.64], ['assiette', 4000, 0.85], ['poele', 1200, 3.1]] });
    // 2. Confirmée (jouets)
    const o2 = await order('DEMO-PF-0002', 'sz', 'confirme', { date: -12, etd: 48, eta: 83, buyer: 'lea', title: 'Jouets fin d’année', lines: [['peluche', 4800, 1.85], ['perles', 3600, 1.1], ['puzzle', 2400, 0.95]] });
    // 3. En mer (textile) : conteneur en retard
    const o3 = await order('DEMO-PF-0003', 'yw', 'en_transit', { date: -95, etd: -32, eta: -2, buyer: 'lea', title: 'Textile maison', lines: [['coussin', 2400, 1.6], ['torchon', 6000, 0.71], ['yoga', 1500, 2.6], ['trousse', 3200, 1.35]] });
    // 4. Validée (UE, en euros, DAP)
    const o4 = await order('DEMO-PF-0004', 'pt', 'valide', { date: -3, etd: 31, eta: 36, buyer: 'lea', title: 'Bougies et papeterie', lines: [['bougie', 3600, 1.95], ['carnet', 5000, 0.9]] });
    // 5. À valider par la direction
    await order('DEMO-PF-0005', 'nb', 'a_valider', { date: -1, etd: 70, eta: 105, buyer: 'lea', title: 'Saisonnier Noël', lines: [['guirlande', 9600, 0.78], ['griffoir', 1200, 1.2]] });
    // 6. Réceptionnée et clôturée (historique)
    const o6 = await order('DEMO-PF-0006', 'sz', 'cloture', { date: -170, etd: -110, eta: -75, buyer: 'lea', title: 'Animalerie', lines: [['corde', 4800, 0.55]] });
    // 7. Brouillon avec un prix manquant (affiché « Manquant », jamais inventé)
    await order('DEMO-PF-0007', 'nb', 'brouillon', { date: 0, etd: 90, eta: 125, buyer: 'lea', title: 'Jardin 2027', lines: [['arrosoir', 2400, null], ['brosse', 7200, 0.58]] });

    // Planning de production (rétroplanning réel depuis la date de chargement), avancement selon le statut
    const plan = async (orderId: string, loading: string, doneUntil: number, late?: { code: string; reason: string }) => {
      for (const [i, s] of retroplan(loading).entries()) {
        const done = s.due <= d(doneUntil) && s.code !== late?.code;
        const isLate = late?.code === s.code;
        await t.query('insert into production_steps (order_id, code, label, planned_on, actual_on, owner_role, depends_on, status, delay_reason, sort_order) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
          orderId,
          s.code,
          s.label,
          s.due,
          done ? s.due : null,
          s.role ?? null,
          s.depends,
          done ? 'fait' : isLate ? 'en_retard' : 'a_venir',
          isLate ? late!.reason : null,
          i,
        ]);
      }
    };
    await plan(o1, d(22), -1, { code: 'bat', reason: 'BAT de la poêle en attente de validation marketing' });
    await plan(o2, d(48), -1);
    await plan(o3, d(-32), 0);
    await plan(o6, d(-110), 0);

    // Production déclarée par le fournisseur (commande 1)
    await t.query("update order_lines set qty_produced = (qty_ordered * 0.6)::int where order_id = $1", [o1]);
    await t.query('update order_lines set qty_produced = qty_ordered, qty_shipped = qty_ordered where order_id = $1', [o3]);
    await t.query('update order_lines set qty_produced = qty_ordered, qty_shipped = qty_ordered, qty_received = qty_ordered - 12 where order_id = $1', [o6]);

    // ---------- Conteneurs ----------
    const [meaux] = warehouses;
    const container = async (code: string, o: { number?: string; size: string; status: string; loading?: number; etd?: number; eta?: number; pol: string; orders: string[]; booking?: string }) => {
      const id = (
        await one<{ id: string }>(
          "insert into containers (code, number, size, forwarder_id, booking_no, carrier, vessel, pol, pod, warehouse_id, loading_on, etd, eta, status, is_demo) values ($1,$2,$3,$4,$5,'Compagnie Exemple (démo)',$6,$7,'Le Havre',$8,$9,$10,$11,$12,true) returning id",
          [code, o.number ?? null, o.size, fwd, o.booking ?? null, o.booking ? 'NAVIRE EXEMPLE' : null, o.pol, meaux?.id ?? null, o.loading == null ? null : d(o.loading), o.etd == null ? null : d(o.etd), o.eta == null ? null : d(o.eta), o.status],
        )
      )!.id;
      for (const oid of o.orders) {
        await t.query('insert into container_orders (container_id, order_id) values ($1,$2)', [id, oid]);
        for (const l of await q<{ id: string; qty_shipped: number }>('select id, qty_shipped from order_lines where order_id = $1 and qty_shipped > 0', [oid]))
          await t.query('insert into container_lines (container_id, order_line_id, qty) values ($1,$2,$3)', [id, l.id, l.qty_shipped]);
      }
      res.containers++;
      return id;
    };
    const c1 = await container('DEMO-CTN-001', { number: 'DEMU1234565', size: '40HC', status: 'en_transit', loading: -34, etd: -32, eta: -2, pol: 'Ningbo', orders: [o3], booking: 'BK-DEMO-0001' });
    await t.query("insert into shipment_events (container_id, at, code, label, location, source) values ($1, $2, 'charge', 'Conteneur chargé', 'Ningbo', 'manuel'), ($1, $3, 'en_transit', 'Départ du navire', 'Ningbo', 'manuel')", [c1, `${d(-34)}T08:00:00Z`, `${d(-32)}T18:00:00Z`]);
    await container('DEMO-CTN-002', { size: '40HC', status: 'a_booker', loading: 22, eta: 57, pol: 'Ningbo', orders: [o1] });
    await container('DEMO-CTN-000', { number: 'DEMU7654320', size: '20', status: 'receptionne', loading: -112, etd: -110, eta: -75, pol: 'Shenzhen', orders: [o6], booking: 'BK-DEMO-0000' });
    await doc({ title: 'Packing list DEMO-CTN-001 (exemple)', type: 'packing_list', conf: 'partenaire', status: 'valide', owner: fwdOrg, forwarder: fwd, supplier: S.yw, by: fwdUser, lines: ['Conteneur DEMU1234565 — 40HC', 'Commande DEMO-PF-0003'], links: [['container', c1], ['order', o3]] });
    await doc({ title: 'Proforma DEMO-PF-0001 (exemple)', type: 'proforma', conf: 'partenaire', status: 'valide', owner: await orgOf('nb'), supplier: S.nb, by: SU.nb, lines: ['Proforma fournisseur', 'Commande DEMO-PF-0001'], links: [['order', o1]] });

    // ---------- Paiements (séparation des tâches : demandeur ≠ approbateur ≠ confirmateur) ----------
    const tot = async (oid: string) => Number((await one<{ s: string }>('select sum(qty_ordered * unit_price) s from order_lines where order_id = $1', [oid]))!.s);
    const pay = async (oid: string, kind: string, pct: number, status: string, due: number) => {
      const amount = Math.round((await tot(oid)) * pct) / 100;
      const cur = (await one<{ currency: string }>('select currency from purchase_orders where id = $1', [oid]))!.currency;
      await t.query(
        `insert into payments (order_id, kind, amount, currency, due_on, status, requested_by, requested_at, approved_by, approved_at, paid_confirmed_by, paid_at)
         values ($1,$2,$3,$4,$5,$6,$7, now(), $8, $9, $10, $11)`,
        [oid, kind, amount, cur, d(due), status, U.lea, ['valide', 'paye'].includes(status) ? U.hugo : null, ['valide', 'paye'].includes(status) ? new Date().toISOString() : null, status === 'paye' ? U.sophie : null, status === 'paye' ? new Date().toISOString() : null],
      );
    };
    await pay(o1, 'acompte', 30, 'paye', -38);
    await pay(o1, 'solde', 70, 'prevu', 25);
    await pay(o2, 'acompte', 30, 'valide', 3);
    await pay(o3, 'acompte', 30, 'paye', -90);
    await pay(o3, 'solde', 70, 'demande', 2);
    await pay(o6, 'acompte', 30, 'paye', -165);
    await pay(o6, 'solde', 70, 'paye', -100);

    // ---------- Inspection, litige ----------
    await t.query("insert into inspections (order_id, kind, planned_on) values ($1,'finale',$2)", [o1, d(15)]);
    await t.query(
      "insert into disputes (code, supplier_id, order_id, product_id, reason, severity, qty_impacted, status, owner_id, due_on, created_by) values ('DEMO-LIT-001',$1,$2,$3,'12 jouets corde manquants à la réception','moyenne',12,'attente_fournisseur',$4,$5,$4)",
      [S.sz, o6, PR.corde, U.paul, d(7)],
    );

    // ---------- Design / BAT ----------
    const design = async (code: string, pk: string, status: string, designer: string, due: number, orderId: string | null, brief: string) =>
      (
        await one<{ id: string }>('insert into design_projects (code, product_id, order_id, title, brief, designer_id, status, due_on, dimensions, pantones, is_demo, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,$11) returning id', [
          code,
          PR[pk],
          orderId,
          `Packaging ${PRODUCTS.find((p) => p.key === pk)!.name}`,
          brief,
          U[designer],
          status,
          d(due),
          'Boîte 10 x 10 x 12 cm',
          ['Pantone 2725 C', 'Pantone Cool Gray 1 C'],
          U.ines,
        ])
      )!.id;
    const batDoc = async (dpId: string, title: string, conf: string, by: string, versions: number, supplierKey?: SupKey) => {
      const id = (
        await one<{ id: string }>("insert into documents (title, type_code, status, confidentiality, owner_org_id, supplier_id, current_version, is_example, created_by) values ($1,'bat','brouillon',$2,$3,$4,$5,true,$6) returning id", [
          title,
          conf,
          jonas,
          supplierKey ? S[supplierKey] : null,
          versions,
          by,
        ])
      )!.id;
      for (let v = 1; v <= versions; v++) {
        const f = await storeFile(t, opts.files, `bat-v${v}.pdf`, tinyPdf(`${title} — V${v}`, ['Face avant / face arrière', `Version ${v}`, 'Mentions légales à contrôler']), by, false);
        await t.query('insert into document_versions (document_id, version, file_id, note, created_by) values ($1,$2,$3,$4,$5)', [id, v, f.id, v === 1 ? 'Première proposition' : 'Corrections marketing intégrées', by]);
      }
      await t.query("insert into document_links (document_id, entity_type, entity_id) values ($1,'design_project',$2)", [id, dpId]);
      await t.query('update design_projects set bat_document_id = $2 where id = $1', [dpId, id]);
      res.documents++;
      return id;
    };
    const dp1 = await design('DEMO-DES-001', 'mug', 'a_valider', 'sarah', 2, o1, 'Boîte individuelle kraft, fenêtre, mentions FR/EN.');
    const bat1 = await batDoc(dp1, 'BAT Mug grès 35 cl', 'interne', U.sarah, 2);
    await t.query("update documents set status = 'en_validation' where id = $1", [bat1]);
    await t.query("insert into validation_requests (circuit_code, entity_type, entity_id, entity_version, status, current_step, created_by) values ('bat','document',$1,2,'en_cours',1,$2)", [bat1, U.sarah]);
    await emit(t, 'design.submitted', { entityType: 'design_project', entityId: dp1, label: 'DEMO-DES-001 Packaging Mug grès 35 cl' }, null);
    await design('DEMO-DES-002', 'peluche', 'en_cours', 'thomas', 5, o2, 'Étiquette cousue + carte suspendue, logo Kids Exemple.');
    const dp3 = await design('DEMO-DES-003', 'assiette', 'a_corriger', 'thomas', 1, o1, 'Fourreau carton 4 couleurs.');
    await batDoc(dp3, 'BAT Assiette plate 27 cm', 'interne', U.thomas, 1);
    await t.query("insert into comments (entity_type, entity_id, author_id, body, visibility) values ('design_project',$1,$2,'Le logo doit être agrandi de 20 % et le pictogramme lave-vaisselle ajouté.','interne')", [dp3, U.julie]);
    const dp4 = await design('DEMO-DES-004', 'poele', 'transmis_fournisseur', 'sarah', -6, o1, 'Étui carton + étiquette manche.');
    const bat4 = await batDoc(dp4, 'BAT Poêle 28 cm', 'partenaire', U.sarah, 1, 'nb');
    await t.query("update documents set status = 'valide' where id = $1", [bat4]);
    await t.query('update document_versions set locked = true where document_id = $1', [bat4]);
    await t.query('update design_projects set approved_version = 1 where id = $1', [dp4]);
    await design('DEMO-DES-005', 'bougie', 'a_creer', 'sarah', -2, o4, 'Étiquette verre + étui, pictogrammes CLP.');

    // ---------- Sourcing : appel d'offres en cours ----------
    const lunch = (await one<{ id: string }>("select id from classification_nodes where path = 'CUISINE & ART DE LA TABLE › CONSERVATION › Nomade'"))?.id ?? null;
    const proj = (
      await one<{ id: string }>("insert into sourcing_projects (code, title, brief, classification_id, brand_id, target_price, target_currency, target_qty, status, buyer_id, due_on, is_demo, created_by) values ('DEMO-SRC-001','Lunch box isotherme 1 L','Double paroi, couvercle étanche, 3 coloris.',$1,$2,2.4,'USD',6000,'consultation',$3,$4,true,$3) returning id", [lunch, B.maison, U.lea, d(10)])
    )!.id;
    const rfq1 = (await one<{ id: string }>("insert into rfqs (project_id, supplier_id, status, sent_at, due_on) values ($1,$2,'envoyee',now(),$3) returning id", [proj, S.nb, d(4)]))!.id;
    const rfq2 = (await one<{ id: string }>("insert into rfqs (project_id, supplier_id, status, sent_at, due_on) values ($1,$2,'repondue',now(),$3) returning id", [proj, S.yw, d(4)]))!.id;
    await t.query("insert into offers (rfq_id, project_id, supplier_id, designation, price, currency, incoterm, moq, lead_time_days, status, created_by) values ($1,$2,$3,'Lunch box inox 1 L',2.55,'USD','FOB',3000,50,'recue',$4)", [rfq2, proj, S.yw, SU.yw]);
    void rfq1;

    // ---------- Workflow réel : la commande 4 vient d'être validée ----------
    const w = await emit(t, 'order.validated', { entityType: 'order', entityId: o4, label: 'DEMO-PF-0004 Bougies et papeterie', productIds: [PR.bougie, PR.carnet], buyerId: U.lea, supplierId: S.pt, loadingDate: d(31) }, null);
    void w;
    // Tâches manuelles
    for (const [title, who, due, prio, et, eid] of [
      ['Relancer le fournisseur pour la date de chargement', 'lea', 1, 'haute', 'order', o2],
      ['Préparer la revue des prix de vente printemps', 'ines', 6, 'normale', null, null],
      ['Contrôler la réception du conteneur DEMO-CTN-001', 'karim', 0, 'haute', 'container', c1],
    ] as const)
      await t.query("insert into tasks (title, assignee_id, due_on, priority, entity_type, entity_id, source, created_by, is_demo) values ($1,$2,$3,$4,$5,$6,'manuel',$7,true)", [title, U[who], d(due), prio, et, eid, U.hugo]);
    res.tasks = (await one<{ n: number }>('select count(*)::int n from tasks'))!.n;

    // Fil de discussion partenaire sur la commande 1
    await t.query("insert into comments (entity_type, entity_id, author_id, body, visibility, created_at) values ('order',$1,$2,'Production lancée, 60 % des quantités terminées. Photos en ligne demain.','partenaire', now() - interval '1 day'), ('order',$1,$3,'Merci, nous attendons le BAT de la poêle avant l’impression des étuis.','partenaire', now() - interval '20 hours'), ('order',$1,$3,'Note interne : négocier 2 % de remise sur le solde.','interne', now() - interval '19 hours')", [o1, SU.nb, U.nicolas]);

    // Activité récente (journal des démonstrations ; les vraies actions s'y ajoutent ensuite)
    for (const [who, action, type, id, label, h] of [
      ['hugo', 'commande.signee', 'order', o4, 'DEMO-PF-0004', 70],
      ['sarah', 'design.bat_depose', 'design_project', dp1, 'DEMO-DES-001', 26],
      ['julie', 'validation.correction', 'design_project', dp3, 'DEMO-DES-003', 22],
      ['karim', 'conteneur.modifie', 'container', c1, 'DEMO-CTN-001', 9],
      ['lea', 'article.modifie', 'product', PR.coussin, 'DEMO-0010 Coussin velours 45 x 45', 3],
    ] as const)
      await t.query('insert into audit_log (at, user_id, user_label, action, entity_type, entity_id, entity_label) values (now() - ($1 || \' hours\')::interval, $2, $3, $4, $5, $6, $7)', [String(h), U[who], `${USERS.find((u) => u.key === who)!.name} (démo)`, action, type, id, label]);

    return res;
  });
}
