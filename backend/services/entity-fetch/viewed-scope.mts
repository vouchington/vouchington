import { createHash } from 'node:crypto'
import type { RecentlyViewedOwner } from '@services/recently-viewed'

// Cursors are visible to clients. Bind them to a session without disclosing its id.
export function viewedScope(owner: RecentlyViewedOwner): string {
  return typeof owner === 'string'
    ? `user:${owner}`
    : `session:${createHash('sha256').update(owner.sessionId).digest('base64url')}`
}
