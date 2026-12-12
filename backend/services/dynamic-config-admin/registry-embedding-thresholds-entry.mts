import {
  distanceBounds,
  embeddingThresholdsConfig,
  similarityBounds,
} from '@services/embeddings/thresholds'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const embeddingThresholdsRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'embedding-thresholds',
  label: 'Embedding thresholds',
  description:
    'Lower cosine distances narrow matches. Lower similarity requirements broaden matches.',
  config: embeddingThresholdsConfig,
  access: { update_roles: [] },
  fields: {
    story_distance: {
      ...distanceBounds,
      description: 'Story clustering keeps neighbors below this cosine distance.',
    },
    topic_distance: {
      ...distanceBounds,
      description: 'Topic tools return topics below this cosine distance.',
    },
    search_distance: {
      ...distanceBounds,
      description: 'Post, topic and RSS search return results below this cosine distance.',
    },
    spam_similarity: {
      ...similarityBounds,
      description:
        'Minimum cosine similarity for the cross-author duplicate spam signal and moderation duplicate groups.',
    },
    ban_evasion_similarity: {
      ...similarityBounds,
      description: 'Minimum cosine similarity for a match against a banned member’s post.',
    },
  },
})
