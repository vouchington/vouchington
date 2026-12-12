import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { runConfigDrivenStatementsInTransaction } from '@vouchington/postgres'
import { beginTransaction } from '@voucha/test-helpers'
import {
  getLocalClassifierBySlug,
  listLocalActiveClassifierPromptVersions,
} from '../../../../test-helpers/data-stores/psql/classifiers-seed.mts'
import { getLocalTestUserRawByUsername } from '../../../../test-helpers/data-stores/psql/users.mts'
import generateSeedAutotaggerAgentClassifierSQL from '../0635-00-06-seed-autotagger-agent-classifier.mts'

describe('0635-00-06-seed-autotagger-agent-classifier SQL shape', () => {
  it('reclaims and upserts the reserved autotagger system user', () => {
    const generated = generateSeedAutotaggerAgentClassifierSQL()
    expect(generated).toContain("'autotagger'")
    expect(generated).toContain('platform_account_kind IS NULL')
    expect(generated).toContain("platform_account_kind = 'system'")
  })

  it('inserts a topic-kind agent classifier without ever updating it', () => {
    const generated = generateSeedAutotaggerAgentClassifierSQL()
    expect(generated).toContain("'autotagger-agent', 'agent', 'topic'")
    expect(generated).toContain('ON CONFLICT (slug) DO NOTHING')
    expect(generated).not.toContain('UPDATE classifiers')
    expect(generated).not.toContain('INSERT INTO agents')
  })
})

describe('0635-00-06-seed-autotagger-agent-classifier (real DB)', () => {
  it('reaches a stable single active classifier with one prompt version across reruns', async () => {
    const generated = generateSeedAutotaggerAgentClassifierSQL()
    await runConfigDrivenStatementsInTransaction(generated, { beginTransaction })
    await runConfigDrivenStatementsInTransaction(generated, { beginTransaction })

    const classifier = await getLocalClassifierBySlug('autotagger-agent')
    expect(classifier).not.toBeNull()
    expect(classifier!.activated_at).not.toBeNull()
    expect(classifier!.deactivated_at).toBeNull()

    // Digests of the exact instructions used before the move to Postgres.
    for (const [slug, digest] of [
      ['autotagger-agent', '5ec7d6ed065ae98b780e7348ae1554590d088f327f94e890eeb83240ab7457aa'],
      ['story-post', 'df02e2e3d1b00de8595a3d2edb475d441b7bcad7d89ed6e93cf0b73dcfe642ff'],
    ] as const) {
      const owner = await getLocalClassifierBySlug(slug)
      const versions = await listLocalActiveClassifierPromptVersions(owner!.id)
      expect(versions).toMatchObject([{ model_class: 'claude/haiku', model_version: '5.5' }])
      expect(createHash('sha256').update(versions[0]!.prompt).digest('hex')).toBe(digest)
    }

    const user = await getLocalTestUserRawByUsername('autotagger')
    expect(user).not.toBeNull()
    expect(user!.platform_account_kind).toBe('system')
  })
})
