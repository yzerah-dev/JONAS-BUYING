import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Download, FileText, ImagePlus, Package, Palette, Trash2, Upload } from 'lucide-react';
import { BRAND_ASSET_LABEL, canBrandAssets, currentUser, useStore } from '../data/store';
import type { Brand, BrandAsset, BrandAssetKind } from '../data/types';
import { BrandLogo } from '../components/ui';
import { toast } from '../components/ui-shared';
import PhotoLightbox from '../components/PhotoLightbox';
import { fsize, getBlob, newFileId, putBlob, saveBlob } from '../lib/files';
import { useBlobUrl } from '../lib/blobUrl';
import { BrandPromptCard } from '../components/VisualPrompts';
import { fdate } from '../lib/format';

const KINDS: { kind: BrandAssetKind; icon: typeof Palette; hint: string; accept?: string }[] = [
  { kind: 'charte', icon: Palette, hint: 'Charte graphique, logos, polices, codes couleur (PDF, AI, EPS, PSD, ZIP, images…)' },
  { kind: 'produit', icon: ImagePlus, hint: 'Photos produit de référence de la marque (JPG, PNG, WEBP…)', accept: 'image/*' },
  { kind: 'pack', icon: Package, hint: 'Packs de référence : maquettes, packs validés, exemples (images, PDF, AI…)' },
];
const MAX = 50 * 1024 * 1024;
const isImg = (f: Pick<BrandAsset, 'type'>) => /^image\/(png|jpe?g|webp|gif|svg\+xml)$/.test(f.type);

/** Image de couverture d'une marque : première image produit, sinon première image de pack */
function Cover({ brand }: { brand: Brand }) {
  const img = (brand.assets ?? []).find((a) => a.kind === 'produit' && isImg(a)) ?? (brand.assets ?? []).find((a) => isImg(a));
  const url = useBlobUrl(img?.fileId);
  return <div className="br-cover">{url ? <img src={url} alt="" /> : <BrandLogo brand={brand} size={22} />}</div>;
}

/** Marques : un espace par marque pour sa charte graphique, ses images produit et ses packs */
export default function Brands() {
  const { state } = useStore();
  const count = (b: Brand, k: BrandAssetKind) => (b.assets ?? []).filter((a) => a.kind === k).length;
  const products = (b: Brand) => state.products.filter((p) => p.brandId === b.id).length;
  const brands = [...state.brands].sort((a, b) => products(b) - products(a) || a.name.localeCompare(b.name, 'fr'));
  return (
    <>
      <div className="page-head">
        <h1>Marques</h1>
        <span className="page-sub">Charte graphique, images produit et packs de chaque marque : la référence pour les designers et les fournisseurs.</span>
      </div>
      {!brands.length && <div className="card empty">Aucune marque : ajoutez-en dans Listes produit.</div>}
      <div className="br-grid">
        {brands.map((b) => (
          <Link key={b.id} to={`/marques/${b.id}`} className="br-card" aria-label={`Marque ${b.name}`}>
            <Cover brand={b} />
            <div className="br-card-body">
              <BrandLogo brand={b} size={15} />
              <small className="muted">{products(b)} produit(s)</small>
              <div className="br-counts">
                {KINDS.map(({ kind, icon: Icon }) => (
                  <span key={kind} className={count(b, kind) ? 'on' : ''} title={BRAND_ASSET_LABEL[kind]}>
                    <Icon size={13} /> {count(b, kind)}
                  </span>
                ))}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}

function AssetCard({ a, onOpen, onRemove }: { a: BrandAsset; onOpen: () => void; onRemove?: () => void }) {
  const url = useBlobUrl(isImg(a) ? a.fileId : undefined);
  const download = async () => {
    const blob = await getBlob(a.fileId).catch(() => undefined);
    if (blob) await saveBlob(blob, a.name);
    else toast('Fichier introuvable');
  };
  return (
    <div className="br-file">
      <button type="button" className="br-thumb" onClick={isImg(a) ? onOpen : download} aria-label={isImg(a) ? `Voir ${a.name}` : `Télécharger ${a.name}`}>
        {url ? <img src={url} alt={a.name} /> : <FileText size={30} />}
        {!isImg(a) && <span className="br-ext">{a.name.split('.').pop()?.toUpperCase().slice(0, 5)}</span>}
      </button>
      <div className="br-file-info">
        <b title={a.name}>{a.name}</b>
        <small>
          {fsize(a.size)} · {a.uploadedBy} · {fdate(a.uploadedAt.slice(0, 10))}
        </small>
      </div>
      <div className="br-file-act">
        <button type="button" className="icon-btn" onClick={download} aria-label={`Télécharger ${a.name}`} title="Télécharger">
          <Download size={15} />
        </button>
        {onRemove && (
          <button type="button" className="icon-btn" onClick={onRemove} aria-label={`Retirer ${a.name}`} title="Retirer">
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

function Section({ brand, kind, icon: Icon, hint, accept, canEdit }: { brand: Brand; kind: BrandAssetKind; icon: typeof Palette; hint: string; accept?: string; canEdit: boolean }) {
  const { dispatch } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const files = (brand.assets ?? []).filter((a) => a.kind === kind);
  const images = files.filter(isImg);
  const upload = async (list: File[]) => {
    const ok = list.filter((f) => f.size <= MAX && (kind !== 'produit' || f.type.startsWith('image/')));
    if (ok.length < list.length) toast(kind === 'produit' ? 'Images seulement, 50 Mo maximum par fichier' : '50 Mo maximum par fichier');
    if (!ok.length) return;
    setBusy(true);
    try {
      const out = [];
      for (const [i, f] of ok.entries()) {
        const fileId = newFileId(`brands/${brand.id}/${kind}`, f.name.replace(/[^\w.-]+/g, '_'), i);
        await putBlob(fileId, f);
        out.push({ fileId, name: f.name, size: f.size, type: f.type || 'application/octet-stream' });
      }
      dispatch({ type: 'addBrandAssets', brandId: brand.id, kind, files: out });
      toast(`${out.length} fichier(s) ajouté(s) · ${BRAND_ASSET_LABEL[kind]} ${brand.name}`);
    } catch {
      toast('Dépôt impossible : réessayez');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className={`card br-section ${over ? 'over' : ''}`}
      aria-label={BRAND_ASSET_LABEL[kind]}
      onDragOver={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setOver(false);
        upload([...e.dataTransfer.files]);
      }}
    >
      <header className="br-sec-head">
        <span className="br-sec-ico">
          <Icon size={18} />
        </span>
        <div className="grow">
          <h2>
            {BRAND_ASSET_LABEL[kind]} <small>{files.length}</small>
          </h2>
          <span className="muted small">{hint}</span>
        </div>
        {canEdit && (
          <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}>
            <Upload size={16} /> {busy ? 'Dépôt…' : 'Déposer'}
          </button>
        )}
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={accept}
          aria-label={`Déposer ${BRAND_ASSET_LABEL[kind]} ${brand.name}`}
          onChange={(e) => (upload([...(e.target.files ?? [])]), (e.target.value = ''))}
        />
      </header>
      {files.length === 0 ? (
        <div className="br-empty">{canEdit ? 'Glissez-déposez vos fichiers ici, ou « Déposer ».' : 'Aucun fichier pour le moment.'}</div>
      ) : (
        <div className="br-files">
          {files.map((a) => (
            <AssetCard
              key={a.fileId}
              a={a}
              onOpen={() => setZoom(images.indexOf(a))}
              onRemove={
                canEdit
                  ? () => {
                      // 1er clic : confirmation ; 2e clic : retrait
                      if (armed !== a.fileId) {
                        setArmed(a.fileId);
                        toast(`Cliquez à nouveau sur la corbeille pour retirer ${a.name}`);
                        return;
                      }
                      dispatch({ type: 'removeBrandAsset', brandId: brand.id, fileId: a.fileId });
                      setArmed(null);
                      toast(`${a.name} retiré`);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}
      {over && <div className="br-over">Déposer dans « {BRAND_ASSET_LABEL[kind]} »</div>}
      {zoom !== null && zoom >= 0 && (
        <PhotoLightbox
          photos={images.map((x) => ({ fileId: x.fileId, mime: x.type }))}
          index={zoom}
          alt={`${brand.name} · ${BRAND_ASSET_LABEL[kind]}`}
          onIndex={setZoom}
          onClose={() => setZoom(null)}
        />
      )}
    </section>
  );
}

/** Espace d'une marque : charte graphique, images produit, packs ; produits de la marque */
export function BrandDetail() {
  const { id = '' } = useParams();
  const { state } = useStore();
  const navigate = useNavigate();
  const brand = state.brands.find((b) => b.id === id);
  if (!brand) return <div className="card empty">Marque introuvable.</div>;
  const canEdit = canBrandAssets(currentUser(state));
  const products = state.products.filter((p) => p.brandId === brand.id).length;
  return (
    <>
      <div className="page-head">
        <button className="btn" onClick={() => navigate('/marques')}>
          <ChevronLeft size={16} /> Marques
        </button>
        <h1 className="br-title" aria-label={`Marque ${brand.name}`}>
          <BrandLogo brand={brand} size={24} />
        </h1>
        <span className="page-sub">
          {products} produit(s) · {(brand.assets ?? []).length} fichier(s) — glissez-déposez vos fichiers dans la bonne rubrique
        </span>
      </div>
      <div className="br-sections">
        {KINDS.map((k) => (
          <Section key={k.kind} brand={brand} {...k} canEdit={canEdit} />
        ))}
        <BrandPromptCard key={brand.id} brand={brand} />
      </div>
    </>
  );
}
