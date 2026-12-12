-- Staging already has these relation tables from the creator that predates management_key.
-- CREATE TABLE IF NOT EXISTS does not add a column, and the config-driven comments
-- and indexes name management_key. A fresh database skips this repair because the
-- tables do not exist yet; 0000-00-01-entity-relations.mts creates the column.

DO $$
BEGIN
  IF to_regclass('public.relation__user__follow__experience_series') IS NOT NULL THEN
    ALTER TABLE relation__user__follow__experience_series
      ADD COLUMN IF NOT EXISTS management_key UUID GENERATED ALWAYS AS (
      pg_catalog.overlay(pg_catalog.overlay(left(encode(sha256(uuid_send(subject_id) || uuid_send(object_id)),
        'hex'), 32), '8', 13, 1), 'a', 17, 1)::uuid
    ) STORED;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.relation__user__subscribe__experience_series') IS NOT NULL THEN
    ALTER TABLE relation__user__subscribe__experience_series
      ADD COLUMN IF NOT EXISTS management_key UUID GENERATED ALWAYS AS (
      pg_catalog.overlay(pg_catalog.overlay(left(encode(sha256(uuid_send(subject_id) || uuid_send(object_id)),
        'hex'), 32), '8', 13, 1), 'a', 17, 1)::uuid
    ) STORED;
  END IF;
END $$;
