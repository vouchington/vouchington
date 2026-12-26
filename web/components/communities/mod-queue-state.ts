interface PostAction {
  postId: string
  type: 'reject'
}

export interface ModQueueState {
  activeAction: PostAction | null
  error: string | null
  loading: string | null
  rejectionReason: string
  resolvedPostIds: ReadonlySet<string>
  removedContentIds: ReadonlySet<string>
  resolvedReportIds: ReadonlySet<string>
}

export type ModQueueAction =
  | { type: 'error-cleared' }
  | { type: 'fail'; message: string }
  | { type: 'reject-cancelled' }
  | { type: 'reject-reason-changed'; value: string }
  | { type: 'reject-started'; postId: string }
  | { type: 'content-removed'; id: string }
  | { type: 'report-resolved'; reportId: string }
  | { type: 'post-resolved'; postId: string }
  | { type: 'start'; id: string }
  | { type: 'stop' }

export type ModQueueSelectionKey = `post:${string}` | `report:${string}`

export type ModQueueTab = 'reports' | 'posts' | 'escalated'

export const initialModQueueState: ModQueueState = {
  activeAction: null,
  error: null,
  loading: null,
  rejectionReason: '',
  resolvedPostIds: new Set(),
  removedContentIds: new Set(),
  resolvedReportIds: new Set(),
}

export function modQueueReducer(state: ModQueueState, action: ModQueueAction): ModQueueState {
  switch (action.type) {
    case 'error-cleared': {
      return { ...state, error: null }
    }
    case 'fail': {
      return { ...state, error: action.message, loading: null }
    }
    case 'reject-cancelled': {
      return { ...state, activeAction: null, rejectionReason: '' }
    }
    case 'reject-reason-changed': {
      return { ...state, rejectionReason: action.value }
    }
    case 'reject-started': {
      return {
        ...state,
        activeAction: { postId: action.postId, type: 'reject' },
        rejectionReason: '',
      }
    }
    case 'content-removed': {
      return {
        ...state,
        removedContentIds: new Set(state.removedContentIds).add(action.id),
        resolvedPostIds: new Set(state.resolvedPostIds).add(action.id),
      }
    }
    case 'report-resolved': {
      return {
        ...state,
        resolvedReportIds: new Set(state.resolvedReportIds).add(action.reportId),
      }
    }
    case 'post-resolved': {
      return {
        ...state,
        resolvedPostIds: new Set(state.resolvedPostIds).add(action.postId),
      }
    }
    case 'start': {
      return { ...state, error: null, loading: action.id }
    }
    case 'stop': {
      return { ...state, loading: null }
    }
  }
}
