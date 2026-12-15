import { close } from '@data-stores/psql'
import { seedGoldenEvals } from '@services/evals/seed-golden-evals'

export async function runGoldenEvalSeed(
  seed: () => Promise<number | null> = seedGoldenEvals,
  disconnect: () => Promise<void> = close,
) {
  try {
    const inserted = await seed()
    process.stdout.write(`Golden eval cases inserted: ${inserted}\n`)
  } finally {
    await disconnect()
  }
}
