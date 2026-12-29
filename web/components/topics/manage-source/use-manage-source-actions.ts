import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { deleteRssFeed, getRssFeedCrawls, refreshRssFeed, updateRssFeed } from '@/lib/api/client'
import { fetchRssFeeds } from '@/lib/api/client/topics'
import type { ManageSourceState, ManageSourceRssFeed } from './manage-source-model'

type Action = Partial<ManageSourceState>
type Translate = ReturnType<typeof useTranslations>

export function sourceBusy(state: ManageSourceState) {
  return (
    state.saving ||
    state.toggling ||
    state.togglingDiscoverability ||
    state.deleting ||
    state.refreshing
  )
}

export function useSourceActions(
  id: string,
  state: ManageSourceState,
  dispatch: (action: Action) => void,
) {
  const t = useTranslations()
  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!state.rssFeed || sourceBusy(state)) return false
    dispatch({ saving: true })
    try {
      const formData = new FormData(e.currentTarget)
      const titleRaw = formData.get('title')
      const title = typeof titleRaw === 'string' ? titleRaw.trim() || null : null
      const urlRaw = formData.get('rss_feed_url')
      const rss_feed_url = typeof urlRaw === 'string' ? urlRaw.trim() : ''
      const result = await updateRssFeed(state.rssFeed.id, {
        // Unedited fields are left out, so they never overwrite a newer value. For the title this also
        // keeps a server-filled one from being saved as the feed's own.
        ...(title === state.rssFeed.title ? {} : { title }),
        ...(rss_feed_url === state.rssFeed.rss_feed_url.url ? {} : { rss_feed_url }),
        topic_id: id,
      })
      dispatch({ rssFeed: result.rss_feed as ManageSourceRssFeed })
      onSuccess(t('settings.topics.sourceActions.updated'))
      return true
    } catch (err) {
      onError(err, {
        fallback: t('settings.topics.sourceActions.saveFailed'),
        tags: { form: 'admin-topic-source' },
      })
      return false
    } finally {
      dispatch({ saving: false })
    }
  }

  return {
    handleDelete: () => handleDelete(state, dispatch, t),
    handleRefresh: () => handleRefresh(id, state, dispatch, t),
    handleSubmit,
    handleToggle: () => handleToggle(state, dispatch, t),
    handleToggleDiscoverability: () => handleToggleDiscoverability(state, dispatch, t),
  }
}

async function handleToggle(
  state: ManageSourceState,
  dispatch: (action: Action) => void,
  t: Translate,
) {
  if (!state.rssFeed || sourceBusy(state)) return
  dispatch({ toggling: true })
  try {
    const result = await updateRssFeed(state.rssFeed.id, {
      is_enabled: !state.rssFeed.is_enabled,
    })
    dispatch({ rssFeed: result.rss_feed as ManageSourceRssFeed })
    onSuccess(
      state.rssFeed.is_enabled
        ? t('settings.topics.sourceActions.disabled')
        : t('settings.topics.sourceActions.enabled'),
    )
  } catch (err) {
    onError(err, {
      fallback: t('settings.topics.sourceActions.toggleFailed'),
      tags: { form: 'admin-topic-source' },
    })
  } finally {
    dispatch({ toggling: false })
  }
}

async function handleToggleDiscoverability(
  state: ManageSourceState,
  dispatch: (action: Action) => void,
  t: Translate,
) {
  if (!state.rssFeed || sourceBusy(state)) return
  dispatch({ togglingDiscoverability: true })
  try {
    const next = !state.rssFeed.is_discoverable
    const result = await updateRssFeed(state.rssFeed.id, { discoverable: next })
    dispatch({ rssFeed: result.rss_feed as ManageSourceRssFeed })
    onSuccess(
      next
        ? t('settings.topics.sourceActions.discoverable')
        : t('settings.topics.sourceActions.hidden'),
    )
  } catch (err) {
    onError(err, {
      fallback: t('settings.topics.sourceActions.discoveryFailed'),
      tags: { form: 'admin-topic-source' },
    })
  } finally {
    dispatch({ togglingDiscoverability: false })
  }
}

async function handleDelete(
  state: ManageSourceState,
  dispatch: (action: Action) => void,
  t: Translate,
) {
  if (!state.rssFeed || sourceBusy(state)) return
  dispatch({ deleting: true })
  try {
    await deleteRssFeed(state.rssFeed.id)
    dispatch({ confirmDelete: false, crawls: [], rssFeed: null })
    onSuccess(t('settings.topics.sourceActions.deleting'))
  } catch (err) {
    onError(err, {
      fallback: t('settings.topics.sourceActions.deleteFailed'),
      tags: { form: 'admin-topic-source' },
    })
  } finally {
    dispatch({ deleting: false })
  }
}

async function handleRefresh(
  id: string,
  state: ManageSourceState,
  dispatch: (action: Action) => void,
  t: Translate,
) {
  if (!state.rssFeed || sourceBusy(state)) return
  dispatch({ refreshing: true })
  try {
    await refreshRssFeed(state.rssFeed.id, { force: true })
    onSuccess(t('settings.topics.sourceActions.refreshQueued'))
    const [crawlsData, feedData] = await Promise.all([
      getRssFeedCrawls(state.rssFeed.id),
      fetchRssFeeds(id, { enabled: null, discoverable: null }),
    ])
    dispatch({
      crawls: crawlsData.results,
      rssFeed: (feedData.results[0] as ManageSourceRssFeed | undefined) ?? state.rssFeed,
    })
  } catch (err) {
    onError(err, {
      fallback: t('settings.topics.sourceActions.refreshFailed'),
      tags: { form: 'admin-topic-source' },
    })
  } finally {
    dispatch({ refreshing: false })
  }
}
