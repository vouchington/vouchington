import { afterAll, describe, expect, it } from 'vitest'
import {
  DEDICATED_MATERIALIZED_VIEW_SCENARIOS,
  MATERIALIZED_VIEW_SCENARIOS,
} from '../../../scripts/explain-analyze/materialized-view-scenarios.mts'
import { EXPLAIN_SCENARIO_MANIFEST } from '../../../scripts/explain-analyze/scenario-manifest.mts'

import { onGracefulShutdown } from '../index.mts'
import { readMaterializedViewNames } from '../../../test-helpers/data-stores/psql/schema-catalog.mts'

describe('materialized view EXPLAIN coverage', () => {
  afterAll(onGracefulShutdown)

  it('runs a registered defining-query scenario for every migrated materialized view', async () => {
    const materializedViews = await readMaterializedViewNames()
    const scenarios = [...MATERIALIZED_VIEW_SCENARIOS, ...DEDICATED_MATERIALIZED_VIEW_SCENARIOS]
    const scenarioViews = scenarios.map(([, view]) => view)
    const scenarioIds = scenarios.map(([id]) => id)

    expect(scenarioViews.toSorted()).toEqual(materializedViews)
    expect(new Set(scenarioViews).size).toBe(scenarioViews.length)
    expect(new Set(scenarioIds).size).toBe(scenarioIds.length)
    expect(scenarioIds.filter(id => !EXPLAIN_SCENARIO_MANIFEST.includes(id))).toEqual([])
  })
})
