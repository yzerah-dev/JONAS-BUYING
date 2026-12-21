-- ============================================================================
-- 003 DAM et GED : fichiers (contenu adressé par empreinte), médias, documents,
-- versions, associations multiples, circuits de validation.
-- Une ancienne version n'est jamais remplacée : chaque dépôt crée une version.
-- ============================================================================

create table files (
  id uuid primary key default gen_random_uuid(),
  sha256 text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  mime text not null,
  original_name text not null,
  storage_key text not null,           -- emplacement dans le stockage (disque chiffré / objet S3)
  scan_status text not null default 'en_attente' check (scan_status in ('en_attente','sain','infecte','non_analyse')),
  scanned_at timestamptz,
  width int,
  height int,
  pages int,
  ocr_text text,
  drive_file_id text,                  -- copie Google Drive (si synchronisée)
  created_at timestamptz not null default now(),
  created_by uuid references users(id)
);
create index files_sha_idx on files (sha256);

-- Aperçus (miniature / basse définition) dérivés d'un fichier
create table file_renditions (
  file_id uuid not null references files(id) on delete cascade,
  kind text not null check (kind in ('miniature','apercu','web')),
  rendition_file_id uuid not null references files(id),
  primary key (file_id, kind)
);

-- ---------------------------------------------------------------------------
-- DAM
-- ---------------------------------------------------------------------------
create table media_assets (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  kind text not null check (kind in ('photo','packshot','detouree','ambiance','video','3d','illustrator','photoshop','pdf','logo','charte','mockup','packaging','bat','gabarit','plan_decoupe','notice','production','controle_qualite','autre')),
  tags text[] not null default '{}',
  brand_id uuid references brands(id),
  collection text,
  is_official boolean not null default false,
  usage_rights text,
  rights_expires_on date,
  is_example boolean not null default false,  -- photo d'exemple (pas un vrai article JONAS)
  credit text,
  current_version int not null default 1,
  status text not null default 'actif' check (status in ('actif','archive','corbeille')),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  row_version int not null default 1
);
create trigger media_touch before update on media_assets for each row execute function pilot_touch();

create table media_versions (
  asset_id uuid not null references media_assets(id) on delete cascade,
  version int not null,
  file_id uuid not null references files(id),
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  primary key (asset_id, version)
);

create table media_links (
  asset_id uuid not null references media_assets(id) on delete cascade,
  entity_type text not null check (entity_type in ('product','brand','order','supplier','container','design_project','dispute','sample','inspection')),
  entity_id uuid not null,
  role text not null default 'galerie' check (role in ('principale','galerie','packaging','production','qualite','autre')),
  sort_order int not null default 0,
  primary key (asset_id, entity_type, entity_id)
);
create index media_links_entity_idx on media_links (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- GED
-- ---------------------------------------------------------------------------
create table document_types (
  code text primary key,
  label text not null,
  family text not null check (family in ('achats','marketing','juridique','finance','qualite','logistique','autre')),
  confidentiality text not null default 'interne' check (confidentiality in ('interne','finance','juridique','partenaire')),
  expires boolean not null default false,
  circuit_code text,
  retention_years int
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  type_code text not null references document_types(code),
  status text not null default 'brouillon' check (status in ('brouillon','en_validation','valide','refuse','archive','corbeille')),
  confidentiality text not null default 'interne' check (confidentiality in ('interne','finance','juridique','partenaire')),
  current_version int not null default 1,
  doc_date date,
  expires_on date,
  tags text[] not null default '{}',
  -- Déposé par un partenaire (fournisseur, transitaire, labo) : visible de son organisation
  owner_org_id uuid references organizations(id),
  supplier_id uuid references suppliers(id),
  forwarder_id uuid references forwarders(id),
  -- Proposition IA à vérifier (type, montants, dates…) ; jamais appliquée sans validation humaine
  extracted jsonb,
  extracted_status text check (extracted_status in ('propose','verifie','rejete')),
  is_example boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  row_version int not null default 1,
  deleted_at timestamptz,
  deleted_by uuid references users(id)
);
create trigger documents_touch before update on documents for each row execute function pilot_touch();
create index documents_type_idx on documents (type_code);
create index documents_supplier_idx on documents (supplier_id);
create index documents_expiry_idx on documents (expires_on) where expires_on is not null;

create table document_versions (
  document_id uuid not null references documents(id) on delete cascade,
  version int not null,
  file_id uuid not null references files(id),
  note text,
  -- Version approuvée : figée (aucune modification, aucune suppression)
  locked boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  primary key (document_id, version)
);

create or replace function document_version_guard() returns trigger language plpgsql as $$
begin
  if old.locked then
    raise exception 'PILOT : la version % de ce document est validée et figée ; déposez une nouvelle version', old.version;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger document_versions_guard before update or delete on document_versions for each row execute function document_version_guard();

create table document_links (
  document_id uuid not null references documents(id) on delete cascade,
  entity_type text not null check (entity_type in ('product','brand','order','supplier','container','project','design_project','dispute','sample','license','inspection')),
  entity_id uuid not null,
  primary key (document_id, entity_type, entity_id)
);
create index document_links_entity_idx on document_links (entity_type, entity_id);

create table document_access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  document_id uuid,
  file_id uuid,
  action text not null check (action in ('apercu','telechargement','partage','zip')),
  ip text
);

-- Pièces attendues par catégorie / marché (dossier documentaire automatique)
create table document_requirements (
  id uuid primary key default gen_random_uuid(),
  classification_id uuid references classification_nodes(id), -- null = tous les articles
  market text,
  type_code text not null references document_types(code),
  criticity text not null default 'bloquant' check (criticity in ('info','important','bloquant')),
  legal boolean not null default false, -- obligation légale : aucune dérogation possible
  note text
);

-- ---------------------------------------------------------------------------
-- Circuits de validation (BAT, documents, commandes, paiements)
-- ---------------------------------------------------------------------------
create table validation_circuits (
  code text primary key,
  label text not null,
  -- [{"step":1,"label":"Marketing","roles":["marketing","direction_generale"]}, …]
  steps jsonb not null,
  parallel boolean not null default false
);

create table validation_requests (
  id uuid primary key default gen_random_uuid(),
  circuit_code text not null references validation_circuits(code),
  entity_type text not null,
  entity_id uuid not null,
  entity_version int,
  status text not null default 'en_cours' check (status in ('en_cours','approuve','refuse','correction','annule')),
  current_step int not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  closed_at timestamptz
);
create index validation_requests_entity_idx on validation_requests (entity_type, entity_id);

create table validation_decisions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references validation_requests(id) on delete cascade,
  step int not null,
  decision text not null check (decision in ('approuve','refuse','correction')),
  comment text,
  decided_by uuid not null references users(id),
  decided_at timestamptz not null default now()
);
