-- Organisations, people, provider access and sessions (docs/data-model.md).
CREATE TABLE organisations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom                text NOT NULL,
  metier             text NOT NULL CHECK (metier IN ('cabinet_comptable', 'agence_immobiliere', 'cabinet_sante', 'artisan_btp', 'autre')),
  postes_prevus      integer NOT NULL DEFAULT 0,
  estimation_ia      integer,
  disjoncteur_ouvert boolean NOT NULL DEFAULT false,
  demo               boolean NOT NULL DEFAULT false,
  cree_le            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE personnes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id   uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
  nom               text NOT NULL,
  email             text NOT NULL,
  role              text NOT NULL CHECK (role IN ('dirigeant', 'associe', 'prestataire', 'salarie')),
  mot_de_passe_hash text,
  email_verifie_le  timestamptz,
  note_code         text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  note_lue_le       timestamptz,
  cree_le           timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX personnes_email ON personnes (lower(email));

-- A provider (role prestataire) sees the client organisations listed here.
CREATE TABLE acces (
  personne_id     uuid NOT NULL REFERENCES personnes ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
  peut_decider    boolean NOT NULL DEFAULT true,
  PRIMARY KEY (personne_id, organisation_id)
);

-- Only the SHA-256 of a session token is stored.
CREATE TABLE sessions (
  jeton_hash  text PRIMARY KEY,
  personne_id uuid NOT NULL REFERENCES personnes ON DELETE CASCADE,
  cree_le     timestamptz NOT NULL DEFAULT now(),
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '30 days'
);
