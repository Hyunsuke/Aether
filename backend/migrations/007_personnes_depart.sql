-- An employee or partner who leaves: kept for the history (decisions, actions), but no session,
-- no login, no Mac, and no longer listed nor asked to decide.
ALTER TABLE personnes ADD COLUMN partie_le timestamptz;
