import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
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
import { getEvalCaseForRun, getEvalCasesForRun } from './case-reads.mts'

describe('frozen eval case reads', () => {
  it('rejects admission and replay before repair marks a source deleted 91 days ago', async () => {
    const { id, request, caseId, postId } = await setup(true, 'openai')
    await deletePostBeforeEvalCapture(postId)
    await restrictEvalSource(caseId, postId, 'private')
    expect((await readStoredEvalCase(caseId))?.fixture).toMatchObject({ source_deleted_at: null })
    await expect(
      requestEvalRun(
        await loadTestEvalActor(id),
        { ...request, pilotCaseId: caseId },
        async () => {},
      ),
    ).rejects.toThrow('No eligible eval suite')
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
      const second = await addEvalCase(await loadTestEvalActor(id), {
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
