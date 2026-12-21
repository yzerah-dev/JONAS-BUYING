-- ============================================================================
-- JONAS PILOT V2 — 001 Socle : organisations, utilisateurs, rôles, droits,
-- sessions, journal d'audit, classification V1 conservée, référentiels.
-- PostgreSQL 16. Identifiants permanents UUID ; codes métier lisibles uniques.
-- ============================================================================

create table if not exists schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

-- Normalisation pour la recherche (minuscules, sans accents)
create or replace function pilot_norm(t text) returns text
  language sql immutable parallel safe as $$
  select lower(translate(coalesce(t, ''),
    'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖØòóôõöøÙÚÛÜùúûüÝýÿŒœÆæ',
    'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOOooooooUUUUuuuuYyyOoAa'))
$$;

create or replace function pilot_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.row_version := old.row_version + 1;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Organisations et entités juridiques
-- ---------------------------------------------------------------------------
create table legal_entities (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  vat text,
  address text,
  city text,
  country text not null default 'FR',
  gs1_prefix text,
  created_at timestamptz not null default now()
);

create table organizations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('jonas','fournisseur','usine','agent','transitaire','laboratoire','inspecteur','prestataire')),
  name text not null,
  country text,
  -- Lien vers le référentiel métier (fournisseur / transitaire) pour l'isolation des données
  supplier_id uuid,
  forwarder_id uuid,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Utilisateurs, rôles, droits (RBAC + ABAC)
-- ---------------------------------------------------------------------------
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  display_name text not null,
  org_id uuid not null references organizations(id),
  locale text not null default 'fr' check (locale in ('fr','en','zh')),
  avatar_color text,
  title text,
  manager_id uuid references users(id),
  is_active boolean not null default true,
  -- Compte d'administration distinct du compte de travail quotidien
  is_admin_account boolean not null default false,
  mfa_required boolean not null default true,
  is_demo boolean not null default false,
  last_login_at timestamptz,
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version int not null default 1
);
create unique index users_email_uq on users (lower(email));
create trigger users_touch before update on users for each row execute function pilot_touch();

create table roles (
  code text primary key,
  label text not null,
  kind text not null check (kind in ('interne','externe')),
  description text,
  sort int not null default 0
);

create table permissions (
  code text primary key,
  module text not null,
  label text not null,
  sensitive boolean not null default false
);

create table role_permissions (
  role_code text not null references roles(code) on delete cascade,
  permission_code text not null references permissions(code) on delete cascade,
  primary key (role_code, permission_code)
);

create table user_roles (
  user_id uuid not null references users(id) on delete cascade,
  role_code text not null references roles(code),
  granted_by uuid references users(id),
  granted_at timestamptz not null default now(),
  primary key (user_id, role_code)
);

-- Droit accordé ou retiré à une personne (éventuellement temporaire)
create table user_permission_overrides (
  user_id uuid not null references users(id) on delete cascade,
  permission_code text not null references permissions(code),
  granted boolean not null,
  expires_at timestamptz,
  reason text,
  granted_by uuid references users(id),
  created_at timestamptz not null default now(),
  primary key (user_id, permission_code)
);

-- Périmètres (ABAC) : si une personne a au moins un périmètre d'un type,
-- elle est limitée à ces valeurs pour ce type (marque, classification, fournisseur…)
create table user_scopes (
  user_id uuid not null references users(id) on delete cascade,
  scope_type text not null check (scope_type in ('brand','classification','supplier','forwarder','legal_entity','order','project')),
  scope_id uuid not null,
  primary key (user_id, scope_type, scope_id)
);

create table auth_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  provider text not null check (provider in ('google','password','totp','passkey')),
  subject text not null,
  -- Empreinte (scrypt) pour un mot de passe, secret TOTP chiffré : jamais en clair
  secret text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (provider, subject)
);

create table sessions (
  id text primary key, -- empreinte SHA-256 du jeton (le jeton lui-même n'est jamais stocké)
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  mfa_ok boolean not null default false,
  ip text,
  user_agent text,
  revoked_at timestamptz
);
create index sessions_user_idx on sessions (user_id);

create table login_attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  email text,
  ip text,
  success boolean not null,
  reason text
);
create index login_attempts_recent_idx on login_attempts (at desc);

-- ---------------------------------------------------------------------------
-- Journal d'audit : en ajout seul (ni modification ni suppression)
-- ---------------------------------------------------------------------------
create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  user_label text,
  action text not null,
  entity_type text,
  entity_id uuid,
  entity_label text,
  changes jsonb,
  ip text
);
create index audit_entity_idx on audit_log (entity_type, entity_id, at desc);
create index audit_at_idx on audit_log (at desc);

create or replace function audit_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'PILOT : le journal d''audit ne peut être ni modifié ni supprimé';
end $$;
create trigger audit_no_update before update or delete on audit_log for each row execute function audit_append_only();

-- ---------------------------------------------------------------------------
-- CLASSIFICATION V1 CONSERVÉE À L'IDENTIQUE
-- Rayon (1) › Famille (2) › Sous-famille (3) › Sous-sous-famille (4)
-- path = clé V1 exacte (« RAYON › FAMILLE › SOUS-FAMILLE »), code_tci = classCodes V1
-- ---------------------------------------------------------------------------
create table classification_nodes (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references classification_nodes(id) on delete restrict,
  level smallint not null check (level between 1 and 4),
  label text not null,
  path text not null unique,
  code_tci text,
  sort_order int not null default 0,
  source text not null default 'v1' check (source in ('v1','admin')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  check ((level = 1) = (parent_id is null))
);
create unique index classification_sibling_uq on classification_nodes (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), label);
create index classification_parent_idx on classification_nodes (parent_id);

-- Listes de valeurs V1 (univers, saison, gamme, collection, matière, genre, type de pack, tailles…)
create table classification_lists (
  list_key text not null,
  value text not null,
  sort_order int not null default 0,
  source text not null default 'v1' check (source in ('v1','admin')),
  primary key (list_key, value)
);

-- Types de réappro (codification X3 / Scenter) repris de la V1
create table reappro_types (
  code text primary key,
  name text not null,
  rav text not null default ''
);

-- ---------------------------------------------------------------------------
-- Entrepôts
-- ---------------------------------------------------------------------------
create table warehouses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  city text
);

create table schema_info (k text primary key, v text not null);
