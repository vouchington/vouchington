import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const TOPIC_EXPERIENCE_INSIGHTS_ROW_CAP_DEFAULT = 10_000
export const TOPIC_EXPERIENCE_INSIGHTS_ROW_CAP_MAX = 100_000
export const TOPIC_EXPERIENCE_INSIGHTS_WINDOW_YEARS_DEFAULT = 3
export const TOPIC_EXPERIENCE_INSIGHTS_WINDOW_YEARS_MAX = 10
const TOPIC_EXPERIENCE_INDEX_MINIMUM_DEFAULT = 3
export const TOPIC_EXPERIENCE_INDEX_MINIMUM_MAX = 100

export const topicExperienceInsightsConfig = new DynamicConfig({
  key: 'topic-experience-insights-config',
  fieldTypes: { row_cap: 'number', window_years: 'number', index_minimum: 'number' },
  defaultFields: {
    row_cap: TOPIC_EXPERIENCE_INSIGHTS_ROW_CAP_DEFAULT,
    window_years: TOPIC_EXPERIENCE_INSIGHTS_WINDOW_YEARS_DEFAULT,
    index_minimum: TOPIC_EXPERIENCE_INDEX_MINIMUM_DEFAULT,
  },
})

export function getTopicExperienceIndexMinimum(): number {
  return getBoundedPositiveIntegerField(topicExperienceInsightsConfig, 'index_minimum', {
    defaultValue: TOPIC_EXPERIENCE_INDEX_MINIMUM_DEFAULT,
    maxValue: TOPIC_EXPERIENCE_INDEX_MINIMUM_MAX,
  })
}

/** Public experiences aggregated for one topic. */
export function getTopicExperienceInsightsRowCap(): number {
  return getBoundedPositiveIntegerField(topicExperienceInsightsConfig, 'row_cap', {
    defaultValue: TOPIC_EXPERIENCE_INSIGHTS_ROW_CAP_DEFAULT,
    maxValue: TOPIC_EXPERIENCE_INSIGHTS_ROW_CAP_MAX,
  })
}

/** UTC calendar years of experience ids included in topic insights. */
export function getTopicExperienceInsightsWindowYears(): number {
  return getBoundedPositiveIntegerField(topicExperienceInsightsConfig, 'window_years', {
    defaultValue: TOPIC_EXPERIENCE_INSIGHTS_WINDOW_YEARS_DEFAULT,
    maxValue: TOPIC_EXPERIENCE_INSIGHTS_WINDOW_YEARS_MAX,
  })
}
