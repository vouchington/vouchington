-- Current values that administrators saved. Valkey holds a copy that services read.
CREATE TABLE IF NOT EXISTS dynamic_configuration_values (
  id uuid CONSTRAINT dynamic_configuration_values_pkey PRIMARY KEY DEFAULT uuidv7(),
  configuration_key text NOT NULL CONSTRAINT dynamic_configuration_values_configuration_key_key UNIQUE,
  fields jsonb NOT NULL,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CONSTRAINT dynamic_configuration_values_fields_object CHECK (jsonb_typeof(fields) = 'object')
);

COMMENT ON TABLE dynamic_configuration_values IS 'Current dynamic configuration values that administrators saved, one row per configuration. Valkey holds a copy that refills from this table.
Retention window: one row per configuration key, kept while the configuration exists. Holds no personal data.
Retention owner: saveDynamicConfigChange, which replaces the row on every change';
COMMENT ON COLUMN dynamic_configuration_values.id IS 'Surrogate identifier; the configuration key is the natural key.';
COMMENT ON COLUMN dynamic_configuration_values.configuration_key IS 'DynamicConfig key from the code registry, without the Valkey prefix.';
COMMENT ON COLUMN dynamic_configuration_values.fields IS 'Saved field values by name. A field without one uses the default in the code. Always read and replaced whole.';
COMMENT ON COLUMN dynamic_configuration_values.created_at IS 'When an administrator first saved a value for this configuration.';

-- Append-only audit log for DynamicConfig changes made by administrators.
CREATE TABLE IF NOT EXISTS dynamic_configuration_revisions (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  configuration_key       text NOT NULL,
  revised_by_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  revision_type revision_types NOT NULL,
  changes jsonb NOT NULL,
  created_at       timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);

CREATE INDEX IF NOT EXISTS idx_dynamic_configuration_revisions__revised_by_id
  ON dynamic_configuration_revisions (revised_by_id) WHERE revised_by_id IS NOT NULL;

-- Index on configuration_key + id DESC (id is UUIDv7 so DESC is chronological descending).
-- Virtual generated columns cannot be indexed directly.
CREATE INDEX IF NOT EXISTS idx_dynamic_configuration_revisions__configuration_key
  ON dynamic_configuration_revisions (configuration_key, id DESC);

COMMENT ON TABLE dynamic_configuration_revisions IS 'Append-only audit log of dynamic configuration changes made by administrators.
Retention window: Cleanup removes revisions older than 12 calendar months when they fall outside the newest config_history_retained_revisions_per_key revisions for their configuration key. The count defaults to 50 and ranges from 50 to 500.
Retention owner: runDataRetentionCleanup, history cleanup (cleanupHistories), dynamic_configuration_revisions pass';
COMMENT ON COLUMN dynamic_configuration_revisions.configuration_key IS 'DynamicConfig key identifying which configuration was changed.';
COMMENT ON COLUMN dynamic_configuration_revisions.revised_by_id IS 'Administrator who made the change; SET NULL on user deletion.';
COMMENT ON COLUMN dynamic_configuration_revisions.revision_type IS 'Configuration edit operation.';
COMMENT ON COLUMN dynamic_configuration_revisions.changes IS 'Per-field before/after differences; unchanged fields are omitted.';
CREATE TRIGGER trigger_dynamic_configuration_revisions_append_only BEFORE UPDATE OR DELETE ON dynamic_configuration_revisions FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation('revised_by_id');
