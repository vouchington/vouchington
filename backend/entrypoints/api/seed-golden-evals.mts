import { close } from '@data-stores/psql'
import { seedGoldenEvals } from '@services/evals/seed-golden-evals'

try {
  const inserted = await seedGoldenEvals()
  process.stdout.write(`Golden eval cases inserted: ${inserted}\n`)
} finally {
  await close()
}
