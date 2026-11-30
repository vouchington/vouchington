import { encodeCursor } from '@modules/pagination'
import {
  pendingFormEffect,
  pendingFormScreening,
} from '@voucha/test-helpers/copyright-dispatch-reconcile-fixtures'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { describe, expect, it, onTestFinished } from 'vitest'
import { getPendingCopyrightAgentDispatches } from './reconcile-agent-dispatches.mts'
import { copyrightSweepConfig } from './work-limits.mts'

describe('pending copyright form effects', () => {
  useCopyrightIntakeEnvironment()

  it('advances form-effect pages past inspected rows and preserves an eligible lookahead', async () => {
    const historical = [await pendingFormScreening(), await pendingFormScreening()].toSorted()
    const first = await pendingFormEffect()
    const skipped = await pendingFormScreening()
    const second = await pendingFormEffect()
    const third = await pendingFormEffect()
    const ids = [
      ...historical,
      first.submissionId,
      skipped,
      second.submissionId,
      third.submissionId,
    ]
    onTestFinished(
      overrideDynamicConfigFieldsForTest(copyrightSweepConfig, {
        agent_form_effect_inspected_row_cap: 2,
      }),
    )
    const options = { ids, kind: 'form-effect' } as const
    const cursor = (id: string) => encodeCursor({ id })

    const empty = await getPendingCopyrightAgentDispatches(options)
    expect(empty).toEqual({
      results: [],
      page_info: {
        start_cursor: null,
        end_cursor: cursor(historical[1]!),
        has_next_page: true,
      },
    })

    const short = await getPendingCopyrightAgentDispatches({
      ...options,
      after: empty.page_info.end_cursor!,
    })
    expect(short).toEqual({
      results: [{ kind: 'form-effect', submissionId: first.submissionId }],
      page_info: {
        start_cursor: cursor(first.submissionId),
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
      results: [{ kind: 'form-effect', submissionId: second.submissionId }],
      page_info: {
        start_cursor: cursor(second.submissionId),
        end_cursor: cursor(second.submissionId),
        has_next_page: true,
      },
    })

    const last = await getPendingCopyrightAgentDispatches({
      ...options,
      after: full.page_info.end_cursor!,
      limit: 1,
    })
    expect(last).toEqual({
      results: [{ kind: 'form-effect', submissionId: third.submissionId }],
      page_info: {
        start_cursor: cursor(third.submissionId),
        end_cursor: null,
        has_next_page: false,
      },
    })
  })
})
