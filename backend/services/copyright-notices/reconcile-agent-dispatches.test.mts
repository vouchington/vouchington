import { encodeCursor } from '@modules/pagination'
import {
  pendingFormEffect,
  pendingFormScreening,
} from '@voucha/test-helpers/copyright-dispatch-reconcile-fixtures'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { createTestCopyrightSubmissionDispatches } from '@voucha/test-helpers/services/copyright-notices/submission-dispatch-fixture'
import { describe, expect, it, onTestFinished } from 'vitest'
import { getPendingCopyrightAgentDispatches } from './reconcile-agent-dispatches.mts'
import { copyrightAgentDispatchLimitFields, copyrightSweepConfig } from './work-limits.mts'

async function formEffectIds() {
  const historical = [await pendingFormScreening(), await pendingFormScreening()].toSorted()
  const first = await pendingFormEffect()
  const skipped = await pendingFormScreening()
  const second = await pendingFormEffect()
  const third = await pendingFormEffect()
  return [...historical, first.submissionId, skipped, second.submissionId, third.submissionId]
}

describe('pending copyright submission dispatches', () => {
  useCopyrightIntakeEnvironment()

  it.each(['form-effect', 'appeal', 'submission-guidance'] as const)(
    'advances %s past empty and short windows and preserves an eligible lookahead',
    async kind => {
      const ids =
        kind === 'form-effect'
          ? await formEffectIds()
          : await createTestCopyrightSubmissionDispatches(kind)
      const capField = `${copyrightAgentDispatchLimitFields[kind]}_inspected_row_cap` as const
      onTestFinished(overrideDynamicConfigFieldsForTest(copyrightSweepConfig, { [capField]: 2 }))
      const options = { ids, kind }
      const cursor = (id: string) => encodeCursor({ id })
      const historicalEnd = ids[1]!
      const first = ids[2]!
      const skipped = ids[3]!
      const second = ids[4]!
      const third = ids[5]!

      const empty = await getPendingCopyrightAgentDispatches(options)
      expect(empty).toEqual({
        results: [],
        page_info: {
          start_cursor: null,
          end_cursor: cursor(historicalEnd),
          has_next_page: true,
        },
      })

      const short = await getPendingCopyrightAgentDispatches({
        ...options,
        after: empty.page_info.end_cursor!,
      })
      expect(short).toEqual({
        results: [{ kind, submissionId: first }],
        page_info: {
          start_cursor: cursor(first),
          end_cursor: cursor(skipped),
          has_next_page: true,
        },
      })

      const full = await getPendingCopyrightAgentDispatches({
        ...options,
        after: short.page_info.end_cursor!,
        limit: 1,
      })
      expect(full).toEqual({
        results: [{ kind, submissionId: second }],
        page_info: {
          start_cursor: cursor(second),
          end_cursor: cursor(second),
          has_next_page: true,
        },
      })

      const last = await getPendingCopyrightAgentDispatches({
        ...options,
        after: full.page_info.end_cursor!,
        limit: 1,
      })
      expect(last).toEqual({
        results: [{ kind, submissionId: third }],
        page_info: {
          start_cursor: cursor(third),
          end_cursor: null,
          has_next_page: false,
        },
      })
    },
  )
})
