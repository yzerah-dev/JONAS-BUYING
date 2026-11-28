import { useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import { canBrandAssets, canEditProduct, currentUser, useStore } from '../data/store';
import type { Brand } from '../data/types';
import { DEFAULT_PROMPTS, PROMPT_FIELDS, PROMPT_LABEL, promptsFor, type PromptKind } from '../lib/visualPrompts';
import { toast } from './ui-shared';

const KINDS: PromptKind[] = ['blanc', 'ambiance', 'mockup'];

function PromptField({ kind, value, onSave, disabled }: { kind: PromptKind; value: string; onSave: (text: string) => void; disabled: boolean }) {
  const [text, setText] = useState(value || DEFAULT_PROMPTS[kind]);
  const custom = !!value && value !== DEFAULT_PROMPTS[kind];
  return (
    <div className="vp-field">
      <div className="vp-head">
        <b>{PROMPT_LABEL[kind]}</b>
        <span className={`pill ${custom ? 'green' : 'grey'}`}>{custom ? 'Consigne personnalisée' : 'Texte par défaut'}</span>
        <span className="grow" />
        {custom && !disabled && (
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => {
              setText(DEFAULT_PROMPTS[kind]);
              onSave('');
            }}
          >
            <RotateCcw size={13} /> Texte par défaut
          </button>
        )}
      </div>
      <textarea
        className="input vp-text"
        aria-label={`Consigne ChatGPT ${PROMPT_LABEL[kind]}`}
        value={text}
        disabled={disabled}
        rows={4}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const t = text.trim();
          const next = t === DEFAULT_PROMPTS[kind] ? '' : t;
          if (next !== (value || '')) {
            onSave(next);
            toast(`Consigne « ${PROMPT_LABEL[kind]} » enregistrée`);
          }
        }}
      />
    </div>
  );
}

/** Paramètres : consignes ChatGPT des trois visuels automatiques, rédigées à l'avance, avec un aperçu sur un produit */
export function VisualPromptsCard() {
  const { state, dispatch } = useStore();
  const canEdit = canEditProduct(currentUser(state));
  const sample = state.products.find((p) => p.photo && state.brands.some((b) => b.id === p.brandId)) ?? state.products[0];
  const preview = sample
    ? promptsFor(
        sample,
        state.settings,
        state.brands.find((b) => b.id === sample.brandId),
      )
    : undefined;
  const [show, setShow] = useState<PromptKind | null>(null);
  return (
    <div className="card pad mb" aria-label="Visuels automatiques">
      <div className="card-title">
        <Sparkles size={18} className="green" /> Visuels automatiques — consignes ChatGPT
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Consignes envoyées au générateur d’images de ChatGPT pour chaque nouvelle photo produit. Champs remplacés automatiquement :{' '}
        {PROMPT_FIELDS.map((f, i) => (
          <span key={f.field}>
            {i > 0 && ', '}
            <code>{f.field}</code> ({f.label})
          </span>
        ))}
        . La consigne de ne jamais modifier le produit (forme, couleurs, logo, textes) est toujours ajoutée. Pour le mockup, la charte de la marque est jointe, et la consigne propre à la marque
        (espace Marques) est ajoutée à la fin.
      </p>
      <div className="vp-list">
        {KINDS.map((k) => (
          <div key={k}>
            <PromptField kind={k} value={state.settings.visualPrompts?.[k] ?? ''} disabled={!canEdit} onSave={(text) => dispatch({ type: 'setVisualPrompt', kind: k, text })} />
            {preview && (
              <button type="button" className="vp-preview-btn" onClick={() => setShow(show === k ? null : k)}>
                {show === k ? 'Masquer l’aperçu' : `Aperçu pour ${sample!.ref} · ${sample!.name}`}
              </button>
            )}
            {preview && show === k && <pre className="vp-preview">{preview[k]}</pre>}
          </div>
        ))}
      </div>
      {!canEdit && <p className="xs muted">Modifiable par les acheteurs, la Direction et le Pilote.</p>}
    </div>
  );
}

/** Espace marque : consigne ChatGPT propre à la marque, ajoutée au mockup */
export function BrandPromptCard({ brand }: { brand: Brand }) {
  const { state, dispatch } = useStore();
  const canEdit = canBrandAssets(currentUser(state));
  const [text, setText] = useState(brand.mockupPrompt ?? '');
  return (
    <section className="card br-section" aria-label="Consigne ChatGPT de la marque">
      <header className="br-sec-head">
        <span className="br-sec-ico">
          <Sparkles size={18} />
        </span>
        <div className="grow">
          <h2>Consigne ChatGPT de la marque</h2>
          <span className="muted small">Ajoutée à la consigne du mockup (Paramètres) pour les produits {brand.name} : ton, éléments obligatoires, mentions, ce qu’il faut éviter…</span>
        </div>
      </header>
      <textarea
        className="input vp-text"
        aria-label={`Consigne ChatGPT ${brand.name}`}
        placeholder={`ex. Toujours le logo ${brand.name} en haut, fond rose poudré, typographie script fine, pas de photos de personnes.`}
        rows={3}
        disabled={!canEdit}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text.trim() !== (brand.mockupPrompt ?? '')) {
            dispatch({ type: 'setBrandPrompt', brandId: brand.id, text });
            toast(`Consigne ${brand.name} enregistrée`);
          }
        }}
      />
    </section>
  );
}
