import onError from '@modules/on-error'
import {
  createPostCommitActions,
  type BeginTransactionOptions,
  type BoundedTransactionOptions,
  type Transaction,
} from '@vouchington/postgres'
import { normalizeTopicReferenceQuery } from './topic-reference-errors.mts'
import { psql } from './runtime.mts'
import { captureTransactionQuery as captureQuery } from './query-capture.mts'
import type { QueryOptions, TransactionQuery } from './types.mts'

export type OwnedTransaction = Transaction

const postCommitActions = createPostCommitActions({
  reportError: onError,
  unownedMessage:
    'Post-commit actions require a transaction query owned by @data-stores/psql wrappers',
})

export const registerPostCommitAction = postCommitActions.register

const decorateQuery = <Query extends TransactionQuery>(query: Query): Query =>
  captureQuery(normalizeTopicReferenceQuery(query))

function ownTransaction(transaction: OwnedTransaction): OwnedTransaction {
  return postCommitActions.own(transaction, decorateQuery(transaction))
}

export async function beginTransaction(
  options: BeginTransactionOptions & { serializable?: boolean } = {},
): Promise<OwnedTransaction> {
  const { serializable, ...adapterOptions } = options
  const isolated = serializable
    ? { ...adapterOptions, isolationLevel: 'serializable' as const }
    : adapterOptions
  return startTransaction(await psql.beginTransaction(isolated), isolated.isolationLevel)
}

export async function beginBoundedTransaction(
  options: BoundedTransactionOptions,
): Promise<OwnedTransaction> {
  return startTransaction(await psql.beginBoundedTransaction(options), options.isolationLevel)
}

// A sequential scan in SERIALIZABLE takes a SIREAD lock on the whole relation, and the planner picks
// one for any small table, foreign-key checks included. Two transactions touching unrelated rows then
// abort each other with 40001 (#7585). Index scans lock only the tuples and index pages they read.
// force_custom_plan replans cached plans, such as foreign-key checks, under that setting.
async function startTransaction(
  transaction: OwnedTransaction,
  isolationLevel: BeginTransactionOptions['isolationLevel'],
): Promise<OwnedTransaction> {
  const owned = ownTransaction(transaction)
  if (isolationLevel !== 'serializable') return owned
  // Releases the transaction if the settings fail; move() hands it to the caller once they apply.
  await using release = new AsyncDisposableStack()
  release.use(owned)
  await owned(`/* preferTupleSerializableLocks */
    SELECT set_config('enable_seqscan', 'off', true), set_config('plan_cache_mode', 'force_custom_plan', true)`)
  release.move()
  return owned
}

export function withTransactionOptions<Result>(
  options: QueryOptions,
  handler: (query: TransactionQuery) => Promise<Result>,
): Promise<Result> {
  return postCommitActions.withTransactionOptions(
    psql.withTransactionOptions,
    options,
    handler,
    decorateQuery,
  )
}

export * from './runtime.mts'
