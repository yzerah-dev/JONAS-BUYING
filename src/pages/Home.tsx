import { Suspense, useState } from 'react';
import { lazyLoad } from '../lib/newVersion';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Box, Calendar, Euro, FileText, MessageCircle, PenLine, Ship, Users } from 'lucide-react';
import {
  byId,
  containerCapacity,
  containerCbm,
  containerEta,
  containerEtd,
  currentValidator,
  depositToPay,
  packDone,
  packLate,
  payments,
  pendingQuotes,
  PROFORMA_STATUS_LABEL,
  useAuth,
  useStore,
} from '../data/store';
import { PROFORMA_STATUSES } from '../data/types';
import { Pill, ProductThumb, Seg, SupplierLogo } from '../components/ui';
import { PROFORMA_COLOR } from '../components/ui-shared';
import DirectionKpis from '../components/DirectionKpis';
import MonthlyLoadings from '../components/cockpit/MonthlyLoadings';
import { ContainerFill, Flip, HBars, Heatmap, MonthLine, Panel, RingPct } from '../components/cockpit/parts';
import { development, logistics, purchases, suppliersView } from '../lib/cockpit';
import { TODAY, dec, fdate, fshort, money, num, weekLabel } from '../lib/format';
import type { Module } from '../data/permissions';

const Globe = lazyLoad(() => import('../components/cockpit/Globe'));

type Tab = 'logistique' | 'achats' | 'fournisseurs' | 'developpement';

/** Montant en équivalent euros, court : 1,3 M€ · 620 k€ */
const eurShort = (v: number) => (v >= 1e6 ? `${dec(v / 1e6, 1)} M€` : v >= 1e3 ? `${Math.round(v / 1e3)} k€` : `${Math.round(v)} €`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** Cockpit : une phrase qui résume la situation, des compteurs, puis un onglet par métier */
export default function Home() {
  const { state } = useStore();
  const auth = useAuth();
  const me = auth.user;
  const [params, setParams] = useSearchParams();
  const tabs: { id: Tab; label: string; icon: typeof Ship; ok: boolean }[] = [
    { id: 'logistique', label: 'Logistique', icon: Ship, ok: auth.canSee('conteneurs') },
    { id: 'achats', label: 'Achats', icon: Euro, ok: auth.canSee('proformas') && auth.can('finance.view') },
    { id: 'fournisseurs', label: 'Fournisseurs', icon: Users, ok: auth.canSee('fournisseurs') },
    { id: 'developpement', label: 'Développement', icon: Box, ok: auth.canSee('design') },
  ];
  const visible = tabs.filter((t) => t.ok);
  const tab: Tab = visible.find((t) => t.id === params.get('vue'))?.id ?? visible[0]?.id ?? 'developpement';

  const log = logistics(state, TODAY);
  const buy = purchases(state, TODAY);
  const sup = suppliersView(state, TODAY);
  const dev = development(state, TODAY);
  const offers = pendingQuotes(state).length;
  const day0 = new Date(`${TODAY}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const day = day0.charAt(0).toUpperCase() + day0.slice(1);

  const hero: Record<Tab, { title: string; sub: string; flips: { value: string; label: string; sub?: string }[] }> = {
    logistique: {
      title: log.delayed.length ? `${plural(log.delayed.length, 'conteneur')} à surveiller sur la route` : 'Mer calme sur la route de Suez',
      sub: `${plural(log.atSea.length, 'conteneur')} en mer vers Le Havre, ${plural(log.soon.length, 'départ')} dans les 3 semaines.`,
      flips: [
        { value: String(log.atSea.length), label: 'En mer', sub: `${plural(log.all.length, 'conteneur')} ouverts` },
        { value: `${Math.round(log.onTime * 100)}%`, label: 'À l’heure', sub: `${log.delayed.length} ETA révisée(s)` },
        { value: String(Math.round(log.seaCbm)), label: 'm³ en mer', sub: `remplissage ${Math.round(log.fillAll * 100)} %` },
      ],
    },
    achats: {
      title: buy.toSign.length ? `${plural(buy.toSign.length, 'proforma')} attendent votre signature` : 'Toutes les proformas sont signées',
      sub: `${eurShort(buy.engagedEur)} engagés (équivalent euros), ${plural(buy.deposits.length, 'acompte')} à régler.`,
      flips: [
        { value: eurShort(buy.engagedEur).replace(' ', ''), label: 'Engagé', sub: 'équivalent €, non arrivé' },
        { value: String(buy.toSign.length), label: 'À signer', sub: 'proformas' },
        { value: String(buy.deposits.length), label: 'Acomptes', sub: 'à régler' },
      ],
    },
    fournisseurs: {
      title: offers ? `${plural(offers, 'offre')} de prix à décider` : `${plural(sup.active.length, 'fournisseur')} en activité`,
      sub: `${plural(sup.active.length, 'fournisseur')} avec des commandes ou des conteneurs en cours, ${plural(sup.unread, 'message')} non lu${sup.unread > 1 ? 's' : ''}.`,
      flips: [
        { value: String(sup.active.length), label: 'Actifs', sub: 'fournisseurs' },
        { value: String(offers), label: 'Offres', sub: 'à décider' },
        { value: String(sup.unread), label: 'Messages', sub: 'non lus' },
      ],
    },
    developpement: {
      title: dev.late.length ? `${plural(dev.late.length, 'pack')} en retard sur l’artwork` : 'Tous les packs sont dans les temps',
      sub: `${dev.done} packs validés sur ${dev.total}, ${dev.funnel.find((f) => f.k === 'attente')!.n} en attente de validation.`,
      flips: [
        { value: `${Math.round((dev.done / Math.max(1, dev.total)) * 100)}%`, label: 'Validés', sub: `${dev.done} / ${dev.total} packs` },
        { value: String(dev.late.length), label: 'En retard', sub: 'date artwork dépassée' },
        { value: String(dev.funnel.find((f) => f.k === 'diecut')!.n), label: 'Die cuts', sub: 'manquants' },
      ],
    },
  };
  const h = hero[tab];

  // À traiter : raccourcis vers ce qui attend une action
  const pays = payments(state);
  type Todo = { m: Module; to: string; icon: typeof Ship; n: number; text: string; tone: 'orange' | 'red' };
  const todoAll: Todo[] = [
    { m: 'proformas', to: '/proformas?statut=a_signer', icon: PenLine, n: buy.toSign.length, text: 'proforma(s) à signer', tone: 'orange' },
    { m: 'proformas', to: '/offres', icon: FileText, n: offers, text: 'offre(s) de prix à décider', tone: 'orange' },
    { m: 'design', to: '/design', icon: Box, n: dev.late.length, text: 'pack(s) en retard', tone: 'red' },
    {
      m: 'conteneurs',
      to: '/conteneurs',
      icon: Calendar,
      n: state.containers.filter((c) => c.status === 'a_booker' && containerEtd(c) <= addWeeks(3)).length,
      text: 'conteneur(s) à booker sous 3 semaines',
      tone: 'orange',
    },
    { m: 'conteneurs', to: '/conteneurs', icon: Ship, n: log.delayed.length, text: 'ETA révisée(s)', tone: 'red' },
    { m: 'finance', to: '/finance', icon: Euro, n: pays.filter((p) => !p.paid && p.due < TODAY).length, text: 'échéance(s) en retard', tone: 'red' },
    { m: 'finance', to: '/finance', icon: FileText, n: state.proformas.filter(depositToPay).length, text: 'acompte(s) à faire', tone: 'orange' },
  ];
  const todo = todoAll.filter((x) => x.n > 0 && auth.canSee(x.m));

  const myValidations = state.products.filter((p) => {
    const st = currentValidator(p);
    return st && st !== 'fournisseur' && me.validationStep === st;
  });
  const myPacks = me.designerName ? state.products.filter((p) => p.pack.designer === me.designerName && !packDone(p)).sort((a, b) => a.pack.artworkDeadline.localeCompare(b.pack.artworkDeadline)) : [];

  return (
    <div className="ck">
      <section className="ck-hero">
        <div className="ck-hero-l">
          <div className="ck-date">
            {day} · Paris · semaine {weekLabel(TODAY)}
          </div>
          <h1>{h.title}</h1>
          <p>{h.sub}</p>
        </div>
        <div className="ck-flips">
          {h.flips.map((f) => (
            <Flip key={f.label} {...f} />
          ))}
        </div>
      </section>

      <div className="ck-bar-row">
        <nav className="ck-tabs" aria-label="Tableau de bord">
          {visible.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} aria-pressed={tab === t.id} onClick={() => setParams({ vue: t.id })}>
              <t.icon size={16} /> {t.label}
            </button>
          ))}
        </nav>
        {todo.length > 0 && (
          <div className="ck-todo" aria-label="À traiter">
            <AlertTriangle size={15} />
            {todo.map((x) => (
              <Link key={x.text} to={x.to} className={`ck-chip ${x.tone}`}>
                <x.icon size={13} /> <b>{x.n}</b> {x.text}
              </Link>
            ))}
          </div>
        )}
      </div>

      {tab === 'logistique' && <Logistics log={log} />}
      {tab === 'achats' && <Purchases buy={buy} />}
      {tab === 'fournisseurs' && <Suppliers sup={sup} />}
      {tab === 'developpement' && <Development dev={dev} />}
      {(myValidations.length > 0 || myPacks.length > 0) && (
        <Panel title="Mes actions" sub={me.designerName ? `Packs de ${me.designerName}` : `Validation ${me.name}`}>
          <div className="ck-list">
            {[...myValidations, ...myPacks].slice(0, 6).map((p) => (
              <Link key={p.id} to="/design" className="ck-li">
                <ProductThumb product={p} size={30} />
                <b>{p.ref}</b>
                <span className="grow">{p.name}</span>
                <span className={`small ${packLate(p) ? 'red bold' : 'muted'}`}>limite {fshort(p.pack.artworkDeadline)}</span>
              </Link>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

const addWeeks = (n: number) => {
  const d = new Date(`${TODAY}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n * 7);
  return d.toISOString().slice(0, 10);
};

function Logistics({ log }: { log: ReturnType<typeof logistics> }) {
  const { state } = useStore();
  const [sel, setSel] = useState<string | undefined>(log.atSea[0]?.id);
  const [view, setView] = useState<'tous' | 'bientot' | 'retard'>('tous');
  const c = log.atSea.find((x) => x.id === sel);
  const ship = log.ships.find((x) => x.id === sel);
  const list = (view === 'bientot' ? log.soon : view === 'retard' ? log.all.filter((x) => x.etaRevised && x.etaRevised > x.etaPlanned) : log.departures).slice(0, 7);
  const next = log.next;
  return (
    <div className="ck-grid logi">
      <Panel
        dark
        className="ck-globe"
        title="Flux du moment"
        sub={`${log.ports.length} port(s) de chargement → Le Havre, par Suez`}
        right={
          <span className="ck-badges">
            <span className="ck-dot amber" /> {log.atSea.length} en mer
            {log.delayed.length > 0 && <span className="ck-pill-red">{log.delayed.length} en retard</span>}
          </span>
        }
      >
        <div className="ck-globe-body">
          <div className="ck-load">
            <RingPct v={log.fillAll} label="remplissage" />
            <div className="ck-load-bars">
              {log.fillBy.map((f) => (
                <div key={f.label}>
                  <span>{f.label}</span>
                  <b>{Math.round(f.v * 100)} %</b>
                  <i>
                    <i style={{ width: `${Math.min(100, f.v * 100)}%` }} />
                  </i>
                </div>
              ))}
            </div>
          </div>
          <Suspense fallback={<div className="glb" />}>
            <Globe ships={log.ships} ports={log.ports} selected={sel} onSelect={setSel} />
          </Suspense>
          {c && ship && (
            <Link to={`/conteneurs?c=${c.id}`} className="ck-ship">
              <div className="row">
                <b>{c.number ?? c.id}</b>
                <small>{c.type}</small>
                <span className="grow" />
                <span className={c.etaRevised && c.etaRevised > c.etaPlanned ? 'ck-pill-red' : 'ck-pill-ok'}>{c.etaRevised && c.etaRevised > c.etaPlanned ? 'Retard' : 'À l’heure'}</span>
              </div>
              <div className="ck-ship-route">
                <div>
                  <b>{(c.portFrom || byId(state.suppliers, c.supplierId).port).slice(0, 3).toUpperCase()}</b>
                  <small>{fshort(containerEtd(c))}</small>
                </div>
                <div className="ck-ship-line">
                  <i style={{ left: `${ship.t * 100}%` }} />
                  <small>{Math.round(ship.t * 100)} % du trajet</small>
                </div>
                <div className="right">
                  <b>LEH</b>
                  <small>{fshort(containerEta(c))}</small>
                </div>
              </div>
              <div className="ck-ship-foot">
                <span>
                  <small>Fournisseur</small>
                  {byId(state.suppliers, c.supplierId).shortName}
                </span>
                <span>
                  <small>Volume</small>
                  {dec(containerCbm(state, c), 1)} m³
                </span>
                <span>
                  <small>Arrivée</small>
                  {weekLabel(containerEta(c))}
                </span>
              </div>
            </Link>
          )}
          <div className="ck-globe-hint">Glisser pour tourner · cliquer un conteneur</div>
          {log.atSea.length > 0 && (
            <div className="ck-ships" role="group" aria-label="Conteneurs en mer">
              {log.atSea.map((x) => (
                <button key={x.id} type="button" aria-pressed={x.id === sel} className={x.id === sel ? 'on' : ''} onClick={() => setSel(x.id)}>
                  {x.number ?? x.id}
                </button>
              ))}
            </div>
          )}
        </div>
      </Panel>
      <div className="ck-col">
        <Panel title="Départs" sub="Conteneurs à charger, par date de départ">
          <Seg
            value={view}
            onChange={setView}
            options={[
              { id: 'tous', label: `Tous ${log.departures.length}` },
              { id: 'bientot', label: `3 semaines ${log.soon.length}` },
              { id: 'retard', label: `Retard ${log.delayed.length}` },
            ]}
          />
          <div className="ck-deps">
            {list.length === 0 && <div className="muted small">Rien ici.</div>}
            {list.map((x) => {
              const s = byId(state.suppliers, x.supplierId);
              const status =
                x.status === 'a_booker' ? ['À booker', 'orange'] : x.status === 'booking_demande' ? ['Booking demandé', 'blue'] : x.status === 'en_transit' ? ['En mer', 'blue'] : ['Booké', 'blue'];
              return (
                <Link key={x.id} to={`/conteneurs?c=${x.id}`} className="ck-dep">
                  <span className="ck-dep-id">
                    <b>{x.number ?? x.id}</b>
                    <small>
                      {x.type} · {s.shortName}
                    </small>
                  </span>
                  <span className="ck-dep-route">
                    <b>{(x.portFrom || s.port).slice(0, 3).toUpperCase()}</b>
                    <i />
                    <b>LEH</b>
                    <small>
                      {fshort(containerEtd(x))} → {fshort(containerEta(x))}
                    </small>
                  </span>
                  <Pill color={status[1]}>{status[0]}</Pill>
                </Link>
              );
            })}
          </div>
        </Panel>
        {next && (
          <Panel title="Prochain départ" sub={`${next.number ?? next.id} · ${byId(state.suppliers, next.supplierId).shortName} · ${fdate(containerEtd(next))}`}>
            <ContainerFill cbm={containerCbm(state, next)} capacity={containerCapacity(next)} />
            <div className="ck-fill-legend small">
              <span>
                <i className="on" /> Chargé <b>{dec(containerCbm(state, next), 1)} m³</b>
              </span>
              <span>
                <i /> Libre <b>{dec(Math.max(0, containerCapacity(next) - containerCbm(state, next)), 1)} m³</b>
              </span>
              <span className="grow" />
              <b>{Math.round((containerCbm(state, next) / containerCapacity(next)) * 100)} % plein</b>
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}

function Purchases({ buy }: { buy: ReturnType<typeof purchases> }) {
  const { state } = useStore();
  const byStatus = PROFORMA_STATUSES.map((s) => ({ s, n: state.proformas.filter((p) => p.status === s).length }));
  return (
    <>
      <MonthlyLoadings />
      <div className="ck-grid buy">
        <Panel title="Achats par semaine de départ" sub="Montant des proformas par semaine d’ETD (équivalent euros au taux des paramètres) — à droite, les départs à venir">
          <MonthLine points={buy.weeks} format={(v) => money(Math.round(v), 'EUR')} axisFormat={(v) => (v ? eurShort(v) : '0')} />
        </Panel>
        <Panel dark title="Proformas par statut" sub={`${state.proformas.length} proformas en cours`}>
          <div className="ck-status">
            {byStatus.map(({ s, n }) => (
              <Link key={s} to={`/proformas?statut=${s}`} className="ck-st">
                <Pill color={PROFORMA_COLOR[s]}>{PROFORMA_STATUS_LABEL[s]}</Pill>
                <i>
                  <i style={{ width: `${(n / Math.max(1, ...byStatus.map((x) => x.n))) * 100}%` }} />
                </i>
                <b>{n}</b>
              </Link>
            ))}
          </div>
        </Panel>
      </div>
      <Panel title="Engagé par fournisseur" sub="Proformas non arrivées — montant dans la devise du fournisseur (barres en équivalent euros)">
        <HBars
          rows={buy.suppliers.slice(0, 10).map((x) => ({
            id: x.id,
            label: x.name,
            v: x.eur,
            value: money(Math.round(x.cur), x.currency),
            extra: `${Math.round((x.eur / Math.max(1, buy.engagedEur)) * 100)} %`,
          }))}
        />
      </Panel>
      <DirectionKpis />
    </>
  );
}

function Suppliers({ sup }: { sup: ReturnType<typeof suppliersView> }) {
  const { state } = useStore();
  return (
    <>
      <div className="ck-cards">
        {sup.cards.slice(0, 8).map((c) => {
          const pct = c.packs ? c.packsOk / c.packs : 0;
          return (
            <Link key={c.sup.id} to={`/fournisseurs/${c.sup.id}`} className="ck-card">
              <div className="ck-card-top" style={{ background: `linear-gradient(135deg, ${c.sup.color}26, ${c.sup.color}0d)` }}>
                <SupplierLogo supplier={c.sup} size={44} />
                {c.unread > 0 && (
                  <span className="ck-pill-red">
                    <MessageCircle size={11} /> {c.unread}
                  </span>
                )}
              </div>
              <div className="ck-card-body">
                <b>{c.sup.shortName}</b>
                <small>
                  {c.sup.flag} {c.sup.city} · port {c.sup.port}
                </small>
                <div className="ck-card-row">
                  <span>Packs validés</span>
                  <b>{Math.round(pct * 100)} %</b>
                </div>
                <div className="ck-seg" aria-hidden>
                  {Array.from({ length: 20 }, (_, i) => (
                    <i key={i} className={i < Math.round(pct * 20) ? 'on' : ''} />
                  ))}
                </div>
                <small className="muted">
                  {c.packsOk} sur {c.packs} produits · {c.pfs} proforma(s) en cours
                </small>
                <div className="ck-card-foot">
                  <b>{money(Math.round(c.engaged), c.currency)}</b>
                  <small>engagé</small>
                  <span className="grow" />
                  <span className="ck-link">Voir la fiche</span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
      <div className="ck-grid sup">
        <Panel title="Départs prévus par fournisseur" sub="m³ à charger par semaine de départ (12 semaines)">
          <Heatmap
            cols={sup.weeks.map(weekLabel)}
            rows={sup.grid.map((r) => ({
              label: r.sup.shortName,
              cells: r.cells.map((x) => ({
                v: x.cbm,
                text: x.cbm ? String(Math.round(x.cbm)) : '·',
                title: `${r.sup.shortName} · ${weekLabel(x.w)} : ${x.n ? `${x.n} conteneur(s), ${dec(x.cbm, 1)} m³` : 'aucun départ'}`,
              })),
            }))}
            legend="m³ au départ"
          />
        </Panel>
        <Panel title="Derniers messages fournisseurs" sub="Discussions produit">
          <div className="ck-msgs">
            {sup.messages.length === 0 && <div className="muted small">Aucun message.</div>}
            {sup.messages.map(({ p, m }) => (
              <Link key={m.id} to={`/produits/${p.id}`} className="ck-msg">
                <ProductThumb product={p} size={34} />
                <span>
                  <b>{byId(state.suppliers, p.supplierId).shortName}</b> <small>· {p.ref}</small>
                  <span className="ck-msg-t">{m.tr?.fr ?? m.text}</span>
                </span>
                <small className="muted">{fshort(m.at.slice(0, 10))}</small>
              </Link>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}

function Development({ dev }: { dev: ReturnType<typeof development> }) {
  const max = Math.max(1, ...dev.funnel.map((f) => f.n));
  return (
    <>
      <Panel title="Charge des designers" sub="Packs à rendre par semaine (date limite artwork) — en rouge au-delà de la capacité">
        <Heatmap
          cols={dev.weeks.map(weekLabel)}
          rows={dev.grid.map((r) => ({
            label: r.d,
            sub: `capacité ${r.cap}/sem.`,
            cells: r.cells.map((x) => ({ v: x.n, text: x.n ? String(x.n) : '·', title: `${r.d} · ${weekLabel(x.w)} : ${x.n} pack(s) à rendre`, over: x.n > r.cap })),
          }))}
          legend="packs à rendre"
        />
      </Panel>
      <div className="ck-grid sup">
        <Panel title="Suivi des packs" sub={`${dev.total} produits`}>
          <HBars rows={dev.funnel.map((f) => ({ id: f.k, label: f.label, v: f.n, value: num(f.n), extra: `${Math.round((f.n / Math.max(1, max)) * 100)} %` }))} />
        </Panel>
        <Panel
          title="Packs en retard"
          sub={`${dev.late.length} date(s) artwork dépassée(s)`}
          right={
            <Link to="/design" className="ck-link">
              Développement →
            </Link>
          }
        >
          <div className="ck-list">
            {dev.late.length === 0 && <div className="muted small">Aucun pack en retard 🎉</div>}
            {dev.late.slice(0, 7).map((p) => (
              <Link key={p.id} to={`/produits/${p.id}`} className="ck-li">
                <ProductThumb product={p} size={30} />
                <b>{p.ref}</b>
                <span className="grow">{p.name}</span>
                <span className="small red">limite {fshort(p.pack.artworkDeadline)}</span>
              </Link>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}
