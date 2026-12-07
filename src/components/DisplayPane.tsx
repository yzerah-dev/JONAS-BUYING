import { useRef, useState } from 'react';
import { Check, MonitorSmartphone, Plus, Scissors, Send, Trash2, Upload, X, Package, FolderUp } from 'lucide-react';
import { canPackFiles, currentUser, packFileLocked, trackDone, trackStatus, useAuth, useStore, PACK_TRACK_LABELS } from '../data/store';
import { DISPLAY_TYPES, VALIDATION_LABELS, VALIDATION_STEPS, type PackFileKind, type Product } from '../data/types';
import { getBlob, newFileId, putBlob, supplierScope } from '../lib/files';
import { fdate } from '../lib/format';
import { DocList } from './ProductDocs';
import { ValidationCircuit } from './ui';
import { toast } from './ui-shared';

const ZONES: { kind: PackFileKind; title: string; hint: string; icon: typeof Package }[] = [
  { kind: 'diecut', title: 'Die cut du display', hint: 'Fourni par le fournisseur (ou déposé par JONAS)', icon: Scissors },
  { kind: 'pack', title: 'Display fini', hint: 'Fichier final du designer : chaque dépôt crée une version et part en validation', icon: Package },
  { kind: 'crea', title: 'Dossier display', hint: 'Fichiers de travail du designer (facultatif)', icon: FolderUp },
];

/** Formulaire du display : type, nombre, pièces par display, consigne */
export function DisplayForm({ p, onDone }: { p: Product; onDone?: () => void }) {
  const { dispatch } = useStore();
  const d = p.display;
  const [type, setType] = useState(d?.type ?? DISPLAY_TYPES[0]);
  const [qty, setQty] = useState(d?.qty ? String(d.qty) : '');
  const [pcs, setPcs] = useState(d?.pcsPerDisplay ? String(d.pcsPerDisplay) : '');
  const [note, setNote] = useState(d?.note ?? '');
  const n = (v: string) => (v.trim() ? Math.round(Number(v.replace(',', '.'))) : undefined);
  return (
    <form
      className="dsp-form"
      onSubmit={(e) => {
        e.preventDefault();
        dispatch({ type: 'setDisplay', productId: p.id, display: { type, qty: n(qty), pcsPerDisplay: n(pcs), note } });
        toast(d ? 'Display mis à jour' : `${p.ref} : display ajouté — même circuit que le pack`);
        onDone?.();
      }}
    >
      <label>
        <span>Type de display</span>
        <select className="input" aria-label="Type de display" value={type} onChange={(e) => setType(e.target.value)}>
          {DISPLAY_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        <span>Nombre de displays</span>
        <input className="input" aria-label="Nombre de displays" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="ex. 20" />
      </label>
      <label>
        <span>Pièces par display</span>
        <input className="input" aria-label="Pièces par display" inputMode="numeric" value={pcs} onChange={(e) => setPcs(e.target.value)} placeholder="ex. 48" />
      </label>
      <label className="wide">
        <span>Consigne (facultatif)</span>
        <input className="input" aria-label="Consigne du display" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. 4 étagères, fronton avec logo, carton brun" />
      </label>
      <div className="dsp-form-btns">
        {onDone && (
          <button type="button" className="btn sm ghost" onClick={onDone}>
            Annuler
          </button>
        )}
        <button type="submit" className="btn sm primary">
          {d ? (
            <>
              <Check size={14} /> Enregistrer
            </>
          ) : (
            <>
              <Plus size={14} /> Ajouter un display
            </>
          )}
        </button>
      </div>
    </form>
  );
}

/**
 * Display du produit (présentoir, PLV) : même circuit que le pack.
 * Die cut → display fini (versions) → validations Direction, Moinard, fournisseur.
 * Le produit n'est terminé que quand le pack ET le display sont validés.
 */
export default function DisplayPane({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const me = currentUser(state);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputs = useRef<Partial<Record<PackFileKind, HTMLInputElement | null>>>({});
  const d = p.display;
  const canSet = auth.allowed({ type: 'setDisplay', productId: p.id, display: { type: 'x' } });

  if (!d)
    return (
      <div className="dsp dsp-empty">
        <div className="dsp-h">
          <span className="dsp-ic">
            <MonitorSmartphone size={20} />
          </span>
          <div>
            <b>Pas de display pour ce produit</b>
            <small className="muted">
              Un display (présentoir, PLV) suit le même circuit que le pack : die cut, fichier fini, validations. Le produit n’est terminé que quand les deux sont validés.
            </small>
          </div>
        </div>
        {canSet && <DisplayForm p={p} />}
      </div>
    );

  const files = d.files ?? [];
  const st = trackStatus(p, 'display');
  const done = trackDone(p, 'display');
  const pending = VALIDATION_STEPS.find((s) => d.validations[s].state !== 'done');
  const last = files.filter((f) => f.kind === 'pack').sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
  const rejected = !!d.rejection && d.rejection.version >= Math.max(d.artworkVersions, last?.version ?? 0);

  async function upload(kind: PackFileKind, list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    try {
      const picked = kind === 'pack' ? [list[0]] : [...list];
      const metas = [];
      for (const [i, f] of picked.entries()) {
        const id = newFileId(supplierScope(p.supplierId), `${p.id}-display-${kind}`, i);
        await putBlob(id, f);
        metas.push({ id, name: f.name, path: f.webkitRelativePath || f.name, size: f.size, type: f.type });
      }
      dispatch({ type: 'addPackFiles', productId: p.id, kind, files: metas, target: 'display' });
      toast(
        kind === 'pack'
          ? `Display V${Math.max(d!.artworkVersions, last?.version ?? 0) + 1} envoyé en validation`
          : `${metas.length} fichier(s) ajouté(s) : ${ZONES.find((z) => z.kind === kind)!.title}`,
      );
    } catch {
      toast('Envoi impossible : espace de stockage insuffisant ou refusé.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dsp">
      <div className="dsp-h">
        <span className="dsp-ic">
          <MonitorSmartphone size={20} />
        </span>
        <div className="grow">
          <b>
            Display · {d.type}
            {d.qty ? ` × ${d.qty}` : ''}
          </b>
          <small className="muted">
            {[d.pcsPerDisplay ? `${d.pcsPerDisplay} pcs / display` : '', d.note ?? '', `designer ${p.pack.designer}`, `rendu le ${fdate(p.pack.artworkDeadline)}`].filter(Boolean).join(' · ')}
          </small>
        </div>
        <span className={`dsp-st ${st.status}`}>{PACK_TRACK_LABELS[st.status].replace('Pack', 'Display')}</span>
        {canSet && !editing && (
          <button type="button" className="btn sm" onClick={() => setEditing(true)}>
            Modifier
          </button>
        )}
        {auth.allowed({ type: 'setDisplay', productId: p.id, display: null }) && (
          <button
            type="button"
            className="icon-btn danger-ico"
            aria-label="Retirer le display"
            title="Retirer le display"
            onClick={() => {
              if (!window.confirm(`Retirer le display de ${p.ref} ?`)) return;
              dispatch({ type: 'setDisplay', productId: p.id, display: null });
              toast('Display retiré');
            }}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {editing && <DisplayForm p={p} onDone={() => setEditing(false)} />}

      <div className="dsp-zones">
        {ZONES.map((z) => {
          const list = files.filter((f) => f.kind === z.kind).sort((a, b) => (b.version ?? 0) - (a.version ?? 0) || b.uploadedAt.localeCompare(a.uploadedAt));
          const canUp = canPackFiles(state, me, p.id, z.kind) && !(z.kind !== 'crea' && packFileLocked(p, z.kind, 'display'));
          const ok = z.kind === 'diecut' ? list.length > 0 || d.dieCut === 'received' : list.length > 0;
          return (
            <section key={z.kind} className={`dsp-zone ${ok ? 'ok' : ''} ${z.kind === 'diecut' && d.dieCut === 'requested' && !ok ? 'ask' : ''}`} aria-label={z.title}>
              <div className="dsp-zone-h">
                <z.icon size={17} />
                <b>{z.title}</b>
                <span className="grow" />
                {z.kind === 'pack' && last && <span className="pill green">V{last.version}</span>}
                {z.kind === 'diecut' && !ok && <span className={`pill ${d.dieCut === 'requested' ? 'orange' : 'grey'}`}>{d.dieCut === 'requested' ? 'Demandé au fournisseur' : 'À déposer'}</span>}
              </div>
              <small className="muted">{z.hint}</small>
              <DocList
                items={list.map((f) => ({
                  key: f.id,
                  group: z.title,
                  name: f.name,
                  sub: [f.version ? `V${f.version}` : '', f.uploadedBy].filter(Boolean).join(' · '),
                  type: f.type,
                  size: f.size,
                  at: f.uploadedAt,
                  load: () => getBlob(f.id).catch(() => undefined),
                }))}
                empty="Rien pour l’instant"
                onRemove={
                  list.some((f) => auth.allowed({ type: 'removePackFile', productId: p.id, fileId: f.id, target: 'display' }))
                    ? (x) => dispatch({ type: 'removePackFile', productId: p.id, fileId: x.key, target: 'display' })
                    : undefined
                }
              />
              <div className="dsp-zone-btns">
                {canUp && (
                  <>
                    <input
                      ref={(el) => {
                        inputs.current[z.kind] = el;
                      }}
                      type="file"
                      multiple={z.kind !== 'pack'}
                      hidden
                      aria-label={`Déposer : ${z.title}`}
                      onChange={(e) => (void upload(z.kind, e.target.files), (e.target.value = ''))}
                    />
                    <button type="button" className={`btn sm ${z.kind === 'pack' ? 'primary' : ''}`} disabled={busy} onClick={() => inputs.current[z.kind]?.click()}>
                      <Upload size={14} /> {z.kind === 'pack' && last ? 'Nouvelle version' : 'Déposer'}
                    </button>
                  </>
                )}
                {z.kind === 'diecut' && !ok && d.dieCut === 'none' && auth.allowed({ type: 'requestDieCut', productId: p.id, target: 'display' }) && (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      dispatch({ type: 'requestDieCut', productId: p.id, target: 'display' });
                      toast('Die cut du display demandé au fournisseur');
                    }}
                  >
                    <Scissors size={14} /> Demander au fournisseur
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="dsp-circuit">
        <div className="bold small">Circuit de validation du display</div>
        <ValidationCircuit product={p} target="display" />
        {rejected && d.rejection && (
          <div className="pk-lastrej small">
            Refusé par {d.rejection.step || d.rejection.by} : {d.rejection.reason}
          </div>
        )}
        <div className="dsp-actions">
          {!done && pending && auth.allowed({ type: 'validatePack', productId: p.id, target: 'display' }) && (last || d.artworkVersions > 0) && !rejected && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                dispatch({ type: 'validatePack', productId: p.id, target: 'display' });
                toast(`Display validé (${VALIDATION_LABELS[pending]})`);
              }}
            >
              <Check size={15} /> Valider le display ({VALIDATION_LABELS[pending]})
            </button>
          )}
          {!done && (last || d.artworkVersions > 0) && auth.allowed({ type: 'rejectPack', productId: p.id, target: 'display' }) && (
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                const reason = window.prompt('Demande de modification du display pour le designer (obligatoire) :');
                if (reason?.trim()) {
                  dispatch({ type: 'rejectPack', productId: p.id, reason, target: 'display' });
                  toast('Display refusé : retour au designer');
                }
              }}
            >
              <X size={15} /> Refuser le display
            </button>
          )}
          {d.validations.moinard.state === 'done' && !d.sentToSupplier && auth.allowed({ type: 'forwardPack', productId: p.id, target: 'display' }) && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                dispatch({ type: 'forwardPack', productId: p.id, target: 'display' });
                toast('Display transmis au fournisseur');
              }}
            >
              <Send size={15} /> Transmettre au fournisseur
            </button>
          )}
        </div>
        {!done && pending && !auth.allowed({ type: 'validatePack', productId: p.id, target: 'display' }) && (
          <div className="small muted">
            En attente de la validation <b>{VALIDATION_LABELS[pending]}</b>
            {pending === 'fournisseur' && !d.sentToSupplier ? ' (display pas encore transmis au fournisseur)' : ''}.
          </div>
        )}
        {done && <div className="pill green">Display validé par tout le circuit</div>}
      </div>
    </div>
  );
}
