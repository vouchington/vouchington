import { beginTransaction } from '@data-stores/psql'
import {
  contentHash,
  FEED_URL_COUNT,
  HOSTNAME_COUNT,
  ITEM_URL_POOL,
  seedUuid,
  TOPIC_SEED_COUNT,
} from './common.mts'

export { seedUserRemovedPlatformPosts } from './user-removed-platform-posts.mts'

export async function seedUsers(count = 2000): Promise<void> {
  console.log(`Seeding ${count} users...`)
  {
    await using transaction = await beginTransaction()
    for (let i = 0; i < count; i += 500) {
      const batch = Math.min(500, count - i)
      const values: unknown[] = []
      const rows: string[] = []
      for (let j = 0; j < batch; j++) {
        const idx = i + j
        const id = seedUuid(idx, '01')
        const username = `seeduser${idx}`
        values.push(id, username)
        const base = values.length - 1
        rows.push(`($${base}, $${base + 1})`)
      }
      await transaction(
        `/* seedExplainData */ INSERT INTO users (id, username) VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`,
        values,
      )
      if (i === 0) {
        // The restored baseline has tiny-table statistics. User insert triggers look up and
        // update these rows as the corpus grows, so settle their plans after the first batch.
        await transaction(
          '/* seedExplainUsersStats */ ANALYZE users, retained_user_identities, individuals, households',
        )
      }
    }

    await transaction.commit()
  }
  // Matches the search prefix and sorts before active seed users, but public search must skip it.
  await using transaction = await beginTransaction()
  await transaction(
    `/* seedExplainData */ INSERT INTO users (id, username, deleted_at)
     VALUES ($1, 'seeduser-0', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING`,
    [seedUuid(count, '01')],
  )
  await transaction.commit()
}
/** Model a 50%-density role lookup corpus while hydration authors remain ordinary users. */
export async function seedUserRoleLookups(): Promise<void> {
  console.log('Seeding developer roles for the latter half of the 20000-user lookup corpus...')
  await using transaction = await beginTransaction()
  const userIds = Array.from({ length: 10_000 }, (_, offset) => seedUuid(10_000 + offset, '01'))
  await transaction(
    `/* seedUserRoleLookups */ INSERT INTO user_roles (user_id, role_type_id)
     SELECT seeded.id, role.id FROM users seeded CROSS JOIN user_role_types role
     WHERE seeded.id = ANY($1::uuid[]) AND role.slug = 'developer'
     ON CONFLICT (user_id, role_type_id) DO NOTHING`,
    [userIds],
  )
  await transaction.commit()
}

export async function seedHostnames(count = HOSTNAME_COUNT): Promise<void> {
  console.log(`Seeding ${count} hostnames...`)
  {
    await using transaction = await beginTransaction()
    const values: unknown[] = []
    const rows: string[] = []
    for (let i = 0; i < count; i++) {
      const id = seedUuid(i, '02')
      const hostname = `seed-host-${i}.example.com`
      values.push(id, hostname)
      const base = values.length - 1
      rows.push(`($${base}, $${base + 1})`)
    }
    await transaction(
      `/* seedExplainData */ INSERT INTO url_hostnames (id, hostname, publicly_introduced_at)
       SELECT input.id::uuid, input.hostname, CURRENT_TIMESTAMP
       FROM (VALUES ${rows.join(', ')}) AS input(id, hostname)
       WHERE TRUE ON CONFLICT DO NOTHING`,
      values,
    )

    await transaction.commit()
  }
}
export async function seedUrls(count = FEED_URL_COUNT + ITEM_URL_POOL): Promise<void> {
  console.log(`Seeding ${count} URLs...`)
  {
    await using transaction = await beginTransaction()
    for (let i = 0; i < count; i += 500) {
      const batch = Math.min(500, count - i)
      const values: unknown[] = []
      const rows: string[] = []
      for (let j = 0; j < batch; j++) {
        const idx = i + j
        const id = seedUuid(idx, '03')
        const hostnameId = seedUuid(idx % HOSTNAME_COUNT, '02')
        const url = `https://seed-host-${idx % HOSTNAME_COUNT}.example.com/feed/${idx}`
        values.push(id, url, hostnameId, `{}`)
        const base = values.length - 3
        rows.push(`($${base}, $${base + 1}, $${base + 2}, $${base + 3}::jsonb)`)
      }
      await transaction(
        `/* seedExplainData */ INSERT INTO urls (id, url, hostname_id, search_params) VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`,
        values,
      )
    }

    await transaction.commit()
  }
}
export async function seedTopics(count = TOPIC_SEED_COUNT): Promise<void> {
  console.log(`Seeding ${count} topics...`)
  {
    await using transaction = await beginTransaction()
    const ids: string[] = []
    const names: string[] = []
    const slugs: string[] = []
    const hashes: string[] = []
    for (let i = 0; i < count; i++) {
      ids.push(seedUuid(i, '04'))
      names.push(`Seed Topic ${i}`)
      slugs.push(`seed-topic-${i}`)
      hashes.push(contentHash(`topic-${i}`).toString('hex'))
    }
    await transaction(
      `/* seedExplainData */ INSERT INTO topics
         (id, name, slug, gemini_embedding_2_content_sha256, created_via)
       SELECT id, name, slug, decode(hash, 'hex'), 'system'
       FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[])
         AS seed(id, name, slug, hash)
       ON CONFLICT DO NOTHING`,
      [ids, names, slugs, hashes],
    )

    await transaction.commit()
  }
}

export const TOPIC_HIERARCHY_EDGES_TOPIC_ID = seedUuid(1000, '04')
export const TOPIC_HIERARCHY_EDGES_PARENT_IDS = [1001, 1002, 1003].map(i => seedUuid(i, '04'))
export const TOPIC_HIERARCHY_EDGES_CHILD_IDS = [1004, 1005, 1006, 1007, 1008].map(i =>
  seedUuid(i, '04'),
)
const TOPIC_HIERARCHY_EDGES_DELETED_CHILD_ID = seedUuid(1009, '04')

export async function seedTopicParentRelations(count = 500): Promise<void> {
  console.log(`Seeding ${count} topic parent relations...`)
  {
    await using transaction = await beginTransaction()
    const values: unknown[] = []
    const rows: string[] = []
    for (let i = 0; i < count; i++) {
      const childId = seedUuid(i, '04')
      const parentId = seedUuid(count + (i % count), '04')
      const userId = seedUuid(i % 20_000, '01')
      values.push(childId, parentId, userId)
      const base = values.length - 2
      rows.push(`($${base}, $${base + 1}, $${base + 2})`)
    }
    await transaction(
      `/* seedExplainData */ INSERT INTO relation__topic__parent__topic (subject_id, object_id, created_by_id)
       VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`,
      values,
    )
    const creatorId = seedUuid(0, '01')
    const children = [...TOPIC_HIERARCHY_EDGES_CHILD_IDS, TOPIC_HIERARCHY_EDGES_DELETED_CHILD_ID]
    await transaction(
      `/* seedExplainData */ INSERT INTO relation__topic__parent__topic (subject_id, object_id, created_by_id, deleted_at, deleted_by_id)
       SELECT $1::uuid, id, $3::uuid, NULL::timestamptz, NULL::uuid FROM unnest($2::uuid[]) AS parent(id)
       UNION ALL
       SELECT id, $1::uuid, $3::uuid, CASE WHEN id = $5::uuid THEN CURRENT_TIMESTAMP END, CASE WHEN id = $5::uuid THEN $3::uuid END FROM unnest($4::uuid[]) AS child(id)
       ON CONFLICT DO NOTHING`,
      [
        TOPIC_HIERARCHY_EDGES_TOPIC_ID,
        TOPIC_HIERARCHY_EDGES_PARENT_IDS,
        creatorId,
        children,
        TOPIC_HIERARCHY_EDGES_DELETED_CHILD_ID,
      ],
    )

    await transaction.commit()
  }
}

export { seedPosts } from './posts.mts'
