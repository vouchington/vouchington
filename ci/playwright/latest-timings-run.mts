import { appendFileSync } from 'node:fs'

export const TIMINGS_ARTIFACT_NAME = 'playwright-timings'
// One page of the newest artifacts of this name bounds the lookup; the artifact is written once a night.
const ARTIFACTS_PER_PAGE = 30
const REQUEST_TIMEOUT_MILLISECONDS = 20_000

export type ArtifactListing = {
  artifacts: {
    expired: boolean
    created_at: string | null
    workflow_run: { id: number; head_branch: string | null } | null
  }[]
}

/**
 * The run that saved the newest unexpired timings artifact on `main`, or undefined when there is
 * none. Only the Nightly run on main uploads the artifact, so a main artifact names that run.
 */
export function newestMainTimingsRunId(listing: ArtifactListing): number | undefined {
  const onMain = listing.artifacts.filter(
    artifact => !artifact.expired && artifact.workflow_run?.head_branch === 'main',
  )
  const newest = onMain.toSorted(
    (a, b) => Date.parse(b.created_at ?? '') - Date.parse(a.created_at ?? ''),
  )[0]
  return newest?.workflow_run?.id
}

async function listTimingsArtifacts(repository: string, token: string): Promise<ArtifactListing> {
  const apiUrl = process.env['GITHUB_API_URL'] ?? 'https://api.github.com'
  const query = `name=${TIMINGS_ARTIFACT_NAME}&per_page=${ARTIFACTS_PER_PAGE}`
  const response = await fetch(`${apiUrl}/repos/${repository}/actions/artifacts?${query}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
  })
  if (!response.ok) throw new Error(`listing artifacts failed with HTTP ${response.status}`)
  return (await response.json()) as ArtifactListing
}

if (import.meta.main) {
  const repository = process.env['GITHUB_REPOSITORY']
  const token = process.env['GH_TOKEN']
  if (!repository || !token) throw new Error('GITHUB_REPOSITORY and GH_TOKEN are required')
  const runId = newestMainTimingsRunId(await listTimingsArtifacts(repository, token))
  if (runId === undefined) {
    console.log(`::warning::No unexpired ${TIMINGS_ARTIFACT_NAME} artifact from main to download`)
  } else {
    console.log(`newest ${TIMINGS_ARTIFACT_NAME} artifact on main is from run ${runId}`)
    const output = process.env['GITHUB_OUTPUT']
    if (output) appendFileSync(output, `run-id=${runId}\n`)
  }
}
