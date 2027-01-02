export function profileListsVisible(visible: boolean) {
  return {
    shares: visible,
    vouched_links: visible,
    users_following: visible,
    users_followers: visible,
    topics_following: visible,
    rss_feeds_following: visible,
    communities_member: visible,
  }
}
