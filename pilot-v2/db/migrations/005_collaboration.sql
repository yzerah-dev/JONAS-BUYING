-- ============================================================================
-- 005 Collaboration : projets design / packaging, tâches, commentaires,
-- notifications, moteur de workflows, intégrations.
-- ============================================================================

create table design_projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  product_id uuid not null references products(id),
  order_id uuid references purchase_orders(id),
  kind text not null default 'packaging' check (kind in ('packaging','carton','display','shipping_mark','notice','autre')),
  title text not null,
  brief text,
  designer_id uuid references users(id),
  -- À créer → En cours → À corriger → À valider → Validé → Transmis au fournisseur → BAT usine validé
  status text not null default 'a_creer' check (status in ('a_creer','en_cours','a_corriger','a_valider','valide','transmis_fournisseur','bat_usine_valide')),
  due_on date,
  dimensions text,
  pantones text[],
  texts jsonb not null default '{}',
  bat_document_id uuid references documents(id),
  approved_version int,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  row_version int not null default 1
);
create trigger design_projects_touch before update on design_projects for each row execute function pilot_touch();
create index design_projects_designer_idx on design_projects (designer_id, status);
create index design_projects_product_idx on design_projects (product_id);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  entity_type text,
  entity_id uuid,
  assignee_id uuid references users(id),
  role_code text references roles(code),     -- tâche d'équipe (non nominative)
  due_on date,
  priority text not null default 'normale' check (priority in ('basse','normale','haute','critique')),
  status text not null default 'a_faire' check (status in ('a_faire','en_cours','bloque','fait','annule')),
  depends_on uuid[] not null default '{}',
  source text not null default 'manuel' check (source in ('manuel','workflow','systeme')),
  rule_code text,
  escalated_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  completed_at timestamptz,
  completed_by uuid references users(id),
  is_demo boolean not null default false
);
create index tasks_assignee_idx on tasks (assignee_id, status);
create index tasks_entity_idx on tasks (entity_type, entity_id);
-- Une règle de workflow ne crée qu'une seule tâche ouverte par objet
create unique index tasks_rule_once_uq on tasks (rule_code, entity_type, entity_id, coalesce(role_code, '')) where rule_code is not null and status not in ('fait','annule');

create table comments (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id uuid not null,
  author_id uuid not null references users(id),
  body text not null check (length(body) between 1 and 8000),
  mentions uuid[] not null default '{}',
  -- interne : équipe JONAS ; partenaire : visible aussi du fournisseur / transitaire concerné
  visibility text not null default 'interne' check (visibility in ('interne','partenaire')),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index comments_entity_idx on comments (entity_type, entity_id, created_at);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  entity_type text,
  entity_id uuid,
  link text,
  dedupe_key text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user_idx on notifications (user_id, read_at, created_at desc);
create unique index notifications_dedupe_uq on notifications (user_id, dedupe_key) where dedupe_key is not null;

-- Règles de workflow modifiables par l'administrateur (sans développement)
create table workflow_rules (
  code text primary key,
  label text not null,
  event text not null,                 -- ex. order.validated, design.submitted
  conditions jsonb not null default '{}',
  -- [{"type":"task","role":"designer","title":"Créer le packaging","due_days":10,"priority":"haute"}]
  actions jsonb not null,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table integrations (
  code text primary key check (code in ('google_auth','google_drive','gmail','google_calendar','google_sheets','tci','ia')),
  label text not null,
  status text not null default 'non_connecte' check (status in ('non_connecte','configure','actif','erreur')),
  config jsonb not null default '{}',    -- paramètres non secrets uniquement
  last_sync_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

create table sync_log (
  id bigint generated always as identity primary key,
  integration_code text not null references integrations(code),
  at timestamptz not null default now(),
  direction text not null check (direction in ('import','export')),
  entity_type text,
  ok int not null default 0,
  errors int not null default 0,
  detail jsonb
);

-- File de traitements asynchrones (OCR, miniatures, antivirus, relances, synchronisations)
create table jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null default '{}',
  status text not null default 'en_attente' check (status in ('en_attente','en_cours','fait','echec')),
  attempts int not null default 0,
  run_after timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index jobs_pending_idx on jobs (status, run_after) where status = 'en_attente';
