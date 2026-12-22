import { setImmediate } from 'node:timers/promises'

// Fixed-seed Park–Miller stream for reproducible simulation. Values exclude both endpoints.
function generator() {
  let state = 1
  return () => {
    state = (state * 48271) % 2147483647
    return state / 2147483647
  }
}

// Half a squared standard normal is Gamma(1/2,1). Each independent exponential
// adds one to the shape. Normalizing two such draws gives the Jeffreys posterior.
function posterior(random: () => number, passes: number, attempts: number) {
  const radius = -Math.log(random())
  const angle = 2 * Math.PI * random()
  let success = radius * Math.cos(angle) ** 2
  let failure = radius * Math.sin(angle) ** 2
  for (let i = 0; i < passes; i++) success -= Math.log(random())
  for (let i = passes; i < attempts; i++) failure -= Math.log(random())
  return success / (success + failure)
}

function interval(samples: Float64Array) {
  const sorted = samples.toSorted()
  return { low: sorted[250]!, high: sorted[9749]! }
}

type Observation = { passes: number; weight: number }

export async function bootstrap(arms: readonly Observation[][], planned: number) {
  const random = generator()
  const size = arms[0]!.length
  const draws = 10_000
  const samples = arms.map(() => ({
    plain: new Float64Array(draws),
    weighted: new Float64Array(draws),
  }))
  const gaps = new Float64Array(draws)
  // Bound work between event-loop turns without changing the seeded draw order.
  const batchSize = Math.max(1, Math.floor(8192 / (size * arms.length * planned)))
  for (let draw = 0; draw < draws; draw++) {
    // oxlint-disable-next-line no-await-in-loop -- yield between sequential batches of draws
    if (draw > 0 && draw % batchSize === 0) await setImmediate()
    let totalWeight = 0
    for (let i = 0; i < size; i++) {
      // The same case (and its weight) travels across arms, with independent rates.
      const index = Math.floor(random() * size)
      const weight = arms[0]![index]!.weight
      totalWeight += weight
      for (const [a, arm] of arms.entries()) {
        const rate = posterior(random, arm[index]!.passes, planned)
        const sample = samples[a]!
        sample.plain[draw]! += rate
        sample.weighted[draw]! += rate * weight
      }
    }
    for (const sample of samples) {
      sample.plain[draw]! /= size
      sample.weighted[draw]! /= totalWeight
    }
    if (arms.length === 2) gaps[draw] = samples[0]!.plain[draw]! - samples[1]!.plain[draw]!
  }
  const rates = arms.map((arm, i) => {
    const passes = arm.reduce((sum, row) => sum + row.passes, 0)
    const attempts = size * planned
    const weightedPasses = arm.reduce((sum, row) => sum + row.weight * row.passes, 0)
    const weightedAttempts = planned * arm.reduce((sum, row) => sum + row.weight, 0)
    return {
      plain: { passes, attempts, rate: passes / attempts, credible95: interval(samples[i]!.plain) },
      weighted: {
        passes: weightedPasses,
        attempts: weightedAttempts,
        rate: weightedPasses / weightedAttempts,
        credible95: interval(samples[i]!.weighted),
      },
    }
  })
  const gap =
    rates.length === 2
      ? {
          cases: size,
          difference: rates[0]!.plain.rate - rates[1]!.plain.rate,
          credible95: interval(gaps),
        }
      : null
  return { rates, gap }
}
