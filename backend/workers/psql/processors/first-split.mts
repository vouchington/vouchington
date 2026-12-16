import { runSplitStep, type SplitStep } from '@data-stores/psql/migration-runner/first-split'
import { firstSplitOptions } from '@queues/psql/enqueues/first-split-config'
import { enqueueFirstSplit } from '@queues/psql/enqueues/first-split'

export async function processFirstSplit(step: SplitStep, wake = false) {
  if (wake) {
    await enqueueFirstSplit(step)
    return {}
  }
  const options = await firstSplitOptions()
  const result = await runSplitStep(step, options)
  if (result.deadline && step.stage === 'start') {
    await enqueueFirstSplit(
      { family: step.family, stage: 'deadline' },
      Math.max(0, result.deadline - Date.now()),
    )
  }
  if (result.next) await enqueueFirstSplit(result.next, result.defer ? options.deferMs : 0)
  return result
}

export async function sweepFirstSplits() {
  await Promise.all([
    enqueueFirstSplit({ family: 'classifier', stage: 'deadline' }),
    enqueueFirstSplit({ family: 'user-data-request', stage: 'deadline' }),
  ])
}
