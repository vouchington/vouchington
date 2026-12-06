import { chmod, writeFile } from 'node:fs/promises'
import { loadBenchmarkConfig } from './benchmark-config.mts'
import { runBenchmark } from './benchmark-runner.mts'
import { createStructuredDecisionClient } from './structured-decisions.mts'
import type { StructuredDecisionFetch } from './types.mts'

export async function runStructuredDecisionsBenchmark(
  env: NodeJS.ProcessEnv = process.env,
  fetch?: StructuredDecisionFetch,
): Promise<void> {
  const config = loadBenchmarkConfig(env)
  const client = createStructuredDecisionClient({
    transport: 'openai',
    apiKey: config.apiKey,
    fetch,
  })
  const report = await runBenchmark(config, client)
  await writePrivateReport(config.outputPath, report)
}

async function writePrivateReport(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value)}\n`, { encoding: 'utf8', mode: 0o600 })
  await chmod(path, 0o600)
}

if (import.meta.main) await runStructuredDecisionsBenchmark()
