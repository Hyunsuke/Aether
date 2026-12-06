-- A workstation changing user archives its previous history (PATCH /v1/postes/{id} personne_id).
ALTER TABLE actions ADD COLUMN archivee_le timestamptz;
