import { readFileSync } from 'node:fs'

// Bun exits zero for a skipped test. Match VitestNoSkipsReporter when CI
// asks for a run report, and check only the root summary, never a nested suite.
export function checkBunSkips(junit: string) {
  if (process.env.VITEST_CI_REPORTERS !== 'run') return
  const summary = readFileSync(junit, 'utf8')
    .split('\n')
    .find(line => line.startsWith('<testsuites '))
  if (!summary?.includes(' skipped="0"')) {
    throw new Error(
      `Expected zero skipped tests in ${junit}. Received ${summary ?? 'no JUnit summary'}`,
    )
  }
}
