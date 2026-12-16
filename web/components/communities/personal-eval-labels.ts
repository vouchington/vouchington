import type { PersonalOptions } from '@/lib/api/client/personal-evals'

// Other pages can contain the same label. Always include the random end of
// the UUIDv7, since IDs from the same millisecond share their prefix.
function labelWithId(label: string, id: string) {
  return `${label} · #${id.slice(-8)}`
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
    suites.set(id, labelWithId(`${name} · ${created_at.replace('T', ' ')}`, id))
  }
  function addRun(id: string) {
    // Submission UUIDv7 timestamps survive publication under a different run ID.
    const ms = Number.parseInt(id.slice(0, 13).replace('-', ''), 16)
    runs.set(id, labelWithId(new Date(ms).toISOString().replace('T', ' '), id))
  }
  if (queued) addRun(queued)
  for (const set of options?.sets ?? []) addSuite(set.id, set)
  for (const run of options?.runs ?? []) {
    addSuite(run.set_id, run)
    addRun(run.id)
  }
  return { suites, runs }
}
