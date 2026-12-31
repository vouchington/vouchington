module.exports = [
  {
    name: 'no-psql-imports-queues',
    comment: 'backend/queues/ must not import @data-stores/psql; queue producers stay Valkey-only.',
    severity: 'error',
    from: {
      path: '^backend/queues/',
    },
    to: {
      path: '^backend/data-stores/psql',
    },
  },

  {
    name: 'no-psql-imports-workers',
    comment:
      'backend/workers/ must not import @data-stores/psql, except backend/workers/psql/ ' +
      '(see no-psql-imports-workers-psql).',
    severity: 'error',
    from: {
      path: '^backend/workers/',
      pathNot: '^backend/workers/psql/',
    },
    to: {
      path: '^backend/data-stores/psql',
    },
  },

  {
    name: 'no-psql-imports-workers-psql',
    comment:
      'backend/workers/psql/ may only import @data-stores/psql/migrate (migration jobs) from psql.',
    severity: 'error',
    from: {
      path: '^backend/workers/psql/',
    },
    to: {
      path: '^backend/data-stores/psql',
      pathNot: '^backend/data-stores/psql/migrate',
    },
  },

  {
    name: 'no-data-stores-imports-entrypoint-api',
    comment:
      'backend/entrypoints/api/ may only import @data-stores/graceful-shutdown, ' +
      '@data-stores/psql/migrate and @data-stores/analytics/create-missing-tables (ECS ' +
      'migration task entry) and the @data-stores/psql index (ECS staging schema reset task entry).',
    severity: 'error',
    from: {
      path: '^backend/entrypoints/api/',
    },
    to: {
      path: '^backend/data-stores/',
      pathNot: [
        '^backend/data-stores/graceful-shutdown',
        '^backend/data-stores/psql/migrate',
        '^backend/data-stores/psql/index\\.mts$',
        '^backend/data-stores/analytics/create-missing-tables\\.mts$',
      ],
    },
  },

  {
    name: 'no-data-stores-imports-explain-analyze',
    comment: 'backend/scripts/explain-analyze/ may only import @data-stores/psql.',
    severity: 'error',
    from: {
      path: '^backend/scripts/explain-analyze/',
    },
    to: {
      path: '^backend/data-stores/',
      pathNot: ['^backend/data-stores/graceful-shutdown', '^backend/data-stores/psql'],
    },
  },

  {
    name: 'no-data-stores-in-tests',
    comment: 'Test files outside backend/data-stores/ may not import @data-stores/* modules.',
    severity: 'error',
    from: {
      path: '\\.test\\.mts$',
      pathNot: ['^backend/data-stores/'],
    },
    to: {
      path: '^backend/data-stores/',
      pathNot: '^backend/data-stores/graceful-shutdown',
    },
  },
]
