// ERP Jonas France (connecteur « Stock jonas ») : la référence existe-t-elle déjà ? Fiche ERP et stock.
// Disponible quand la page a le connecteur (artefact claude.ai) ; sur la plateforme, pas encore branché.
import type { ErpCheck } from '../data/types';

type Mcp = { callTool: (server: string, tool: string, input?: unknown, opts?: object) => Promise<{ payload?: unknown }> };
type ClaudeWin = { claude?: { use?: (n: string) => Promise<unknown> } };
export const STOCK_SERVER = 'Stock jonas';

async function mcp(): Promise<Mcp | null> {
  const host = (window as unknown as ClaudeWin).claude;
  if (!host?.use) return null;
  try {
    return ((await host.use('mcp')) as Mcp | null) ?? null;
  } catch {
    return null;
  }
}

const clean = (v: unknown) => {
  const s = String(v ?? '').trim();
  return /^non renseign/i.test(s) || /désignation non renseignée/i.test(s) ? '' : s;
};

/** Cherche dans l'ERP les codes du produit (réf. JONAS, EAN, réf. fournisseur, ancienne réf.) ; null si l'ERP n'est pas joignable */
export async function erpCheck(codes: { ref: string; ean?: string; supplierRef?: string; oldRef?: string }): Promise<ErpCheck | null> {
  const m = await mcp();
  if (!m) return null;
  const asked = [...new Set([codes.ref, codes.ean, codes.supplierRef, codes.oldRef].map((x) => (x ?? '').trim()).filter((x) => x && x.length >= 3))];
  if (!asked.length) return null;
  try {
    const r = await m.callTool(STOCK_SERVER, 'disponibilite_reference', { references: asked.join(', ') });
    const pl = r.payload as { stock_arrete_au?: string; produits?: Record<string, unknown>[] } | undefined;
    if (!pl?.produits) return null;
    const found: ErpCheck['found'] = [];
    for (const x of pl.produits) {
      if (x.statut || !x.reference) continue;
      const ref = String(x.reference);
      if (found.some((f) => f.reference === ref)) continue;
      found.push({
        reference: ref,
        designation: clean(x.designation),
        ean: clean(x.ean),
        rayon: clean(x.rayon),
        stockReel: Number(x.stock_reel) || 0,
        stockDispo: Number(x.stock_dispo) || 0,
        photo: typeof x.photo === 'string' && /^https:\/\//.test(x.photo) ? x.photo : undefined,
      });
    }
    return { at: new Date().toISOString(), asOf: pl.stock_arrete_au, asked, found };
  } catch {
    return null;
  }
}
