import type { QueryExecutor } from '../types.mts'

export async function lockMembershipChangesParent(
  transaction: QueryExecutor,
  useNowait: boolean,
): Promise<void> {
  // lock-reason: prevents: a membership writer appending an audit row while its monthly partition is detached or dropped; writer: buildMembershipChangesInsert statements insert into membership_changes. Wait cost: a writer waits for the short retirement transaction; retirement itself gives up after its 250 ms lock_timeout and defers the partition.
  await transaction(
    useNowait
      ? '/* cleanupPartitions:lockParent */ LOCK TABLE membership_changes IN ACCESS EXCLUSIVE MODE NOWAIT'
      : '/* cleanupPartitions:lockParent */ LOCK TABLE membership_changes IN ACCESS EXCLUSIVE MODE',
  )
}
