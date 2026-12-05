-- Signup verification codes, login requests confirmed on the phone ("C'est moi"),
-- and the phone push subscriptions of a person (docs/data-model.md).
ALTER TABLE personnes ADD COLUMN appareils_notification jsonb NOT NULL DEFAULT '[]';

CREATE TABLE codes_verification (
  personne_id uuid PRIMARY KEY REFERENCES personnes ON DELETE CASCADE,
  code_hash   text NOT NULL,
  essais      integer NOT NULL DEFAULT 0,
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '15 minutes'
);

CREATE TABLE demandes_connexion (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personne_id uuid NOT NULL REFERENCES personnes ON DELETE CASCADE,
  -- ouverte: the session was handed out once, the request cannot be reused.
  etat        text NOT NULL DEFAULT 'en_attente' CHECK (etat IN ('en_attente', 'acceptee', 'refusee', 'ouverte')),
  lieu        text NOT NULL DEFAULT '',
  cree_le     timestamptz NOT NULL DEFAULT now(),
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '5 minutes'
);
