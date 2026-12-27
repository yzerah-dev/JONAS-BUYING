import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  ClipboardList,
  FileClock,
  FileUp,
  Handshake,
  ListChecks,
  MessageSquare,
  Palette,
  Scissors,
  ShieldCheck,
  Ship,
  Split,
  Tag,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import SupplierProfileCard from '../components/SupplierProfileCard';
import { ProductThumb, SupplierLogo } from '../components/ui';
import { cur0, curSumLabel, type CurSum } from '../lib/curr';
import { diffDays, TODAY } from '../lib/format';
import { useT } from '../i18n';
import type { Key } from '../i18n/dict';
import type { ActionKind } from './supplierActions';
import { supplierDashboard, SUP_TILES, type OrderWait, type SupCtnRow, type SupTile } from './supplierDashboard';
import { usePortal } from './usePortal';

const TILE_ICON: Record<SupTile, LucideIcon> = { orders: FileClock, products: ClipboardList, toBook: CalendarClock, atSea: Ship, plan: Boxes };
const OTHER_ICON: Partial<Record<ActionKind, LucideIcon>> = {
  late: AlertTriangle,
  docs: FileUp,
  pack: Palette,
  dieCut: Scissors,
  compliance: ShieldCheck,
  message: MessageSquare,
  rfq: Tag,
  offer: Handshake,
  booking: Truck,
  bookingProposal: Ship,
  split: Split,
};
const WAIT_TONE: Record<OrderWait, string> = { toUpload: 'orange', toSign: 'violet', amendment: 'orange', changeAsked: 'blue' };
const hasValue = (m: CurSum) => Object.values(m).some((v) => Math.abs(v) >= 0.5);

/**
 * Accueil du portail fournisseur : un tableau de bord simple à icônes. Chaque chiffre est valorisé (valeur des marchandises,
 * dans la devise des commandes) ; un clic affiche sa liste en dessous. Les autres demandes sont des raccourcis ;
 * la liste complète des demandes reste sur « Toutes les demandes ».
 */
export default function SupplierDashboard() {
  const { state, supplier, user, actions } = usePortal();
  const { t, fmt } = useT();
  const { fdate, num, dec, weekLabel } = fmt;
  const d = useMemo(() => supplierDashboard(state, supplier!.id, actions), [state, supplier, actions]);
  const [params, setParams] = useSearchParams();
  const asked = params.get('vue') as SupTile | null;
  const sel: SupTile = asked && SUP_TILES.includes(asked) ? asked : (SUP_TILES.find((k) => d[k].length) ?? 'orders');
  const choose = (k: SupTile) => setParams({ vue: k }, { replace: true });
  const money = (m: CurSum) => (hasValue(m) ? curSumLabel(m) : '—');
  const rel = (date: string) => {
    const n = diffDays(date, TODAY) ?? 0;
    return n === 0 ? t('sd.rel.today') : n > 0 ? t('sd.rel.in', { n }) : t('sd.rel.ago', { n: -n });
  };
  const when = (date?: string, warnPast = true) =>
    date ? (
      <>
        {fdate(date)}
        <div className={`xs ${warnPast && date < TODAY ? 'red bold' : 'muted'}`}>{rel(date)}</div>
      </>
    ) : (
      <span className="muted">—</span>
    );
  const orders = (ids: string[]) =>
    ids.length ? (
      <span className="sd-pfs">
        {ids.slice(0, 3).map((id) => (
          <Link key={id} to={`/portail/proformas?pf=${id}`}>
            {id}
          </Link>
        ))}
        {ids.length > 3 && <span className="muted">+{ids.length - 3}</span>}
      </span>
    ) : (
      <span className="muted">—</span>
    );
  const ctn = (r: SupCtnRow) => (
    <>
      <b>{r.name}</b>
      <div className="xs muted">
        {r.c.type}
        {r.name !== r.id ? ` · ${r.id}` : ''}
      </div>
    </>
  );
  const fill = (r: SupCtnRow) => (
    <>
      <b>{r.capacity ? Math.round((r.cbm / r.capacity) * 100) : 0} %</b>
      <div className="xs muted">
        {dec(r.cbm, 1)} / {num(r.capacity)} m³
      </div>
    </>
  );
  const ctnAction = (r: SupCtnRow) => (r.todo ? t(`sd.a.${r.todo}` as Key) : t('sd.a.see'));

  const list = () => {
    if (sel === 'orders')
      return (
        <table className="tbl sd-tbl">
          <thead>
            <tr>
              <th>{t('sd.c.order')}</th>
              <th>{t('sd.c.date')}</th>
              <th>{t('sd.c.etd')}</th>
              <th>{t('sd.c.state')}</th>
              <th>{t('sd.c.who')}</th>
              <th className="num">{t('sd.c.value')}</th>
              <th>{t('sd.c.action')}</th>
            </tr>
          </thead>
          <tbody>
            {d.orders.map((r) => (
              <tr key={r.id} data-id={r.id} data-who={r.who}>
                <td>
                  <Link to={r.to} className="bold">
                    {r.id}
                  </Link>
                  <div className="xs muted">{[r.piNumber, r.title].filter(Boolean).join(' · ')}</div>
                </td>
                <td>{fdate(r.date)}</td>
                <td>{when(r.etd, r.who === 'you')}</td>
                <td>
                  <span className={`pill ${WAIT_TONE[r.wait]}`}>{t(`sd.w.${r.wait}` as Key)}</span>
                </td>
                <td>{r.who === 'you' ? <b className="sd-you">{t('sd.who.you')}</b> : <span className="muted">JONAS</span>}</td>
                <td className="num bold">{cur0(r.value, r.currency)}</td>
                <td>
                  <Link className={`btn sm${r.who === 'you' ? ' primary' : ''}`} to={r.to}>
                    {t(r.who === 'you' ? (r.wait === 'toUpload' ? 'sd.a.upload' : 'sd.a.answer') : 'sd.a.see')}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    if (sel === 'products')
      return (
        <table className="tbl sd-tbl">
          <thead>
            <tr>
              <th>{t('sd.c.product')}</th>
              <th>{t('sd.c.orders')}</th>
              <th className="num">{t('sd.c.missing')}</th>
              <th>{t('sd.c.due')}</th>
              <th className="num">{t('sd.c.value')}</th>
              <th>{t('sd.c.action')}</th>
            </tr>
          </thead>
          <tbody>
            {d.products.map((r) => (
              <tr key={r.id} data-id={r.id} className={r.late ? 'sd-late' : undefined}>
                <td>
                  <div className="sd-prod">
                    <ProductThumb product={r.p} size={36} />
                    <div>
                      <Link to={r.to} className="bold">
                        {r.p.ref}
                      </Link>
                      <div className="xs muted">{r.p.name}</div>
                    </div>
                  </div>
                </td>
                <td>{orders(r.pfIds)}</td>
                <td className="num">{t('sd.fields', { n: r.fields })}</td>
                <td>{when(r.due)}</td>
                <td className="num bold">{money(r.value)}</td>
                <td>
                  <Link className="btn sm primary" to={r.to}>
                    {t('sd.a.complete')}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    if (sel === 'toBook')
      return (
        <table className="tbl sd-tbl">
          <thead>
            <tr>
              <th>{t('sd.c.ctn')}</th>
              <th>{t('sd.c.orders')}</th>
              <th>{t('sd.c.booking')}</th>
              <th>{t('sd.c.loading')}</th>
              <th>{t('sd.c.etd')}</th>
              <th className="num">{t('sd.c.fill')}</th>
              <th className="num">{t('sd.c.value')}</th>
              <th>{t('sd.c.action')}</th>
            </tr>
          </thead>
          <tbody>
            {d.toBook.map((r) => (
              <tr key={r.id} data-id={r.id}>
                <td>{ctn(r)}</td>
                <td>{orders(r.pfIds)}</td>
                <td>
                  <span className={`pill ${r.status === 'booking_demande' ? 'blue' : 'orange'}`}>{t(`sd.b.${r.status}` as Key)}</span>
                </td>
                <td>
                  {r.loading ? (
                    <>
                      {fdate(r.loading.date)}
                      <div className={`xs ${r.loading.status === 'proposed' ? 'orange bold' : r.loading.status === 'validated' ? 'green' : 'muted'}`}>
                        {t(`sd.l.${r.loading.status}` as Key)}
                      </div>
                    </>
                  ) : (
                    <span className="muted">{t('sd.l.none')}</span>
                  )}
                </td>
                <td>
                  {when(r.etd)}
                  <div className="xs muted">{weekLabel(r.etd)}</div>
                </td>
                <td className="num">{fill(r)}</td>
                <td className="num bold">{money(r.value)}</td>
                <td>
                  <Link className={`btn sm${r.todo ? ' primary' : ''}`} to={r.to}>
                    {ctnAction(r)}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    if (sel === 'atSea')
      return (
        <table className="tbl sd-tbl">
          <thead>
            <tr>
              <th>{t('sd.c.ctn')}</th>
              <th>{t('sd.c.orders')}</th>
              <th>{t('sd.c.route')}</th>
              <th>{t('sd.c.departed')}</th>
              <th>{t('sd.c.eta')}</th>
              <th>{t('sd.c.docs')}</th>
              <th className="num">{t('sd.c.value')}</th>
              <th>{t('sd.c.action')}</th>
            </tr>
          </thead>
          <tbody>
            {d.atSea.map((r) => (
              <tr key={r.id} data-id={r.id}>
                <td>{ctn(r)}</td>
                <td>{orders(r.pfIds)}</td>
                <td>
                  {r.c.portFrom || '—'} → {r.c.portTo || '—'}
                  {r.c.bl?.vessel && <div className="xs muted">{r.c.bl.vessel}</div>}
                </td>
                <td>{fdate(r.etd)}</td>
                <td>{when(r.eta, false)}</td>
                <td>
                  {r.docsMissing.length ? (
                    <span className="red bold">{t('sd.d.missing', { docs: r.docsMissing.map((x) => x.split('.')[0]).join(', ') })}</span>
                  ) : (
                    <span className="green">{t('sd.d.ok')}</span>
                  )}
                </td>
                <td className="num bold">{money(r.value)}</td>
                <td>
                  <Link className={`btn sm${r.todo ? ' primary' : ''}`} to={r.to}>
                    {ctnAction(r)}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    return (
      <table className="tbl sd-tbl">
        <thead>
          <tr>
            <th>{t('sd.c.ctn')}</th>
            <th>{t('sd.c.orders')}</th>
            <th>{t('sd.c.etd')}</th>
            <th className="num">{t('sd.c.fill')}</th>
            <th className="num">{t('sd.c.value')}</th>
            <th>{t('sd.c.action')}</th>
          </tr>
        </thead>
        <tbody>
          {d.plan.map((r) => (
            <tr key={r.id} data-id={r.id}>
              <td>{ctn(r)}</td>
              <td>{orders(r.pfIds)}</td>
              <td>{when(r.etd)}</td>
              <td className="num">{fill(r)}</td>
              <td className="num bold">{money(r.value)}</td>
              <td>
                <Link className="btn sm primary" to={r.to}>
                  {ctnAction(r)}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const SelIcon = TILE_ICON[sel];
  return (
    <>
      <div className="page-head">
        <SupplierLogo supplier={supplier!} size={48} />
        <div>
          <h1>{t('home.welcome', { name: user.name })}</h1>
          <div className="page-sub">{t('home.sub', { supplier: supplier!.name, date: fdate(TODAY), week: weekLabel(TODAY) })}</div>
        </div>
      </div>

      <div className="sd-tiles" role="tablist" aria-label={t('sd.tiles')}>
        {SUP_TILES.map((k) => {
          const Icon = TILE_ICON[k];
          const n = d[k].length;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === sel}
              data-tile={k}
              className={`sd-tile sd-${k}${k === sel ? ' on' : ''}${n ? '' : ' zero'}`}
              onClick={() => choose(k)}
            >
              <span className="sd-ico">
                <Icon size={26} />
              </span>
              <span className="sd-txt">
                <b className="sd-n">{num(n)}</b>
                <span className="sd-label">{t(`sd.t.${k}` as Key)}</span>
                <span className="sd-val" title={t('sd.valueTitle')}>
                  {money(d.values[k])}
                </span>
                {d.notes[k] > 0 && <span className={`sd-note sd-note-${k}`}>{t(`sd.n.${k}` as Key, { n: d.notes[k] })}</span>}
              </span>
            </button>
          );
        })}
      </div>

      {d.others.length > 0 && (
        <section className="sd-others" aria-label={t('sd.others')}>
          <span className="sd-others-t">{t('sd.others')}</span>
          {d.others.map((o) => {
            const Icon = OTHER_ICON[o.kind] ?? ListChecks;
            return (
              <Link key={o.kind} to={o.to} className={`sd-other${o.late ? ' late' : ''}`} data-kind={o.kind}>
                <Icon size={17} /> <b>{num(o.n)}</b> <span>{t(`home.todo.k.${o.kind}` as Key)}</span>
                {hasValue(o.value) && <span className="sd-other-val">{curSumLabel(o.value)}</span>}
              </Link>
            );
          })}
          <Link to="/portail/a-faire" className="sd-all">
            <ListChecks size={16} /> {t('sd.all')}
          </Link>
        </section>
      )}

      <section className="card sd-list" aria-label={t(`sd.t.${sel}` as Key)}>
        <div className="sd-list-head">
          <h2>
            <SelIcon size={20} /> {t(`sd.t.${sel}` as Key)} <span className="muted">· {num(d[sel].length)}</span>
          </h2>
          <b className="sd-total">{money(d.values[sel])}</b>
        </div>
        {d[sel].length ? <div className="sd-scroll">{list()}</div> : <div className="empty pad">{t('sd.empty')}</div>}
      </section>
      {d.others.length === 0 && (
        <p className="small mt">
          <Link to="/portail/a-faire">{t('sd.all')}</Link>
        </p>
      )}
      {/* Conditions & usine : seulement tant que l'incoterm ou le port ne sont pas renseignés (le logo est dans « Mon profil ») */}
      {(!supplier!.incoterm || !supplier!.port) && <SupplierProfileCard key={`sp-${supplier!.id}`} supplier={supplier!} />}
    </>
  );
}
