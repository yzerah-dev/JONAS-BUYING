-- Retour arrière de 0019 : plus de contrôle serveur du retrait de signature ni de l'accord du fournisseur enregistré par JONAS
drop trigger if exists docs_pf_unsign_guard on public.docs;
drop function if exists public.docs_pf_unsign_guard();
