import type { PrivateUser } from '../../services/users/types.mts'
import { topicPaths } from './statement-topics.mts'
import { contentPaths } from './statement-content.mts'
import { userPaths } from './statement-users.mts'
export async function requestPaths(user?: PrivateUser) {
  const [topics, users, content] = await Promise.all([
    topicPaths(user?.id),
    userPaths(user),
    contentPaths(),
  ])
  return {
    categoryRelationId: topics.categoryRelationId,
    paths: {
      ...users,
      ...content,
      ...topics.paths,
      '/api/v1/embedding-calibration': '/api/v1/embedding-calibration?field=topic_distance',
      '/api/v1/mq/queues/:name/domains': '/api/v1/mq/queues/background/domains',
      '/api/v1/dynamic-config/namespaces/:namespace':
        '/api/v1/dynamic-config/namespaces/feature-flags',
      '/api/v1/dynamic-config/namespaces/:namespace/history':
        '/api/v1/dynamic-config/namespaces/feature-flags/history',
      '/api/v1/curated-aside-items': '/api/v1/curated-aside-items?type=topic',
      '/api/v1/localization': '/api/v1/localization?consumer=web&locales=en&selectors=nav.*',
      '/api/v1/oauth/native-clients/:app': '/api/v1/oauth/native-clients/windows',
    },
  }
}
