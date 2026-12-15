import type { PersonalOptions } from '@/lib/api/client/personal-evals'

// Rank distinct IDs only when their visible labels coincide. A suite can occur
// in both the picker and several history rows.
function distinguish(labels: Map<string, string>) {
  const groups = new Map<string, string[]>()
  for (const [id, label] of labels) {
    const group = groups.get(label)
    if (group) group.push(id)
    else groups.set(label, [id])
  }
  for (const [label, ids] of groups) {
    if (ids.length < 2) continue
    ids.toSorted().forEach((id, i) => labels.set(id, `${label} · #${i + 1}`))
  }
  return labels
}

export function personalLabels(
  options: PersonalOptions | undefined,
  queued: string,
  untitled: string,
) {
  const suites = new Map<string, string>()
  const runs = new Map<string, string>()
  function addSuite(
    id: string,
    { classifier_slug, created_at }: { classifier_slug: string; created_at: string },
  ) {
    const name = classifier_slug.replaceAll('-', ' ').trim() || untitled
    suites.set(id, `${name} · ${created_at.replace('T', ' ')}`)
  }
  function addRun(id: string) {
    // Submission UUIDv7 timestamps survive publication under a different run ID.
    const ms = Number.parseInt(id.slice(0, 13).replace('-', ''), 16)
    runs.set(id, new Date(ms).toISOString().replace('T', ' '))
  }
  if (queued) addRun(queued)
  for (const set of options?.sets ?? []) addSuite(set.id, set)
  for (const run of options?.runs ?? []) {
    addSuite(run.set_id, run)
    addRun(run.id)
  }
  return { suites: distinguish(suites), runs: distinguish(runs) }
}
