// « Remplir par IA » de l'onglet Conformité : tout ce que la fiche sait déjà (règles), puis Claude pour estimer
// les composants d'emballage et proposer les normes. Plateforme : /api/conformite-ia. Démo : Claude de la page.
import { brandOf, byId, type State } from '../data/store';
import type { Product, User } from '../data/types';
import { remoteEnabled } from '../data/remote';
import { smallPhoto } from './aiPhoto';
import { sampleCap } from './proformaExtract';
import { TODAY } from './format';
import { PPWR_MATERIALS, PPWR_GRADES, type PpwrComponent, type PpwrData, type PpwrGrade, type PpwrLevel } from './ppwr';
import { ORFILA, autofillPpwr, detectEudr, detectLaws, fdsNeed, lawOf, type ComplianceData, type ProductFacts } from './compliance';
import { ROLE_DEFS } from '../data/permissions';

export function factsOf(s: State, p: Product): ProductFacts {
  const sup = byId(s.suppliers, p.supplierId);
  return {
    ref: p.ref,
    name: p.name,
    rayon: p.rayon,
    famille: p.famille,
    sousFamille: p.sousFamille,
    material: p.material,
    descriptionFr: p.description?.fr,
    descriptionEn: p.description?.en,
    hs: p.customs?.hs || p.aiResearch?.hs,
    norms: (p.aiResearch?.norms ?? []).map((n) => `${n.name} ${n.why}`),
    packType: p.pack.type,
    supplierCountry: sup?.country,
  };
}

export interface Estimate {
  components: { level: PpwrLevel; name: string; material: string; weightG: number; grade: PpwrGrade | '' }[];
  foodContact: boolean;
  standards: { ref: string; title: string }[];
  fdsUse: string;
  notes: string[];
}

function cleanEstimate(v: unknown): Estimate | null {
  const o = v as Partial<Estimate> | null;
  if (!o || !Array.isArray(o.components)) return null;
  const mats = PPWR_MATERIALS as readonly string[];
  return {
    components: o.components
      .map((c) => ({
        level: (['vente', 'groupe', 'transport', 'ecommerce'].includes(String(c?.level)) ? c.level : 'vente') as PpwrLevel,
        name: String(c?.name ?? '').slice(0, 60),
        material: mats.includes(String(c?.material)) ? String(c.material) : '',
        weightG: Math.max(0, Math.round(Number(c?.weightG) * 10) / 10 || 0),
        grade: (String(c?.grade ?? '') in PPWR_GRADES ? c.grade : '') as PpwrGrade | '',
      }))
      .filter((c) => c.name && c.material && c.level !== 'transport'),
    foodContact: !!o.foodContact,
    standards: Array.isArray(o.standards) ? o.standards.map((x) => ({ ref: String(x?.ref ?? '').slice(0, 80), title: String(x?.title ?? '').slice(0, 120) })).filter((x) => x.ref) : [],
    fdsUse: String(o.fdsUse ?? '').slice(0, 300),
    notes: Array.isArray(o.notes) ? o.notes.map(String).slice(0, 6) : [],
  };
}

/** Estimation par Claude ; null si l'IA n'est pas disponible (les règles suffisent alors) */
export async function aiEstimate(s: State, p: Product): Promise<Estimate | null> {
  const f = factsOf(s, p);
  const product = {
    ...f,
    norms: f.norms?.join(' ; '),
    brand: brandOf(s.brands, p.brandId).name,
    pcb: p.pcb,
    netWeightKg: p.weight,
    cartonGrossKg: p.cartonKg,
    carton: p.cartonL ? `${p.cartonL}×${p.cartonW}×${p.cartonH} cm` : '',
    packagingAvailableG: p.cartonKg && p.weight && p.pcb ? Math.round(((p.cartonKg - p.weight * p.pcb) * 1000) / p.pcb) : '',
  };
  const sample = await sampleCap();
  if (sample) {
    try {
      const v = await sample.json(
        `Tu es expert en conformité des produits importés d'Asie par JONAS (Paris) : emballage PPWR (UE 2025/40), marquage CE, contact alimentaire, REACH/CLP.
Estime pour ce produit, d'après sa fiche, et renvoie UNIQUEMENT un JSON : {"components": [{"level": "vente|groupe|ecommerce", "name": "…", "material": "un de la liste", "weightG": 0, "grade": "A|B|C|D|E|"}], "foodContact": false, "standards": [{"ref": "EN …", "title": "…"}], "fdsUse": "…", "notes": ["…"]}.
components = emballages d'UNE unité vendue (pas le carton de transport), poids typiques prudents ; standards = normes EN/ISO/IEC réellement applicables (vide si aucune directive CE). En français. Ce sont des estimations à faire confirmer.
Matériaux possibles : ${PPWR_MATERIALS.join(' | ')}
Fiche : ${JSON.stringify(product)}`,
        { modelTier: 'default' },
      );
      return cleanEstimate(v);
    } catch {
      return null;
    }
  }
  if (!remoteEnabled()) return null;
  try {
    const { supabase } = await import('../data/supabaseSync');
    const token = (await supabase().auth.getSession()).data.session?.access_token;
    if (!token) return null;
    const photo = p.photo ? await smallPhoto(p.photo.fileId) : null;
    const r = await fetch('/api/conformite-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ product, materials: PPWR_MATERIALS, photo }),
    });
    if (!r.ok) return null;
    return cleanEstimate(((await r.json()) as { estimate?: unknown }).estimate);
  } catch {
    return null;
  }
}

export interface AutofillResult {
  ppwr: Omit<PpwrData, 'docs' | 'at' | 'by'> | null;
  compliance: Partial<Pick<ComplianceData, 'doc' | 'fds' | 'eudr'>>;
  filled: { area: string; text: string }[];
  ai: boolean;
}

const strip = (d: PpwrData) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'docs' && k !== 'at' && k !== 'by')) as Omit<PpwrData, 'docs' | 'at' | 'by'>;

/** Remplit le maximum d'après tout ce qu'on sait (fiche, recherche IA, contrôle du pack, réponses du fournisseur), sans rien écraser */
export function autofill(s: State, p: Product, me: User, est: Estimate | null): AutofillResult {
  const facts = factsOf(s, p);
  const c = p.compliance ?? {};
  const filled: AutofillResult['filled'] = [];
  const allDocs = [...(p.ppwr?.docs ?? []), ...(c.docs ?? [])];
  // PPWR
  const base: PpwrData = { ...p.ppwr };
  if (est && base.foodContact === undefined && est.foodContact) base.foodContact = true;
  const r = autofillPpwr({
    facts,
    ppwr: base,
    designedByJonas: !!p.pack.designer && !p.pack.existing,
    pcb: p.pcb,
    weightKg: p.weight,
    cartonKg: p.cartonKg,
    docs: allDocs,
    packChecks: p.packCheck?.checks,
    answers: c.request?.answers,
  });
  let ppwr: PpwrData = { ...base, ...r.patch };
  r.filled.forEach((t) => filled.push({ area: 'PPWR', text: t }));
  if (est?.components.length) {
    const comps = ppwr.components ?? [];
    const sales = comps.filter((x) => x.level !== 'transport');
    if (!sales.length || sales.every((x) => !x.weightG)) {
      // Composants estimés : complètent ceux déduits du pack (même matériau) ou s'ajoutent
      const used = new Set<string>();
      const merged: PpwrComponent[] = sales.map((x) => {
        const m = est.components.find((e, i) => !used.has(String(i)) && e.material === x.material && used.add(String(i)));
        return m ? { ...x, weightG: x.weightG || m.weightG, grade: x.grade || m.grade } : x;
      });
      est.components.forEach((e, i) => {
        if (!used.has(String(i))) merged.push({ id: `ai${i}${Date.now().toString(36)}`, level: e.level, name: e.name, material: e.material, weightG: e.weightG, grade: e.grade });
      });
      ppwr = { ...ppwr, components: [...merged, ...comps.filter((x) => x.level === 'transport')] };
      filled.push({ area: 'PPWR', text: `Poids d’emballage estimés par Claude : ${est.components.map((e) => `${e.name} ${e.weightG} g`).join(', ')} (à confirmer par le fournisseur)` });
    }
  }
  if (est?.notes.length && !ppwr.notes) ppwr = { ...ppwr, notes: `Remarques IA (${TODAY}) :\n- ${est.notes.join('\n- ')}` };
  const ppwrChanged = JSON.stringify(strip(ppwr)) !== JSON.stringify(strip(p.ppwr ?? {}));

  // DUE-C
  const laws = detectLaws({ ...facts, norms: [...(facts.norms ?? []), ...(ppwr.foodContact ? ['1935/2004'] : [])] });
  const doc = { ...c.doc };
  const company = s.settings.company;
  const sup = byId(s.suppliers, p.supplierId);
  const put = <K extends keyof typeof doc>(k: K, v: (typeof doc)[K], label: string) => {
    if (doc[k] === undefined || doc[k] === '' || (Array.isArray(doc[k]) && !(doc[k] as unknown[]).length)) {
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return;
      doc[k] = v;
      filled.push({ area: 'DUE-C', text: label });
    }
  };
  put('issuer', 'jonas', 'Émetteur : JONAS (produit vendu sous sa marque : JONAS a les obligations du fabricant)');
  put('number', `DoC-${p.ref}-${TODAY.slice(0, 4)}`, `N° de déclaration DoC-${p.ref}-${TODAY.slice(0, 4)}`);
  put('model', p.ref, `Modèle / type : ${p.ref}`);
  put('object', [p.name, p.material && `en ${p.material.toLowerCase()}`, p.description?.fr].filter(Boolean).join(', ').slice(0, 400), 'Objet de la déclaration (désignation, matière, description)');
  put('maker', sup?.name, `Site de production : ${sup?.name ?? ''}`);
  put('makerAddress', [sup?.city, sup?.country].filter(Boolean).join(', '), 'Adresse du site de production (ville, pays)');
  put('laws', laws, `Législations : ${laws.map((k) => lawOf(k)?.short ?? k).join(', ')}`);
  const fromResearch = (p.aiResearch?.norms ?? []).map((n) => n.name).filter((n) => /\b(EN|ISO|IEC)\b/.test(n));
  const fromAi = est?.standards ?? [];
  put(
    'standards',
    [...fromResearch.map((ref) => ({ ref })), ...fromAi.filter((x) => !fromResearch.some((y) => y.includes(x.ref)))],
    `Normes : ${[...fromResearch, ...fromAi.map((x) => x.ref)].join(', ')} (à confirmer par les rapports d’essai)`,
  );
  put('place', (company.city || 'Paris').replace(/^\d{4,5}\s*/, ''), 'Lieu de signature');
  put('date', TODAY, 'Date de la déclaration');
  put('signer', me.name, `Signataire : ${me.name}`);
  put('signerRole', me.title || ROLE_DEFS[me.role]?.label, 'Fonction du signataire');

  // FDS
  const need = fdsNeed(facts);
  const fds = { ...c.fds };
  if ((fds.need ?? need.need) !== 'non') {
    const setF = <K extends keyof typeof fds>(k: K, v: (typeof fds)[K], label: string) => {
      if (fds[k] === undefined || fds[k] === '') {
        fds[k] = v;
        filled.push({ area: 'FDS', text: label });
      }
    };
    setF('tradeName', p.name, `Nom commercial : ${p.name}`);
    setF('use', est?.fdsUse || `Usage grand public${p.famille ? ` : ${p.famille.toLowerCase()}` : ''}`, 'Usage identifié');
    setF('emergency', ORFILA, 'Appel d’urgence : ORFILA (INRS)');
    setF('version', '1.0', 'Version 1.0');
    setF('revision', TODAY, 'Date de révision');
  }

  // RDUE
  const eudr = { ...c.eudr };
  const commodities = detectEudr(facts);
  if (!eudr.commodities?.length && commodities.length) {
    eudr.commodities = commodities;
    filled.push({ area: 'RDUE', text: `Matières concernées : ${commodities.join(', ')}` });
  }
  if (!eudr.scope) {
    eudr.scope = commodities.length ? 'oui' : 'non';
    filled.push({ area: 'RDUE', text: commodities.length ? 'Produit dans le champ du RDUE' : 'Produit hors du champ du RDUE (aucune matière concernée repérée)' });
  }
  if (!eudr.hs && facts.hs) {
    eudr.hs = facts.hs;
    filled.push({ area: 'RDUE', text: `Code NC ${facts.hs}` });
  }
  return {
    ppwr: ppwrChanged ? strip(ppwr) : null,
    compliance: { doc, fds, eudr },
    filled,
    ai: !!est,
  };
}
