import { close } from '@data-stores/psql'
import { seedGoldenEvals } from '@services/evals/seed-golden-evals'

async function insertGoldenEvals(seed: () => Promise<number | null>) {
  const inserted = await seed()
  process.stdout.write(`Golden eval cases inserted: ${inserted}\n`)
}

export async function runGoldenEvalSeed(
  seed: () => Promise<number | null> = seedGoldenEvals,
  disconnect: () => Promise<void> = close,
) {
  try {
    await insertGoldenEvals(seed)
  } finally {
    await disconnect()
  }
}

// Staging's services stay at zero when the reset task exits nonzero, and missing example data is
// not worth that, so a failed load is reported and the reset carries on.
export async function loadGoldenEvalsAfterReset(
  seed: () => Promise<number | null> = seedGoldenEvals,
) {
  try {
    await insertGoldenEvals(seed)
  } catch (err) {
    console.error(
      'Golden eval sets were NOT loaded. The schema reset continues; run the seed-golden-evals.mts task once the cause is fixed.',
      err,
    )
  }
}
