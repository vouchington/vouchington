import { loadEvalJobActor } from '@services/evals/authorization'
import {
  deletePostBeforeEvalCapture,
  readStoredEvalCase,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { requestEvalRun } from './admission.mts'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setup } from '@voucha/test-helpers/entities/eval-worker'
import { restrictEvalSource } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { addEvalCase } from './cases.mts'
import { evalConfig } from './config.mts'
import { listEvalSets } from './management.mts'
import { getEvalCaseForRun, getEvalCasesForRun, listEvalCases } from './case-reads.mts'

describe('frozen eval case reads', () => {
  it('rejects admission and replay before repair marks a source deleted 91 days ago', async () => {
    const { id, request, caseId, postId } = await setup(true, 'openai')
    await deletePostBeforeEvalCapture(postId)
    await restrictEvalSource(caseId, postId, 'private')
    expect((await readStoredEvalCase(caseId))?.fixture).toMatchObject({ source_deleted_at: null })
    await expect(
      requestEvalRun(
        await loadEvalJobActor(id),
        { ...request, pilotCaseId: caseId },
        async () => {},
      ),
    ).rejects.toThrow('No eligible eval suite')
    const actor = await loadEvalJobActor(id)
    expect((await listEvalCases(actor, request.evalSetId)).results).toMatchObject([
      { id: caseId, skip_reason: 'source_deleted' },
    ])
    expect(
      (await listEvalSets(actor, null, undefined, { setId: request.evalSetId })).results,
    ).toMatchObject([{ case_count: 0, skipped_case_count: 1, has_cases: false }])
    expect(await getEvalCasesForRun(request.evalSetId, [caseId], 'platform')).toEqual([])
  })

  it.each(['private', 'restricted'])(
    'pages past a %s case for personal keys and replays it on platform',
    async visibility => {
      const {
        id,
        request: { evalSetId },
        caseId,
        postId,
      } = await setup(true)
      const second = await addEvalCase(await loadEvalJobActor(id), {
        evalSetId,
        source: { kind: 'custom', title: 'Second', body: 'Frozen' },
        priority: 'medium',
        required: false,
        expectedLabels: ['a'],
        candidates: [{ key: 'a', title: 'Topic', body: 'Frozen' }],
      })
      await restrictEvalSource(caseId, postId, visibility)
      onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { max_cases: 1 }))
      const ids = [second, caseId, randomUUID()]
      const replay = await getEvalCasesForRun(evalSetId, ids, 'platform')
      expect(replay.map(row => row.id)).toEqual([caseId, second].toSorted())
      expect(replay.find(row => row.id === caseId)).toEqual(
        await getEvalCaseForRun(evalSetId, caseId, 'platform'),
      )
      await expect(getEvalCasesForRun(evalSetId, ids, 'byo')).resolves.toEqual([
        await getEvalCaseForRun(evalSetId, second, 'byo'),
      ])
      await expect(getEvalCaseForRun(evalSetId, caseId, 'byo')).rejects.toMatchObject({
        status: 403,
      })
    },
  )
})
