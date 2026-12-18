import { describe, it, expect, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { createEvalSet } from './sets.mts'
import { getEvalSetThresholds, updateEvalSetPrecisionFloor } from './precision-floor.mts'
import { evalConfig } from './config.mts'

async function createSuite() {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const { classifierId } = await createClassifierFixture()
  const evalSetId = await createEvalSet(admin.id, {
    classifierId,
    communityId: null,
    graderKind: 'topics',
  })
  return { admin, classifierId, evalSetId }
}

describe('eval set precision floors', () => {
  it('uses each stored floor for the same scores and applies edits without rescoring', async () => {
    const { admin, classifierId, evalSetId } = await createSuite()
    const relaxedId = await createEvalSet(admin.id, {
      classifierId,
      communityId: null,
      graderKind: 'topics',
      precisionFloor: 2 / 3,
    })
    const chart = (setId: string) =>
      getEvalSetThresholds(
        admin.id,
        setId,
        'test',
        [{ id: 'case', expected_labels: ['a', 'b'] }],
        [
          {
            prompt_version_id: 'test',
            eval_case_id: 'case',
            passed: false,
            is_production_equivalent: true,
            candidate_scores: { a: 0.9, b: 0.6, c: 0.6, d: 0.1 },
          },
        ],
      )
    expect(await chart(relaxedId)).toMatchObject({
      precisionFloor: 2 / 3,
      suggestion: null,
      reason: 'bounds_cross',
    })
    expect(await chart(evalSetId)).toMatchObject({
      precisionFloor: 0.8,
      suggestion: { lower: 0.1001, upper: 0.8999 },
    })
    await updateEvalSetPrecisionFloor(admin.id, relaxedId, 1)
    expect((await chart(relaxedId)).precisionFloor).toBe(1)
    await updateEvalSetPrecisionFloor(admin.id, evalSetId, 0)
    expect((await chart(evalSetId)).precisionFloor).toBe(0)
  })

  it('rejects invalid floors on creation and edit and denies non-admins access to global sets', async () => {
    const { admin, classifierId, evalSetId } = await createSuite()
    const outsider = await createTestUser()
    const input = { classifierId, communityId: null, graderKind: 'topics' } as const
    for (const precisionFloor of [-0.01, 1.01, NaN]) {
      await expect(createEvalSet(admin.id, { ...input, precisionFloor })).rejects.toMatchObject({
        status: 400,
      })
      await expect(
        updateEvalSetPrecisionFloor(admin.id, evalSetId, precisionFloor),
      ).rejects.toMatchObject({ status: 400 })
    }
    await expect(createEvalSet(outsider.id, { ...input, precisionFloor: 0 })).rejects.toMatchObject(
      { status: 403 },
    )
    await expect(updateEvalSetPrecisionFloor(outsider.id, evalSetId, 0)).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      getEvalSetThresholds(outsider.id, evalSetId, 'test', [], []),
    ).rejects.toMatchObject({ status: 404 })
    expect((await getEvalSetThresholds(admin.id, evalSetId, 'test', [], [])).precisionFloor).toBe(
      0.8,
    )
  })
})
