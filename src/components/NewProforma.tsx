import { useRef, useState } from 'react';
import { Loader2, Plus, Send, X } from 'lucide-react';
import { currentUser, etaFromEtd, importLinesProblem, manualCodes, nextProformaId, supplierTerms, UNASSIGNED, useAuth, useStore } from '../data/store';
import { isSupplier } from '../data/permissions';
import { takenProformaIds } from '../data/supabaseSync';
import { newFileId, putBlob, supplierScope } from '../lib/files';
import { TODAY, addDays, amount, fdate, isPricesMasked, num } from '../lib/format';
import { useT } from '../i18n';
import { toast, backdrop } from './ui-shared';
import FileDrop from './FileDrop';
import { NewSupplierButton } from './NewSupplier';
import Combobox from './Combobox';
import LinesEditor from './LinesEditor';
import { emptyLine, fromExtraction, jonasRefClash, toImport, withLinePhotos, type EditLine } from '../lib/editLines';
import { extractProforma, READ_ERROR_TEXT, type Extraction, type ExtractedHeader } from '../lib/proformaExtract';
import type { Supplier } from '../data/types';
import { matchSupplier } from '../lib/supplierMatch';
import { isSheet, readSheet, sheetMime, SHEET_ACCEPT } from '../lib/excelImport';
import { Seg } from './ui';

const OK_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const PROFORMA_ACCEPT = `.pdf,.png,.jpg,.jpeg,${SHEET_ACCEPT},application/pdf,image/png,image/jpeg`;

/** Bouton « Nouvelle proforma » : côté JONAS (acheteurs, Direction) et côté fournisseur (avec sa proforma jointe) */
export function NewProformaButton({ onCreated, className = 'pf-btn' }: { onCreated?: (id: string) => void; className?: string }) {
  const { state } = useStore();
  const auth = useAuth();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const me = currentUser(state);
  const sup = isSupplier(me);
  if (!sup && !auth.can('proforma.edit') && !auth.can('proforma.sign')) return null;
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        <Plus size={19} /> {sup ? t('np.new') : t('po.newOrder')}
      </button>
      {open && <NewProformaDialog onClose={() => setOpen(false)} onCreated={onCreated} />}
    </>
  );
}

function NewProformaDialog({ onClose, onCreated }: { onClose: () => void; onCreated?: (id: string) => void }) {
  const { state, dispatch } = useStore();
  const { t } = useT();
  const me = currentUser(state);
  const supplierSide = isSupplier(me);
  // Numéro affiché ; recalculé à l'enregistrement avec les numéros déjà pris en base
  const shownId = nextProformaId(state);
  // Fournisseur : jamais présélectionné côté JONAS (risque de commander au mauvais fournisseur), choix obligatoire
  const [supplierId, setSupplierId] = useState(me.supplierId ?? '');
  // Récapitulatif affiché avant « Passer la commande » (confirmation)
  const [recapOn, setRecap] = useState(false);
  const [title, setTitle] = useState('');
  const [etd, setEtd] = useState(addDays(TODAY, 70));
  const [eta, setEta] = useState(etaFromEtd(addDays(TODAY, 70)));
  const [lines, setLines] = useState<EditLine[]>([emptyLine()]);
  // Nouveaux produits : marque et designer du pack choisis ici (sinon « À définir » / « À attribuer »)
  const [newBrand, setNewBrand] = useState('');
  const [newDesigner, setNewDesigner] = useState(UNASSIGNED);
  const designers = [...new Set([...state.users.filter((u) => u.role === 'designer' && u.active && u.designerName).map((u) => u.designerName!), ...state.products.map((p) => p.pack.designer)])]
    .filter((d) => d && d !== UNASSIGNED)
    .sort();
  const [file, setFile] = useState<File | null>(null);
  // Lecture en cours : du bon de commande (bc) ou de la proforma jointe (pf) ; progression d'un PDF scanné (pages lues / total)
  const [reading, setReading] = useState<false | 'bc' | 'pf'>(false);
  const [pages, setPages] = useState<[number, number] | null>(null);
  const progress = (done: number, total: number) => setPages([done, total]);
  // Commande JONAS : articles saisis, importés d'un Excel, ou d'un bon de commande TCI (PDF)
  const [source, setSource] = useState<'saisie' | 'excel' | 'bc'>('saisie');
  const [orderFile, setOrderFile] = useState<File | null>(null);
  // Chiffres du récapitulatif : toujours ceux des lignes actuelles
  const recapLines = recapOn ? (toImport(lines, state.products) ?? []) : [];
  const recap = recapOn ? { n: recapLines.length, qty: recapLines.reduce((q, l) => q + (l.qty || 0), 0), amount: recapLines.reduce((m, l) => m + (l.qty || 0) * (l.price || 0), 0) } : null;
  const terms = supplierTerms(state, supplierId);
  const currency = terms.currency;
  // Proforma jointe : on lit ses lignes et on les rapproche des produits du fournisseur
  // En-tête lu sur la proforma (fournisseur, n°, dates, paiement) : récapitulatif et écarts avec la fiche fournisseur
  const [read, setRead] = useState<{ header: ExtractedHeader; currency?: string; matched?: string } | null>(null);
  const attach = async (f: File) => {
    if (!OK_TYPES.includes(f.type) && !isSheet(f)) return toast(t('pv.badType'));
    setFile(f);
    setReading('pf');
    setPages(null);
    const ex: Extraction = await extractProforma(f, f.type, f.name, undefined, progress).catch(() => ({ lines: [], engine: 'aucun' as const }));
    setReading(false);
    const h = ex.header ?? {};
    // Fournisseur reconnu à son nom (JONAS seulement : le fournisseur dépose pour lui-même)
    let sid = supplierId;
    const found = !supplierSide && h.supplierName ? matchSupplier(state.suppliers, h.supplierName) : undefined;
    if (found) {
      sid = found.id;
      setSupplierId(found.id);
    }
    const prods = state.products.filter((p) => p.supplierId === sid);
    if (ex.lines.length) setLines(fromExtraction(ex.lines, prods, state.products));
    if (!title.trim() && (h.piNumber || h.orderNumber))
      setTitle([h.piNumber ? `PI ${h.piNumber}` : '', h.orderNumber && h.orderNumber !== h.piNumber ? `commande ${h.orderNumber}` : ''].filter(Boolean).join(' · '));
    if (h.shipDate && h.shipDate >= TODAY) {
      setEtd(h.shipDate);
      setEta(etaFromEtd(h.shipDate));
    }
    setRead(Object.values(h).some((v) => v !== undefined) || ex.currency ? { header: h, currency: ex.currency, matched: found?.id } : null);
    const extra = [found && 'fournisseur', h.piNumber && 'n° de PI', h.shipDate && h.shipDate >= TODAY && 'date d’expédition'].filter(Boolean);
    if (ex.lines.length) toast(`${t('ex.found', { n: ex.lines.length })}${extra.length ? ` · rempli : ${extra.join(', ')}` : ''}`);
    else if (extra.length) toast(`Proforma lue · rempli : ${extra.join(', ')}`);
    else toast(t('ex.none'));
  };

  const importOrder = async (f: File) => {
    const ok = source === 'excel' ? isSheet(f) : f.type === 'application/pdf';
    if (!ok) return toast(source === 'excel' ? t('po.excelHint') : t('pv.badType'));
    setOrderFile(f);
    setReading('bc');
    setPages(null);
    const ex: Extraction =
      source === 'excel'
        ? { lines: await readSheet(f).catch(() => []), engine: 'excel' }
        : await extractProforma(f, f.type, f.name, undefined, progress).catch(() => ({ lines: [], engine: 'aucun' as const, error: 'echec' as const }));
    setReading(false);
    // Fournisseur pas encore choisi : reconnu au nom lu sur le document
    let sid = supplierId;
    const found = !sid && ex.header?.supplierName ? matchSupplier(state.suppliers, ex.header.supplierName) : undefined;
    if (found) {
      sid = found.id;
      setSupplierId(found.id);
    }
    const h = ex.header ?? {};
    if (!title.trim() && (h.piNumber || h.orderNumber))
      setTitle([h.piNumber ? `PI ${h.piNumber}` : '', h.orderNumber && h.orderNumber !== h.piNumber ? `commande ${h.orderNumber}` : ''].filter(Boolean).join(' · '));
    const missed = ex.failedPages?.length ? ` · page(s) non lue(s) : ${ex.failedPages.join(', ')} (${READ_ERROR_TEXT[ex.error ?? 'echec']}) : complétez ces lignes` : '';
    if (ex.lines.length) {
      setLines(
        fromExtraction(
          ex.lines,
          state.products.filter((p) => p.supplierId === sid),
          state.products,
        ),
      );
      toast(`${t('po.read', { n: ex.lines.length })}${found ? ` · fournisseur : ${found.name}` : ''}${missed}`);
    } else if (ex.error) toast(`Lecture du document impossible : ${READ_ERROR_TEXT[ex.error]}. Réessayez ou saisissez les articles.`);
    else toast(source === 'excel' ? t('po.none') : 'Aucun article lu dans ce PDF : saisissez les articles (ou importez l’Excel).');
  };

  // Bouton cliqué : brouillon (commande interne à travailler) ou commande envoyée au fournisseur
  const asDraft = useRef(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) return toast('Choisissez le fournisseur de la commande');
    if (!title.trim()) return toast(t('np.needTitle'));
    const clash = lines.map((l) => jonasRefClash(l, state.products)).find(Boolean);
    if (clash) return toast(`${clash.ref} existe déjà (${clash.name}) : cliquez « Utiliser ce produit » sur la ligne pour le commander à nouveau.`);
    const ls0 = toImport(lines, state.products);
    if (!ls0) return toast(t('ex.invalid'));
    // Réf. JONAS déjà prise ou gencode invalide saisis sur une ligne : on corrige avant de commander
    const typed = lines.filter((l) => l.productId === 'new');
    const ok = manualCodes(
      state,
      typed.map((l) => ({ ref: l.jonasRef, ean: l.ean })),
    );
    if (typed.some((l, i) => (l.jonasRef?.trim() && !ok[i].ref) || (l.ean?.trim() && !ok[i].ean)))
      return toast('Réf. JONAS déjà utilisée ou gencode TCI invalide : corrigez la ligne signalée en rouge.');
    // Même règle que l'enregistrement : motif affiché, rien n'est créé en silence
    const problem = importLinesProblem(
      state,
      supplierId,
      supplierSide ? ls0 : ls0.map((l) => (l.newProduct ? { ...l, newProduct: { ...l.newProduct, brandId: l.newProduct.brandId || newBrand } } : l)),
    );
    if (problem) return toast(problem);
    if (supplierSide && !file) return toast(t('np.needFile'));
    // Commande JONAS envoyée au fournisseur : récapitulatif à confirmer avant de la passer (pas pour un brouillon)
    if (!supplierSide && !asDraft.current && !recap) {
      setRecap(true);
      return;
    }
    const id = nextProformaId(state, await takenProformaIds());
    let f: { fileId: string; name: string; size: number; mime: string } | undefined;
    if (file) {
      const fileId = newFileId(supplierScope(supplierId), id, 0);
      await putBlob(fileId, file);
      f = { fileId, name: file.name, size: file.size, mime: isSheet(file) ? sheetMime(file) : file.type };
    }
    let order: { source: typeof source; file?: { fileId: string; name: string; size: number; mime: string }; draft?: boolean } | undefined;
    if (!supplierSide) {
      order = { source, ...(asDraft.current && !file ? { draft: true } : {}) };
      if (orderFile && source !== 'saisie') {
        const fileId = newFileId(supplierScope(supplierId), id, 1);
        await putBlob(fileId, orderFile);
        order.file = { fileId, name: orderFile.name, size: orderFile.size, mime: orderFile.type || 'application/octet-stream' };
      }
    }
    const ls1 = supplierSide ? ls0 : ls0.map((l) => (l.newProduct ? { ...l, newProduct: { ...l.newProduct, brandId: l.newProduct.brandId || newBrand, designer: newDesigner } } : l));
    const ls = await withLinePhotos(lines, ls1, supplierId, id);
    dispatch({ type: 'createProforma', id, supplierId, title, etd, eta, lines: ls, file: f, order, piNumber: read?.header.piNumber || read?.header.orderNumber });
    toast(
      supplierSide
        ? t('np.createdSup', { id })
        : file
          ? t('np.createdJonas', { id })
          : order?.draft
            ? `Commande ${id} enregistrée en brouillon : à travailler, puis « Valider et demander la proforma »`
            : t('po.created', { id }),
    );
    onClose();
    onCreated?.(id);
  };

  return (
    <div className="palette-back" {...backdrop(onClose)}>
      <form
        className="card rc-dialog bk-dialog np-dialog"
        role="dialog"
        aria-label={supplierSide ? t('np.title', { id: shownId }) : t('po.title', { id: shownId })}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <header className="rc-head">
          <div>
            <h2>{supplierSide ? t('np.title', { id: shownId }) : t('po.title', { id: shownId })}</h2>
            <span className="muted small">{supplierSide ? t('np.hintSup') : t('po.hint')}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('np.close')}>
            <X size={20} />
          </button>
        </header>
        <div className="bk-form">
          {!supplierSide && (
            <label htmlFor="np-sup">
              {t('np.supplier')}
              <Combobox
                id="np-sup"
                value={supplierId}
                placeholder="Tapez le nom du fournisseur…"
                options={state.suppliers.filter((s) => s.active).map((s) => ({ id: s.id, label: s.name, sub: `${s.flag} ${s.city} · ${s.country}`, keywords: s.shortName }))}
                onChange={(v) => {
                  setSupplierId(v);
                  setLines([emptyLine()]);
                  setRecap(false);
                }}
              />
              <NewSupplierButton
                className="btn sm ghost np-newsup"
                label="Créer un nouveau fournisseur"
                onCreated={(v) => {
                  setSupplierId(v);
                  setLines([emptyLine()]);
                }}
              />
            </label>
          )}
          <label htmlFor="np-title" className={supplierSide ? 'bk-wide' : ''}>
            {t('np.label')}
            <input id="np-title" className="input" placeholder={t('np.labelPh')} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label htmlFor="np-etd">
            {t('np.etd')}
            <input
              id="np-etd"
              className="input"
              type="date"
              required
              value={etd}
              onChange={(e) => {
                setEtd(e.target.value);
                if (e.target.value) setEta(etaFromEtd(e.target.value));
              }}
            />
          </label>
          <label htmlFor="np-eta">
            {t('np.eta')}
            <input id="np-eta" className="input" type="date" required value={eta} onChange={(e) => setEta(e.target.value)} />
          </label>
          <p className="bk-wide np-terms">{t('np.terms', { cur: terms.currency, dep: terms.depositPct, days: terms.balanceDays })}</p>

          {!supplierSide && (
            <div className="bk-wide np-filebox">
              <span className="small bold">{t('po.source')}</span>
              <Seg
                value={source}
                onChange={(v) => {
                  setSource(v);
                  setOrderFile(null);
                }}
                options={[
                  { id: 'saisie', label: t('po.src.saisie') },
                  { id: 'excel', label: t('po.src.excel') },
                  { id: 'bc', label: t('po.src.bc') },
                ]}
              />
              {source !== 'saisie' && (
                <FileDrop
                  ariaLabel={source === 'excel' ? t('po.src.excel') : t('po.src.bc')}
                  label={source === 'excel' ? t('po.dropExcel') : t('po.dropBc')}
                  hint={source === 'excel' ? t('po.excelHint') : undefined}
                  accept={source === 'excel' ? '.xlsx,.xls,.csv' : '.pdf,application/pdf'}
                  current={orderFile?.name}
                  onFile={importOrder}
                />
              )}
              {reading === 'bc' && <ReadingNote pages={pages} label="Lecture du document…" />}
            </div>
          )}

          <div className="bk-wide np-filebox">
            <span className="small bold">{supplierSide ? t('np.file') : t('np.fileOpt')}</span>
            <FileDrop ariaLabel={supplierSide ? t('np.file') : t('np.fileOpt')} current={file?.name} onFile={attach} accept={PROFORMA_ACCEPT} />
            {reading === 'pf' && <ReadingNote pages={pages} label={t('ex.reading')} />}
            {read && !reading && <ReadSummary read={read} supplier={state.suppliers.find((s) => s.id === supplierId)} terms={terms} />}
          </div>

          <div className="bk-wide">
            <LinesEditor
              supplierId={supplierId}
              currency={currency}
              lines={lines}
              setLines={setLines}
              roundCartons={!supplierSide && !file}
              defaultBrand={state.brands.find((b) => b.id === newBrand)?.name}
            />
          </div>
          {!supplierSide && (
            <div className="bk-wide np-assign" role="group" aria-label="Nouveaux produits">
              <span className="small bold">Nouveaux produits</span>
              <label htmlFor="np-brand">
                Marque par défaut
                <select id="np-brand" className="input" value={newBrand} onChange={(e) => setNewBrand(e.target.value)}>
                  <option value="">À définir</option>
                  {state.brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {b.tagline ? ` ${b.tagline}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label htmlFor="np-designer">
                Designer du pack
                <select id="np-designer" className="input" value={newDesigner} onChange={(e) => setNewDesigner(e.target.value)}>
                  <option value={UNASSIGNED}>À attribuer</option>
                  {designers.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
        {recap && (
          <section className="np-recap" role="region" aria-label="Récapitulatif de la commande">
            <b>Récapitulatif avant de passer la commande</b>
            <dl>
              <div>
                <dt>Fournisseur</dt>
                <dd>{state.suppliers.find((s) => s.id === supplierId)?.name ?? '—'}</dd>
              </div>
              <div>
                <dt>Libellé</dt>
                <dd>{title}</dd>
              </div>
              <div>
                <dt>Produits</dt>
                <dd>
                  {recap.n} ligne(s) · {num(recap.qty)} pcs
                </dd>
              </div>
              <div>
                <dt>Montant</dt>
                <dd>{amount(recap.amount, currency)}</dd>
              </div>
              <div>
                <dt>Départ souhaité</dt>
                <dd>{fdate(etd)}</dd>
              </div>
            </dl>
            <button type="button" className="btn sm" onClick={() => setRecap(false)}>
              Modifier
            </button>
          </section>
        )}
        <footer className="rc-foot">
          <span />
          <button type="button" className="btn" onClick={onClose}>
            {t('np.cancel')}
          </button>
          {!supplierSide && !file && (
            <button type="submit" className="btn" onClick={() => (asDraft.current = true)} title="La commande reste interne : vous la travaillez, puis vous demandez la proforma">
              Enregistrer en brouillon
            </button>
          )}
          <button type="submit" className="btn primary" onClick={() => (asDraft.current = false)}>
            {supplierSide ? <Send size={16} /> : <Plus size={16} />} {supplierSide ? t('np.send') : recap ? 'Confirmer et passer la commande' : file ? t('np.create') : t('po.create')}
          </button>
        </footer>
      </form>
    </div>
  );
}

/** Récapitulatif de ce qui a été lu sur la proforma, avec les écarts par rapport aux conditions du fournisseur */
function ReadSummary({
  read,
  supplier,
  terms,
}: {
  read: { header: ExtractedHeader; currency?: string; matched?: string };
  supplier?: Supplier;
  terms: { currency: string; depositPct: number; balanceDays: number };
}) {
  const h = read.header;
  const rows: [string, string | undefined][] = [
    ['Fournisseur', h.supplierName ? `${h.supplierName}${read.matched ? ` → ${supplier?.name ?? ''}` : ' (non trouvé : choisissez-le ou créez-le)'}` : undefined],
    ['Proforma', [h.piNumber && `n° ${h.piNumber}`, h.piDate && `du ${h.piDate.split('-').reverse().join('/')}`].filter(Boolean).join(' ') || undefined],
    ['Commande', h.orderNumber],
    ['Expédition', h.shipDate ? h.shipDate.split('-').reverse().join('/') : h.deliveryTerms],
    ['Incoterm / ports', [h.incoterm, h.portFrom && `${h.portFrom}`, h.portTo && `→ ${h.portTo}`].filter(Boolean).join(' ') || undefined],
    ['Paiement', h.paymentTerms ?? ([h.depositPct !== undefined && `${h.depositPct} % d’acompte`, h.balanceDays && `solde J+${h.balanceDays}`].filter(Boolean).join(' · ') || undefined)],
    ['Total', isPricesMasked() ? undefined : h.total ? `${h.total.toLocaleString('fr-FR')} ${read.currency ?? ''}`.trim() : undefined],
  ];
  const gaps = [
    read.currency && read.currency !== terms.currency && `devise ${read.currency} (fiche : ${terms.currency})`,
    h.depositPct !== undefined && h.depositPct !== terms.depositPct && `acompte ${h.depositPct} % (fiche : ${terms.depositPct} %)`,
    h.balanceDays && h.balanceDays !== terms.balanceDays && `solde J+${h.balanceDays} (fiche : J+${terms.balanceDays})`,
  ].filter(Boolean);
  return (
    <div className="np-read" role="status" aria-label="Lu sur la proforma">
      <b className="small">Lu sur la proforma</b>
      <dl className="kv small">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {gaps.length > 0 && (
        <p className="small orange" style={{ margin: 0 }}>
          Différent de la fiche de {supplier?.shortName ?? 'ce fournisseur'} : {gaps.join(' · ')}. Les conditions de la fiche s’appliquent : mettez-la à jour si la proforma fait foi.
        </p>
      )}
    </div>
  );
}

/** Lecture en cours ; pour un PDF scanné lu page par page : « page 2 / 5 » */
function ReadingNote({ pages, label }: { pages: [number, number] | null; label: string }) {
  return (
    <span className="small muted row" style={{ gap: 6 }} role="status">
      <Loader2 size={14} className="spin" /> {label}
      {pages && pages[1] > 1 ? ` page ${Math.min(pages[0] + 1, pages[1])} / ${pages[1]} (document scanné, lu page par page)` : ''}
    </span>
  );
}
