import { GENERATED_FINITE_VALUES } from '../finite-values/index.mts'

/* v8 ignore start -- run by the fixed migration runner (FIXED_MIGRATION_MODULES); verified by db:migrate and schema-finite-enums.test.mts (backend-postgres-schema runs without --coverage). */
/** Run by the fixed migration runner; current bootstrap enum definitions. */
export default function createFiniteValueTypes(): string {
  return Object.entries(GENERATED_FINITE_VALUES)
    .map(([name, values]) => {
      // Preserve the bootstrap SQL fingerprint. Migration 0762 renames this stored label.
      const bootstrapValues =
        name === 'contribution_policy_sources'
          ? values.map(value => (value === 'experience' ? 'data_point' : value))
          : values
      const labels = bootstrapValues.map(value => `'${value.replaceAll("'", "''")}'`).join(', ')
      return `DO $$ BEGIN
  CREATE TYPE ${name} AS ENUM (${labels});
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
COMMENT ON TYPE ${name} IS 'Canonical closed values for ${name.replaceAll('_', ' ')}.';`
    })
    .join('\n\n')
}
/* v8 ignore stop */
