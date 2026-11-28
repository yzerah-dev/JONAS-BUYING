import { useState } from 'react';
import { Loader2, Megaphone, Send, Sparkles, Target, TrendingUp, XCircle } from 'lucide-react';
import { brandOf, currentUser, useAuth, useStore } from '../data/store';
import type { Product } from '../data/types';
import { marketingAdvice } from '../lib/marketingAdvice';
import { fstamp } from '../lib/format';
import { BrandLogo } from './ui';
import PhotoLightbox from './PhotoLightbox';
import { useBlobUrl } from '../lib/blobUrl';
import { getBlob } from '../lib/files';
import type { ProductPhoto } from '../data/types';
import { toast } from './ui-shared';

function ColorImage({ photo, hex, name, onOpen }: { photo?: ProductPhoto; hex: string; name: string; onOpen: () => void }) {
  const url = useBlobUrl(photo?.fileId);
  return url ? (
    <button type="button" className="mk-img" onClick={onOpen} aria-label={`Voir le produit en ${name}`}>
      <img src={url} alt={`Produit en ${name}`} />
    </button>
  ) : (
    <span className="mk-swatch" style={{ background: hex }} />
  );
}

/** Directeur marketing de la marque (Claude) : coloris conseillés, répartition, assortiment par carton */
export default function MarketingCard({ p }: { p: Product }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const brand = brandOf(state.brands, p.brandId);
  const a = p.marketing;
  const can = auth.allowed({
    type: 'setMarketingAdvice',
    productId: p.id,
    advice: { at: '', by: '', brand: '', withPhoto: false, summary: '', target: '', colorways: [], assortment: '', trends: [], avoid: [] },
  });
  const canSend = auth.allowed({ type: 'sendProductMessage', productId: p.id, message: { id: 'x', at: '', by: '', side: 'jonas', text: 'x' } });
  const run = async () => {
    setBusy(true);
    try {
      const r = await marketingAdvice(state, p);
      if (r === 'not_configured') return toast('Conseil marketing pas encore activé : la clé Claude (ANTHROPIC_API_KEY) doit être ajoutée dans Vercel.');
      if (typeof r === 'string') return toast('Conseil impossible pour le moment : réessayez dans un instant.');
      dispatch({ type: 'setMarketingAdvice', productId: p.id, advice: { ...r.body, brand: brand.name, withPhoto: r.withPhoto, at: new Date().toISOString(), by: currentUser(state).name } });
      toast(`Conseil du directeur marketing ${brand.name} prêt pour ${p.ref}`);
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (!a) return;
    // Images de chaque coloris jointes au message
    const files = (
      await Promise.all(
        a.colorways.map(async (c) => {
          if (!c.image) return null;
          const b = await getBlob(c.image.fileId).catch(() => undefined);
          return b ? { fileId: c.image.fileId, name: `${p.ref}-${c.name.replace(/[^\w-]+/g, '-')}.jpg`, size: b.size, type: c.image.mime } : null;
        }),
      )
    ).filter((x): x is NonNullable<typeof x> => !!x);
    const lines = a.colorways.map((c) => `- ${c.name} : ${c.perCarton} pcs / carton (${c.share} %)`);
    const text = `Assortiment pour ${p.ref} · ${p.name} (carton de ${p.pcb} pcs) :\n${lines.join('\n')}${a.assortment ? `\n${a.assortment}` : ''}\nMerci de confirmer les coloris et de nous envoyer les références couleur (Pantone) et une photo de chaque coloris.`;
    const at = new Date().toISOString();
    dispatch({
      type: 'sendProductMessage',
      productId: p.id,
      message: { id: `m-${Date.now().toString(36)}`, at, by: currentUser(state).name, side: 'jonas', text, ...(files.length ? { files } : {}) },
    });
    toast('Assortiment envoyé au fournisseur dans la discussion du produit');
  };
  const total = a?.colorways.reduce((t, c) => t + c.perCarton, 0) ?? 0;
  const withImages = (a?.colorways ?? []).filter((c) => c.image);
  return (
    <div className="card pad mk">
      <div className="mk-head">
        <span className="mk-avatar">
          <Megaphone size={20} />
        </span>
        <div className="grow">
          <b>Directeur marketing · {brand.name}</b>
          <div className="small muted">Conseil coloris et assortiment, d’après la photo, la fiche et la charte de la marque (espace Marques).</div>
        </div>
        <BrandLogo brand={brand} size={12} />
        {can && (
          <button type="button" className={`btn ${a ? '' : 'primary'}`} disabled={busy} onClick={run}>
            {busy ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} {a ? 'Nouveau conseil' : 'Demander conseil'}
          </button>
        )}
      </div>
      {!a && !busy && (
        <div className="mk-empty">Pas encore de conseil pour ce produit. « Demander conseil » : le directeur marketing propose les coloris à commander et leur répartition par carton.</div>
      )}
      {busy && !a && <div className="mk-empty">Le directeur marketing étudie le produit et la charte de la marque…</div>}
      {a && (
        <>
          <p className="mk-summary">{a.summary}</p>
          <div className="mk-target">
            <Target size={15} /> {a.target}
          </div>
          <div className="mk-bar" role="img" aria-label={`Répartition : ${a.colorways.map((c) => `${c.name} ${c.share} %`).join(', ')}`}>
            {a.colorways.map((c, k) => (
              <span key={`${c.name}-${k}`} style={{ flex: Math.max(1, c.share), background: c.hex }} title={`${c.name} · ${c.share} %`} />
            ))}
          </div>
          <div className="mk-colors">
            {a.colorways.map((c, k) => (
              <div key={`${c.name}-${k}`} className="mk-color">
                <ColorImage photo={c.image} hex={c.hex} name={c.name} onOpen={() => setZoom(withImages.indexOf(c))} />
                {c.image && <span className="mk-dot" style={{ background: c.hex }} />}
                <div className="grow">
                  <div className="mk-cname">
                    <b>{c.name}</b> <small className="muted">{c.hex.toUpperCase()}</small>
                  </div>
                  <small className="muted">{c.why}</small>
                </div>
                <div className="mk-num">
                  <b>{c.share} %</b>
                  <small>{c.perCarton} pcs / ctn</small>
                </div>
              </div>
            ))}
          </div>
          {(a.images === 'pending' || a.images === 'running') && <div className="mk-status">Création automatique de l’image du produit dans chaque coloris…</div>}
          {a.images === 'failed' && <div className="mk-status failed">Images des coloris non créées (service d’images indisponible).</div>}
          {a.images === 'done' && a.imagesDemo && <div className="mk-status done">Images des coloris : aperçu démo (recoloration simple). Le vrai rendu vient de ChatGPT.</div>}
          <div className="mk-assort">
            <b>
              Assortiment · carton de {p.pcb} pcs {total === p.pcb ? '' : `(${total} réparties)`}
            </b>
            <span>{a.assortment}</span>
          </div>
          <div className="mk-lists">
            {a.trends.length > 0 && (
              <div>
                <b>
                  <TrendingUp size={14} /> Tendances
                </b>
                <ul>
                  {a.trends.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {a.avoid.length > 0 && (
              <div>
                <b>
                  <XCircle size={14} /> À éviter
                </b>
                <ul>
                  {a.avoid.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {zoom !== null && zoom >= 0 && (
            <PhotoLightbox photos={withImages.map((c) => c.image!)} index={zoom} alt={`${p.ref} · ${withImages[zoom]?.name ?? ''}`} onIndex={setZoom} onClose={() => setZoom(null)} />
          )}
          <div className="mk-foot">
            <small className="muted">
              Conseil du {fstamp(a.at)} · demandé par {a.by}
              {a.withPhoto ? ' · avec la photo' : ' · d’après la fiche'}
            </small>
            <span className="grow" />
            {canSend && (
              <button type="button" className="btn sm" onClick={send}>
                <Send size={14} /> Envoyer l’assortiment au fournisseur{withImages.length ? ` (+ ${withImages.length} image(s))` : ''}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
