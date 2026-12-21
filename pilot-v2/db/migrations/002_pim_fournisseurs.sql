-- ============================================================================
-- 002 Référentiel : marques, licences, fournisseurs, transitaires, clients,
-- articles (PIM), variantes, assortiments, conditionnements, attributs, prix.
-- ============================================================================

create table brands (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  kind text not null default 'propre' check (kind in ('propre','licence','fournisseur','autre')),
  color text,
  description text,
  pantones text[],
  fonts text[],
  v1_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version int not null default 1
);
create trigger brands_touch before update on brands for each row execute function pilot_touch();

create table licenses (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id),
  licensor text not null,
  territories text[] not null default '{}',
  starts_on date,
  ends_on date,
  royalty_pct numeric(6,3),
  -- Familles autorisées : nœuds de la classification (et leurs descendants)
  allowed_classification_ids uuid[] not null default '{}',
  restrictions text,
  status text not null default 'active' check (status in ('active','a_renouveler','expiree','suspendue')),
  created_at timestamptz not null default now()
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  country text,
  city text,
  address text,
  website text,
  currency text not null default 'USD',
  incoterm text,
  payment_terms text,
  families text[] not null default '{}',
  certifications text[] not null default '{}',
  status text not null default 'actif' check (status in ('prospect','actif','suspendu','archive')),
  credit_limit numeric(14,2),
  -- Coordonnées bancaires : table séparée, accès Finance, contrôle renforcé
  notes text,
  v1_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version int not null default 1
);
create trigger suppliers_touch before update on suppliers for each row execute function pilot_touch();

create table supplier_contacts (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  name text not null,
  role text,
  email text,
  phone text,
  wechat text,
  is_main boolean not null default false
);

create table supplier_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id),
  iban_or_account text not null,
  swift text,
  bank_name text,
  beneficiary text,
  status text not null default 'a_verifier' check (status in ('a_verifier','verifie','refuse','remplace')),
  -- Vérification indépendante (rappel du fournisseur sur un numéro connu) par une autre personne
  requested_by uuid references users(id),
  verified_by uuid references users(id),
  verified_at timestamptz,
  verification_note text,
  created_at timestamptz not null default now(),
  check (verified_by is null or verified_by <> requested_by)
);

create table factories (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  name text not null,
  country text,
  address text,
  audit_status text
);

create table forwarders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  email text,
  phone text,
  created_at timestamptz not null default now()
);

alter table organizations add constraint organizations_supplier_fk foreign key (supplier_id) references suppliers(id);
alter table organizations add constraint organizations_forwarder_fk foreign key (forwarder_id) references forwarders(id);

create table customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  country text not null default 'FR',
  channel text
);

-- ---------------------------------------------------------------------------
-- Articles (fiche article permanente : jamais dupliquée par une commande)
-- ---------------------------------------------------------------------------
create table products (
  id uuid primary key default gen_random_uuid(),
  ref text unique,                -- référence interne JONAS
  ean text,                       -- EAN-13 / GTIN
  tci_ref text,                   -- référence ERP TCI (ancienne référence V1)
  kind text not null default 'article' check (kind in ('article','display','assortiment','multipack','coffret','lot')),
  parent_id uuid references products(id), -- article parent pour les variantes
  variant_axes jsonb not null default '{}', -- ex. {"couleur":"Rouge","taille":"M"}
  name text not null,
  name_long text,
  description_fr text,
  description_en text,
  marketing_pitch text,
  brand_id uuid references brands(id),
  license_id uuid references licenses(id),
  classification_id uuid references classification_nodes(id),
  univers text,
  collection text,
  saison text,
  gamme text,
  reappro text references reappro_types(code),
  gender text,
  material text,
  sizes text,
  color text,
  pantone text,
  color_hex text,
  country_of_origin text,
  hs_code text,
  duty_pct numeric(6,3),
  antidumping_pct numeric(6,3),
  status text not null default 'developpement' check (status in ('idee','sourcing','developpement','actif','arrete','archive')),
  dev_stage smallint not null default 0,
  target_qty int,
  buyer_id uuid references users(id),
  product_manager_id uuid references users(id),
  designer_id uuid references users(id),
  markets text[] not null default '{FR}',
  -- Valeurs de classification telles qu'enregistrées en V1 (contrôle de migration)
  v1_classification jsonb,
  v1_id text unique,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  row_version int not null default 1,
  archived_at timestamptz,
  search_text text generated always as (pilot_norm(coalesce(ref,'') || ' ' || coalesce(ean,'') || ' ' || coalesce(tci_ref,'') || ' ' || name || ' ' || coalesce(name_long,''))) stored
);
create trigger products_touch before update on products for each row execute function pilot_touch();
create index products_classification_idx on products (classification_id);
create index products_brand_idx on products (brand_id);
create index products_parent_idx on products (parent_id);
create index products_status_idx on products (status);
create index products_ean_idx on products (ean);
create index products_search_idx on products using gin (to_tsvector('simple', search_text));

create table product_suppliers (
  product_id uuid not null references products(id) on delete cascade,
  supplier_id uuid not null references suppliers(id),
  supplier_ref text,
  is_main boolean not null default false,
  moq int,
  lead_time_days int,
  primary key (product_id, supplier_id)
);
create index product_suppliers_supplier_idx on product_suppliers (supplier_id);

-- Composition des assortiments, displays, coffrets, lots
create table product_components (
  parent_product_id uuid not null references products(id) on delete cascade,
  component_product_id uuid not null references products(id),
  qty int not null check (qty > 0),
  primary key (parent_product_id, component_product_id),
  check (parent_product_id <> component_product_id)
);

-- Niveaux de conditionnement : unité, inner, master, display, palette
create table packaging_levels (
  product_id uuid not null references products(id) on delete cascade,
  level text not null check (level in ('unite','inner','master','display','palette')),
  length_cm numeric(8,2),
  width_cm numeric(8,2),
  height_cm numeric(8,2),
  gross_kg numeric(10,3),
  net_kg numeric(10,3),
  units_per int,            -- pièces dans ce niveau (PCB pour le master, SPCB pour l'inner)
  barcode text,             -- EAN / ITF-14 / GS1-128
  per_layer int,            -- cartons par couche (palette)
  layers int,               -- couches par palette
  stackable boolean,
  constraints text,
  primary key (product_id, level)
);

-- Attributs dynamiques par nœud de classification (hérités par les descendants)
create table attribute_definitions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  label jsonb not null,              -- {"fr":"Contenance","en":"Capacity"}
  data_type text not null check (data_type in ('texte','nombre','booleen','liste','multi','date')),
  unit text,
  allowed_values jsonb,
  required boolean not null default false,
  classification_id uuid references classification_nodes(id),
  markets text[],
  validation jsonb,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references users(id)
);

create table attribute_values (
  product_id uuid not null references products(id) on delete cascade,
  attribute_id uuid not null references attribute_definitions(id),
  lang text not null default '',
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  primary key (product_id, attribute_id, lang)
);

-- Prix (données sensibles) : historique conservé, jamais écrasé
create table product_prices (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  kind text not null check (kind in ('achat','revient_prev','revient_reel','vente_ht','pvc','promo','client')),
  amount numeric(14,4) not null check (amount >= 0),
  currency text not null default 'EUR',
  incoterm text,
  supplier_id uuid references suppliers(id),
  customer_id uuid references customers(id),
  market text,
  valid_from date not null default current_date,
  valid_to date,
  source_type text,
  source_id uuid,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id)
);
create index product_prices_idx on product_prices (product_id, kind, valid_from desc);

create table product_customers (
  product_id uuid not null references products(id) on delete cascade,
  customer_id uuid not null references customers(id),
  note text,
  primary key (product_id, customer_id)
);

create table translations (
  entity_type text not null,
  entity_id uuid not null,
  field text not null,
  lang text not null,
  text text not null,
  status text not null default 'a_valider' check (status in ('ia','a_valider','valide')),
  validated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  primary key (entity_type, entity_id, field, lang)
);

-- Favoris, derniers consultés, vues enregistrées
create table favorites (
  user_id uuid not null references users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, entity_type, entity_id)
);
create table recent_views (
  user_id uuid not null references users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  viewed_at timestamptz not null default now(),
  primary key (user_id, entity_type, entity_id)
);
create table saved_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  module text not null,
  name text not null,
  config jsonb not null,
  created_at timestamptz not null default now()
);
