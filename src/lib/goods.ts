// Valeur de la marchandise concernée par un chiffre ou une ligne (quantité × prix des lignes de commande, dans la devise de la commande).
// Une même marchandise n'est jamais comptée deux fois : chaque part est rattachée à sa ligne de commande (commande + produit) ;
// la ligne entière l'emporte sur ses parts, et les parts de conteneurs différents s'additionnent.
import type { Container, Proforma } from '../data/types';
import type { State } from '../data/store';
import { addCur, type CurSum } from './curr';

export interface GoodsPart {
  /** Ligne de commande : « commande|produit » */
  line: string;
  /** Part de la ligne (conteneur) ; absente : la ligne entière */
  part?: string;
  cur: string;
  v: number;
}
export type Goods = GoodsPart[];

const lineKey = (pfId: string, productId: string) => `${pfId}|${productId}`;
const curOf = (pf: Proforma) => pf.currency ?? 'EUR';

/** Toutes les lignes d'une commande (ou celles d'un produit) */
export function pfGoods(pf: Proforma, productId?: string): Goods {
  const m = new Map<string, GoodsPart>();
  for (const l of pf.lines) {
    if (productId && l.productId !== productId) continue;
    const k = lineKey(pf.id, l.productId);
    const x = m.get(k) ?? { line: k, cur: curOf(pf), v: 0 };
    x.v += l.qty * l.price;
    m.set(k, x);
  }
  return [...m.values()];
}

/** Un produit dans des commandes */
export const productGoods = (pfs: Proforma[], productId: string): Goods => pfs.flatMap((pf) => pfGoods(pf, productId));

/** Le contenu d'un conteneur : ses quantités × le prix de la ligne de commande (commande introuvable : ignorée, jamais inventée) */
export function ctnGoods(s: State, c: Container): Goods {
  const m = new Map<string, GoodsPart>();
  for (const a of c.allocations) {
    const pf = s.proformas.find((x) => x.id === a.proformaId);
    if (!pf) continue;
    const price = pf.lines.find((l) => l.productId === a.productId)?.price ?? 0;
    const k = lineKey(pf.id, a.productId);
    const x = m.get(k) ?? { line: k, part: c.id, cur: curOf(pf), v: 0 };
    x.v += a.qty * price;
    m.set(k, x);
  }
  return [...m.values()];
}

/** Total par devise, sans doublon */
export function goodsValue(...lists: (Goods | undefined)[]): CurSum {
  const lines = new Map<string, { cur: string; full?: number; parts: Map<string, number> }>();
  for (const g of lists)
    for (const x of g ?? []) {
      let e = lines.get(x.line);
      if (!e) lines.set(x.line, (e = { cur: x.cur, parts: new Map() }));
      if (x.part == null) e.full = Math.max(e.full ?? 0, x.v);
      else e.parts.set(x.part, Math.max(e.parts.get(x.part) ?? 0, x.v));
    }
  const m: CurSum = {};
  for (const e of lines.values()) {
    const v = e.full ?? [...e.parts.values()].reduce((a, b) => a + b, 0);
    if (v) addCur(m, e.cur, v);
  }
  return m;
}
