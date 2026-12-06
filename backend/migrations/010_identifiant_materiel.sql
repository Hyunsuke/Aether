-- Un ordinateur = une ligne : le Mac envoie à l'enrôlement une empreinte de son identifiant matériel
-- (sha256 de « aether: » + IOPlatformUUID, jamais l'identifiant lui-même). Se reconnecter, délier puis
-- relier, ou réinstaller réutilise la ligne du Mac (et son historique) au lieu d'en créer une autre.
ALTER TABLE postes ADD COLUMN IF NOT EXISTS identifiant_materiel text;
CREATE INDEX IF NOT EXISTS postes_identifiant_materiel ON postes (organisation_id, identifiant_materiel)
  WHERE identifiant_materiel IS NOT NULL;
