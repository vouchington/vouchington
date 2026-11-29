import type { ExplainResult } from '@vouchington/explain-plan'
import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadGates() {
  vi.resetModules()
  const gates = await import('./plan-gates.mts')
  const expectations = await import('./plan-expectations.mts')
  return { ...gates, ...expectations }
}

function result(
  scenarioId: string,
  node: Record<string, unknown>,
  query = 'SELECT id FROM posts',
): ExplainResult {
  return {
    name: 'capturedQuery',
    scenario_id: scenarioId,
    query_text: query,
    plan: { Plan: { 'Node Type': 'Result', 'Actual Rows': 1, 'Actual Loops': 1, Plans: [node] } },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('media replay read budgets', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('excludes inserted rows while rejecting excess history reads', async () => {
    const { assertRequiredPlanShape, registerScenarioContract } = await loadGates()
    registerScenarioContract('media-delivery-replay-first', {
      expectations: [{ kind: 'custom', name: 'mediaDeliveryReplay' }],
      seededRows: { media_delivery_registry_changes: 24000 },
    })
    const history = {
      'Node Type': 'Index Scan',
      'Relation Name': 'media_delivery_registry_changes',
      'Actual Rows': 1,
      'Actual Loops': 1000,
    }
    const authority = {
      'Node Type': 'Index Scan',
      'Relation Name': 'media_delivery_registry_records',
      'Index Name': 'media_delivery_registry_records_pkey',
      'Actual Rows': 1,
      'Actual Loops': 1000,
    }
    // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult SQL text for plan-gate unit test
    const boundQuery = `/* replayFailedMediaDeliveryRegistryRecords */
      WITH inserted AS (
      INSERT INTO media_delivery_registry_changes
      SELECT id FROM unnest($2::uuid[]) selected(record_id)
      CROSS JOIN LATERAL (
        SELECT media_delivery_registry_record_id
        FROM view_media_delivery_registry_current_records
        WHERE media_delivery_registry_record_id = selected.record_id LIMIT 1
      ) current_record) SELECT id FROM inserted`
    const captured = result(
      'media-delivery-replay-first',
      {
        'Node Type': 'ModifyTable',
        Operation: 'Insert',
        'Relation Name': 'media_delivery_registry_changes',
        'Actual Rows': 1000,
        'Actual Loops': 1,
        Plans: [
          history,
          authority,
          { 'Node Type': 'Index Scan', 'Relation Name': 'users', 'Index Name': 'users_pkey' },
        ],
      },
      boundQuery,
    )
    expect(() => assertRequiredPlanShape(captured)).not.toThrow()
    captured.query_text =
      // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult SQL text for plan-gate unit test
      '/* replayFailedMediaDeliveryRegistryRecords */ SELECT id FROM media_delivery_registry_records'
    expect(() => assertRequiredPlanShape(captured)).toThrow('replay change insert')
    captured.query_text = boundQuery.replace('LIMIT 1', '')
    expect(() => assertRequiredPlanShape(captured)).toThrow('each locked UUID')
    captured.query_text = boundQuery
    history['Actual Loops'] = 1001
    expect(() => assertRequiredPlanShape(captured)).toThrow(
      'media_delivery_registry_changes driving-row budget',
    )
    history['Actual Loops'] = 1000
    authority['Node Type'] = 'Seq Scan'
    authority['Index Name'] = ''
    authority['Actual Rows'] = 17000
    authority['Actual Loops'] = 1
    expect(() => assertRequiredPlanShape(captured)).toThrow('probe only locked authority ids')

    const audit = result(
      'media-delivery-replay-first',
      {
        'Node Type': 'Index Scan',
        'Relation Name': 'media_delivery_registry_records',
        'Index Name': 'media_delivery_registry_records_pkey',
        'Actual Rows': 1,
        'Actual Loops': 1000,
      },
      '/* replayFailedMediaDeliveryRegistryRecords:event */ INSERT INTO copyright_notice_lifecycle_changes SELECT record.id FROM unnest($2::uuid[]) selected(record_id) CROSS JOIN LATERAL (SELECT id FROM media_delivery_registry_records WHERE id = selected.record_id LIMIT 1) record',
    )
    expect(() => assertRequiredPlanShape(audit)).not.toThrow()
    audit.query_text = audit.query_text.replace('unnest($2::uuid[])', 'unnest($3::uuid[])')
    expect(() => assertRequiredPlanShape(audit)).toThrow('each replayed UUID')
  })
})

describe('insert conflict arbiter', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('counts the conflict arbiter as the index an insert uses', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    registerScenarioContract('post-search-new', {
      expectations: [{ kind: 'usesIndexes', indexes: ['posts_pkey'] }],
    })
    expect(() =>
      assertRequiredPlanShape(
        result('post-search-new', {
          'Node Type': 'ModifyTable',
          'Conflict Arbiter Indexes': ['posts_pkey'],
          'Actual Rows': 1,
        }),
      ),
    ).not.toThrow()
  })
})

describe('no sequential scan expectation', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('rejects a scan that reads rows and ignores a different query', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult SQL text for plan-gate unit test
    const query = 'WITH requested_posts AS (SELECT id) SELECT id FROM requested_posts'
    registerScenarioContract('post-metrics-batch', {
      expectations: [
        {
          kind: 'noSeqScan',
          relation: 'membership_verifications',
          queryContains: 'requested_posts',
        },
        { kind: 'maxProcessedRows', relation: 'membership_verifications', max: 1 },
      ],
      seededRows: { membership_verifications: 1 },
    })
    const indexScan = {
      'Node Type': 'Index Scan',
      'Relation Name': 'membership_verifications',
      'Index Name': 'membership_verifications_pkey',
      'Actual Rows': 1,
      'Actual Loops': 1,
    }
    expect(() =>
      assertRequiredPlanShape(result('post-metrics-batch', indexScan, query)),
    ).not.toThrow()
    expect(() =>
      assertRequiredPlanShape(
        result('post-metrics-batch', { ...indexScan, 'Node Type': 'Seq Scan' }, query),
      ),
    ).toThrow('sequentially scanned membership_verifications')
    expect(() =>
      assertRequiredPlanShape(
        result(
          'post-metrics-batch',
          { ...indexScan, 'Node Type': 'Seq Scan', 'Actual Rows': 0 },
          query,
        ),
      ),
    ).not.toThrow()
    expect(() =>
      assertRequiredPlanShape(
        result('post-metrics-batch', { ...indexScan, 'Node Type': 'Seq Scan' }, 'SELECT 1'),
      ),
    ).not.toThrow()
  })
})

describe('maxPartitionLeaves', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('limits executed partition leaves on the selected capture', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    const scenario = 'ai-usage-retention-full-fold-page'
    registerScenarioContract(scenario, {
      crossPartition: { ai_usage_records: 'A page can span two months.' },
      expectations: [
        { kind: 'maxPartitionLeaves', parent: 'ai_usage_records', max: 2, captureIndex: 1 },
      ],
    })
    const scans = [1, 2, 3].map(month => ({
      'Node Type': 'Index Scan',
      'Relation Name': `ai_usage_records__p_2083_0${month}`,
      'Actual Rows': 0,
      'Actual Loops': 1,
    }))
    const plan = result(scenario, { 'Node Type': 'Append', Plans: scans })
    expect(() => assertRequiredPlanShape({ ...plan, capture_index: 0 })).not.toThrow()
    expect(() => assertRequiredPlanShape({ ...plan, capture_index: 1 })).toThrow('read 3 leaves')
    scans[2]!['Actual Loops'] = 0
    expect(() => assertRequiredPlanShape({ ...plan, capture_index: 1 })).not.toThrow()
  })
})

describe('scan row budgets', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('budgets bitmap index entries even when the heap returns one row', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    registerScenarioContract('topic-viewer-counts-dense', {
      expectations: [{ kind: 'maxBitmapIndexRows', max: 1_000 }],
    })
    const plan = result('topic-viewer-counts-dense', {
      'Node Type': 'Bitmap Heap Scan',
      'Relation Name': 'relation__post__category__topic__default',
      'Actual Rows': 1,
      'Actual Loops': 1,
      Plans: [
        {
          'Node Type': 'Bitmap Index Scan',
          'Index Name': 'global_positive_score_index',
          'Actual Rows': 20_000,
          'Actual Loops': 1,
        },
      ],
    })

    expect(() => assertRequiredPlanShape(plan)).toThrow('processed 20000 bitmap index entries')
  })

  it('rejects sequential scans only above the declared seeded-row threshold', async () => {
    const scan = result('post-search-new', {
      'Node Type': 'Seq Scan',
      'Relation Name': 'posts__default',
      'Actual Rows': 1,
      'Actual Loops': 1,
    })
    const above = await loadGates()
    above.registerScenarioContract('post-search-new', {
      expectations: [],
      seededRows: { posts: 150_000 + 1 },
    })
    expect(() => above.assertRequiredPlanShape(scan)).toThrow('sequentially scanned posts')

    const atThreshold = await loadGates()
    atThreshold.registerScenarioContract('post-search-new', {
      expectations: [],
      seededRows: { posts: 150_000 },
    })
    expect(() => atThreshold.assertRequiredPlanShape(scan)).not.toThrow()
  })

  it('requires a seeded-row declaration for a nonempty unbounded sequential scan', async () => {
    const { assertRequiredPlanShape } = await loadGates()
    const scan = result('post-search-new', {
      'Node Type': 'Seq Scan',
      'Relation Name': 'web_push_endpoint_owners',
      'Actual Rows': 1,
      'Actual Loops': 1,
    })
    expect(() => assertRequiredPlanShape(scan)).toThrow('without a declared seeded row count')
    const empty = result('post-search-new', {
      'Node Type': 'Seq Scan',
      'Relation Name': 'web_push_endpoint_owners',
      'Actual Rows': 0,
      'Actual Loops': 1,
    })
    expect(() => assertRequiredPlanShape(empty)).not.toThrow()
  })
})
