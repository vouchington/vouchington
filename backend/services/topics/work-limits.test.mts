import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it } from 'vitest'
import {
  getTopicsWorkLimit,
  TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT,
  TOOLS_SEMANTIC_TOPIC_CANDIDATE_MAX,
  topicsWorkConfig,
} from './work-limits.mts'

describe('getTopicsWorkLimit tools_semantic_topic_candidate_limit', () => {
  it('accepts configured values up to the hard max and falls back to the default above 250', () => {
    expect(getTopicsWorkLimit('tools_semantic_topic_candidate_limit')).toBe(
      TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT,
    )

    const restoreAtMax = overrideDynamicConfigFieldsForTest(topicsWorkConfig, {
      tools_semantic_topic_candidate_limit: TOOLS_SEMANTIC_TOPIC_CANDIDATE_MAX,
    })
    try {
      expect(getTopicsWorkLimit('tools_semantic_topic_candidate_limit')).toBe(
        TOOLS_SEMANTIC_TOPIC_CANDIDATE_MAX,
      )
    } finally {
      restoreAtMax()
    }

    for (const outOfRange of [TOOLS_SEMANTIC_TOPIC_CANDIDATE_MAX + 1, 500, 0, -1, 12.5] as const) {
      const restore = overrideDynamicConfigFieldsForTest(topicsWorkConfig, {
        tools_semantic_topic_candidate_limit: outOfRange,
      })
      try {
        expect(getTopicsWorkLimit('tools_semantic_topic_candidate_limit')).toBe(
          TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT,
        )
      } finally {
        restore()
      }
    }
  })
})
