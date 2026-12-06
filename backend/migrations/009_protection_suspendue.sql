-- Le dirigeant (ou le prestataire qui décide) suspend Aether sur un poste : ses actions passent sans
-- vérification jusqu'à ce qu'il la réactive. Le salarié, lui, ne peut pas l'arrêter (#Henri).
ALTER TABLE postes ADD COLUMN IF NOT EXISTS protection_suspendue_le timestamptz;
ALTER TABLE postes ADD COLUMN IF NOT EXISTS protection_suspendue_par uuid REFERENCES personnes(id) ON DELETE SET NULL;
