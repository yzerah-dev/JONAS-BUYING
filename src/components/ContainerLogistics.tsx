import { useState } from 'react';
import { CalendarCheck, Save, Ship } from 'lucide-react';
import { usePricesHidden } from '../data/usePricesHidden';
import { CONTAINER_CLIENTS, currentUser, portOptions, useAuth, useStore, type ContainerInfo } from '../data/store';
import { isSupplier } from '../data/permissions';
import { FOB_SALE, FORWARDERS, FORWARDER_OPTIONS, type Container, type Forwarder } from '../data/types';
import FobSale from './FobSale';
import { useT } from '../i18n';
import { ContainerPapers } from './ContainerDoc';
import { toast } from './ui-shared';

/**
 * Infos d'un conteneur, sur la proforma : références (fournisseur, JONAS / client), client destinataire,
 * ports de chargement et de destination, date de chargement, transitaire, n° de conteneur et plomb,
 * BL / Packing List / Invoice, et demande de booking.
 */
export default function ContainerLogistics({ c }: { c: Container }) {
  const { state, dispatch } = useStore();
  // Client, sa référence et nom donné par JONAS : réservés aux personnes qui ont accès à la Finance
  const noClient = usePricesHidden();
  const auth = useAuth();
  // Langue du portail fournisseur (FR / EN / 中文) ; français côté JONAS
  const { t, fmt } = useT();
  const fdate = fmt.fdate;
  const supplierSide = isSupplier(currentUser(state));
  const [info, setInfo] = useState<Required<ContainerInfo>>({
    label: c.label ?? '',
    supplierRef: c.supplierRef ?? '',
    clientRef: c.clientRef ?? '',
    client: c.client ?? '',
    portFrom: c.portFrom ?? '',
    portTo: c.portTo ?? '',
  });
  const [date, setDate] = useState(c.loading?.date ?? c.etdPlanned ?? '');
  const canInfo = auth.allowed({ type: 'setContainerInfo', containerId: c.id, info: supplierSide ? { supplierRef: 'x' } : { client: 'x' } });
  const editable = (k: keyof ContainerInfo) => canInfo && (!supplierSide || k === 'supplierRef');
  const changed = (Object.keys(info) as (keyof ContainerInfo)[]).filter((k) => editable(k) && info[k].trim() !== ((c[k] as string | undefined) ?? ''));
  const canDate = auth.allowed({ type: 'setLoadingDate', containerId: c.id, date: '2030-01-01' });
  const canFwd = auth.allowed({ type: 'setForwarder', containerId: c.id, forwarder: FORWARDERS[0] }) && c.status !== 'arrive';
  const canBook = auth.allowed({ type: 'requestBooking', containerId: c.id });
  const field = (k: keyof ContainerInfo, label: string, placeholder: string, list?: string) => (
    <label className="cl-field">
      <span>{label}</span>
      <input
        className="input"
        value={info[k]}
        placeholder={placeholder}
        list={list}
        disabled={!editable(k)}
        aria-label={`${label} ${c.id}`}
        onChange={(e) => setInfo({ ...info, [k]: e.target.value })}
      />
    </label>
  );
  // Ports : listes déroulantes (on choisit, pas de saisie libre)
  const portField = (k: 'portFrom' | 'portTo', label: string) => {
    const opts = portOptions(state, k === 'portFrom' ? 'from' : 'to');
    const v = info[k];
    return (
      <label className="cl-field">
        <span>{label}</span>
        <select className="input" value={v} disabled={!editable(k)} aria-label={`${label} ${c.id}`} onChange={(e) => setInfo({ ...info, [k]: e.target.value })}>
          <option value="">— Choisir —</option>
          {[...opts, ...(v && !opts.includes(v) ? [v] : [])].map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
    );
  };
  const save = () => {
    const patch = Object.fromEntries(changed.map((k) => [k, info[k].trim()])) as ContainerInfo;
    dispatch({ type: 'setContainerInfo', containerId: c.id, info: patch });
    toast(t('cl.saved', { id: c.number ?? c.id }));
  };

  return (
    <section className="cl" aria-label={`${t('cl.title')} ${c.id}`}>
      <div className="cl-grid">
        {!noClient && field('label', t('cl.label'), t('cl.labelPh'))}
        {field('supplierRef', t('cl.supplierRef'), t('cl.supplierRefPh'))}
        {!noClient && field('clientRef', t('cl.clientRef'), t('cl.clientRefPh'))}
        {!noClient && field('client', t('cl.client'), 'JONAS, RAVATE, MAA…', `cl-clients-${c.id}`)}
        {portField('portFrom', t('cl.portFrom'))}
        {portField('portTo', t('cl.portTo'))}
        <datalist id={`cl-clients-${c.id}`}>
          {CONTAINER_CLIENTS.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      </div>
      {canInfo && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn sm primary" disabled={!changed.length} onClick={save}>
            <Save size={14} /> {t('cl.save')}
          </button>
        </div>
      )}

      <div className="cl-grid">
        <label className="cl-field cl-wide">
          <span>
            {t('cl.loadingDate')}
            {c.loading && (
              <em className={c.loading.status === 'validated' ? 'green' : 'orange'}>
                {' '}
                ·{' '}
                {c.loading.status === 'validated'
                  ? t('cl.dateValidated', { date: fdate(c.loading.date) })
                  : c.loading.status === 'supplier'
                    ? t('cl.dateSupplier', { date: fdate(c.loading.date) })
                    : t('cl.dateProposed', { date: fdate(c.loading.date) })}
              </em>
            )}
          </span>
          <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <input className="input" type="date" value={date} disabled={!canDate} aria-label={`${t('cl.loadingDate')} ${c.id}`} onChange={(e) => setDate(e.target.value)} />
            {canDate && (
              <button
                type="button"
                className="btn sm"
                disabled={!date || date === c.loading?.date}
                onClick={() => {
                  dispatch({ type: 'setLoadingDate', containerId: c.id, date });
                  toast(`Date de chargement enregistrée : ${fdate(date)}`);
                }}
              >
                <CalendarCheck size={14} /> Enregistrer la date
              </button>
            )}
          </div>
        </label>
        <label className="cl-field">
          <span>{t('cl.forwarder')}</span>
          <select
            className="input"
            value={c.forwarder ?? ''}
            disabled={!canFwd}
            aria-label={`${t('cl.forwarder')} ${c.id}`}
            onChange={(e) => {
              dispatch({ type: 'setForwarder', containerId: c.id, forwarder: e.target.value as Forwarder });
              toast(`${t('cl.forwarder')} : ${e.target.value}`);
            }}
          >
            {!c.forwarder && <option value="">{t('cl.toDefine')}</option>}
            {FORWARDER_OPTIONS.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      </div>

      {/* N° de conteneur, plomb, BL / Packing List / Invoice */}
      <ContainerPapers c={c} key={c.id} />
      <FobSale c={c} />

      {!supplierSide && c.forwarder !== FOB_SALE && (
        <div className="cl-booking">
          <Ship size={16} />
          <span className="grow small">
            {c.status === 'a_booker'
              ? c.loading?.status === 'validated'
                ? t('cl.bookReady')
                : t('cl.bookWait')
              : c.status === 'booking_demande'
                ? t('cl.bookAsked', { date: c.booking?.requestedAt ? fdate(c.booking.requestedAt.slice(0, 10)) : '—', fwd: c.forwarder ?? '—' })
                : `${t('cl.booked')}${c.bookingNo ? ` · n° ${c.bookingNo}` : ''}${c.booking?.vessel ? ` · ${c.booking.vessel}` : ''}`}
          </span>
          {c.status === 'a_booker' && (
            <button
              type="button"
              className="btn sm primary"
              disabled={!canBook}
              title={canBook ? undefined : t('cl.bookWait')}
              onClick={() => {
                dispatch({ type: 'requestBooking', containerId: c.id, forwarder: c.forwarder, etdWanted: c.loading?.date });
                toast(t('cl.bookToast', { fwd: c.forwarder ?? 'Logfret' }));
              }}
            >
              <Ship size={14} /> {t('cl.book')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
