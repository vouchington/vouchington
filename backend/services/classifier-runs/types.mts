import type { OwnedTransaction, QueryExecutor } from '@data-stores/psql'
import type { PersistedClassifierDecision } from '@services/classifiers/types'
import type { SQLStatement } from 'sql-template-strings'
import type { RemotePlan, RunPrompt } from './remote-plan-types.mts'

/** Exactly one of the two subject columns is set. */
export type ClassifierRunSubject =
  | { postId: string; rssFeedItemId: null }
  | { postId: null; rssFeedItemId: string }

export type ReservedClassifierRun = {
  runId: string
  subject: ClassifierRunSubject
  inputSha256: Buffer
  configurationSha256: Buffer
  decisionBatchId: string | null
}

/** One story-clustering candidate: an existing story, or a standalone RSS item. */
export type StoryRunCandidate =
  | { kind: 'story'; storyId: string }
  | { kind: 'rss_feed_item'; rssFeedItemId: string }

/** The replay snapshot of one classifier's configuration for a subject, produced by its adapter. */
export type ResolvedClassifierRun<C> = {
  configuration: C
  /** PostgreSQL-canonical JSONB text; its SHA-256 is the configuration identity. */
  configurationJson: string
  configurationSha256: Buffer
  actorId: string
  /** Null for a local-only run, which never reserves a provider attempt. */
  remote: RemotePlan | null
  /**
   * Set for a run answered by a tool-using agent. It captures topic candidates when its receipt is
   * reserved like a topic plan, but reserves no decision batch (so there is no jev model, threshold
   * or probability): the agent's answer is the adapter's durable outcome, and its provider attempts
   * are reserved and capped like any other run's. Mutually exclusive with `remote`.
   */
  agent?: RunPrompt & { candidateKind: 'topic'; prompt: string }
}

/**
 * Input observed when the adapter found the subject eligible. The read may be unlocked.
 * Recheck eligibility and the content digest when applying effects.
 */
export type CurrentClassifierRunInput = {
  inputSha256: Buffer
  communityId: string | null
  /** The post review version, for a classifier whose effects depend on the link as well. */
  reviewVersion?: string
}

export type ClassifierRunOutcomes<A> = {
  agentAnswer: A | null
  remoteDecision: PersistedClassifierDecision | null
}

/** Exclusive, fenced claim on one run; every later lifecycle write must present it. */
export type ClassifierRunLease<C> = {
  runId: string
  subject: ClassifierRunSubject
  inputSha256: Buffer
  resolved: ResolvedClassifierRun<C>
  leaseToken: string
  decisionBatchId: string | null
  /** The candidate topics the run captured at reservation, in order; empty for pinned candidates. */
  capturedTopicIds: readonly string[]
  /** The story candidates the run captured at reservation, in order; empty for a topic run. */
  capturedStoryCandidates: readonly StoryRunCandidate[]
}

/**
 * The only per-classifier code: how a subject's current input is read and its configuration
 * resolved, plus how durable outcomes become effects. Receipt, lease, reclaim, attempt reservation
 * and cap, terminal failure, completion, supersession, dispatch and sweep are shared.
 *
 * C = configuration snapshot, A = optional agent answer, E = applied-effect summary.
 */
export type ClassifierRunAdapter<C, A = never, E = void> = {
  slug: string
  /** Hard bound on new captured topic writes; existing receipts replay their exact saved set. */
  capturedTopicLimit?: number
  /** Reads current input or returns null for an ineligible subject.
   * Adapters need not lock the subject. Recheck mutable eligibility and digest at effect time. */
  lockCurrent(
    query: OwnedTransaction,
    subject: ClassifierRunSubject,
  ): Promise<CurrentClassifierRunInput | null>
  /** Admission for new spending only. Existing outcomes must still persist and finish. */
  canStartProviderWork?(query: QueryExecutor, current: CurrentClassifierRunInput): Promise<boolean>
  /** Null means no work is configured; a throw means the configuration is unresolvable for now. */
  resolve(
    subject: ClassifierRunSubject,
    current: CurrentClassifierRunInput,
    query?: QueryExecutor,
  ): Promise<ResolvedClassifierRun<C> | null>
  /** Rebuilds a classifier-specific continuation after reusing an already completed receipt. */
  replayCompleted?(
    query: OwnedTransaction,
    input: {
      runId: string
      subject: ClassifierRunSubject
      inputSha256: Buffer
      decisionBatchId: string | null
      resolved: ResolvedClassifierRun<C>
    },
  ): Promise<void>
  /**
   * Searches for topic candidates outside the reservation transaction. Null or empty means
   * no work. A new receipt keeps the candidates only if the content and configuration digests
   * still match at reservation. Later searches cannot change an existing receipt.
   */
  captureCandidates?(
    query: QueryExecutor,
    subject: ClassifierRunSubject,
    current: CurrentClassifierRunInput,
  ): Promise<readonly string[] | null>
  /**
   * Chooses stories and standalone items under the same preparation and digest checks as
   * `captureCandidates`.
   */
  captureStoryCandidates?(
    query: QueryExecutor,
    subject: ClassifierRunSubject,
    current: CurrentClassifierRunInput,
  ): Promise<readonly StoryRunCandidate[] | null>
  /**
   * Reservation-time prerequisite (for example an embedding); false leaves the request unsettled.
   * Preparation and reservation can both call this hook, so it must be a pure read.
   * Use `current` to check prerequisites for the observed content version.
   */
  ready?(
    query: QueryExecutor,
    subject: ClassifierRunSubject,
    current: CurrentClassifierRunInput,
  ): Promise<boolean>
  /** SQL over `request` (classifier_run_requests) selecting only requests the sweep may dispatch. */
  requestEligibility(): SQLStatement
  /**
   * True when every producer requests this classifier for every live feed item that passes
   * `requestEligibility`, so a feed item with no request and no run is a lost request, which the
   * health check reports. Leave it unset when producers cover only part of the population: a
   * subject kind with a path that deliberately writes no request (a post approved by staff after
   * review, or created already approved) would otherwise be reported forever.
   */
  requestsEveryEligibleFeedItem?: boolean
  /** Throws unless `agentAnswer` is present exactly when the configuration asks for one. */
  validateAgentAnswer?(configuration: C, agentAnswer: A | undefined): void
  persistAgentAnswer?(
    query: OwnedTransaction,
    lease: ClassifierRunLease<C>,
    agentAnswer: A,
  ): Promise<void>
  readAgentAnswer?(query: QueryExecutor, runId: string): Promise<A | null>
  applyEffects(
    query: OwnedTransaction,
    lease: ClassifierRunLease<C>,
    outcomes: ClassifierRunOutcomes<A>,
  ): Promise<E>
}

export type ClassifierRunFailureKind = 'provider-error' | 'invalid-result' | 'context-rejected'
