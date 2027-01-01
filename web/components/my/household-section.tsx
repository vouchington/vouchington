import type { ComponentProps } from 'react'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { Button } from '@/components/ui/button'
import type { Translator } from '@ts-shared/ui-messages'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useRowFocus } from '@vouchington/react-focus'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { HouseholdFinancialAccess } from './household-financial-access'
import type { HouseholdMembership, HouseholdSection } from '@/types/my'

interface Props {
  confirmingKey: string | null
  onCancelRemove: () => void
  onConfirmRemove: (section: HouseholdSection, membership: HouseholdMembership) => void
  onRequestRemove: (requestKey: string) => void
  /** The member's latest choice overrides the loaded state. Null means unconfirmed. */
  financialAccess?: boolean | null
  onFinancialAccessChange: (granted: boolean | null) => void
  /** This section replaced the button the person has just used, so its heading takes the focus. */
  isArrival?: boolean
  onRetry: () => void
  pagination: Omit<ComponentProps<typeof InfiniteScroll>, 'children' | 'itemCount' | 'emptyState'>
  retrying: boolean
  section: HouseholdSection
  sharedCount: number
  sharedIndex: number
}

function memberName(membership: HouseholdMembership, t: Translator) {
  const username = membership.individual.username?.trim()
  return username ? `@${username}` : t('shared.experienceTemplate.form.householdMember')
}

export function HouseholdSectionView({
  confirmingKey,
  financialAccess,
  onFinancialAccessChange,
  onCancelRemove,
  onConfirmRemove,
  onRequestRemove,
  isArrival = false,
  onRetry,
  pagination,
  retrying,
  section,
  sharedCount,
  sharedIndex,
}: Props) {
  const t = useTranslations()
  const listFocus = useRowFocus<HTMLElement>({ editingId: null, confirmingId: confirmingKey })
  const title = section.isOwner
    ? t('shared.household.yours')
    : sharedCount > 1
      ? t('shared.household.sharedNumbered', { index: sharedIndex })
      : t('shared.household.shared')

  return (
    <section
      ref={listFocus}
      className='space-y-3 rounded-md border p-4'
      data-pw='household-section'
    >
      <div>
        <h2
          ref={isArrival ? focusIfLost : undefined}
          tabIndex={isArrival ? -1 : undefined}
          className='text-lg font-semibold'
          data-pw='household-members-heading'
        >
          {title}
        </h2>
        {!section.isOwner && (
          <p
            className='text-sm text-muted-foreground'
            data-pw='household-read-only-copy'
          >
            {t('shared.household.readOnly')}
          </p>
        )}
      </div>

      {section.membershipLoadError && (
        <div className='space-y-2'>
          <p className='text-sm text-destructive'>{t('shared.household.loadFailed')}</p>
          <Button
            size='sm'
            variant='outline'
            onClick={onRetry}
            data-pw='household-members-retry'
          >
            {retrying
              ? t('shared.retrying')
              : t('extracted.flags.integrityPenalties.retry_942087cc')}
          </Button>
        </div>
      )}
      {(!section.membershipLoadError || section.memberships.length > 0) && (
        <InfiniteScroll
          {...pagination}
          itemCount={section.memberships.length}
          emptyState={
            <p
              className='text-sm text-muted-foreground'
              data-pw='household-members-empty'
              data-focus-fallback
              tabIndex={-1}
            >
              {t('extracted.my.householdManager.noMembersYet_12dc83c5')}
            </p>
          }
        >
          <ul className='space-y-2'>
            {section.memberships.map(membership => {
              const requestKey = `${section.household.id}:${membership.id}`
              return (
                <li
                  key={membership.id}
                  className='flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between'
                  data-pw='household-member-row'
                  data-focus-row={requestKey}
                  // A member's own button shares their finances at once, so never focus it for them.
                  data-focus-return={section.isOwner ? undefined : true}
                  tabIndex={-1}
                >
                  <div>
                    <p
                      className='text-sm font-medium'
                      data-pw='household-member-name'
                    >
                      {memberName(membership, t)}
                    </p>
                    {membership.relationship?.trim() && (
                      <span className='rounded bg-secondary px-1.5 py-0.5 text-xs'>
                        {membership.relationship.trim()}
                      </span>
                    )}
                    {membership.financial_access_granted !== null && (
                      <HouseholdFinancialAccess
                        householdId={section.household.id}
                        isOwner={section.isOwner}
                        granted={
                          financialAccess === undefined
                            ? membership.financial_access_granted
                            : financialAccess
                        }
                        onChange={onFinancialAccessChange}
                      />
                    )}
                  </div>
                  {section.isOwner &&
                    membership.individual.user_id !== section.household.owner_user_id &&
                    (confirmingKey === requestKey ? (
                      <div
                        className='flex flex-wrap gap-2'
                        data-pw='household-remove-confirmation'
                      >
                        <span className='self-center text-sm text-destructive'>
                          {t('extracted.my.householdManager.removeMember_fd8bd097')}
                        </span>
                        <Button
                          size='sm'
                          variant='destructive'
                          onClick={() => onConfirmRemove(section, membership)}
                          data-pw='household-remove-confirm'
                          data-focus-confirm
                        >
                          {t('extracted.cardsManager.cardRow.confirm_eebdd24a')}
                        </Button>
                        <Button
                          size='sm'
                          variant='outline'
                          onClick={onCancelRemove}
                          data-pw='household-remove-cancel'
                        >
                          {t('extracted.cardsManager.cardRow.cancel_19766ed6')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size='sm'
                        variant='outline'
                        onClick={() => onRequestRemove(requestKey)}
                        data-pw='household-remove'
                      >
                        {t('extracted.cardsManager.cardRow.remove_c3812fc4')}
                      </Button>
                    ))}
                </li>
              )
            })}
          </ul>
        </InfiniteScroll>
      )}
    </section>
  )
}
