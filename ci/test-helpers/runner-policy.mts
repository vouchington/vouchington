import { readFileSync } from 'node:fs'
import { parse } from 'yaml'

const source = readFileSync(
  new URL('../../.no-mistakes/rules/analysis-overrides.yml', import.meta.url),
  'utf8',
)
const policy = (
  parse(source) as { rule: string; options: { exactLabelJobs?: Record<string, string[]> } }[]
).find(entry => entry.rule === 'github-actions-runner-policy')
if (!policy?.options.exactLabelJobs) throw new Error('github-actions-runner-policy rule not found')
export const armLabel = Object.keys(policy.options.exactLabelJobs).find(label =>
  label.endsWith('-arm'),
)
