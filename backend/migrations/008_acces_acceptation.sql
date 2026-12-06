-- A provider added by email must accept before seeing the organisation or deciding for it.
-- Existing access rows count as accepted.
ALTER TABLE acces ADD COLUMN acceptee_le timestamptz DEFAULT now();
