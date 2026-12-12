import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import {
  TOPIC_EXPERIENCE_INDEX_MINIMUM_MAX,
  TOPIC_EXPERIENCE_INSIGHTS_ROW_CAP_MAX,
  TOPIC_EXPERIENCE_INSIGHTS_WINDOW_YEARS_MAX,
  topicExperienceInsightsConfig,
} from '@services/experiences/insights-config'

export const topicExperienceInsightsRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'topic-experience-insights-config',
  label: 'Topic experience insights',
  description: 'Controls topic experience aggregation and search indexing.',
  config: topicExperienceInsightsConfig,
  access: { update_roles: ['developer'] },
  fields: {
    index_minimum: {
      description: 'Public experiences required to index a topic’s Experiences page.',
      minValue: 1,
      maxValue: TOPIC_EXPERIENCE_INDEX_MINIMUM_MAX,
      integer: true,
    },
    row_cap: {
      description: 'Latest public experiences aggregated for one topic.',
      minValue: 1,
      maxValue: TOPIC_EXPERIENCE_INSIGHTS_ROW_CAP_MAX,
      integer: true,
    },
    window_years: {
      description: 'UTC calendar years of experience ids included for each topic.',
      minValue: 1,
      maxValue: TOPIC_EXPERIENCE_INSIGHTS_WINDOW_YEARS_MAX,
      integer: true,
    },
  },
})
