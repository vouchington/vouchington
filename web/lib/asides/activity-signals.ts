import { getMyNudgeSignals, getMyLandingPages, getMyCommunities } from '@/lib/api/server'

// Each signal reads an authenticated /api/v1/my/* endpoint for the session user.
// The three nudge-signal reads share one React-cached request per render.
// All signals return true on error so a failing API never spams the user with nudges.

export async function hasCreatedPost(): Promise<boolean> {
  return getMyNudgeSignals()
    .then(signals => signals.has_posted)
    .catch(() => true)
}

export async function followsAnyTopic(): Promise<boolean> {
  return getMyNudgeSignals()
    .then(signals => signals.follows_topics)
    .catch(() => true)
}

export async function followsAnyUser(): Promise<boolean> {
  return getMyNudgeSignals()
    .then(signals => signals.follows_users)
    .catch(() => true)
}

export async function hasLandingPage(): Promise<boolean> {
  return getMyLandingPages()
    .then(data => data.results.length > 0)
    .catch(() => true)
}

export async function hasJoinedCommunity(): Promise<boolean> {
  return getMyCommunities()
    .then(data => data.results.length > 0)
    .catch(() => true)
}
