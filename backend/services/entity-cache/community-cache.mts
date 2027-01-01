import { EntityBloomCache } from './entity-bloom-cache.mts'

export class CommunityCache extends EntityBloomCache {
  // Track snapshots rather than keys so concurrent fills for other versions are independent.
  private readonly skipped = new WeakSet<object>()

  skipBatchFill(snapshot: object): void {
    this.skipped.add(snapshot)
  }

  // Both misses and background refreshes use this hook for the batch reader.
  protected override setBatchIfNotInvalidated(
    entries: Array<{ key: string; value: unknown; ttl?: number }>,
  ) {
    return super.setBatchIfNotInvalidated(
      entries.filter(
        ({ value }) => typeof value !== 'object' || value === null || !this.skipped.has(value),
      ),
    )
  }
}
