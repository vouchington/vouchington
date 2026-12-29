import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { projectArgsForJob } from './forward-clock.mts'

const projects = new Map<string, string>()
for (const project of projectArgsForJob('test-backend-modules')) {
  if (project !== '--project') projects.set(`${project.replaceAll('/', '-')}.junit.xml`, project)
}

export function reportLabel(label: string, file: string) {
  const project = projects.get(basename(file))
  return project && label.startsWith('forward-clock-junit-backend-modules-')
    ? `${label} / ${project}`
    : label
}

function missingModuleReports(root: string, label: string) {
  const missing: string[] = []
  for (const file of projects.keys()) {
    const report = statSync(join(root, label, file), { throwIfNoEntry: false })
    if (!report?.isFile() || !report.size) missing.push(reportLabel(label, file))
  }
  return missing
}

// A missing artifact produces one entry. A partial modules artifact identifies
// exactly which project reports were missing or empty.
export function missingReportLabels(root: string, expected: readonly string[]) {
  const present = existsSync(root) ? new Set(readdirSync(root)) : new Set<string>()
  return expected.flatMap(name => {
    const label = `forward-clock-junit-${name}`
    if (!present.has(label)) return [label]
    return name.startsWith('backend-modules-') ? missingModuleReports(root, label) : []
  })
}
