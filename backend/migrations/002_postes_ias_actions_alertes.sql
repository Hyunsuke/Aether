-- Workstations, discovered AIs, agent actions and alert log (docs/data-model.md).
CREATE TABLE postes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id   uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
  personne_id       uuid REFERENCES personnes ON DELETE SET NULL,
  nom               text NOT NULL,
  systeme           text NOT NULL DEFAULT '',
  version_agent     text NOT NULL DEFAULT '',
  jeton_hash        text NOT NULL UNIQUE,
  enrole_le         timestamptz NOT NULL DEFAULT now(),
  dernier_signal_le timestamptz NOT NULL DEFAULT now(),
  -- Stored states only; eteint and silencieux are computed from dernier_signal_le.
  etat              text NOT NULL DEFAULT 'actif' CHECK (etat IN ('actif', 'aether_arrete', 'en_conge', 'retire')),
  en_conge_jusquau  date,
  agents_branches   text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX postes_organisation ON postes (organisation_id);

CREATE TABLE ias (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poste_id           uuid NOT NULL REFERENCES postes ON DELETE CASCADE,
  cle                text NOT NULL,
  nom                text NOT NULL,
  editeur            text NOT NULL DEFAULT '',
  categorie          text NOT NULL CHECK (categorie IN ('application', 'agent_ligne_de_commande', 'editeur_de_code', 'modele_local', 'extension', 'programme_inconnu')),
  indices            integer[] NOT NULL DEFAULT '{}',
  statut             text NOT NULL DEFAULT 'a_regarder' CHECK (statut IN ('ok', 'a_regarder', 'bloque')),
  pourquoi           text NOT NULL DEFAULT '',
  correction         text,
  controle           text NOT NULL CHECK (controle IN ('action_par_action', 'detection_et_coupure', 'detection_seule')),
  details_techniques text[] NOT NULL DEFAULT '{}',
  fournisseurs       text[] NOT NULL DEFAULT '{}',
  premiere_vue_le    timestamptz NOT NULL DEFAULT now(),
  derniere_vue_le    timestamptz NOT NULL DEFAULT now(),
  validee_par        uuid REFERENCES personnes ON DELETE SET NULL,
  validee_le         timestamptz,
  UNIQUE (poste_id, cle)
);

CREATE TABLE actions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poste_id    uuid NOT NULL REFERENCES postes ON DELETE CASCADE,
  agent       text NOT NULL CHECK (agent IN ('claude-code', 'cursor', 'gemini-cli', 'codex')),
  session_id  text,
  dossier     text NOT NULL DEFAULT '',
  outil       text NOT NULL DEFAULT '',
  type        text NOT NULL CHECK (type IN ('commande', 'lecture', 'ecriture', 'suppression', 'envoi', 'web', 'outil_mcp', 'sous_agent', 'autre')),
  resume      varchar(240) NOT NULL DEFAULT '',
  cible       text,
  destination text,
  regle_cle   text,
  verdict     text NOT NULL CHECK (verdict IN ('ok', 'a_regarder', 'bloque')),
  raison      text,
  etat        text NOT NULL CHECK (etat IN ('autorisee', 'refusee', 'en_attente', 'expiree')),
  cree_le     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX actions_poste_date ON actions (poste_id, cree_le);

CREATE TABLE alertes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
  type            text NOT NULL CHECK (type IN ('decision', 'connexion', 'poste_silencieux', 'aether_arrete', 'ia_inconnue', 'rafale')),
  objet_id        uuid,
  titre           text NOT NULL DEFAULT '',
  conseil         text NOT NULL DEFAULT '',
  personne_id     uuid REFERENCES personnes ON DELETE SET NULL,
  canal           text NOT NULL CHECK (canal IN ('push', 'email', 'sms')),
  envoyee_le      timestamptz NOT NULL DEFAULT now(),
  lue_le          timestamptz
);
CREATE INDEX alertes_organisation_date ON alertes (organisation_id, envoyee_le);
