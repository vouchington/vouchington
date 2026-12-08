import { appendFileSync } from 'node:fs'

// One page of the newest artifacts of a name bounds the lookup; the artifact is rewritten by every
// full run on main.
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
 * none. Only a full run on main (Main tests) uploads the artifact, so a main artifact names that run.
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

async function listTimingsArtifacts(
  repository: string,
  token: string,
  artifactName: string,
): Promise<ArtifactListing> {
  const apiUrl = process.env['GITHUB_API_URL'] ?? 'https://api.github.com'
  const query = `name=${artifactName}&per_page=${ARTIFACTS_PER_PAGE}`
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
  const artifactName = process.argv[2]
  if (!artifactName) throw new Error('usage: latest-timings-run.mts <artifact-name>')
  const runId = newestMainTimingsRunId(await listTimingsArtifacts(repository, token, artifactName))
  if (runId === undefined) {
    console.log(`::warning::No unexpired ${artifactName} artifact from main to download`)
  } else {
    console.log(`newest ${artifactName} artifact on main is from run ${runId}`)
    const output = process.env['GITHUB_OUTPUT']
    if (output) appendFileSync(output, `run-id=${runId}\n`)
  }
}
