-- Paramètres de l'application (valeurs de référence décidées par l'entreprise, jamais devinées par le logiciel)
-- Exemple : taux de change de référence utilisés pour convertir les prix d'achat en euros (clé « fx »).
create table app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
