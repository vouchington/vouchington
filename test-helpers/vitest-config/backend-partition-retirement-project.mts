import type { TestProjectConfiguration } from 'vitest/config'
import { backendDataStoreTestDefaults } from './backend-data-projects.mts'

/**
 * Real retirement takes ACCESS EXCLUSIVE locks on shared reference tables (posts, feedbacks,
 * review disputes, retained identities), waiting on some and refusing with `lock-contention` on
 * others. Either way it fails against any concurrent writer, and the retirement files share
 * `retained_user_identities`. Each file is its own project in its own `groupOrder`, so the first
 * runs alone after every other DB project and the second runs alone after the first.
 */
export const backendPartitionRetirementProjects: TestProjectConfiguration[] = [
  {
    extends: true,
    test: {
      ...backendDataStoreTestDefaults,
      name: 'backend-partition-retirement',
      sequence: { groupOrder: 2 },
      isolate: true,
      runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
      include: [
        'backend/data-stores/psql/migration-runner/guard-and-retire-monthly-partition.test.mts',
      ],
      exclude: ['**/node_modules/**', '**/.git/**'],
    },
  },
  {
    extends: true,
    test: {
      ...backendDataStoreTestDefaults,
      name: 'backend-review-dispute-retirement',
      sequence: { groupOrder: 3 },
      isolate: true,
      runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
      include: [
        'backend/data-stores/psql/migration-runner/review-dispute-history-retirement.test.mts',
      ],
      exclude: ['**/node_modules/**', '**/.git/**'],
    },
  },
  {
    extends: true,
    test: {
      ...backendDataStoreTestDefaults,
      name: 'backend-held-rebuild-retirement',
      sequence: { groupOrder: 4 },
      isolate: true,
      runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
      include: [
        'backend/data-stores/psql/migration-runner/rebuild-held-monthly-partition.test.mts',
      ],
      exclude: ['**/node_modules/**', '**/.git/**'],
    },
  },
]
