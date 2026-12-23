import { describe, expect, it } from 'vitest'
import { runConfigDrivenStatementsInTransaction } from '@vouchington/postgres'
import { beginTransaction } from '@voucha/test-helpers'
import {
  getLocalClassifierBySlug,
  listLocalActiveClassifierPromptVersions,
  countLocalAgentsForSystemUsername,
  reseedFromLunaRevision,
} from '../../../../test-helpers/data-stores/psql/classifiers-seed.mts'
import { getLocalTestUserRawByUsername } from '../../../../test-helpers/data-stores/psql/users.mts'
import generateSeedTaggingClassifierSQL from '../0635-00-02-seed-tagging-classifier.mts'

describe('0635-00-02-seed-tagging-classifier SQL shape', () => {
  it('reclaims and upserts the autotagger-classifier system user', () => {
    const generated = generateSeedTaggingClassifierSQL()
    expect(generated).toContain("'autotagger-classifier'")
    expect(generated).toContain('platform_account_kind IS NULL')
    expect(generated).toContain("platform_account_kind = 'system'")
  })

  it('inserts the classifier without ever updating it', () => {
    const generated = generateSeedTaggingClassifierSQL()
    expect(generated).toContain('INSERT INTO classifiers')
    expect(generated).toContain("'tagging', 'noul', 'topic'")
    expect(generated).toContain('ON CONFLICT (slug) DO NOTHING')
    expect(generated).not.toContain('UPDATE classifiers')
  })

  it('does not grant the autotagger-classifier user an agents row', () => {
    const generated = generateSeedTaggingClassifierSQL()
    expect(generated).not.toContain('INSERT INTO agents ')
    expect(generated).not.toContain('INSERT INTO agents\n')
  })

  it('dollar-quotes the prompt and rotates only on content change', () => {
    const generated = generateSeedTaggingClassifierSQL()
    expect(generated).toContain('$tagging_prompt$')
    expect(generated).toContain('{{candidate}}')
    expect(generated).toContain('MD5(prompt) != MD5(')
    expect(generated).toContain('deactivated_at = CURRENT_TIMESTAMP')
    expect(generated).not.toContain('activated_at = NULL')
  })
})

describe('0635-00-02-seed-tagging-classifier (real DB)', () => {
  it('reaches a stable single active classifier and prompt version across reruns', async () => {
    const generated = generateSeedTaggingClassifierSQL()
    await runConfigDrivenStatementsInTransaction(generated, { beginTransaction })
    await runConfigDrivenStatementsInTransaction(generated, { beginTransaction })

    const classifier = await getLocalClassifierBySlug('tagging')
    expect(classifier).not.toBeNull()
    expect(classifier!.activated_at).not.toBeNull()
    expect(classifier!.deactivated_at).toBeNull()

    const promptRows = await listLocalActiveClassifierPromptVersions(classifier!.id)
    expect(promptRows).toHaveLength(1)
    expect(promptRows[0]!.model_class).toBe('gemini/decision')

    const user = await getLocalTestUserRawByUsername('autotagger-classifier')
    expect(user).not.toBeNull()
    expect(user!.platform_account_kind).toBe('system')

    const agentCount = await countLocalAgentsForSystemUsername('autotagger-classifier')
    expect(agentCount).toBe(1)
  })

  it('moves an already seeded Luna classifier to Gemini Decision 2 on the next run', async () => {
    const { before, after } = await reseedFromLunaRevision(
      'tagging',
      generateSeedTaggingClassifierSQL(),
      {
        lower: 0.15,
        upper: 0.65,
      },
    )

    expect(before).toMatchObject({ model_class: 'openai/luna', model_version: '6' })
    expect(after[0]).toMatchObject({
      model_class: 'gemini/decision',
      model_version: '2',
      lower: 0.15,
      upper: 0.25,
      prompt: before.prompt,
      active_prompts: 1,
    })
    expect(after[0]!.prompt_version_id).not.toBe(before.prompt_version_id)
    expect(after[1]).toEqual(after[0])
  })
})
