import { describe, expect, it } from 'vitest'
import { checkPostPublicationReaderInventory } from './post-publication-reader-inventory.mts'
import {
  canonicalBuilder,
  inventoryPath,
  makeContext,
} from './post-publication-reader-inventory.test-support.mts'

const publicViewCompositionError = `${inventoryPath}: implemented backend/direct.mts must compose view_public_post_eligibility`

async function getPublicViewErrors(direct: string): Promise<string[]> {
  const errors = await checkPostPublicationReaderInventory(
    makeContext(
      {
        version: 1,
        canonical_builder: canonicalBuilder,
        implemented: [{ path: 'backend/direct.mts', classification: 'public-view' }],
        classified_exceptions: [],
      },
      { direct },
    ),
  )
  return errors
}

describe('post-publication public-view validation', () => {
  it.each([
    'SELECT v.* FROM view_posts v JOIN view_public_post_eligibility e ON true',
    'SELECT v.* FROM view_posts v JOIN view_public_post_eligibility e ON e.post_id = v.user_id',
    'SELECT p.id FROM posts p WHERE EXISTS (SELECT count(*) FROM view_public_post_eligibility eligibility WHERE eligibility.post_id = p.id)',
    'SELECT p.id FROM posts p JOIN view_public_post_eligibility e ON e.post_id = p.id CROSS JOIN posts other',
    'SELECT * FROM unnest(ARRAY(SELECT id FROM posts)) ids CROSS JOIN view_public_post_eligibility',
  ])('rejects an unprotected read in %s', async statement => {
    const source = `import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
read(sql\`${statement}\`)`
    expect(await getPublicViewErrors(source)).toContain(publicViewCompositionError)
  })

  it.each([
    ['INSERT INTO posts (id) VALUES (1) RETURNING id', true],
    ['INSERT INTO posts (id) SELECT id FROM posts RETURNING id', false],
    ['DELETE FROM posts RETURNING id', true],
    ['UPDATE posts SET title = NULL RETURNING id', true],
    ['UPDATE other SET n = (SELECT count(*) FROM posts) RETURNING id', false],
    [
      'MERGE INTO other o USING posts p ON o.id=p.id WHEN MATCHED THEN DELETE RETURNING o.id',
      false,
    ],
    ['SELECT id FROM posts', true],
  ] as const)('distinguishes reads from write targets in %s', async (statement, allowed) => {
    const source = `import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
read(sql\`WITH changed AS (${statement}) SELECT * FROM view_public_post_eligibility\`)`
    const errors = await getPublicViewErrors(source)
    expect(errors).toEqual(allowed ? [] : [publicViewCompositionError])
  })

  it('checks an unprotected read appended through a variable', async () => {
    const errors = await getPublicViewErrors(`import sql from 'sql-template-strings'
import { read } from '@data-stores/psql'
const query = sql\`SELECT post_id FROM view_public_post_eligibility\`
const fragment = sql\` UNION ALL SELECT id FROM posts\`
query.append(fragment)
read(query)`)
    expect(errors).toEqual([publicViewCompositionError])
  })

  it('fails closed when an appended helper cannot be resolved', async () => {
    const errors = await getPublicViewErrors(`import sql from 'sql-template-strings'
import { read } from '@data-stores/psql'
const query = sql\`SELECT post_id FROM view_public_post_eligibility\`
query.append(buildFilter())
read(query)`)
    expect(errors).toEqual([
      `${inventoryPath}: implemented backend/direct.mts has SQL that could not be analyzed for public post eligibility`,
    ])
  })

  it('accepts the RSS snapshot join on the post key', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
read(sql\`SELECT v.* FROM view_posts v JOIN view_public_post_eligibility e ON e.post_id = v.id\`)`)
    expect(errors).toEqual([])
  })

  it.each([
    [
      'UPDATE posts SET title = NULL',
      'must use only SELECT statements at the top level of a public-view reader',
    ],
    ['SELECT * FROM', 'has SQL that could not be analyzed for public post eligibility'],
  ])('explains why %s cannot prove eligibility', async (statement, reason) => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
read(sql\`${statement}\`)`)
    expect(errors).toEqual([`${inventoryPath}: implemented backend/direct.mts ${reason}`])
  })

  it('accepts a reader sourced directly from the eligibility view', async () => {
    const errors = await checkPostPublicationReaderInventory(
      makeContext(
        {
          version: 1,
          canonical_builder: canonicalBuilder,
          implemented: [{ path: 'backend/direct.mts', classification: 'public-view' }],
          classified_exceptions: [],
        },
        {
          direct: `import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`SELECT COUNT(*) FROM view_public_post_eligibility\`
read(query)`,
        },
      ),
    )
    expect(errors).toEqual([])
  })

  it('rejects a file with a safe live reader followed by an unsafe live reader', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const safe = sql\`
  SELECT posts.id FROM posts
  JOIN view_public_post_eligibility eligibility ON eligibility.post_id = posts.id
\`
const unsafe = sql\`SELECT posts.id FROM posts\`
read(safe)
read(unsafe)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects an eligibility equality weakened by OR TRUE', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT posts.id FROM posts
  JOIN view_public_post_eligibility eligibility
    ON eligibility.post_id = posts.id OR TRUE
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects a negated eligibility equality', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT posts.id FROM posts
  JOIN view_public_post_eligibility eligibility
    ON NOT (eligibility.post_id = posts.id)
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects an unprotected outer post reader beside a protected nested reader', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT outer_post.id
  FROM posts outer_post
  CROSS JOIN (
    SELECT protected_post.id
    FROM posts protected_post
    JOIN view_public_post_eligibility eligibility
      ON eligibility.post_id = protected_post.id
  ) safe_summary
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects an unprotected post reader in a set-operation branch', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT protected_post.id
  FROM posts protected_post
  JOIN view_public_post_eligibility eligibility
    ON eligibility.post_id = protected_post.id
  UNION ALL
  SELECT unsafe_post.id FROM posts unsafe_post
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects an unprotected post reader nested in join conditions', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT protected_post.id
  FROM posts protected_post
  JOIN view_public_post_eligibility eligibility
    ON eligibility.post_id = protected_post.id
   AND EXISTS (SELECT 1 FROM posts unsafe_post)
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects a correlated eligibility check weakened by an outer OR', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT post.id FROM posts post
  WHERE EXISTS (
    SELECT 1 FROM view_public_post_eligibility eligibility
    WHERE eligibility.post_id = post.id
  ) OR TRUE
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects a negated correlated eligibility check', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT post.id FROM posts post
  WHERE NOT EXISTS (
    SELECT 1 FROM view_public_post_eligibility eligibility
    WHERE eligibility.post_id = post.id
  )
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects post readers nested in values and distinct expressions', async () => {
    const valuesErrors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`VALUES ((SELECT id FROM posts))\`
read(query)`)
    const distinctErrors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT DISTINCT ON ((SELECT id FROM posts LIMIT 1)) eligibility.post_id
  FROM view_public_post_eligibility eligibility
\`
read(query)`)
    expect(valuesErrors).toContain(publicViewCompositionError)
    expect(distinctErrors).toContain(publicViewCompositionError)
  })

  it('rejects a non-filtering left join to eligibility', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT post.id FROM posts post
  LEFT JOIN view_public_post_eligibility eligibility
    ON eligibility.post_id = post.id
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })

  it('rejects eligibility predicates inverted through boolean wrappers', async () => {
    const joinErrors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT post.id FROM posts post
  JOIN view_public_post_eligibility eligibility
    ON (eligibility.post_id = post.id) IS FALSE
\`
read(query)`)
    const existsErrors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT post.id FROM posts post
  WHERE EXISTS (
    SELECT 1 FROM view_public_post_eligibility eligibility
    WHERE eligibility.post_id = post.id
  ) = FALSE
\`
read(query)`)
    expect(joinErrors).toContain(publicViewCompositionError)
    expect(existsErrors).toContain(publicViewCompositionError)
  })

  it('rejects eligibility checks neutralized by a case expression', async () => {
    const errors =
      await getPublicViewErrors(`import sql from 'sql-template-strings'; import { read } from '@data-stores/psql'
const query = sql\`
  SELECT post.id FROM posts post
  WHERE CASE WHEN EXISTS (
    SELECT 1 FROM view_public_post_eligibility eligibility
    WHERE eligibility.post_id = post.id
  ) THEN TRUE ELSE TRUE END
\`
read(query)`)
    expect(errors).toContain(publicViewCompositionError)
  })
})
