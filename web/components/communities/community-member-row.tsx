'use client'

import { codeLabel } from '@/lib/i18n/code-label'
import { UserAvatar } from '@/components/shared/user-avatar'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { userHref } from '@/lib/links/entity-href'
import { getUserLabel } from '@/lib/users/user-helpers'
import type { Community, CommunityMember } from '@/types/api-responses'
import type { CommunityMembersManagerState } from './use-community-members-manager'
import { UserModNotesControl } from '../moderation/user-mod-notes-cell'
import { BanDialog } from './community-ban-dialog'
import { TransferOwnershipDialog } from './community-transfer-ownership-dialog'
import { useTranslations } from '@/lib/i18n/use-translations'
import { MEMBER_ROLE_LABEL_KEYS } from '@/lib/i18n/code-labels/member-role'

interface CommunityMemberRowProps {
  community: Community
  currentUserMembership: CommunityMember | null | undefined
  isOwner: boolean
  member: Pick<CommunityMember, 'role' | 'user_id'>
  state: CommunityMembersManagerState
}

export function CommunityMemberRow(props: CommunityMemberRowProps) {
  const t = useTranslations()
  const rowError = props.state.rowErrors?.[props.member.user_id]
  const user = props.state.users[props.member.user_id]
  const isCurrentUserMember = props.member.user_id === props.currentUserMembership?.user_id
  const isMemberOwner = props.member.role === 'owner'
  const canManageBans =
    (props.isOwner || props.state.isModerator) && !isMemberOwner && !isCurrentUserMember
  // Moderators can only ban regular members
  const canBanTarget = canManageBans && (props.isOwner || props.member.role === 'member')
  const canManageNotes = (props.isOwner || props.state.isModerator) && !isCurrentUserMember

  return (
    <div
      className='flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card p-4'
      data-community-member-id={props.member.user_id}
    >
      <div className='flex min-w-0 max-w-full items-center gap-3'>
        <UserAvatar
          profileImagePlacement={user?.profile_image_placement}
          username={
            user?.username ?? t('extracted.communities.communityMemberRow.userAvatar_e75e0e7c')
          }
          size='sm'
        />
        <div className='min-w-0'>
          {user?.username ? (
            <Link
              href={userHref({ id: props.member.user_id, username: user?.username })}
              prefetch={false}
              className='block truncate font-medium hover:underline'
            >
              @{user.username}
            </Link>
          ) : (
            <span className='block truncate font-medium text-muted-foreground'>
              {getUserLabel(user, t)}
            </span>
          )}
        </div>
      </div>
      <div className='ml-auto flex max-w-full flex-wrap items-center justify-end gap-2'>
        {canManageNotes && (
          <UserModNotesControl
            targetUserId={props.member.user_id}
            communityId={props.community.id}
          />
        )}
        <Badge variant='secondary'>{codeLabel(MEMBER_ROLE_LABEL_KEYS, props.member.role, t)}</Badge>
        {props.isOwner && !isMemberOwner && !isCurrentUserMember && (
          <CommunityMemberOwnerActions
            community={props.community}
            member={props.member}
            state={props.state}
            username={user?.username}
          />
        )}
        {canBanTarget && (
          <BanDialog
            banLoading={isLoading(props.state.loading, props.member.user_id, 'ban')}
            community={props.community}
            member={props.member}
            state={props.state}
            username={user?.username}
          />
        )}
      </div>
      {rowError && (
        <p
          role='alert'
          className='w-full text-sm text-destructive'
        >
          {rowError}
        </p>
      )}
    </div>
  )
}

function CommunityMemberOwnerActions({
  community,
  member,
  state,
  username,
}: {
  community: Community
  member: Pick<CommunityMember, 'role' | 'user_id'>
  state: CommunityMembersManagerState
  username?: string | null
}) {
  const t = useTranslations()
  const roleLoading = isLoading(state.loading, member.user_id, 'role')
  const removeLoading = isLoading(state.loading, member.user_id, 'remove')
  return (
    <>
      {member.role === 'moderator' && (
        <Button
          data-pw='community-member-row-remove-moderator'
          size='sm'
          variant='outline'
          loading={roleLoading}
          disabled={roleLoading}
          onClick={() => state.handleRemoveModerator(member.user_id)}
        >
          {roleLoading
            ? t('extracted.communities.communityMemberRow.saving_dc85af8f')
            : t('extracted.communities.communityMemberRow.removeModerator_06bc1e04')}
        </Button>
      )}
      {member.role === 'member' && (
        <Button
          data-pw='community-member-row-make-moderator'
          size='sm'
          variant='outline'
          loading={roleLoading}
          disabled={roleLoading}
          onClick={() => state.handleMakeModerator(member.user_id)}
        >
          {roleLoading
            ? t('extracted.communities.communityMemberRow.saving_dc85af8f')
            : t('extracted.communities.communityMemberRow.makeModerator_92cf486a')}
        </Button>
      )}
      {member.role === 'moderator' && (
        <TransferOwnershipDialog
          community={community}
          member={member}
          state={state}
          username={username}
        />
      )}
      <Button
        data-pw='community-member-row-remove'
        size='sm'
        variant='destructive'
        loading={removeLoading}
        disabled={removeLoading}
        onClick={() => state.handleRemove(member.user_id)}
      >
        {removeLoading
          ? t('extracted.communities.communityMemberRow.removing_60d18e42')
          : t('extracted.communities.communityMemberRow.remove_c3812fc4')}
      </Button>
    </>
  )
}

function isLoading(
  loading: CommunityMembersManagerState['loading'],
  userId: string,
  action: NonNullable<CommunityMembersManagerState['loading']>['action'],
) {
  return loading?.userId === userId && loading.action === action
}
