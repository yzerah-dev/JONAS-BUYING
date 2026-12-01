import { useState } from 'react';
import { CalendarCheck, Save, Ship } from 'lucide-react';
import { CONTAINER_CLIENTS, currentUser, useAuth, useStore, type ContainerInfo } from '../data/store';
import { isSupplier } from '../data/permissions';
import { FORWARDERS, type Container, type Forwarder } from '../data/types';
import { fdate } from '../lib/format';
import { ContainerPapers } from './ContainerDoc';
import { toast } from './ui-shared';

/**
 * Infos d'un conteneur, sur la proforma : références (fournisseur, JONAS / client), client destinataire,
 * ports de chargement et de destination, date de chargement, transitaire, n° de conteneur et plomb,
 * BL / Packing List / Invoice, et demande de booking.
 */
export default function ContainerLogistics({ c }: { c: Container }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const supplierSide = isSupplier(currentUser(state));
  const [info, setInfo] = useState<Required<ContainerInfo>>({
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
  const canDate = auth.allowed({ type: 'proposeLoadingDate', containerId: c.id, date: '2030-01-01' }) && c.status === 'a_booker';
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
  const save = () => {
    const patch = Object.fromEntries(changed.map((k) => [k, info[k].trim()])) as ContainerInfo;
    dispatch({ type: 'setContainerInfo', containerId: c.id, info: patch });
    toast(`Conteneur ${c.number ?? c.id} mis à jour`);
  };

  return (
    <section className="cl" aria-label={`Infos conteneur ${c.id}`}>
      <div className="cl-grid">
        {field('supplierRef', 'Réf. conteneur fournisseur', 'Ex. NHS-2655-01')}
        {field('clientRef', 'Réf. JONAS / client', 'Ex. JONAS-S50-01')}
        {field('client', 'Client destinataire', 'JONAS, RAVATE, MAA…', `cl-clients-${c.id}`)}
        {field('portFrom', 'Port de chargement', 'Ex. Ningbo')}
        {field('portTo', 'Port de destination', 'Ex. Le Havre')}
        <datalist id={`cl-clients-${c.id}`}>
          {CONTAINER_CLIENTS.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      </div>
      {canInfo && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn sm primary" disabled={!changed.length} onClick={save}>
            <Save size={14} /> Enregistrer
          </button>
        </div>
      )}

      <div className="cl-grid">
        <label className="cl-field cl-wide">
          <span>
            Date de chargement
            {c.loading && (
              <em className={c.loading.status === 'validated' ? 'green' : 'orange'}>
                {' '}
                · {c.loading.status === 'validated' ? `validée (${fdate(c.loading.date)})` : `proposée au fournisseur (${fdate(c.loading.date)})`}
              </em>
            )}
          </span>
          <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <input className="input" type="date" value={date} disabled={!canDate} aria-label={`Date de chargement ${c.id}`} onChange={(e) => setDate(e.target.value)} />
            {canDate && (
              <button
                type="button"
                className="btn sm"
                disabled={!date || date === c.loading?.date}
                onClick={() => {
                  dispatch({ type: 'proposeLoadingDate', containerId: c.id, date });
                  toast(`Date de chargement ${fdate(date)} proposée au fournisseur`);
                }}
              >
                <CalendarCheck size={14} /> Proposer
              </button>
            )}
          </div>
        </label>
        <label className="cl-field">
          <span>Transitaire</span>
          <select
            className="input"
            value={c.forwarder ?? ''}
            disabled={!canFwd}
            aria-label={`Transitaire ${c.id}`}
            onChange={(e) => {
              dispatch({ type: 'setForwarder', containerId: c.id, forwarder: e.target.value as Forwarder });
              toast(`Transitaire : ${e.target.value}`);
            }}
          >
            {!c.forwarder && <option value="">À définir</option>}
            {FORWARDERS.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      </div>

      {/* N° de conteneur, plomb, BL / Packing List / Invoice */}
      <ContainerPapers c={c} key={c.id} />

      {!supplierSide && (
        <div className="cl-booking">
          <Ship size={16} />
          <span className="grow small">
            {c.status === 'a_booker'
              ? c.loading?.status === 'validated'
                ? 'Date de chargement validée : le booking peut être demandé au transitaire.'
                : 'Booking possible une fois la date de chargement validée par le fournisseur.'
              : c.status === 'booking_demande'
                ? `Booking demandé${c.booking?.requestedAt ? ` le ${fdate(c.booking.requestedAt.slice(0, 10))}` : ''} à ${c.forwarder ?? 'transitaire'} : en attente de confirmation.`
                : `Booké${c.bookingNo ? ` · n° ${c.bookingNo}` : ''}${c.booking?.vessel ? ` · ${c.booking.vessel}` : ''}.`}
          </span>
          {c.status === 'a_booker' && (
            <button
              type="button"
              className="btn sm primary"
              disabled={!canBook}
              title={canBook ? undefined : 'Il faut une date de chargement validée par le fournisseur'}
              onClick={() => {
                dispatch({ type: 'requestBooking', containerId: c.id, forwarder: c.forwarder, etdWanted: c.loading?.date });
                toast(`Demande de booking envoyée à ${c.forwarder ?? 'Logfret'}`);
              }}
            >
              <Ship size={14} /> Demander le booking
            </button>
          )}
        </div>
      )}
    </section>
  );
}
