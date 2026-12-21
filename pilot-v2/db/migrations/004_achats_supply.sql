-- ============================================================================
-- 004 Achats et supply chain : sourcing, RFQ, offres, échantillons, commandes,
-- lignes (quantités commandées / produites / expédiées / reçues), paiements,
-- rétroplanning de production, inspections, conteneurs, transport, réceptions,
-- litiges.
-- ============================================================================

create table sourcing_projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  brief text,
  classification_id uuid references classification_nodes(id),
  brand_id uuid references brands(id),
  target_price numeric(14,4),
  target_currency text default 'USD',
  target_qty int,
  status text not null default 'ouvert' check (status in ('ouvert','consultation','negociation','selection','commande','abandonne')),
  buyer_id uuid references users(id),
  due_on date,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references users(id)
);

create table rfqs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references sourcing_projects(id) on delete cascade,
  supplier_id uuid not null references suppliers(id),
  status text not null default 'brouillon' check (status in ('brouillon','envoyee','repondue','relancee','declinee','close')),
  sent_at timestamptz,
  due_on date,
  reminders int not null default 0,
  created_at timestamptz not null default now()
);
create index rfqs_supplier_idx on rfqs (supplier_id);

create table offers (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid references rfqs(id) on delete cascade,
  project_id uuid references sourcing_projects(id),
  supplier_id uuid not null references suppliers(id),
  product_id uuid references products(id),
  designation text,
  price numeric(14,4),
  currency text not null default 'USD',
  incoterm text default 'FOB',
  moq int,
  lead_time_days int,
  payment_terms text,
  tooling_cost numeric(14,2),
  valid_until date,
  status text not null default 'recue' check (status in ('attendue','recue','negociation','retenue','refusee')),
  rounds jsonb not null default '[]',
  v1_id text unique,
  created_at timestamptz not null default now(),
  created_by uuid references users(id)
);
create index offers_supplier_idx on offers (supplier_id);
create index offers_product_idx on offers (product_id);

create table samples (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references products(id),
  supplier_id uuid references suppliers(id),
  version int not null default 1,
  requested_on date not null default current_date,
  expected_on date,
  tracking text,
  received_on date,
  cost numeric(12,2),
  status text not null default 'demande' check (status in ('demande','envoye','recu','valide','refuse','correction')),
  comment text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id)
);

-- ---------------------------------------------------------------------------
-- Commandes (proformas / bons de commande)
-- ---------------------------------------------------------------------------
create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,             -- ex. PF-2026-0146 (identifiant V1 conservé)
  supplier_id uuid not null references suppliers(id),
  legal_entity_id uuid references legal_entities(id),
  title text,
  currency text not null default 'USD',
  incoterm text default 'FOB',
  status text not null default 'brouillon' check (status in ('brouillon','a_valider','valide','envoye','confirme','en_production','pret','charge','en_transit','arrive','receptionne','cloture','annule')),
  po_number text,
  pi_number text,
  supplier_order text,
  tci_order text,
  order_date date,
  etd date,
  eta date,
  deposit_pct numeric(5,2),
  deposit_amount numeric(14,2),
  payment_terms text,
  buyer_id uuid references users(id),
  root_order_id uuid references purchase_orders(id), -- expédition partielle / reliquat
  part_no int,
  v1_status text,
  v1_id text unique,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  row_version int not null default 1,
  signed_at timestamptz,
  signed_by uuid references users(id),
  cancelled_at timestamptz,
  cancel_reason text
);
create trigger purchase_orders_touch before update on purchase_orders for each row execute function pilot_touch();
create index purchase_orders_supplier_idx on purchase_orders (supplier_id);
create index purchase_orders_status_idx on purchase_orders (status);

create table order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references purchase_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  qty_ordered int not null check (qty_ordered >= 0),
  qty_produced int not null default 0 check (qty_produced >= 0),
  qty_shipped int not null default 0 check (qty_shipped >= 0),
  qty_received int not null default 0 check (qty_received >= 0),
  unit_price numeric(14,4),               -- donnée sensible (masquée sans « prix d'achat »)
  cbm numeric(10,4),
  sort_order int not null default 0
);
create index order_lines_order_idx on order_lines (order_id);
create index order_lines_product_idx on order_lines (product_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references purchase_orders(id),
  kind text not null check (kind in ('acompte','solde','autre')),
  amount numeric(14,2) not null check (amount > 0),
  currency text not null,
  due_on date,
  status text not null default 'prevu' check (status in ('prevu','demande','valide','paye','annule')),
  -- Séparation des responsabilités : demande, validation et confirmation par des personnes différentes
  requested_by uuid references users(id),
  requested_at timestamptz,
  approved_by uuid references users(id),
  approved_at timestamptz,
  paid_confirmed_by uuid references users(id),
  paid_at timestamptz,
  proof_document_id uuid references documents(id),
  note text,
  created_at timestamptz not null default now(),
  check (approved_by is null or approved_by <> requested_by),
  check (paid_confirmed_by is null or paid_confirmed_by <> approved_by)
);
create index payments_order_idx on payments (order_id);

-- Rétroplanning : étapes datées, dépendances, retard motivé
create table production_steps (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references purchase_orders(id) on delete cascade,
  code text not null,
  label text not null,
  planned_on date,
  actual_on date,
  owner_id uuid references users(id),
  owner_role text,
  depends_on text[] not null default '{}',
  status text not null default 'a_venir' check (status in ('a_venir','en_cours','fait','en_retard','bloque','sans_objet')),
  delay_reason text,
  comment text,
  sort_order int not null default 0,
  unique (order_id, code)
);

create table inspections (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references purchase_orders(id),
  product_id uuid references products(id),
  kind text not null check (kind in ('avant_production','en_cours','finale','chargement')),
  planned_on date,
  done_on date,
  inspector_org_id uuid references organizations(id),
  aql text,
  result text check (result in ('conforme','non_conforme','reserve')),
  decision text check (decision in ('chargement_autorise','chargement_refuse','nouvelle_inspection')),
  report jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Conteneurs et transport
-- ---------------------------------------------------------------------------
create table containers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,            -- ex. PLAN-065 (V1)
  number text,                          -- n° conteneur (ex. TLLU5924359)
  size text check (size in ('20','40','40HC','LCL','autre')),
  forwarder_id uuid references forwarders(id),
  booking_no text,
  carrier text,
  vessel text,
  pol text,
  pod text,
  final_destination text,
  warehouse_id uuid references warehouses(id),
  loading_on date,
  etd date,
  eta date,
  etd_actual date,
  eta_actual date,
  status text not null default 'a_planifier' check (status in ('a_planifier','a_booker','booke','charge','en_transit','arrive','dedouane','livre','receptionne')),
  cbm numeric(10,3),
  weight_kg numeric(12,2),
  cost_planned numeric(14,2),
  cost_actual numeric(14,2),
  cost_currency text default 'USD',
  v1_id text unique,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version int not null default 1
);
create trigger containers_touch before update on containers for each row execute function pilot_touch();

-- Une commande peut partir dans plusieurs conteneurs, un conteneur porter plusieurs commandes
create table container_lines (
  container_id uuid not null references containers(id) on delete cascade,
  order_line_id uuid not null references order_lines(id),
  qty int not null check (qty > 0),
  cartons int,
  primary key (container_id, order_line_id)
);
create table container_orders (
  container_id uuid not null references containers(id) on delete cascade,
  order_id uuid not null references purchase_orders(id),
  primary key (container_id, order_id)
);
create index container_orders_order_idx on container_orders (order_id);

create table shipment_events (
  id uuid primary key default gen_random_uuid(),
  container_id uuid not null references containers(id) on delete cascade,
  at timestamptz not null,
  code text not null,
  label text not null,
  location text,
  source text not null default 'manuel',
  created_by uuid references users(id)
);

create table receptions (
  id uuid primary key default gen_random_uuid(),
  container_id uuid references containers(id),
  warehouse_id uuid references warehouses(id),
  received_on date,
  status text not null default 'prevue' check (status in ('prevue','en_cours','partielle','terminee','avec_reserves')),
  notes text,
  sent_to_tci_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references users(id)
);
create table reception_lines (
  reception_id uuid not null references receptions(id) on delete cascade,
  order_line_id uuid not null references order_lines(id),
  qty_expected int not null,
  qty_received int not null,
  cartons_damaged int not null default 0,
  note text,
  primary key (reception_id, order_line_id)
);

create table disputes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  product_id uuid references products(id),
  supplier_id uuid references suppliers(id),
  order_id uuid references purchase_orders(id),
  container_id uuid references containers(id),
  lot text,
  reason text not null,
  severity text not null default 'moyenne' check (severity in ('faible','moyenne','haute','critique')),
  qty_impacted int,
  amount numeric(14,2),
  currency text default 'EUR',
  resolution text check (resolution in ('action_corrective','remplacement','avoir','indemnisation','sans_suite')),
  status text not null default 'ouvert' check (status in ('ouvert','en_cours','attente_fournisseur','resolu','clos')),
  owner_id uuid references users(id),
  due_on date,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  closed_at timestamptz
);
