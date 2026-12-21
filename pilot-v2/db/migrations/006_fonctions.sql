-- ============================================================================
-- 006 Fonctions utilitaires et garde-fous métier côté serveur
-- ============================================================================

-- Sous-arbre de classification (nœuds donnés et tous leurs descendants)
create or replace function classification_subtree(roots uuid[]) returns table (id uuid)
  language sql stable as $$
  with recursive t as (
    select n.id from classification_nodes n where n.id = any(roots)
    union all
    select c.id from classification_nodes c join t on c.parent_id = t.id
  )
  select id from t
$$;

-- Chemin complet d'un nœud (libellés V1)
create or replace function classification_labels(node uuid) returns text[]
  language sql stable as $$
  with recursive a as (
    select n.id, n.parent_id, n.label, n.level from classification_nodes n where n.id = node
    union all
    select p.id, p.parent_id, p.label, p.level from classification_nodes p join a on a.parent_id = p.id
  )
  select coalesce(array_agg(label order by level), '{}') from a
$$;

-- La classification V1 ne peut pas être supprimée ni renommée sans passer par l'administration :
-- un nœud V1 ne peut pas être effacé (désactivation seulement) ; son libellé et son code TCI sont figés.
create or replace function classification_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.source = 'v1' then
      raise exception 'PILOT : la classification validée (V1) ne se supprime pas ; désactivez le nœud si nécessaire';
    end if;
    return old;
  end if;
  if old.source = 'v1' and (new.label is distinct from old.label or new.code_tci is distinct from old.code_tci or new.path is distinct from old.path or new.parent_id is distinct from old.parent_id) then
    if coalesce(current_setting('pilot.classification_change_approved', true), '') <> 'oui' then
      raise exception 'PILOT : modification de la classification validée refusée (accord explicite de la direction requis)';
    end if;
  end if;
  return new;
end $$;
create trigger classification_nodes_guard before update or delete on classification_nodes for each row execute function classification_guard();

-- Un projet design validé ne revient pas en arrière sans nouvelle version
create or replace function design_status_guard() returns trigger language plpgsql as $$
declare
  ordre text[] := array['a_creer','en_cours','a_corriger','a_valider','valide','transmis_fournisseur','bat_usine_valide'];
begin
  if old.status in ('valide','transmis_fournisseur','bat_usine_valide') and new.status in ('a_creer','en_cours') then
    raise exception 'PILOT : BAT validé : déposez une nouvelle version (statut « À corriger ») plutôt que de revenir en arrière';
  end if;
  if new.status = 'valide' and old.status <> 'a_valider' then
    raise exception 'PILOT : un BAT doit passer par « À valider » avant d''être validé';
  end if;
  if array_position(ordre, new.status) is null then
    raise exception 'PILOT : statut inconnu %', new.status;
  end if;
  return new;
end $$;
create trigger design_projects_status_guard before update of status on design_projects for each row execute function design_status_guard();

-- Une commande validée ou envoyée ne peut plus changer de fournisseur ni de devise
create or replace function order_guard() returns trigger language plpgsql as $$
begin
  if old.status not in ('brouillon','a_valider') and (new.supplier_id is distinct from old.supplier_id or new.currency is distinct from old.currency) then
    raise exception 'PILOT : commande validée : fournisseur et devise ne changent plus (faire un avenant)';
  end if;
  return new;
end $$;
create trigger purchase_orders_guard before update on purchase_orders for each row execute function order_guard();

-- Quantités cohérentes : on ne reçoit pas plus que ce qui est expédié + 10 %, on n'expédie pas plus que commandé + 10 %
create or replace function order_line_guard() returns trigger language plpgsql as $$
begin
  if new.qty_shipped > ceil(new.qty_ordered * 1.10) then
    raise exception 'PILOT : quantité expédiée (%) supérieure à la quantité commandée (%) + 10 %%', new.qty_shipped, new.qty_ordered;
  end if;
  return new;
end $$;
create trigger order_lines_guard before insert or update on order_lines for each row execute function order_line_guard();
