import { DynamicConfig } from '@data-stores/valkey'
import onError from '@modules/on-error'

const STORY_RELATED_ITEMS_CONFIG_KEY = 'story-related-items-config'
type StoryRelatedItemsConfig = {
  preview_limit: number
  feed_expansion_limit: number
  feed_expansion_window_pages: number
  feed_expansion_window_scan_limit: number
}
const DEFAULT_STORY_RELATED_ITEMS_CONFIG: StoryRelatedItemsConfig = {
  preview_limit: 3,
  feed_expansion_limit: 3,
  feed_expansion_window_pages: 1,
  feed_expansion_window_scan_limit: 500,
}
const FIELD_BOUNDS = {
  preview_limit: { min: 1, max: 3 },
  feed_expansion_limit: { min: 0, max: 10 },
  feed_expansion_window_pages: { min: 1, max: 10 },
  feed_expansion_window_scan_limit: { min: 1, max: 5000 },
} as const satisfies Record<keyof StoryRelatedItemsConfig, { min: number; max: number }>

export const storyRelatedItemsConfig = new DynamicConfig({
  key: STORY_RELATED_ITEMS_CONFIG_KEY,
  fieldTypes: {
    preview_limit: 'number',
    feed_expansion_limit: 'number',
    feed_expansion_window_pages: 'number',
    feed_expansion_window_scan_limit: 'number',
  },
  defaultFields: DEFAULT_STORY_RELATED_ITEMS_CONFIG,
})

export function getStoryRelatedItemsConfig(): StoryRelatedItemsConfig {
  const fields = storyRelatedItemsConfig.getFields()
  const config = { ...DEFAULT_STORY_RELATED_ITEMS_CONFIG }
  for (const name of Object.keys(FIELD_BOUNDS) as (keyof StoryRelatedItemsConfig)[]) {
    const value = fields[name]
    if (value === undefined) continue
    const { min, max } = FIELD_BOUNDS[name]
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max)
      config[name] = value
    else onError(new Error(`Invalid story ${name}: ${JSON.stringify(value)}`))
  }
  return config
}
