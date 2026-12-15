import { partitionIndexLeaves } from './partition-index-leaves.mts'

export async function sessionById(...lookupQueries: [string, ...string[]]) {
  const index = 'user_sessions_pkey'
  return {
    kind: 'boundedIndexRead',
    relation: 'user_sessions',
    index,
    indexLeaves: await partitionIndexLeaves(index),
    keys: ['id'],
    lookupQueries,
  } as const
}

export async function sessionLimitIndexes() {
  const byId = await sessionById('hasAuthenticatedSession')
  const index = 'idx_user_sessions__user_id_active_expires_at'
  const active = {
    kind: 'boundedIndexRead',
    relation: 'user_sessions',
    index,
    indexLeaves: await partitionIndexLeaves(index),
    keys: ['user_id'],
    sessionPage: { source: 'active' },
  } as const
  function revoke(name: string, source: 'active' | 'selected') {
    return {
      ...(source === 'active' ? active : byId),
      lookupQueries: [name],
      keyedWrite: { name, operation: 'Update' },
      sessionPage: { source, updateLeaves: byId.indexLeaves },
    } as const
  }
  return {
    hasAuthenticatedSession: byId,
    findActiveSessionsForLimit: active,
    list: active,
    revokeOldestAuthenticatedSessions: revoke('revokeOldestAuthenticatedSessions', 'selected'),
    all: revoke('revokeAllAuthenticatedSessions', 'active'),
    other: revoke('revokeOtherAuthenticatedSessions', 'active'),
  }
}

export async function oauthSessionIndexes(id: string) {
  if (id === 'oauth-authority-access') return [await sessionById('validateOAuthAccessToken')]
  if (id === 'oauth-authority-native')
    return [
      await sessionById('mintNativeSessionMcpToken session', 'mintNativeSessionMcpToken grant'),
    ]
  return []
}
