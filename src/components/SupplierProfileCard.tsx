// Conditions & usine du fournisseur : incoterm + port de chargement, audits de l'usine (social, ISO 9001, dernier audit JONAS).
// Une seule fois pour tous ses produits ; rempli par le fournisseur (portail) ou par JONAS (fiche fournisseur).
import { useState } from 'react';
import { Factory, Save } from 'lucide-react';
import type { Supplier } from '../data/types';
import { currentUser, useAuth, useStore } from '../data/store';
import { isSupplier } from '../data/permissions';
/** Incoterms des offres (DDU : ancien nom de DAP, encore utilisé par les fournisseurs européens) */
const INCOTERMS = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DDU', 'DPU', 'DDP'];
import { toast } from './ui-shared';
import { useT } from '../i18n';

export default function SupplierProfileCard({ supplier }: { supplier: Supplier }) {
  const { state, dispatch } = useStore();
  // Dernier audit de l'usine par JONAS : renseigné par JONAS seulement
  const sup = isSupplier(currentUser(state));
  const auth = useAuth();
  const { t } = useT();
  const [incoterm, setIncoterm] = useState(supplier.incoterm ?? 'FOB');
  const [port, setPort] = useState(supplier.port ?? '');
  const [social, setSocial] = useState(supplier.audit?.social ?? '');
  const [iso, setIso] = useState<boolean | undefined>(supplier.audit?.iso9001);
  const [lastJonas, setLastJonas] = useState(supplier.audit?.lastJonas ?? '');
  const action = {
    type: 'setSupplierProfile' as const,
    supplierId: supplier.id,
    incoterm,
    port,
    audit: { social: social.trim() || undefined, iso9001: iso, lastJonas: lastJonas || undefined },
  };
  const can = auth.allowed(action);
  const dirty =
    incoterm !== (supplier.incoterm ?? 'FOB') ||
    port !== (supplier.port ?? '') ||
    social !== (supplier.audit?.social ?? '') ||
    iso !== supplier.audit?.iso9001 ||
    lastJonas !== (supplier.audit?.lastJonas ?? '');
  const id = (k: string) => `sp-${supplier.id}-${k}`;
  return (
    <section className="card pad mt sp-card" aria-label={t('spf.title')}>
      <div className="card-title">
        <Factory size={18} className="green" /> {t('spf.title')}
      </div>
      <div className="sp-grid">
        <label htmlFor={id('inc')}>{t('spf.incoterm')}</label>
        <select id={id('inc')} className="mx-input" value={incoterm} disabled={!can} onChange={(e) => setIncoterm(e.target.value)}>
          {INCOTERMS.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <label htmlFor={id('port')}>{t('spf.port')}</label>
        <input id={id('port')} className="mx-input" value={port} disabled={!can} onChange={(e) => setPort(e.target.value)} />
        <label htmlFor={id('soc')}>{t('spf.social')}</label>
        <input id={id('soc')} className="mx-input" value={social} disabled={!can} onChange={(e) => setSocial(e.target.value)} />
        <span id={id('iso')}>{t('spf.iso')}</span>
        <div className="mx-yn" role="radiogroup" aria-labelledby={id('iso')}>
          {[true, false].map((b) => (
            <button key={String(b)} type="button" role="radio" aria-checked={iso === b} className={iso === b ? 'on' : ''} disabled={!can} onClick={() => setIso(iso === b ? undefined : b)}>
              {b ? t('spf.yes') : t('spf.no')}
            </button>
          ))}
        </div>
        <label htmlFor={id('last')}>{t('spf.lastJonas')}</label>
        <input id={id('last')} type="date" className="mx-input" value={lastJonas} disabled={!can || sup} onChange={(e) => setLastJonas(e.target.value)} />
      </div>
      {can && (
        <div className="mx-form-f">
          <span className="grow" />
          <button
            type="button"
            className="btn sm primary"
            disabled={!dirty}
            onClick={() => {
              dispatch(action);
              toast(t('spf.saved'));
            }}
          >
            <Save size={14} /> {t('spf.save')}
          </button>
        </div>
      )}
    </section>
  );
}
