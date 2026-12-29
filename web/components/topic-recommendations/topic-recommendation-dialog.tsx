'use client'

import { useGuardedDismissal } from '@/hooks/use-guarded-dismissal'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { buildEditableState } from './topic-recommendation-editable-state'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { TopicRecommendationDialogFields } from './topic-recommendation-dialog-fields'
import { TopicRecommendationDialogFooter } from './topic-recommendation-dialog-footer'
import { TopicRecommendationDialogStatusInfo } from './topic-recommendation-dialog-status-info'
import { TopicRecommendationDialogSummary } from './topic-recommendation-dialog-summary'
import type { TopicRecommendationDialogProps } from './topic-recommendation-dialog-types'
import { useTopicRecommendationNavigation } from './use-topic-recommendation-navigation'
import { useTranslations } from '@/lib/i18n/use-translations'

export function TopicRecommendationDialog(props: TopicRecommendationDialogProps) {
  const t = useTranslations()
  const {
    selected,
    editableState,
    isAdmin,
    isSaving,
    onOpenChange,
    orderedPostIds,
    navigateToId,
    onApprove,
    onReject,
    users,
  } = props

  const dismiss = useGuardedDismissal(onOpenChange)
  // The save response can arrive before the refreshed table does.
  const saved = props.baseline ?? (selected && buildEditableState(selected))
  const dirty = !!(
    selected &&
    saved &&
    editableState &&
    !isSaving &&
    Object.entries(saved).some(([key, value]) => editableState[key as keyof typeof saved] !== value)
  )
  const navigation = useTopicRecommendationNavigation({
    isAdmin,
    isSaving,
    navigateToId: id => dismiss.request(() => navigateToId(id)),
    onApprove,
    onReject,
    orderedPostIds,
    selected,
  })

  function handleFormSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selected || !isAdmin || isSaving || selected.topic_recommendation?.status !== 'pending')
      return
    void props.onPersistChanges(selected)
  }

  return (
    <Dialog
      open={selected != null}
      onOpenChange={isSaving ? undefined : dismiss.handleOpenChange}
    >
      <DialogContent
        onFocusCapture={dismiss.handleFocusCapture}
        className='grid max-h-[85vh] w-[calc(100vw-1rem)] max-w-3xl min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden p-3 sm:w-[calc(100vw-2rem)] sm:p-4'
      >
        <UnsavedChangesGuard
          dismissal={dismiss.guard}
          dirty={dirty}
        />
        {selected && editableState ? (
          <>
            <DialogHeader>
              <DialogTitle>{selected.topic_recommendation?.topic_title}</DialogTitle>
              <DialogDescription>
                {t(
                  'extracted.topicRecommendations.topicRecommendationDialog.proposedSlugSlug_078ee5e7',
                  {
                    slug: selected.topic_recommendation?.topic_slug,
                  },
                )}
              </DialogDescription>
            </DialogHeader>
            <ScrollArea className='min-h-0 min-w-0'>
              <form
                id='topic-recommendation-form'
                onSubmit={handleFormSubmit}
                className='space-y-6 p-1'
              >
                <TopicRecommendationDialogSummary {...props} />
                <fieldset
                  disabled={isSaving}
                  className='min-w-0'
                >
                  <TopicRecommendationDialogFields {...props} />
                </fieldset>
                <TopicRecommendationDialogStatusInfo
                  selected={selected}
                  users={users}
                />
              </form>
            </ScrollArea>
            <TopicRecommendationDialogFooter
              {...props}
              hasPrevious={navigation.hasPrevious}
              hasNext={navigation.hasNext}
              previousRef={navigation.previousRef}
              nextRef={navigation.nextRef}
              onNavigatePrevious={navigation.handleNavigatePrevious}
              onNavigateNext={navigation.handleNavigateNext}
            />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
