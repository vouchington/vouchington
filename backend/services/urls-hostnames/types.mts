export type ViewHostname = {
  __entity_type: 'hostname'
  id: string
  hostname: string
  publicly_introduced_at: Date | null
  topic_id: string | null
  is_blocked: boolean
  is_crawlable: boolean
  should_skip_web_risk: boolean
  should_follow_link_rel: boolean | null
  votes_score_net: number
  votes_count_up: number
  votes_count_down: number
}

export type PublicViewHostname = Pick<
  ViewHostname,
  '__entity_type' | 'id' | 'hostname' | 'topic_id'
>

export type ViewHostnameWithoutElection = Omit<
  ViewHostname,
  'votes_score_net' | 'votes_count_up' | 'votes_count_down' | 'publicly_introduced_at'
>

export function stripHostnameElectionFields(hostname: ViewHostname): ViewHostnameWithoutElection {
  const {
    votes_score_net: _score,
    votes_count_up: _up,
    votes_count_down: _down,
    publicly_introduced_at: _introduced,
    ...hostnameWithoutElection
  } = hostname
  return hostnameWithoutElection
}

export function toPublicViewHostname(hostname: ViewHostname): PublicViewHostname {
  const hostnameWithoutElection = stripHostnameElectionFields(hostname)
  const {
    is_blocked: _b,
    is_crawlable: _c,
    should_skip_web_risk: _s,
    should_follow_link_rel: _l,
    ...publicHostname
  } = hostnameWithoutElection
  return publicHostname
}

/** The website record a reply carries: moderation settings for staff, public fields otherwise. */
export function toViewerHostname(
  hostname: ViewHostname,
  canSeeModeration: boolean,
): ViewHostnameWithoutElection | PublicViewHostname {
  return canSeeModeration ? stripHostnameElectionFields(hostname) : toPublicViewHostname(hostname)
}

export function withViewerHostname<T extends { hostname: ViewHostname }>(
  url: T,
  canSeeModeration: boolean,
) {
  return { ...url, hostname: toViewerHostname(url.hostname, canSeeModeration) }
}
