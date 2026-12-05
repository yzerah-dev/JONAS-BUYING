import { MonitorSmartphone } from 'lucide-react';
import type { Product } from '../data/types';
import { ValidationCircuit } from '../components/ui';
import { useT } from '../i18n';
import PackDecision, { LastPackRejection } from './PackDecision';
import SupplierPackRounds from './SupplierPackRounds';
import { awaitsSupplier } from './usePortal';

/** Portail fournisseur : le display du produit (même circuit que le pack : die cut, fichier JONAS, validation) */
export default function SupplierDisplay({ product: p, compact }: { product: Product; compact?: boolean }) {
  const { t, td } = useT();
  const d = p.display;
  if (!d) return null;
  return (
    <section className={`sr-display ${awaitsSupplier(p, 'display') ? 'pp-await' : ''}`} aria-label={t('disp.title')}>
      <div className="sr-display-h">
        <MonitorSmartphone size={18} />
        <b>{t('disp.title')}</b>
        <span className="small muted">{t('disp.info', { type: td(d.type), n: d.qty ?? '—', pcs: d.pcsPerDisplay ?? '—' })}</span>
      </div>
      {d.note && <div className="small muted">{d.note}</div>}
      <SupplierPackRounds product={p} compact={compact} target="display" />
      <div className="sr-valid">
        <ValidationCircuit product={p} target="display" />
        <LastPackRejection product={p} target="display" />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <PackDecision product={p} target="display" />
        </div>
      </div>
    </section>
  );
}
