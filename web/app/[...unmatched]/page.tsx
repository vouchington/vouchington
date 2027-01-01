import { notFound } from 'next/navigation'
export const dynamic = 'force-dynamic'

// Next's unmatched-route fallback overwrites the proxy's cache policy with no-store.
// Render through the same not-found boundary as a missing entity instead.
export default notFound
