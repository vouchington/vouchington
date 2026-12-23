import type { KeyboardShortcut } from '@/lib/keyboard-shortcuts'

export const MODERATION_QUEUE_SHORTCUTS: KeyboardShortcut[] = [
  {
    id: 'moderation-next',
    key: 'j',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.moveToTheNextModerationQueue_dc323330',
    category: 'extracted.lib.keyboardShortcuts.moderationQueue_50d92231',
  },
  {
    id: 'moderation-previous',
    key: 'k',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.moveToThePreviousModerationQueue_2f413fbd',
    category: 'extracted.lib.keyboardShortcuts.moderationQueue_50d92231',
  },
  {
    id: 'moderation-approve',
    key: 'a',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.approveTheActivePendingPost_ae084900',
    category: 'extracted.lib.keyboardShortcuts.moderationQueue_50d92231',
  },
  {
    id: 'moderation-remove-review',
    key: 'r',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.removeTheActivePostOrMark_251b1356',
    category: 'extracted.lib.keyboardShortcuts.moderationQueue_50d92231',
  },
  {
    id: 'moderation-dismiss',
    key: 'd',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.dismissTheActiveReport_3cccd8a5',
    category: 'extracted.lib.keyboardShortcuts.moderationQueue_50d92231',
  },
  {
    id: 'moderation-select-active',
    key: 'x',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.selectOrDeselectTheActiveModeration_c7851103',
    category: 'extracted.lib.keyboardShortcuts.moderationQueue_50d92231',
  },
  {
    id: 'moderation-help',
    key: '?',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.openThisModerationQueueShortcutDialog_acbf7ea5',
    category: 'extracted.lib.keyboardShortcuts.moderationQueue_50d92231',
  },
]
