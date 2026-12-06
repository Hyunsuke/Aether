-- Fields needed by Henri's decision circuit, notifications and edge cases
-- (backend/src/decisions, backend/src/notifications; issues #11, #20, #33, #34).

-- Workstation state becomes facts (retired, stopped at, silent alert at); etat is computed by etatDuPoste().
ALTER TABLE postes ADD COLUMN retire boolean NOT NULL DEFAULT false;
ALTER TABLE postes ADD COLUMN aether_arrete_le timestamptz;
ALTER TABLE postes ADD COLUMN alerte_silencieux_le timestamptz;
UPDATE postes SET retire = true WHERE etat = 'retire';
UPDATE postes SET aether_arrete_le = now() WHERE etat = 'aether_arrete';
ALTER TABLE postes DROP COLUMN etat;

ALTER TABLE ias ADD COLUMN alerte_envoyee_le timestamptz;

-- An unknown AI with hooks sends its own key (windsurf…), not only the four known agents.
ALTER TABLE actions DROP CONSTRAINT actions_agent_check;

ALTER TABLE personnes ADD COLUMN ntfy_sujet text;

-- Alerts deferred by the one-per-minute limit have no envoyee_le yet.
ALTER TABLE alertes ALTER COLUMN envoyee_le DROP NOT NULL, ALTER COLUMN envoyee_le DROP DEFAULT;
ALTER TABLE alertes ALTER COLUMN canal DROP NOT NULL;
ALTER TABLE alertes DROP CONSTRAINT alertes_canal_check;
ALTER TABLE alertes ADD CONSTRAINT alertes_canal_check CHECK (canal IN ('push', 'email', 'sms', 'ntfy'));
ALTER TABLE alertes ADD COLUMN texte text NOT NULL DEFAULT '';
ALTER TABLE alertes ADD COLUMN url text NOT NULL DEFAULT '';
ALTER TABLE alertes ADD COLUMN aussi_par_email boolean NOT NULL DEFAULT false;
ALTER TABLE alertes ADD COLUMN urgente boolean NOT NULL DEFAULT false;
ALTER TABLE alertes ADD COLUMN cree_le timestamptz NOT NULL DEFAULT now();
CREATE INDEX alertes_differees ON alertes (cree_le) WHERE envoyee_le IS NULL;

CREATE TABLE reglages (
  organisation_id       uuid PRIMARY KEY REFERENCES organisations ON DELETE CASCADE,
  qui_decide            text NOT NULL DEFAULT 'dirigeant' CHECK (qui_decide IN ('dirigeant', 'prestataire', 'premier')),
  delai_minutes         integer NOT NULL DEFAULT 15 CHECK (delai_minutes IN (5, 15, 30)),
  sans_reponse          text NOT NULL DEFAULT 'bloquer' CHECK (sans_reponse IN ('bloquer', 'laisser_passer')),
  heures_calmes         jsonb DEFAULT '{"debut": "19:00", "fin": "08:00", "week_end": true}',
  toujours_bloque       text[] NOT NULL DEFAULT '{}',
  destinataires_rapport uuid[] NOT NULL DEFAULT '{}',
  fuseau                text NOT NULL DEFAULT 'Europe/Paris'
);

CREATE TABLE decisions (
  id                      uuid PRIMARY KEY,
  action_id               uuid NOT NULL UNIQUE REFERENCES actions ON DELETE CASCADE,
  poste_id                uuid NOT NULL REFERENCES postes ON DELETE CASCADE,
  organisation_id         uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
  agent                   text NOT NULL,
  demandee_a              uuid[] NOT NULL DEFAULT '{}',
  question                text NOT NULL,
  pourquoi                text NOT NULL DEFAULT '',
  conseil                 text NOT NULL CHECK (conseil IN ('bloquer', 'autoriser')),
  empreinte               text NOT NULL,
  cree_le                 timestamptz NOT NULL,
  expire_le               timestamptz NOT NULL,
  rappel_envoye_le        timestamptz,
  mot_du_salarie          varchar(280),
  resultat                text CHECK (resultat IN ('autorisee', 'refusee', 'expiree', 'annulee')),
  par                     uuid REFERENCES personnes ON DELETE SET NULL,
  via                     text CHECK (via IN ('telephone', 'console', 'delai', 'disjoncteur')),
  decidee_le              timestamptz,
  revisable_jusquau       timestamptz,
  relance_utilisee_le     timestamptz,
  notification_reportee_a timestamptz,
  notifiee_le             timestamptz,
  -- Previous results when a decision is revised within 24 hours: [{resultat, par, via, decidee_le}].
  historique              jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX decisions_ouvertes ON decisions (organisation_id) WHERE resultat IS NULL;
CREATE INDEX decisions_poste ON decisions (poste_id, cree_le DESC);
CREATE INDEX decisions_organisation ON decisions (organisation_id, cree_le DESC);
