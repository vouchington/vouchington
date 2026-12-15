import { write } from '@data-stores/psql'
import { describe, expect, it, onTestFinished } from 'vitest'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { activateClassifierPromptVersion } from './activate-classifier-prompt-version.mts'

describe('activateClassifierPromptVersion', () => {
  it('retires the active prompt version and activates the draft attributed to the actor', async () => {
    const actor = await createTestUser()
    const fixture = await createClassifierFixture()
    await fixture.activatePrompt()
    const draft = await createEvalPrompt(fixture.classifierId)

    const result = await activateClassifierPromptVersion(actor.id, {
      classifierId: fixture.classifierId,
      promptVersionId: draft,
    })

    expect(result).toEqual({ outcome: 'activated' })
    const { rows } = await write<{
      id: string
      activated_at: Date | null
      deactivated_at: Date | null
      updated_by_id: string | null
    }>(
      `/* readActivatedPromptStates */
      SELECT id, activated_at, deactivated_at, updated_by_id
      FROM classifier_prompt_versions
      WHERE classifier_id = $1`,
      [fixture.classifierId],
    )
    expect(rows.find(row => row.id === fixture.promptVersionId)).toMatchObject({
      deactivated_at: expect.any(Date),
      updated_by_id: actor.id,
    })
    expect(rows.find(row => row.id === draft)).toMatchObject({
      activated_at: expect.any(Date),
      deactivated_at: null,
      updated_by_id: actor.id,
    })
  })

  it('returns conflict when the prompt version is already active or belongs to another classifier', async () => {
    const actor = await createTestUser()
    const fixture = await createClassifierFixture()
    const other = await createClassifierFixture()
    await fixture.activatePrompt()
    const otherDraft = await createEvalPrompt(other.classifierId)

    await expect(
      activateClassifierPromptVersion(actor.id, {
        classifierId: fixture.classifierId,
        promptVersionId: fixture.promptVersionId,
      }),
    ).resolves.toEqual({ outcome: 'conflict', reason: 'Prompt version cannot be activated' })

    await expect(
      activateClassifierPromptVersion(actor.id, {
        classifierId: fixture.classifierId,
        promptVersionId: otherDraft,
      }),
    ).resolves.toEqual({ outcome: 'conflict', reason: 'Prompt version cannot be activated' })
  })

  it('returns conflict when a competing activation wins the active-prompt unique index', async () => {
    const actor = await createTestUser()
    const otherActor = await createTestUser()
    const fixture = await createClassifierFixture()
    const draftA = await createEvalPrompt(fixture.classifierId)
    const draftB = await createEvalPrompt(fixture.classifierId)
    let second: Awaited<ReturnType<typeof activateClassifierPromptVersion>> | undefined
    onTestFinished(
      beforePostgresTransactionQueryForTest(
        '/* activateClassifierPromptVersion */',
        values => values[0] === draftA,
        async () => {
          second = await activateClassifierPromptVersion(otherActor.id, {
            classifierId: fixture.classifierId,
            promptVersionId: draftB,
          })
        },
      ),
    )

    const first = await activateClassifierPromptVersion(actor.id, {
      classifierId: fixture.classifierId,
      promptVersionId: draftA,
    })

    expect(second).toEqual({ outcome: 'activated' })
    expect(first).toEqual({
      outcome: 'conflict',
      reason: 'Active prompt version changed concurrently',
    })
  })

  it('returns conflict when the same draft is activated concurrently before update', async () => {
    const actor = await createTestUser()
    const otherActor = await createTestUser()
    const fixture = await createClassifierFixture()
    const draft = await createEvalPrompt(fixture.classifierId)
    let second: Awaited<ReturnType<typeof activateClassifierPromptVersion>> | undefined
    let fired = false
    onTestFinished(
      beforePostgresTransactionQueryForTest(
        '/* activateClassifierPromptVersion */',
        values => {
          if (values[0] !== draft || fired) return false
          fired = true
          return true
        },
        async () => {
          second = await activateClassifierPromptVersion(otherActor.id, {
            classifierId: fixture.classifierId,
            promptVersionId: draft,
          })
        },
      ),
    )

    const first = await activateClassifierPromptVersion(actor.id, {
      classifierId: fixture.classifierId,
      promptVersionId: draft,
    })

    expect(second).toEqual({ outcome: 'activated' })
    expect(first).toEqual({ outcome: 'conflict', reason: 'Prompt version cannot be activated' })
  })

  it('rethrows unrelated unique violations', async () => {
    const actor = await createTestUser()
    const fixture = await createClassifierFixture()
    const draft = await createEvalPrompt(fixture.classifierId)
    const unrelated = Object.assign(new Error('unrelated unique violation'), {
      code: '23505',
      constraint: 'another_unique_constraint',
    })
    onTestFinished(
      runBeforePostgresStatementForTest('/* activateClassifierPromptVersion */', async () => {
        throw unrelated
      }),
    )

    await expect(
      activateClassifierPromptVersion(actor.id, {
        classifierId: fixture.classifierId,
        promptVersionId: draft,
      }),
    ).rejects.toBe(unrelated)
  })
})
