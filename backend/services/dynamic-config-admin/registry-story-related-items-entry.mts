import { storyRelatedItemsConfig } from '@services/stories/story-related-items-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const storyRelatedItemsRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'story-related-items-config',
  label: 'Story Related Items',
  description: 'Bounds for prefetched related story items.',
  config: storyRelatedItemsConfig,
  access: { update_roles: ['developer'] },
  fields: {
    preview_limit: {
      description: 'Maximum related story items prefetched for each primary news result.',
      minValue: 1,
      maxValue: 3,
      integer: true,
    },
    feed_expansion_limit: {
      description:
        'Maximum followed members shown beside the official item and matched item of each personalized feed story; 0 shows only those two.',
      minValue: 0,
      maxValue: 10,
      integer: true,
    },
    feed_expansion_scan_limit: {
      description:
        'Maximum members of one story ranked and examined to fill a personalized feed story expansion.',
      minValue: 1,
      maxValue: 200,
      integer: true,
    },
  },
})
