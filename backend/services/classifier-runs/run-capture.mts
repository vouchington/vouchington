import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { runCapturedCandidateKind } from './remote-plan.mts'
import type {
  ClassifierRunAdapter,
  ClassifierRunSubject,
  CurrentClassifierRunInput,
  ResolvedClassifierRun,
  StoryRunCandidate,
} from './types.mts'

/**
 * How many times a reservation re-prepares its candidates when the subject changes underneath it.
 * A subject edited that fast has no settled content to classify yet, so the reservation gives up as
 * not ready and the request stays for the sweep.
 */
const CLASSIFIER_RUN_RESERVE_ATTEMPTS = 3

/** The candidates a new receipt reserves: topics for a topic run, stories for a story run. */
export type CapturedCandidates = {
  topicIds: readonly string[]
  storyCandidates: readonly StoryRunCandidate[]
}

const NO_CAPTURED_CANDIDATES: CapturedCandidates = { topicIds: [], storyCandidates: [] }

/**
 * Candidates chosen with no subject lock held, with the content and configuration they were chosen
 * for. `captured` is null when the classifier found none.
 */
export type PreparedClassifierCandidates = {
  inputSha256: Buffer
  configurationSha256: Buffer
  captured: CapturedCandidates | null
}

/** Repeat the search if preparation is missing or either digest has changed. */
export const PREPARE_AGAIN = 'prepare-again'

/**
 * Prepares candidates before each attempt. The transaction ends before the next search.
 * Returns `exhausted` when the attempt limit is reached.
 */
export async function attemptWithPreparedCandidates<C, A, E, R>(
  adapter: ClassifierRunAdapter<C, A, E>,
  subject: ClassifierRunSubject,
  attempt: (prepared: PreparedClassifierCandidates | null) => Promise<R | typeof PREPARE_AGAIN>,
  exhausted: R,
  attemptsLeft: number = CLASSIFIER_RUN_RESERVE_ATTEMPTS,
): Promise<R> {
  if (attemptsLeft <= 0) return exhausted
  const result = await attempt(await prepareClassifierRunCandidates(adapter, subject))
  if (result !== PREPARE_AGAIN) return result
  return attemptWithPreparedCandidates(adapter, subject, attempt, exhausted, attemptsLeft - 1)
}

/**
 * Searches outside the reservation transaction. Returns null for an ineligible or unready
 * subject, a plan with pinned candidates, or an existing receipt. Reservation reads eligibility
 * again and uses the search result only if the content and configuration digests still match.
 */
async function prepareClassifierRunCandidates<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  subject: ClassifierRunSubject,
): Promise<PreparedClassifierCandidates | null> {
  if (!adapter.captureCandidates && !adapter.captureStoryCandidates) return null
  const current = await readCurrentInput(adapter, subject)
  if (!current) return null
  if (adapter.ready && !(await adapter.ready(write, subject, current))) return null
  const resolved = await adapter.resolve(subject, current, write)
  const kind = resolved ? runCapturedCandidateKind(resolved) : null
  if (!resolved || !kind) return null
  if (await hasClassifierRunReceipt(write, adapter.slug, subject, current, resolved)) return null
  return {
    inputSha256: current.inputSha256,
    configurationSha256: resolved.configurationSha256,
    captured: await searchCandidates(adapter, write, subject, current, kind),
  }
}

/**
 * Existing receipts keep their candidates. Pinned plans need no search. For a new receipt,
 * compare both prepared digests with the reservation reads and request another search on
 * mismatch. A matching search with no candidates returns null.
 */
export async function captureRunCandidates<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  query: QueryExecutor,
  subject: ClassifierRunSubject,
  current: CurrentClassifierRunInput,
  resolved: ResolvedClassifierRun<C>,
  prepared: PreparedClassifierCandidates | null,
): Promise<CapturedCandidates | null | typeof PREPARE_AGAIN> {
  const kind = runCapturedCandidateKind(resolved)
  if (!kind) return NO_CAPTURED_CANDIDATES
  requireCaptureHook(adapter, kind)
  if (await hasClassifierRunReceipt(query, adapter.slug, subject, current, resolved)) {
    return NO_CAPTURED_CANDIDATES
  }
  if (
    !prepared?.inputSha256.equals(current.inputSha256) ||
    !prepared.configurationSha256.equals(resolved.configurationSha256)
  ) {
    return PREPARE_AGAIN
  }
  return prepared.captured
}

/** Runs the adapter's capture hook for the plan's candidate kind; null or empty means none. */
async function searchCandidates<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  query: QueryExecutor,
  subject: ClassifierRunSubject,
  current: CurrentClassifierRunInput,
  kind: 'topic' | 'story',
): Promise<CapturedCandidates | null> {
  if (kind === 'story') {
    const stories = await adapter.captureStoryCandidates?.(query, subject, current)
    return stories && stories.length > 0
      ? { topicIds: [], storyCandidates: dedupeStoryCandidates(stories) }
      : null
  }
  const topicIds = await adapter.captureCandidates?.(query, subject, current)
  return topicIds && topicIds.length > 0
    ? { topicIds: [...new Set(topicIds)], storyCandidates: [] }
    : null
}

function requireCaptureHook<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  kind: 'topic' | 'story',
): void {
  const hook = kind === 'story' ? adapter.captureStoryCandidates : adapter.captureCandidates
  if (!hook)
    throw new Error(`Classifier ${adapter.slug} captures candidates without a capture hook`)
}

function dedupeStoryCandidates(candidates: readonly StoryRunCandidate[]): StoryRunCandidate[] {
  const seen = new Set<string>()
  return candidates.filter(candidate => {
    const key = `${candidate.kind}:${candidate.kind === 'story' ? candidate.storyId : candidate.rssFeedItemId}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Reads eligibility and input in a short transaction that ends before the candidate search. */
async function readCurrentInput<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  subject: ClassifierRunSubject,
): Promise<CurrentClassifierRunInput | null> {
  await using query = await beginTransaction()
  const current = await adapter.lockCurrent(query, subject)
  await query.commit()
  return current
}

async function hasClassifierRunReceipt<C, A, E>(
  query: QueryExecutor,
  slug: ClassifierRunAdapter<C, A, E>['slug'],
  subject: ClassifierRunSubject,
  current: CurrentClassifierRunInput,
  resolved: ResolvedClassifierRun<C>,
): Promise<boolean> {
  const subjectMatch =
    subject.postId !== null
      ? sql`post_id = ${subject.postId}`
      : sql`rss_feed_item_id = ${subject.rssFeedItemId}`
  const { rows } = await query(
    sql`/* reserveClassifierRun.existing */
    SELECT 1 FROM classifier_run_identities
    WHERE classifier_id = (SELECT id FROM classifiers WHERE slug = ${slug})
      AND input_sha256 = ${current.inputSha256}
      AND configuration_sha256 = ${resolved.configurationSha256}
      AND prompt_version_id IS NOT DISTINCT FROM ${(resolved.remote ?? resolved.agent)?.promptVersionId ?? null}::uuid
      AND `.append(subjectMatch),
  )
  return rows.length > 0
}
