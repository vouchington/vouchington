import { community, timestamp, user } from './web-community-data.mts'

export const modmailThread = {
  channel_type: 'modmail',
  title: '',
  community_id: community.id,
  community_name: community.name,
  subject_user_id: user.id,
  subject_username: user.username,
  subject_deleted: false,
  assigned_moderator_user_id: null,
  assigned_moderator_username: null,
  assigned_moderator_deleted: false,
  assigned_at: null,
  resolved_at: null,
  resolved_by_id: null,
  created_by_id: user.id,
  created_at: timestamp,
  updated_at: timestamp,
}

export const assignedModmailThread = {
  ...modmailThread,
  id: '00000000-0000-7000-8000-000000000501',
  assigned_moderator_user_id: 'user-moderator',
  assigned_moderator_username: 'moderator',
  assigned_at: timestamp,
}

export const namedModmailThreads = [
  assignedModmailThread,
  {
    ...modmailThread,
    id: '00000000-0000-7000-8000-000000000503',
    subject_user_id: 'user-without-username',
    subject_username: null,
    created_by_id: 'user-without-username',
  },
  {
    ...modmailThread,
    id: '00000000-0000-7000-8000-000000000504',
    subject_user_id: 'user-deleted',
    subject_username: null,
    subject_deleted: true,
    created_by_id: 'user-deleted',
  },
  {
    ...assignedModmailThread,
    id: '00000000-0000-7000-8000-000000000505',
    assigned_moderator_user_id: 'user-moderator-without-username',
    assigned_moderator_username: null,
  },
  {
    ...assignedModmailThread,
    id: '00000000-0000-7000-8000-000000000506',
    assigned_moderator_user_id: 'user-moderator-deleted',
    assigned_moderator_username: null,
    assigned_moderator_deleted: true,
  },
  // The subject's account was purged: the foreign keys null both user ids.
  {
    ...modmailThread,
    id: '00000000-0000-7000-8000-000000000507',
    subject_user_id: null,
    subject_username: null,
    created_by_id: null,
  },
]
