import type { MessageKey } from '@ts-shared/ui-messages'

export type AddSourceKind = 'news' | 'podcast' | 'video'

interface AddSourceKindContent {
  buttonLabel: MessageKey
  dialogTitle: MessageKey
  inputLabel: MessageKey
  inputPlaceholder: string
  dialogDescription: MessageKey
}

export const ADD_SOURCE_CONTENT: Record<AddSourceKind, AddSourceKindContent> = {
  news: {
    buttonLabel: 'shared.addSource.newsButton',
    dialogTitle: 'shared.addSource.newsTitle',
    inputLabel: 'shared.addSource.newsUrl',
    inputPlaceholder: 'https://example.com/feed.xml',
    dialogDescription: 'shared.addSource.hint',
  },
  podcast: {
    buttonLabel: 'shared.addSource.podcastButton',
    dialogTitle: 'shared.addSource.podcastTitle',
    inputLabel: 'shared.addSource.podcastUrl',
    inputPlaceholder: 'https://example.com/podcast.xml',
    dialogDescription: 'shared.addSource.hint',
  },
  video: {
    buttonLabel: 'shared.addSource.channelButton',
    dialogTitle: 'shared.addSource.channelTitle',
    inputLabel: 'shared.addSource.channelUrl',
    inputPlaceholder: 'https://youtube.com/@channel',
    dialogDescription: 'shared.addSource.hint',
  },
}
