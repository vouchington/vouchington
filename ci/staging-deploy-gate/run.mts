import { appendFileSync } from 'node:fs'

import { decide } from './decide.mts'
import { githubReads } from './github-reads.mts'

if (import.meta.main) {
  const repository = process.env['GITHUB_REPOSITORY'] ?? ''
  if (!repository) throw new Error('GITHUB_REPOSITORY is required')
  const decisions = decide(githubReads(repository))
  const deploys = decisions.flatMap(({ deploy }) => (deploy ? [deploy] : []))
  const lines = decisions.map(({ area, reason }) => `- ${area}: ${reason}`)
  console.log(lines.join('\n'))
  const summary = process.env['GITHUB_STEP_SUMMARY']
  if (summary) appendFileSync(summary, `## Staging deploy gate\n\n${lines.join('\n')}\n`)
  const output = process.env['GITHUB_OUTPUT']
  if (output) appendFileSync(output, `deploys=${JSON.stringify(deploys)}\n`)
}
