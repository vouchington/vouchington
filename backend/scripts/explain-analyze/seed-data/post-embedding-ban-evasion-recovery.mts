import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { contentHash, seedUuidAtTimestamp } from './common.mts'

const NOISE = 600
const COMMUNITY_HISTORY = 10_000
// Older than the EXPLAIN corpus, so this global cursor sees the owned fixture first.
const FIXTURE_INSTANT = Date.UTC(2015, 3, 15)
const ID_BASE = 723_000

export function postEmbeddingBanEvasionFixture(pendingCount: number) {
  const tag = `explain-ban-evasion-${randomUUID()}`
  const fixtureId = (index: number) => seedUuidAtTimestamp(FIXTURE_INSTANT, ID_BASE + index)
  const communityId = fixtureId(0)
  const authorCount = Math.ceil(pendingCount / 2)
  const users = Array.from({ length: authorCount + 1 }, (_, i) => fixtureId(1 + i))
  const sharedAuthor = users.at(-1)!
  const anchorId = fixtureId(1_000)
  const pendingIds = Array.from({ length: pendingCount }, (_, i) => fixtureId(2_000 + i * 4))
  const noiseIds = Array.from({ length: NOISE }, (_, i) => fixtureId(2_001 + i + Math.floor(i / 3)))
  const hash = contentHash(tag)
  const markedNoiseIds = noiseIds.filter((_, i) => i % 3 === 0)
  const firstPosts = pendingIds.flatMap((postId, i) =>
    i % 2 === 0 ? [{ postId, userId: users[i / 2]!, communityId }] : [],
  )
  const allPostIds = [anchorId, ...pendingIds, ...noiseIds]
  return {
    communityId,
    pendingIds,
    firstPosts,
    allPostIds,
    fixturePostCount: allPostIds.length + COMMUNITY_HISTORY,
    markedNoiseIds,
    hashHex: hash.toString('hex'),
    async seed() {
      await write(
        `/* seedPostEmbeddingRecoveryUsers */
        INSERT INTO users(id,username) SELECT id,$2 || '-' || n
        FROM unnest($1::uuid[]) WITH ORDINALITY users(id,n)`,
        [users, tag],
      )
      await write(
        `/* seedPostEmbeddingRecoveryCommunity */
        INSERT INTO communities (id,name,slug,created_by_id,created_via)
        VALUES ($1,$2,$2,$3,'system')`,
        [communityId, tag, sharedAuthor],
      )
      // Most seed posts are global. Give the established author a community history
      // so a community-only walk has to pass other posts to find each new author.
      // These older posts have no embeddings and never enter the pending cursor.
      await write(
        `/* seedPostEmbeddingRecoveryHistory */
        INSERT INTO posts (id, created_by_id, community_id, post_type, created_via, title, markdown,
          gemini_embedding_2_content_sha256, llm_moderation_content_sha256)
        SELECT id, $2, $3, 'discussion', 'system', 'Previous discussion', 'Previous discussion', $4, $4
        FROM unnest($1::uuid[]) AS history(id)`,
        [
          Array.from({ length: COMMUNITY_HISTORY }, (_, i) =>
            seedUuidAtTimestamp(FIXTURE_INSTANT - 1, ID_BASE + i),
          ),
          sharedAuthor,
          communityId,
          hash,
        ],
      )
      await write(
        `/* seedPostEmbeddingRecoveryPosts */
        INSERT INTO posts (id,created_by_id,community_id,post_type,created_via,title,markdown,deleted_at,
          gemini_embedding_2_content_sha256,llm_moderation_content_sha256,
          gemini_embedding_2_input_sha256,gemini_embedding_2_embedding,
          gemini_embedding_2_embedding_created_at,ban_evasion_post_embedding_input_sha256)
        SELECT input.id,input.owner,$3,'discussion','system','Embedding recovery fixture','Embedding recovery fixture',
          CASE WHEN input.kind='deleted' THEN CURRENT_TIMESTAMP END,$4,$4,
          CASE WHEN input.kind='stale' THEN $5::bytea WHEN input.kind<>'anchor' THEN $4::bytea END,
          CASE WHEN input.kind<>'anchor' THEN ('[' || repeat('0,',1535) || '1]')::halfvec(1536) END,
          CASE WHEN input.kind<>'anchor' THEN CURRENT_TIMESTAMP END,
          CASE WHEN input.kind='marked' THEN $4::bytea END
        FROM unnest($1::uuid[],$2::uuid[],$6::text[]) input(id,owner,kind)`,
        [
          allPostIds,
          [
            sharedAuthor,
            ...pendingIds.map((_, i) => (i % 2 === 0 ? users[i / 2]! : sharedAuthor)),
            ...noiseIds.map(() => sharedAuthor),
          ],
          communityId,
          hash,
          contentHash(`${tag}-stale`),
          [
            'anchor',
            ...pendingIds.map(() => 'pending'),
            ...noiseIds.map((_, i) => ['marked', 'stale', 'deleted'][i % 3]!),
          ],
        ],
      )
    },
  }
}
