import { describe, expect, it } from 'vitest'
import { notificationTranslator } from './notification-translator.mts'
import { renderNotificationText } from './render-notification-text.mts'
import type { Notification, NotificationHydration } from './types.mts'

const none = {
  target_path: null,
  target_intent: null,
  post_id: null,
  top_post_id: null,
  rss_feed_item_id: null,
  actor_user_id: null,
  sent_by_id: null,
  community_id: null,
  community_application_id: null,
  review_dispute_id: null,
  moderation_appeal_id: null,
  user_warning_id: null,
  copyright_notice_id: null,
  copyright_notice_delivery_work_item_id: null,
}

const hydration: NotificationHydration = {
  communities: { c1: { id: 'c1', slug: 'club', name: 'Book Club' } },
  actors: { u1: { id: 'u1', username: 'ada' } },
  posts: {
    p1: {
      id: 'p1',
      post_type: 'discussion',
      snippet: 'Hello world',
      actor_user_id: 'u1',
      community_id: 'c1',
    },
  },
  rss_feed_items: {},
  copyright_notices: {},
  public_texts: { w1: 'Be kind.' },
}

function render(
  notification: Partial<Notification> & Pick<Notification, 'kind'>,
  locale = 'en',
  facts = hydration,
) {
  return renderNotificationText(
    notificationTranslator(locale),
    { ...none, params: {}, ...notification },
    facts,
  )
}

describe('renderNotificationText', () => {
  it('names the inviter and community when both are available', () => {
    const params = { username: 'ada', community: 'Makers' }
    expect(render({ kind: 'community_invitation', params }).title).toBe(
      'ada invited you to join Makers',
    )
    expect(render({ kind: 'community_invitation' }).title).toBe("You've been invited!")
  })

  it.each([
    ['community_application_received', 'New application to join Book Club'],
    ['community_application_approved', 'Your application to Book Club was approved'],
    ['community_application_rejected', 'Your application to Book Club was not approved'],
    ['community_ownership_received', 'You now own Book Club'],
    ['community_role_changed', 'Your role in Book Club changed'],
    ['community_activity_digest', 'Your weekly community activity'],
  ] as const)('keeps the distinct title for %s', (kind, title) => {
    expect(render({ kind, community_id: 'c1' }).title).toBe(title)
  })

  it('distinguishes an invitation from a sender sharing a post or article', () => {
    const sender = { sent_by_id: 'u1' }
    expect(render({ ...sender, kind: 'post_manual_send', post_id: 'p1' }).title).toBe(
      '@ada sent you a discussion',
    )
    expect(render({ ...sender, kind: 'rss_item_manual_send' }).title).toBe(
      '@ada sent you an article',
    )
    expect(render({ kind: 'post_reply', post_id: 'p1' }).title).toBe('New reply from @ada')
    expect(render({ kind: 'rss_item_new' }).title).toBe('New item from RSS Feed')
  })

  it.each([
    ['follow', '@ada started following you'],
    ['referral_signup', '@ada signed up through your referral!'],
  ] as const)('uses the live actor for %s', (kind, title) => {
    expect(render({ kind, actor_user_id: 'u1' }).title).toBe(title)
  })

  it('names the membership a member keeps after a second one is cancelled', () => {
    const { title, body } = render({
      kind: 'membership_duplicate_cancelled',
      params: { plan: 'pro' },
    })
    expect(title).toBe('Second membership cancelled')
    expect(body).toContain('You still have your Pro membership.')
  })

  it.each([
    ['en', 'A moderator removed your post'],
    ['es', 'Un moderador eliminó tu publicación'],
    ['fr', 'Un modérateur a supprimé votre publication'],
    ['pt', 'Um moderador removeu a sua publicação'],
  ])('renders a deleted post without an appeal in %s', (locale, title) => {
    expect(render({ kind: 'post_removed', target_path: '/my/notifications' }, locale)).toEqual({
      title,
      body: '',
    })
  })

  it('names only the visible community for a removed post', () => {
    expect(render({ kind: 'post_removed', community_id: 'c1', post_id: 'p1' }).body).toBe(
      'Book Club',
    )
    expect(render({ kind: 'post_removed', community_id: 'missing' }).body).toBe(
      notificationTranslator('en')('notifications.kind.fallbackCommunity'),
    )
    expect(render({ kind: 'post_removed' }).body).toBe('')
    expect(
      render({ kind: 'post_removed', community_id: 'c1', target_intent: 'notifications_inbox' }),
    ).toEqual({ title: 'A moderator removed your comment', body: 'Book Club' })
  })

  it('names the live author and quotes the live snippet of a new post', () => {
    expect(render({ kind: 'post_new', post_id: 'p1' })).toEqual({
      title: expect.stringContaining('@ada'),
      body: 'Hello world',
    })
  })

  it('falls back to a generic title and no body when the post is gone', () => {
    const gone = render({ kind: 'post_new', post_id: 'missing' })
    expect(gone.body).toBe('')
    expect(gone.title).not.toContain('@')
    expect(gone.title).not.toMatch(/^notifications\./)
  })

  it('attributes a shared discussion to its sender and a reply to its author', () => {
    expect(render({ kind: 'post_manual_send', post_id: 'p1', sent_by_id: 'missing' })).toEqual({
      title: 'Someone sent you a discussion',
      body: 'Hello world',
    })
    expect(render({ kind: 'post_reply', post_id: 'p1' })).toEqual({
      title: 'New reply from @ada',
      body: 'Hello world',
    })
  })

  it('names the sender even when the shared article is unavailable', () => {
    expect(
      render({ kind: 'rss_item_manual_send', sent_by_id: 'u1', rss_feed_item_id: 'gone' }),
    ).toEqual({
      title: '@ada sent you an article',
      body: '',
    })
  })

  it('renders the owning row public text for a warning', () => {
    expect(render({ kind: 'user_warning' }).title).toBe('You received a warning')
    expect(render({ kind: 'user_warning', community_id: 'hidden' }).title).toBe(
      'You received a warning',
    )
    expect(render({ kind: 'user_warning', community_id: 'c1' }).title).toBe(
      'You received a warning from Book Club',
    )
    expect(render({ kind: 'user_warning', user_warning_id: 'w1' }).body).toContain('Be kind.')
  })

  it('names the community a person was banned from when it is visible', () => {
    expect(render({ kind: 'community_ban', community_id: 'c1' }).title).toBe(
      'You have been banned from Book Club',
    )
    expect(render({ kind: 'community_ban', community_id: 'hidden' }).title).toBe(
      'You have been banned from a community',
    )
  })

  it('renders a localized title for another catalog locale', () => {
    const english = render({ kind: 'community_ban', community_id: 'c1' })
    const spanish = render({ kind: 'community_ban', community_id: 'c1' }, 'es')
    expect(spanish.title).not.toBe(english.title)
    expect(spanish.title).not.toMatch(/^notifications\./)
  })

  it('reads English for an unsupported locale', () => {
    expect(render({ kind: 'community_ban', community_id: 'c1' }, 'xx')).toEqual(
      render({ kind: 'community_ban', community_id: 'c1' }),
    )
  })
})
