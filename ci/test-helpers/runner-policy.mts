import { readFileSync } from 'node:fs'
import { parse } from 'yaml'

const source = readFileSync(
  new URL('../../.no-mistakes/rules/runner-policy.yml', import.meta.url),
  'utf8',
)
const [policy] = parse(source) as [{ options: { exactLabelJobs: Record<string, string[]> } }]
export const armLabel = Object.keys(policy.options.exactLabelJobs).find(label =>
  label.endsWith('-arm'),
)
