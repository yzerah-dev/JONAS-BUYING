/**
 * Coque de l'application : menu latéral (selon les droits), barre supérieure, recherche globale (Cmd/Ctrl+K),
 * notifications, thème clair/sombre, bannière d'environnement (aperçu / démo / beta).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Boxes,
  CheckSquare,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  Gauge,
  Image,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Palette as PaletteIcon,
  Search,
  Settings,
  Ship,
  Sun,
  Truck,
  Users,
  Store,
} from 'lucide-react';
import { api } from './api';
import { useAuth } from './auth';
import { useT } from './i18n';
import { ENTITY_LINK, timeAgo } from './format';
import { Avatar, Empty, useEscape } from './ui';

type NavItem = { to: string; label: string; icon: ReactNode; show: boolean; count?: number };

function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark' | 'auto'>(() => {
    try {
      return (localStorage.getItem('pilot.theme') as 'light' | 'dark' | null) ?? 'auto';
    } catch {
      return 'auto';
    }
  });
  useEffect(() => {
    if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('pilot.theme', theme);
    } catch {
      /* préférence non mémorisée */
    }
  }, [theme]);
  const dark = theme === 'dark' || (theme === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  return { dark, toggle: () => setTheme(dark ? 'light' : 'dark') };
}

export function Layout() {
  const { me, can, logout, config } = useAuth();
  const t = useT();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('pilot.sidebar') === 'reduit';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const { dark, toggle } = useTheme();

  useEffect(() => setMobileOpen(false), [loc.pathname]);
  useEffect(() => {
    try {
      localStorage.setItem('pilot.sidebar', collapsed ? 'reduit' : 'ouvert');
    } catch {
      /* rien */
    }
  }, [collapsed]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => {
    let alive = true;
    const load = () => api.get<{ unread: number }>('/notifications').then((r) => alive && setUnread(r.unread)).catch(() => undefined);
    load();
    const id = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [loc.pathname]);

  if (!me) return null;
  const ext = me.external;
  const sections: { title: string; items: NavItem[] }[] = ext
    ? [
        {
          title: t('portal.title'),
          items: [
            { to: '/portail', label: t('portal.title'), icon: <Store size={18} />, show: true },
            { to: '/portail/commandes', label: t('portal.orders'), icon: <Package size={18} />, show: can('portail.fournisseur') },
            { to: '/logistique', label: t('portal.containers'), icon: <Ship size={18} />, show: can('portail.transitaire') || can('portail.fournisseur') },
            { to: '/portail/documents', label: t('portal.documents'), icon: <FileText size={18} />, show: true },
          ],
        },
      ]
    : [
        {
          title: 'Pilotage',
          items: [
            { to: '/', label: can('dashboard.direction') ? 'Cockpit direction' : 'Mon espace', icon: <LayoutDashboard size={18} />, show: true },
            { to: '/moi', label: 'Mon espace', icon: <Gauge size={18} />, show: can('dashboard.direction') },
            { to: '/taches', label: 'Tâches', icon: <CheckSquare size={18} />, show: true },
          ],
        },
        {
          title: 'Produits',
          items: [
            { to: '/catalogue', label: 'Catalogue', icon: <Boxes size={18} />, show: can('pim.read') },
            { to: '/medias', label: 'Médiathèque', icon: <Image size={18} />, show: can('dam.read') },
            { to: '/documents', label: 'Documents', icon: <FileText size={18} />, show: can('ged.read') },
            { to: '/design', label: 'Studio design', icon: <PaletteIcon size={18} />, show: can('design.read') },
          ],
        },
        {
          title: 'Achats & supply',
          items: [
            { to: '/commandes', label: 'Commandes', icon: <Package size={18} />, show: can('commandes.read') },
            { to: '/logistique', label: 'Logistique', icon: <Truck size={18} />, show: can('logistique.read') || can('commandes.read') },
            { to: '/fournisseurs', label: 'Fournisseurs', icon: <Users size={18} />, show: can('fournisseurs.read') },
          ],
        },
        {
          title: 'Administration',
          items: [{ to: '/parametres', label: 'Paramètres', icon: <Settings size={18} />, show: can('admin.settings') || can('finance.taux') || can('finance.read') }],
        },
      ];

  const envLabel = __PILOT_PREVIEW__
    ? t('env.preview')
    : config?.env === 'beta'
      ? 'Environnement BETA : validation avant mise en production.'
      : config?.env === 'dev'
        ? 'Environnement de développement : données fictives.'
        : null;

  return (
    <div className={`app ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
      <nav className="sidebar" aria-label="Navigation principale">
        <div className="brand">
          <div className="brand-mark">JP</div>
          <div className="brand-text">
            Jonas Pilot
            <small>V2 Beta · {ext ? me.org.name : 'Achats & produits'}</small>
          </div>
        </div>
        {sections.map((s) => {
          const items = s.items.filter((i) => i.show);
          if (!items.length) return null;
          return (
            <div key={s.title}>
              <div className="nav-section">{s.title}</div>
              {items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/' || i.to === '/portail'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} title={i.label}>
                  {i.icon}
                  <span>{i.label}</span>
                </NavLink>
              ))}
            </div>
          );
        })}
        <div className="sidebar-foot">
          <button className="nav-link btn ghost" style={{ color: '#c9cfe4', justifyContent: 'flex-start', border: 0 }} onClick={() => setCollapsed((c) => !c)} title={collapsed ? t('nav.expand') : t('nav.collapse')}>
            {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
            <span>{collapsed ? t('nav.expand') : t('nav.collapse')}</span>
          </button>
          <button className="nav-link btn ghost" style={{ color: '#c9cfe4', justifyContent: 'flex-start', border: 0 }} onClick={logout}>
            <LogOut size={18} />
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </nav>
      <div className="main">
        {envLabel && (
          <div className="env-banner" role="note">
            <strong>{__PILOT_PREVIEW__ ? t('env.preview.tag') : (config?.env ?? '').toUpperCase()}</strong>
            <span>{envLabel}</span>
          </div>
        )}
        <header className="topbar">
          <button className="btn ghost icon mobile-only" onClick={() => setMobileOpen((o) => !o)} aria-label="Menu" style={{ display: 'none' }} id="burger">
            <Menu size={18} />
          </button>
          <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Rechercher">
            <Search size={16} />
            <span>{ext ? 'Search / 搜索…' : 'Rechercher un article, une commande, un document…'}</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="topbar-actions">
            <button className="btn ghost icon" onClick={toggle} aria-label={dark ? 'Thème clair' : 'Thème sombre'} title={dark ? 'Thème clair' : 'Thème sombre'}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="rel">
              <button className="btn ghost icon" onClick={() => setNotifOpen((o) => !o)} aria-label={`Notifications (${unread} non lues)`}>
                <Bell size={18} />
                {unread > 0 && <span className="nav-count" style={{ position: 'absolute', top: -2, right: -4, fontSize: 10, padding: '0 5px', lineHeight: '16px' }}>{unread}</span>}
              </button>
              {notifOpen && <Notifications onClose={() => setNotifOpen(false)} onRead={() => setUnread(0)} />}
            </div>
            <div className="row" style={{ marginLeft: 6 }} title={`${me.name} — ${me.roleLabels.join(', ')}`}>
              <Avatar name={me.name} />
              <div className="col hide-sm" style={{ gap: 0, lineHeight: 1.2 }}>
                <span className="strong small">{me.name}</span>
                <span className="muted" style={{ fontSize: 11.5 }}>{me.roleLabels.join(', ')}</span>
              </div>
            </div>
          </div>
        </header>
        <main id="contenu" style={{ minWidth: 0 }}>
          <Outlet />
        </main>
      </div>
      {palette && <SearchPalette onClose={() => setPalette(false)} external={ext} />}
      <style>{`@media (max-width: 760px) { #burger { display: inline-flex !important; } .hide-sm { display: none !important; } }`}</style>
    </div>
  );
}

function Notifications({ onClose, onRead }: { onClose: () => void; onRead: () => void }) {
  const [items, setItems] = useState<{ id: string; title: string; body: string | null; link: string | null; entity_type: string | null; entity_id: string | null; created_at: string; read_at: string | null }[] | null>(null);
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  useEffect(() => {
    api.get('/notifications').then((r) => setItems(r.notifications));
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    setTimeout(() => window.addEventListener('mousedown', h));
    return () => window.removeEventListener('mousedown', h);
  }, [onClose]);
  const readAll = async () => {
    await api.post('/notifications/read', {});
    setItems((x) => x?.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })) ?? null);
    onRead();
  };
  return (
    <div className="popover" ref={ref} role="dialog" aria-label="Notifications">
      <div className="card-head">
        <h2>Notifications</h2>
        <button className="btn sm ghost more" onClick={readAll}>
          Tout marquer comme lu
        </button>
      </div>
      <div className="list" style={{ maxHeight: 420, overflowY: 'auto' }}>
        {!items ? (
          <div className="empty">Chargement…</div>
        ) : !items.length ? (
          <Empty icon={<Bell size={22} />}>Aucune notification.</Empty>
        ) : (
          items.map((n) => {
            const link = n.link ?? ENTITY_LINK(n.entity_type, n.entity_id);
            return (
              <button
                key={n.id}
                className="list-item"
                style={{ border: 0, borderBottom: '1px solid var(--border)', background: n.read_at ? 'transparent' : 'var(--primary-soft)', textAlign: 'left', cursor: link ? 'pointer' : 'default' }}
                onClick={() => {
                  api.post('/notifications/read', { ids: [n.id] });
                  if (link) {
                    nav(link.replace('/portail/commandes/', '/portail/commandes/'));
                    onClose();
                  }
                }}
              >
                {!n.read_at && <span className="dot" style={{ background: 'var(--primary)', marginTop: 7 }} />}
                <div className="col" style={{ gap: 2 }}>
                  <span className="title">{n.title}</span>
                  {n.body && <span className="meta">{n.body}</span>}
                  <span className="meta">{timeAgo(n.created_at)}</span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

type Group = { type: string; label: string; items: { id: string; title: string; subtitle?: string | null; link: string }[] };
function SearchPalette({ onClose, external }: { onClose: () => void; external: boolean }) {
  const [q, setQ] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);
  const [sel, setSel] = useState(0);
  const nav = useNavigate();
  const { can } = useAuth();
  useEscape(onClose);
  const shortcuts = useMemo(
    () =>
      external
        ? []
        : [
            { title: 'Cockpit / Mon espace', link: '/', show: true },
            { title: 'Catalogue articles', link: '/catalogue', show: can('pim.read') },
            { title: 'Commandes en cours', link: '/commandes', show: can('commandes.read') },
            { title: 'Studio design (BAT)', link: '/design', show: can('design.read') },
            { title: 'Documents à valider', link: '/documents?status=en_validation', show: can('ged.read') },
            { title: 'Conteneurs et arrivages', link: '/logistique', show: can('logistique.read') || can('commandes.read') },
            { title: 'Mes tâches', link: '/taches', show: true },
          ].filter((s) => s.show),
    [external, can],
  );
  useEffect(() => {
    if (q.trim().length < 2) {
      setGroups([]);
      return;
    }
    let alive = true;
    const id = setTimeout(() => api.get<{ groups: Group[] }>(`/search?q=${encodeURIComponent(q.trim())}`).then((r) => alive && (setGroups(r.groups), setSel(0))), 180);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q]);
  const flat = q.trim().length >= 2 ? groups.flatMap((g) => g.items) : shortcuts.map((s, i) => ({ id: String(i), title: s.title, link: s.link, subtitle: null }));
  const go = (link: string) => {
    nav(link);
    onClose();
  };
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Recherche globale">
        <input
          autoFocus
          className="palette-input"
          placeholder="Rechercher : référence, EAN, nom, commande, conteneur, document…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(s + 1, flat.length - 1)));
            if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)));
            if (e.key === 'Enter' && flat[sel]) go(flat[sel].link);
          }}
        />
        <div className="palette-results">
          {q.trim().length < 2 ? (
            <>
              <div className="palette-group">Accès rapide</div>
              {flat.map((s, i) => (
                <a key={s.link} className={`palette-item ${i === sel ? 'sel' : ''}`} onClick={() => go(s.link)}>
                  {s.title}
                </a>
              ))}
            </>
          ) : !groups.length ? (
            <div className="empty">Aucun résultat accessible avec vos droits.</div>
          ) : (
            (() => {
              let i = -1;
              return groups.map((g) => (
                <div key={g.type}>
                  <div className="palette-group">{g.label}</div>
                  {g.items.map((it) => {
                    i++;
                    const idx = i;
                    return (
                      <a key={it.id} className={`palette-item ${idx === sel ? 'sel' : ''}`} onClick={() => go(it.link)} onMouseEnter={() => setSel(idx)}>
                        <div className="col" style={{ gap: 0 }}>
                          <span>{it.title}</span>
                          {it.subtitle && <span className="muted small">{it.subtitle}</span>}
                        </div>
                      </a>
                    );
                  })}
                </div>
              ));
            })()
          )}
        </div>
      </div>
    </div>
  );
}
