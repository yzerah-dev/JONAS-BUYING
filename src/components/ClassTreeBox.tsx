import { useState } from 'react';
import { ChevronRight, FileSpreadsheet, FolderTree, Loader2, Plus, X } from 'lucide-react';
import { canEditProduct, currentUser, familleOptions, listValues, sousFamilleOptions, sousSousFamilleOptions, useStore } from '../data/store';
import { toast } from './ui-shared';
import { classKey, readClassTree } from '../lib/classTreeImport';

/**
 * Listes produit › Arborescence Rayon › Famille › Sous-famille : on choisit un rayon, on voit ses familles,
 * puis les sous-familles d'une famille ; ajout et retrait (une valeur utilisée par des produits reste).
 */
export default function ClassTreeBox() {
  const { state, dispatch } = useStore();
  const edit = canEditProduct(currentUser(state));
  const rayons = listValues(state, 'rayon');
  const [rayon, setRayon] = useState(() => rayons.find((r) => familleOptions(state, r).length) ?? rayons[0] ?? '');
  const [famille, setFamille] = useState('');
  const [newFam, setNewFam] = useState('');
  const [newSf, setNewSf] = useState('');
  const [sousF, setSousF] = useState('');
  const [newL, setNewL] = useState('');
  const [busy, setBusy] = useState(false);
  const codes = state.settings.classCodes ?? {};
  const code = (...k: string[]) => codes[classKey(...k)];
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const t = await readClassTree(f).catch(() => null);
      if (!t) return toast('Arborescence introuvable : il faut des colonnes Rayon, Famille, Sous-famille (ou des codes 2501 / 2501.01 / 2501.01.01).');
      const ok = window.confirm(
        `${f.name} : ${t.rayons.length} rayons, ${t.nFamilles} familles, ${t.nSous} sous-familles${t.nLeaves ? `, ${t.nLeaves} sous-sous-familles` : ''}.\n\nRemplacer l’arborescence actuelle par celle-ci ? Les fiches produit gardent leurs valeurs ; changez-les ensuite si besoin.`,
      );
      if (!ok) return;
      // Rayons du précédent import (absents du nouveau fichier) : retirés de la liste s'ils ne servent à aucun produit
      dispatch({ type: 'importClassTree', tree: t.tree, codes: t.codes, rayons: t.rayons, leaves: t.leaves, dropRayons: Object.keys(state.settings.classTree ?? {}) });
      setRayon(t.rayons[0]);
      setFamille('');
      setSousF('');
      toast(`Arborescence importée : ${t.rayons.length} rayons, ${t.nFamilles} familles, ${t.nSous} sous-familles${t.nLeaves ? `, ${t.nLeaves} sous-sous-familles` : ''}`);
    } finally {
      setBusy(false);
    }
  };
  const familles = familleOptions(state, rayon);
  const sous = famille ? sousFamilleOptions(state, rayon, famille) : [];
  const leaves = famille && sousF ? sousSousFamilleOptions(state, rayon, famille, sousF) : [];
  const usedL = (l: string) => state.products.filter((p) => p.rayon === rayon && p.famille === famille && p.sousFamille === sousF && p.sousSousFamille === l).length;
  const removeLeaf = (l: string) => {
    const n = usedL(l);
    if (n) return toast(`« ${l} » est utilisé par ${n} produit(s) : changez-les d’abord`);
    dispatch({ type: 'removeClassNode', rayon, famille, sousFamille: sousF, sousSousFamille: l });
  };
  const used = (fam: string, sf?: string) => state.products.filter((p) => p.rayon === rayon && p.famille === fam && (!sf || p.sousFamille === sf)).length;
  const inTree = (fam: string, sf?: string) => (sf ? !!state.settings.classTree?.[rayon]?.[fam]?.includes(sf) : !!state.settings.classTree?.[rayon]?.[fam]);
  const remove = (fam: string, sf?: string) => {
    const n = used(fam, sf);
    if (n) return toast(`« ${sf ?? fam} » est utilisé par ${n} produit(s) : changez-les d’abord`);
    dispatch({ type: 'removeClassNode', rayon, famille: fam, sousFamille: sf });
    if (!sf && famille === fam) setFamille('');
    if (sf && sousF === sf) setSousF('');
  };
  return (
    <section className="card pad ct-box" aria-label="Rayon › Famille › Sous-famille">
      <div className="card-title">
        <FolderTree size={18} className="green" /> Rayon › Famille › Sous-famille › Sous-sous-famille
        <span className="grow" />
        {edit && (
          <label className={`btn sm ${busy ? 'disabled' : ''}`}>
            {busy ? <Loader2 size={14} className="spin" /> : <FileSpreadsheet size={14} />} Importer une arborescence Excel
            <input
              type="file"
              hidden
              accept=".xlsx,.xls,.csv"
              aria-label="Importer une arborescence Excel"
              disabled={busy}
              onChange={(e) => (importFile(e.target.files?.[0]), (e.target.value = ''))}
            />
          </label>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Sur la fiche produit, on ne choisit que les familles du rayon, puis les sous-familles de la famille. Une famille saisie sur une fiche est rattachée ici à son rayon automatiquement.
      </p>
      <label className="ct-rayon">
        <span>Rayon</span>
        <select
          className="input"
          aria-label="Rayon de l’arborescence"
          value={rayon}
          onChange={(e) => {
            setRayon(e.target.value);
            setFamille('');
            setSousF('');
          }}
        >
          {rayons.map((r) => (
            <option key={r} value={r}>
              {code(r) ? `${code(r)} · ` : ''}
              {r} {familleOptions(state, r).length ? `(${familleOptions(state, r).length})` : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="ct-cols">
        <div className="ct-col" aria-label={`Familles de ${rayon}`}>
          <b className="small">Familles ({familles.length})</b>
          {!familles.length && <div className="xs muted">Aucune famille pour ce rayon.</div>}
          {familles.map((f) => (
            <div key={f} className={`ct-item ${famille === f ? 'on' : ''}`}>
              <button
                type="button"
                className="ct-pick"
                onClick={() => {
                  setFamille(f);
                  setSousF('');
                }}
              >
                {code(rayon, f) && <small className="muted">{code(rayon, f)}</small>} {f} <small className="muted">{used(f) ? `${used(f)} pdt` : ''}</small> <ChevronRight size={14} />
              </button>
              {edit && (inTree(f) || used(f) === 0) && (
                <button type="button" className="icon-btn" aria-label={`Retirer la famille ${f}`} onClick={() => remove(f)}>
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {edit && (
            <form
              className="ct-add"
              onSubmit={(e) => {
                e.preventDefault();
                const v = newFam.trim();
                if (!v) return;
                if (familles.some((x) => x.toLowerCase() === v.toLowerCase())) return toast(`« ${v} » existe déjà dans ${rayon}`);
                dispatch({ type: 'addClassNode', rayon, famille: v });
                toast(`Famille « ${v} » ajoutée au rayon ${rayon}`);
                setNewFam('');
                setFamille(v);
              }}
            >
              <input className="input" aria-label={`Nouvelle famille pour ${rayon}`} placeholder="Nouvelle famille" value={newFam} onChange={(e) => setNewFam(e.target.value)} />
              <button type="submit" className="btn sm" disabled={!newFam.trim()} aria-label="Ajouter la famille">
                <Plus size={14} />
              </button>
            </form>
          )}
        </div>
        <div className="ct-col" aria-label={famille ? `Sous-familles de ${famille}` : 'Sous-familles'}>
          <b className="small">{famille ? `Sous-familles de « ${famille} » (${sous.length})` : 'Sous-familles'}</b>
          {!famille && <div className="xs muted">Choisissez une famille.</div>}
          {famille && !sous.length && <div className="xs muted">Aucune sous-famille.</div>}
          {sous.map((sf) => (
            <div key={sf} className={`ct-item ${sousF === sf ? 'on' : ''}`}>
              <button type="button" className="ct-pick" onClick={() => setSousF(sf)}>
                {code(rayon, famille, sf) && <small className="muted">{code(rayon, famille, sf)}</small>} {sf} <small className="muted">{used(famille, sf) ? `${used(famille, sf)} pdt` : ''}</small>{' '}
                <ChevronRight size={14} />
              </button>
              {edit && (
                <button type="button" className="icon-btn" aria-label={`Retirer la sous-famille ${sf}`} onClick={() => remove(famille, sf)}>
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {edit && famille && (
            <form
              className="ct-add"
              onSubmit={(e) => {
                e.preventDefault();
                const v = newSf.trim();
                if (!v) return;
                if (sous.some((x) => x.toLowerCase() === v.toLowerCase())) return toast(`« ${v} » existe déjà dans ${famille}`);
                dispatch({ type: 'addClassNode', rayon, famille, sousFamille: v });
                toast(`Sous-famille « ${v} » ajoutée à ${famille}`);
                setNewSf('');
              }}
            >
              <input className="input" aria-label={`Nouvelle sous-famille pour ${famille}`} placeholder="Nouvelle sous-famille" value={newSf} onChange={(e) => setNewSf(e.target.value)} />
              <button type="submit" className="btn sm" disabled={!newSf.trim()} aria-label="Ajouter la sous-famille">
                <Plus size={14} />
              </button>
            </form>
          )}
        </div>
        <div className="ct-col" aria-label={sousF ? `Sous-sous-familles de ${sousF}` : 'Sous-sous-familles'}>
          <b className="small">{sousF ? `Sous-sous-familles de « ${sousF} » (${leaves.length})` : 'Sous-sous-familles'}</b>
          {!sousF && <div className="xs muted">Choisissez une sous-famille.</div>}
          {sousF && !leaves.length && <div className="xs muted">Aucune sous-sous-famille.</div>}
          {leaves.map((l) => (
            <div key={l} className="ct-item">
              <span className="ct-pick">
                {code(rayon, famille, sousF, l) && <small className="muted">{code(rayon, famille, sousF, l)}</small>} {l} <small className="muted">{usedL(l) ? `${usedL(l)} pdt` : ''}</small>
              </span>
              {edit && (
                <button type="button" className="icon-btn" aria-label={`Retirer la sous-sous-famille ${l}`} onClick={() => removeLeaf(l)}>
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {edit && sousF && (
            <form
              className="ct-add"
              onSubmit={(e) => {
                e.preventDefault();
                const v = newL.trim();
                if (!v) return;
                if (leaves.some((x) => x.toLowerCase() === v.toLowerCase())) return toast(`« ${v} » existe déjà dans ${sousF}`);
                dispatch({ type: 'addClassNode', rayon, famille, sousFamille: sousF, sousSousFamille: v });
                toast(`Sous-sous-famille « ${v} » ajoutée à ${sousF}`);
                setNewL('');
              }}
            >
              <input className="input" aria-label={`Nouvelle sous-sous-famille pour ${sousF}`} placeholder="Nouvelle sous-sous-famille" value={newL} onChange={(e) => setNewL(e.target.value)} />
              <button type="submit" className="btn sm" disabled={!newL.trim()} aria-label="Ajouter la sous-sous-famille">
                <Plus size={14} />
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
