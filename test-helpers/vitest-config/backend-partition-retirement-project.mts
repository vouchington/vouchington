import type { TestProjectConfiguration } from 'vitest/config'
import { backendDataStoreTestDefaults } from './backend-data-projects.mts'

/**
 * Real retirement takes ACCESS EXCLUSIVE locks on shared reference tables (posts, feedbacks,
 * review disputes, retained identities), waiting on some and refusing with `lock-contention` on
 * others. Retirement files share `retained_user_identities` and must run apart from other
 * projects and fixtures. Their separate group orders enforce that isolation.
 * The reporting retirement fixture uses its own parent and runs after ordinary writers as well.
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
        'backend/data-stores/psql/migration-runner/concurrent-monthly-retirement.test.mts',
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
  {
    extends: true,
    test: {
      ...backendDataStoreTestDefaults,
      name: 'backend-membership-history-retirement',
      sequence: { groupOrder: 5 },
      isolate: true,
      runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
      include: [
        'backend/data-stores/psql/migration-runner/__tests__/monthly-partitions.membership-history.test.mts',
      ],
      exclude: ['**/node_modules/**', '**/.git/**'],
    },
  },
]
