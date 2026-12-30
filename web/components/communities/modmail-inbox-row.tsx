import Link from 'next/link'
import { ModmailProfileLabel } from './modmail-profile-label'
import { Badge } from '@/components/ui/badge'
import { TimeAgo } from '@/components/shared/time-ago'
import { createCommunityPathname } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ModmailThread } from '@/lib/api/client/modmail'

export function ModmailInboxRow({
  communitySlug,
  thread,
}: {
  communitySlug: string
  thread: ModmailThread
}) {
  const t = useTranslations()
  return (
    <div className='relative flex items-center justify-between p-4 hover:bg-muted/50'>
      <div className='space-y-1'>
        <p className='text-sm font-medium'>
          {thread.subject_user_id ? (
            <ModmailProfileLabel
              subject
              userId={thread.subject_user_id}
              username={thread.subject_username}
              deleted={thread.subject_deleted}
              formatName={name =>
                t('extracted.communities.modmailInbox.userSubjectuserid_8254fa04', {
                  subjectUserId: name,
                })
              }
            />
          ) : (
            t('extracted.communities.modmailInbox.anonymousRequest_66f732e1')
          )}
        </p>
        <p className='text-xs text-muted-foreground'>
          <Link
            href={createCommunityPathname(
              communitySlug,
              `/settings/moderation/modmail/${thread.id}`,
            )}
            prefetch={false}
            className='after:absolute after:inset-0 hover:underline'
            data-pw='modmail-inbox-item'
          >
            {t('extracted.communities.modmailInbox.opened_b19fb8d1')}{' '}
            <span className='inline-block w-28 max-w-full truncate align-bottom'>
              <TimeAgo date={thread.created_at} />
            </span>
          </Link>{' '}
          {thread.assigned_moderator_user_id && (
            <ModmailProfileLabel
              userId={thread.assigned_moderator_user_id}
              username={thread.assigned_moderator_username}
              deleted={thread.assigned_moderator_deleted}
              formatName={name =>
                t('extracted.communities.modmailInbox.assignedToAssignedmodid_8de12935', {
                  assignedModId: name,
                })
              }
            />
          )}
        </p>
      </div>
      <Badge variant={thread.resolved_at ? 'secondary' : 'default'}>
        {thread.resolved_at
          ? t('extracted.communities.modmailInbox.resolved_dc676b42')
          : t('extracted.communities.modmailInbox.open_2348f998')}
      </Badge>
    </div>
  )
}
