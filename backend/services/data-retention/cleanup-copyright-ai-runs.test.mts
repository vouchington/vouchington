import { describe, expect, it } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import {
  COPYRIGHT_AI_RUN_TABLES,
  createCopyrightCaseWithAiRunSubjects,
  insertTestCopyrightAiRun,
  readTestCopyrightAiRun,
} from '@voucha/test-helpers/copyright-ai-run-fixtures'
import { cleanupCopyrightAiRuns } from './cleanup-copyright-ai-runs.mts'

const NOW = new Date('2100-01-01T00:00:00.000Z')
const DAY_MS = 24 * 60 * 60 * 1000
const atAge = (days: number) => uuidv7({ msecs: NOW.getTime() - days * DAY_MS })

type RunTable = (typeof COPYRIGHT_AI_RUN_TABLES)[keyof typeof COPYRIGHT_AI_RUN_TABLES]

describe('copyright AI run retention', () => {
  it('deletes owned runs older than the window, terminal or abandoned, from every run table', async () => {
    const { appealSubmissionId, counterNoticeSubmissionId } =
      await createCopyrightCaseWithAiRunSubjects()
    const intake = await createParsedCopyrightEmailIntake()
    const subjects: Array<[RunTable, string]> = [
      [COPYRIGHT_AI_RUN_TABLES.appeal, appealSubmissionId],
      [COPYRIGHT_AI_RUN_TABLES.guidance, counterNoticeSubmissionId],
      [COPYRIGHT_AI_RUN_TABLES.email, intake.id],
    ]
    const rows = subjects.map(([table, subjectId]) => ({
      table,
      subjectId,
      oldTerminal: atAge(200),
      oldActive: atAge(201),
      young: atAge(1),
    }))
    for (const row of rows) {
      await insertTestCopyrightAiRun(row.table, row.subjectId, row.oldTerminal, true)
      await insertTestCopyrightAiRun(row.table, row.subjectId, row.young, true)
      await insertTestCopyrightAiRun(row.table, row.subjectId, row.oldActive, false)
    }

    const result = await cleanupCopyrightAiRuns({
      batchSize: 1000,
      maxBatches: 10,
      retentionDays: 90,
      now: NOW,
    })

    // The shared database may hold other expired rows, so assert only on the rows created here.
    expect(result.deleted).toBeGreaterThanOrEqual(6)
    for (const row of rows) {
      expect(await readTestCopyrightAiRun(row.table, row.oldTerminal)).toBeNull()
      expect(await readTestCopyrightAiRun(row.table, row.young)).toMatchObject({ status: 'failed' })
      // An abandoned active run goes with the terminal ones.
      expect(await readTestCopyrightAiRun(row.table, row.oldActive)).toBeNull()
    }
  })
})
